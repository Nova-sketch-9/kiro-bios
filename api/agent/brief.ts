/**
 * /api/agent/brief
 * POST { mode, scratchpad, tasks }
 *   → { bullets: [string, string, string] }
 *
 * Strategy:
 *  1. If OPENAI_API_KEY is set, call GPT-4o-mini.
 *  2. Deterministic fallback: extract 3 bullets from the scratchpad + task list.
 *
 * Deterministic fallback rules:
 *  - Bullet 1: most recent completed task, or first scratchpad line.
 *  - Bullet 2: oldest pending task, or second scratchpad line.
 *  - Bullet 3: "Next: <first pending task text>" or generic continuity phrase.
 */

import type { VercelRequest, VercelResponse } from '@vercel/node'
import {
  BriefRequestSchema,
  BriefResponseSchema,
  type BriefResponse,
  type TaskItem,
} from '../_types.js'

// ─────────────────────────────────────────────────────────────────────────────
// Deterministic fallback briefer
// ─────────────────────────────────────────────────────────────────────────────

function localBrief(
  mode: string,
  scratchpad: string,
  tasks: TaskItem[],
): BriefResponse {
  const lines = scratchpad
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 5)

  const done    = tasks.filter((t) => t.done)
  const pending = tasks.filter((t) => !t.done)

  // Bullet 1 — what was just accomplished
  const b1 =
    done.length > 0
      ? `Completed: ${done[done.length - 1].text}.`
      : lines[0]
      ? lines[0].slice(0, 120)
      : `${mode.charAt(0).toUpperCase() + mode.slice(1)} session in progress.`

  // Bullet 2 — context / scratchpad highlight
  const b2 =
    lines[1]
      ? lines[1].slice(0, 120)
      : done.length > 1
      ? `Also completed: ${done[done.length - 2].text}.`
      : `${pending.length} task(s) remaining in ${mode}.`

  // Bullet 3 — what to do next
  const b3 =
    pending.length > 0
      ? `Next: ${pending[0].text}`
      : lines[2]
      ? lines[2].slice(0, 120)
      : `Continue ${mode} session from this save-state.`

  return { bullets: [b1, b2, b3] }
}

// ─────────────────────────────────────────────────────────────────────────────
// LLM briefer (OpenAI GPT-4o-mini, optional)
// ─────────────────────────────────────────────────────────────────────────────

async function llmBrief(
  mode: string,
  scratchpad: string,
  tasks: TaskItem[],
): Promise<BriefResponse> {
  const apiKey = process.env.OPENAI_API_KEY
  if (!apiKey) throw new Error('No OPENAI_API_KEY')

  const { default: OpenAI } = await import('openai')
  const client = new OpenAI({ apiKey })

  const doneTasks    = tasks.filter((t) =>  t.done).map((t) => `✓ ${t.text}`).join('\n')
  const pendingTasks = tasks.filter((t) => !t.done).map((t) => `○ ${t.text}`).join('\n')

  const systemPrompt = `You are KIRO-BIOS, generating a "Previously On..." resume brief.
Given a ${mode} session's scratchpad and task list, write exactly 3 short, punchy bullets (max 15 words each) summarising:
  1. What was just accomplished.
  2. The key context or insight.
  3. The clearest next action.
Respond with ONLY valid JSON: { "bullets": ["bullet1", "bullet2", "bullet3"] }`

  const userPrompt = [
    `Mode: ${mode}`,
    scratchpad ? `Scratchpad:\n${scratchpad.slice(0, 1000)}` : '',
    doneTasks    ? `Completed tasks:\n${doneTasks}`   : '',
    pendingTasks ? `Pending tasks:\n${pendingTasks}` : '',
  ].filter(Boolean).join('\n\n')

  const completion = await client.chat.completions.create({
    model:       'gpt-4o-mini',
    temperature: 0.4,
    messages: [
      { role: 'system', content: systemPrompt },
      { role: 'user',   content: userPrompt },
    ],
    response_format: { type: 'json_object' },
    max_tokens: 200,
  })

  const raw = completion.choices[0]?.message?.content ?? '{}'
  const parsed: unknown = JSON.parse(raw)
  return BriefResponseSchema.parse(parsed)
}

// ─────────────────────────────────────────────────────────────────────────────
// Handler
// ─────────────────────────────────────────────────────────────────────────────

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' })
  }

  const bodyParse = BriefRequestSchema.safeParse(req.body)
  if (!bodyParse.success) {
    return res.status(400).json({ error: 'Invalid request', details: bodyParse.error.flatten() })
  }

  const { mode, scratchpad, tasks } = bodyParse.data

  let result: BriefResponse
  try {
    result = await llmBrief(mode, scratchpad, tasks)
  } catch {
    result = localBrief(mode, scratchpad, tasks)
  }

  // Defensive validation
  const outParse = BriefResponseSchema.safeParse(result)
  if (!outParse.success) {
    result = localBrief(mode, scratchpad, tasks)
  }

  return res.status(200).json(result)
}
