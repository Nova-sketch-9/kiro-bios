/**
 * localAgent.ts - "Local Smart Extract"
 *
 * Deterministic, rule-based note processing that runs entirely in the browser.
 * It is NOT a language model: it splits notes into lines, filters out headings and
 * metadata, and phrases what is left as tasks. Same input gives the same output,
 * there is no network call, and it cannot fail with a 404 on `npm run dev` or Vercel.
 *
 *   localExtract  notes  -> proposed tasks for a target cartridge (preview, then confirm)
 *   localBrief    notes + tasks -> 3 "Previously On..." resume bullets
 *
 * Everything that leaves this module is passed through scrubSecrets() first, so a
 * pasted API key in the notes never becomes a task or a resume bullet.
 */

import { sanitizeUrl, scrubSecrets } from '../engine/sanitizer'
import type { CartridgeId, TaskItem } from '../types/bios'

/** Name shown in the UI. Keep it honest: this is heuristics, not a model. */
export const LOCAL_AGENT_LABEL = 'Local Smart Extract'

const MAX_TASKS = 8
const MAX_LINE = 180

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/** Stable 32-bit FNV-1a hash as 8 hex chars. Used to make extracted task ids deterministic. */
function shortHash(text: string): string {
  let h = 0x811c9dc5
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i)
    h = Math.imul(h, 0x01000193) >>> 0
  }
  return h.toString(16).padStart(8, '0')
}

const METADATA_LINE = /^(video|source|timestamp|key notes?|notes?|todo|tasks?)\s*:/i
const BRIEF_MARKER = /^-+\s*previously on/i

/** Clean, de-duplicated, meaningful lines from free-form notes. */
function candidateLines(raw: string, minLength: number): string[] {
  const seen = new Set<string>()
  const lines: string[] = []

  for (const line of raw.split(/\r?\n/)) {
    const cleaned = line.replace(/^\s*(?:[-*\u2022>]|\d+[.)])\s*/, '').trim()
    if (cleaned.length < minLength) continue
    if (cleaned.endsWith(':')) continue // section heading
    if (METADATA_LINE.test(cleaned)) continue
    if (BRIEF_MARKER.test(cleaned)) continue

    const text = scrubSecrets(cleaned).text.slice(0, MAX_LINE)
    const key = text.toLowerCase()
    if (seen.has(key)) continue
    seen.add(key)
    lines.push(text)
  }
  return lines
}

function taskPrefix(target: CartridgeId): string {
  switch (target) {
    case 'studying': return 'Review:'
    case 'coding':   return 'Implement:'
    case 'work':     return 'Follow up:'
    case 'gaming':   return 'Note:'
    case 'youtube':  return 'Watch:'
  }
}

function clip(text: string, max = 110): string {
  return text.length <= max ? text : `${text.slice(0, max - 3).trimEnd()}...`
}

function titleCase(id: string): string {
  return id.charAt(0).toUpperCase() + id.slice(1)
}

// ---------------------------------------------------------------------------
// Extract
// ---------------------------------------------------------------------------

export interface LocalExtractInput {
  sourceMode: CartridgeId
  targetMode: CartridgeId
  rawNotes: string
  videoTitle?: string
}

export interface ExtractProposal {
  items: TaskItem[]
  summary: string
}

/**
 * Propose tasks for `targetMode` from free-form notes.
 * Pure and deterministic. Ids are derived from the task text, so extracting the same
 * notes twice yields the same ids and a union-by-id write never creates duplicates.
 */
export function localExtract(
  input: LocalExtractInput,
  options: { now?: Date } = {},
): ExtractProposal {
  const createdAt = (options.now ?? new Date()).toISOString()
  const prefix = taskPrefix(input.targetMode)

  const lines = candidateLines(input.rawNotes, 12).slice(0, MAX_TASKS)

  const texts =
    lines.length > 0
      ? lines.map((line) => `${prefix} ${line}`)
      : [`Review notes from: ${describeSource(input.videoTitle)}`]

  const items: TaskItem[] = texts.map((text) => ({
    id: `ext-${shortHash(`${input.targetMode}:${text}`)}`,
    text,
    done: false,
    source: input.sourceMode,
    createdAt,
  }))

  const topics = lines.slice(0, 2).map((l) => clip(l, 48)).join('; ')
  const summary =
    `${items.length} task(s) proposed for ${input.targetMode} from ${input.sourceMode} notes` +
    (topics ? `. Topics: ${topics}` : '')

  return { items, summary }
}

/** A video title may be a URL; never put its query string into a task. */
function describeSource(videoTitle: string | undefined): string {
  if (!videoTitle) return 'this session'
  const scrubbed = scrubSecrets(videoTitle.trim()).text
  const cleaned = sanitizeUrl(scrubbed)
  return cleaned.url ?? scrubbed.slice(0, 80)
}

// ---------------------------------------------------------------------------
// Brief
// ---------------------------------------------------------------------------

export interface LocalBriefInput {
  mode: CartridgeId
  scratchpad: string
  tasks: TaskItem[]
}

/**
 * Three "Previously On..." bullets:
 *   1. what was just done, 2. useful context, 3. the clearest next step.
 */
export function localBrief(input: LocalBriefInput): [string, string, string] {
  const lines = candidateLines(input.scratchpad, 6)
  const done = input.tasks.filter((t) => t.done)
  const pending = input.tasks.filter((t) => !t.done)
  const mode = titleCase(input.mode)

  const lastDone = done.length > 0 ? done[done.length - 1] : undefined
  const prevDone = done.length > 1 ? done[done.length - 2] : undefined
  const nextTask = pending.length > 0 ? pending[0] : undefined

  const first =
    lastDone ? `Completed: ${lastDone.text}` : (lines[0] ?? `${mode} session in progress.`)

  const second =
    lines[1] ??
    (prevDone ? `Also completed: ${prevDone.text}` : `${pending.length} task(s) remaining in ${mode}.`)

  const third =
    nextTask ? `Next: ${nextTask.text}` : (lines[2] ?? `Continue the ${mode} session from this save-state.`)

  return [first, second, third].map((b) => clip(scrubSecrets(b).text)) as [string, string, string]
}
