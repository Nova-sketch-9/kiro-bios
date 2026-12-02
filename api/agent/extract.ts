/**
 * /api/agent/extract
 * POST { sourceMode, targetMode, rawNotes, videoTitle? }
 *   → { items: TaskItem[], summary: string }
 *
 * Strategy:
 *  1. If OPENAI_API_KEY is set, call GPT-4o-mini with strict JSON output.
 *  2. If the LLM call fails OR no key is set, fall through to the
 *     deterministic local extractor so the Judge Sandbox never returns 500.
 *
 * The deterministic extractor:
 *  - Splits rawNotes on line-breaks and bullet markers (-, •, *, numbers).
 *  - Filters to lines > 10 chars that look like actions or concepts.
 *  - For 'studying' target: wraps as "Review: <line>" flashcard tasks.
 *  - For 'coding'  target: wraps as "Implement: <line>" action tasks.
 *  - Caps at 8 items; generates a summary from the first 2 lines.
 */

import type { VercelRequest, VercelResponse } from '@vercel/node'
import {
  ExtractRequestSchema,
  ExtractResponseSchema,
  type TaskItem,
  type ExtractResponse,
} from '../_types.js'

// ─────────────────────────────────────────────────────────────────────────────
// Deterministic fallback extractor
// ─────────────────────────────────────────────────────────────────────────────

function nanoid8(): string {
  return Math.random().toString(36).slice(2, 10)
}

function localExtract(
  rawNotes: string,
  videoTitle: string | undefined,
  targetMode: string,
  sourceMode: string,
): ExtractResponse {
  const lines = rawNotes
    .split(/\r?\n/)
    .map((l) => l.replace(/^[-•*\d.)\s]+/, '').trim())
    .filter((l) => l.length > 10)
    .slice(0, 8)

  const prefix = targetMode === 'studying' ? 'Review:' : 'Implement:'
  const now    = new Date().toISOString()

  const items: TaskItem[] = lines.map((line) => ({
    id:        `ext-${nanoid8()}`,
    text:      `${prefix} ${line}`,
    done:      false,
    source:    sourceMode as TaskItem['source'],
    createdAt: now,
  }))

  // If nothing was extractable, synthesize one placeholder
  if (items.length === 0) {
    items.push({
      id:        `ext-${nanoid8()}`,
      text:      videoTitle ? `Review notes from: ${videoTitle}` : 'Review extracted content',
      done:      false,
      source:    sourceMode as TaskItem['source'],
      createdAt: now,
    })
  }

  const topLines = lines.slice(0, 2).join('; ') || videoTitle || rawNotes.slice(0, 80)
  const summary  = `Extracted ${items.length} item(s) from ${sourceMode}. Key topics: ${topLines}.`

  return { items, summary }
}

// ─────────────────────────────────────────────────────────────────────────────
// LLM extractor (OpenAI GPT-4o-mini, optional)
// ─────────────────────────────────────────────────────────────────────────────

async function llmExtract(
  rawNotes: string,
  videoTitle: string | undefined,
  targetMode: string,
  sourceMode: string,
): Promise<ExtractResponse> {
  const apiKey = process.env.OPENAI_API_KEY
  if (!apiKey) throw new Error('No OPENAI_API_KEY')

  // Dynamic import — keeps the openai package tree-shaken when unused
  const { default: OpenAI } = await import('openai')
  const client = new OpenAI({ apiKey })

  const targetDescription = targetMode === 'studying'
    ? 'study flashcard tasks (phrased as "Review: <concept>")'
    : 'coding action items (phrased as "Implement: <action>")'

  const systemPrompt = `You are KIRO-BIOS, an AI assistant that extracts structured tasks from notes.
Given raw notes from a ${sourceMode} session, extract up to 8 ${targetDescription}.
Respond with ONLY valid JSON matching this exact schema:
{
  "items": [{ "id": "unique-id", "text": "task text", "done": false, "source": "${sourceMode}", "createdAt": "ISO-8601" }],
  "summary": "1-2 sentence summary of the extracted content"
}
Do not include any explanation outside the JSON.`

  const userPrompt = [
    videoTitle ? `Video/Source: ${videoTitle}` : '',
    `Notes:\n${rawNotes.slice(0, 2000)}`,
  ].filter(Boolean).join('\n\n')

  const completion = await client.chat.completions.create({
    model:       'gpt-4o-mini',
    temperature: 0.3,
    messages: [
      { role: 'system', content: systemPrompt },
      { role: 'user',   content: userPrompt },
    ],
    response_format: { type: 'json_object' },
    max_tokens: 800,
  })

  const raw = completion.choices[0]?.message?.content ?? '{}'
  const parsed: unknown = JSON.parse(raw)
  return ExtractResponseSchema.parse(parsed)
}

// ─────────────────────────────────────────────────────────────────────────────
// Handler
// ─────────────────────────────────────────────────────────────────────────────

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' })
  }

  // Validate request body
  const bodyParse = ExtractRequestSchema.safeParse(req.body)
  if (!bodyParse.success) {
    return res.status(400).json({ error: 'Invalid request', details: bodyParse.error.flatten() })
  }

  const { sourceMode, targetMode, rawNotes, videoTitle } = bodyParse.data

  // Try LLM → deterministic fallback
  let result: ExtractResponse
  try {
    result = await llmExtract(rawNotes, videoTitle, targetMode, sourceMode)
  } catch {
    result = localExtract(rawNotes, videoTitle, targetMode, sourceMode)
  }

  // Validate output before sending (defensive double-check)
  const outParse = ExtractResponseSchema.safeParse(result)
  if (!outParse.success) {
    // Last resort: synthetic single item so we never 500
    result = localExtract(rawNotes, videoTitle, targetMode, sourceMode)
  }

  return res.status(200).json(result)
}
