/**
 * POST /api/agent/extract   (OPTIONAL Cloud AI)
 *   { sourceMode, targetMode, rawNotes, videoTitle? } -> { items: TaskItem[], summary }
 *
 * The app does not need this endpoint: Local Smart Extract runs in the browser and is
 * the default. This only works when the deployment sets CLOUD_AI_ENABLED=true AND an
 * OPENAI_API_KEY, and the user opts in.
 *
 * Safety:
 *   - guard(): POST only, kill switch (default off), per-IP rate limit, 16 KB body cap
 *   - every piece of user text goes through scrubSecrets() BEFORE any outbound request
 *   - the model's output is validated with Zod, and only its `text` is used; ids, dates,
 *     `done` and `source` are generated here, never taken from the model
 *   - failures return a clean status (502/503), never a stack trace
 */

import type { VercelRequest, VercelResponse } from '@vercel/node'
import { scrubSecrets } from '../../src/engine/sanitizer.js'
import { guard } from '../_guard.js'
import {
  ExtractRequestSchema,
  LlmExtractSchema,
  type ExtractRequest,
  type ExtractResponse,
  type TaskItem,
} from '../_types.js'

/** Stable 32-bit FNV-1a, same scheme as the browser's Local Smart Extract. */
function shortHash(text: string): string {
  let h = 0x811c9dc5
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i)
    h = Math.imul(h, 0x01000193) >>> 0
  }
  return h.toString(16).padStart(8, '0')
}

async function llmExtract(input: ExtractRequest): Promise<ExtractResponse> {
  const apiKey = process.env.OPENAI_API_KEY
  if (!apiKey) throw new Error('not_configured')

  // Scrub BEFORE anything is sent to a third party.
  const notes = scrubSecrets(input.rawNotes).text.slice(0, 4000)
  const title = input.videoTitle ? scrubSecrets(input.videoTitle).text.slice(0, 200) : ''

  const { default: OpenAI } = await import('openai')
  const client = new OpenAI({ apiKey, timeout: 15_000, maxRetries: 0 })

  const kind =
    input.targetMode === 'studying'
      ? 'study tasks phrased as "Review: <concept>"'
      : 'action items phrased as "Implement: <action>"'

  const completion = await client.chat.completions.create({
    model: 'gpt-4o-mini',
    temperature: 0.3,
    max_tokens: 600,
    response_format: { type: 'json_object' },
    messages: [
      {
        role: 'system',
        content:
          `You turn rough notes into up to 8 ${kind}. ` +
          'Reply with ONLY JSON: {"items":[{"text":"..."}],"summary":"one or two sentences"}.',
      },
      {
        role: 'user',
        content: [title ? `Source: ${title}` : '', `Notes:\n${notes}`].filter(Boolean).join('\n\n'),
      },
    ],
  })

  const parsed = LlmExtractSchema.parse(JSON.parse(completion.choices[0]?.message?.content ?? '{}'))
  const createdAt = new Date().toISOString()

  const items: TaskItem[] = parsed.items.map((item) => {
    const text = scrubSecrets(item.text).text
    return {
      id: `ext-${shortHash(`${input.targetMode}:${text}`)}`,
      text,
      done: false,
      source: input.sourceMode,
      createdAt,
    }
  })

  return { items, summary: scrubSecrets(parsed.summary).text }
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (!guard(req, res)) return

  const body = ExtractRequestSchema.safeParse(req.body)
  if (!body.success) {
    return res.status(400).json({ error: 'invalid_request' })
  }

  if (!process.env.OPENAI_API_KEY) {
    return res.status(503).json({ error: 'cloud_ai_not_configured' })
  }

  try {
    return res.status(200).json(await llmExtract(body.data))
  } catch {
    return res.status(502).json({ error: 'upstream_failed' })
  }
}
