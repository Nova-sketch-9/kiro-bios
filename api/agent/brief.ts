/**
 * POST /api/agent/brief   (OPTIONAL Cloud AI)
 *   { mode, scratchpad, tasks } -> { bullets: [string, string, string] }
 *
 * The app does not need this endpoint: Local Smart Extract writes the
 * "Previously On..." bullets in the browser by default. This only works when the
 * deployment sets CLOUD_AI_ENABLED=true AND an OPENAI_API_KEY, and the user opts in.
 *
 * Same safety model as extract.ts: guard() first, scrubSecrets() before any outbound
 * request, Zod-validated model output, clean 502/503 on failure.
 */

import type { VercelRequest, VercelResponse } from '@vercel/node'
import { scrubSecrets } from '../../src/engine/sanitizer.js'
import { guard } from '../_guard.js'
import { BriefRequestSchema, BriefResponseSchema, type BriefRequest, type BriefResponse } from '../_types.js'

async function llmBrief(input: BriefRequest): Promise<BriefResponse> {
  const apiKey = process.env.OPENAI_API_KEY
  if (!apiKey) throw new Error('not_configured')

  // Scrub BEFORE anything is sent to a third party.
  const scratchpad = scrubSecrets(input.scratchpad).text.slice(0, 3000)
  const done = input.tasks.filter((t) => t.done).map((t) => `- ${scrubSecrets(t.text).text}`).join('\n')
  const open = input.tasks.filter((t) => !t.done).map((t) => `- ${scrubSecrets(t.text).text}`).join('\n')

  const { default: OpenAI } = await import('openai')
  const client = new OpenAI({ apiKey, timeout: 15_000, maxRetries: 0 })

  const completion = await client.chat.completions.create({
    model: 'gpt-4o-mini',
    temperature: 0.4,
    max_tokens: 250,
    response_format: { type: 'json_object' },
    messages: [
      {
        role: 'system',
        content:
          `You write a "Previously On..." resume brief for a ${input.mode} session: exactly 3 bullets of at most 15 words ` +
          '(what was just done, key context, the clearest next step). Reply with ONLY JSON: {"bullets":["...","...","..."]}.',
      },
      {
        role: 'user',
        content: [
          scratchpad ? `Scratchpad:\n${scratchpad}` : '',
          done ? `Done:\n${done}` : '',
          open ? `Open:\n${open}` : '',
        ].filter(Boolean).join('\n\n') || 'No notes yet.',
      },
    ],
  })

  const parsed = BriefResponseSchema.parse(JSON.parse(completion.choices[0]?.message?.content ?? '{}'))
  const [a, b, c] = parsed.bullets.map((bullet) => scrubSecrets(bullet).text)
  return { bullets: [a, b, c] }
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (!guard(req, res)) return

  const body = BriefRequestSchema.safeParse(req.body)
  if (!body.success) {
    return res.status(400).json({ error: 'invalid_request' })
  }

  if (!process.env.OPENAI_API_KEY) {
    return res.status(503).json({ error: 'cloud_ai_not_configured' })
  }

  try {
    return res.status(200).json(await llmBrief(body.data))
  } catch {
    return res.status(502).json({ error: 'upstream_failed' })
  }
}
