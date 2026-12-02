/**
 * cloudAgent.ts - OPTIONAL cloud AI client
 *
 * Never called unless the user switches "Cloud AI" on. The default path is
 * localAgent.ts. The server only answers when CLOUD_AI_ENABLED === 'true'; on a
 * default deployment it replies 403, and on `npm run dev` there is no /api at all (404).
 * Both come back as a typed failure so the caller can fall back to Local Smart Extract.
 *
 * Whatever is sent is scrubbed with scrubSecrets() first (the server scrubs again).
 */

import type { z } from 'zod'
import { sanitizeUrl, scrubSecrets } from '../engine/sanitizer'
import { BriefResponseSchema, ExtractResponseSchema } from '../types/bios'
import type { BriefResponse, ExtractResponse } from '../types/bios'
import type { LocalBriefInput, LocalExtractInput } from './localAgent'

export type CloudFailureReason =
  | 'disabled'      // server has CLOUD_AI_ENABLED off (403)
  | 'unavailable'   // no /api here (404) or the network is down
  | 'rate_limited'  // 429
  | 'too_large'     // 413
  | 'error'         // anything else

export interface CloudFailure {
  ok: false
  reason: CloudFailureReason
  message: string
}

export type CloudResult<T> = { ok: true; data: T } | CloudFailure

/** The server rejects bodies above 16 KB; stay well under it. */
const SAFE_BODY_CHARS = 12_000

const FAILURE_MESSAGES: Record<CloudFailureReason, string> = {
  disabled: 'Cloud AI is turned off on this deployment.',
  unavailable: 'Cloud AI endpoint is not reachable here.',
  rate_limited: 'Cloud AI rate limit reached. Try again in a minute.',
  too_large: 'Notes are too large to send to Cloud AI.',
  error: 'Cloud AI returned an error.',
}

function fail(reason: CloudFailureReason): CloudFailure {
  return { ok: false, reason, message: FAILURE_MESSAGES[reason] }
}

async function post<T>(path: string, body: unknown, schema: z.ZodType<T>): Promise<CloudResult<T>> {
  let res: Response
  try {
    res = await fetch(path, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    })
  } catch {
    return fail('unavailable')
  }

  if (res.status === 403) return fail('disabled')
  if (res.status === 404) return fail('unavailable')
  if (res.status === 429) return fail('rate_limited')
  if (res.status === 413) return fail('too_large')
  if (!res.ok) return fail('error')

  try {
    const parsed = schema.safeParse(await res.json())
    return parsed.success ? { ok: true, data: parsed.data } : fail('error')
  } catch {
    return fail('error')
  }
}

const scrub = (text: string, max: number) => scrubSecrets(text).text.slice(0, max)

export function cloudExtract(input: LocalExtractInput): Promise<CloudResult<ExtractResponse>> {
  let notes = scrub(input.rawNotes, 6000)
  const title = input.videoTitle
    ? scrub(sanitizeUrl(input.videoTitle).url ?? input.videoTitle, 200)
    : undefined

  const build = () => ({
    sourceMode: input.sourceMode,
    targetMode: input.targetMode,
    rawNotes: notes,
    ...(title ? { videoTitle: title } : {}),
  })
  if (JSON.stringify(build()).length > SAFE_BODY_CHARS) notes = notes.slice(0, 3000)

  return post('/api/agent/extract', build(), ExtractResponseSchema)
}

export function cloudBrief(input: LocalBriefInput): Promise<CloudResult<BriefResponse>> {
  let scratchpad = scrub(input.scratchpad, 3000)

  const tasks = input.tasks.slice(-25).map((t) => ({
    id: t.id,
    text: scrub(t.text, 160),
    done: t.done,
    ...(t.source ? { source: t.source } : {}),
    createdAt: t.createdAt,
  }))

  const build = () => ({ mode: input.mode, scratchpad, tasks })
  if (JSON.stringify(build()).length > SAFE_BODY_CHARS) scratchpad = scratchpad.slice(0, 1200)

  return post('/api/agent/brief', build(), BriefResponseSchema)
}
