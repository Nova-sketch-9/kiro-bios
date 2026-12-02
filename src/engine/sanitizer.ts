/**
 * sanitizer.ts
 * Pure, side-effect-free credential hygiene for .kiromc memory cards.
 *
 * What this module does:
 *   - projectCartridge:   copies ONLY allowlisted fields (drops anything unknown).
 *   - sanitizeUrl:        http/https only; strips userinfo, query and fragment
 *                         (a safe YouTube video id is the single exception).
 *   - scrubSecrets:       replaces high-confidence credential patterns with [REDACTED].
 *   - sanitizeCartridges: applies all of the above and returns a SanitizationReport
 *                         so the UI can preview every change before applying it.
 *
 * Nothing here mutates its inputs, performs I/O, or reads the clock.
 *
 * IMPORTANT LIMITATION: heuristic secret filtering reduces accidental leakage but
 * CANNOT guarantee detection of every secret. It only recognises the well-known
 * token formats listed in SECRET_RULES and simple key=value pairs. Secrets in
 * unrecognised formats, secrets split across lines, and secrets embedded in URL
 * paths are NOT detected. Treat a .kiromc file as a document you still review
 * before sharing, not as a verified-clean artifact.
 */

import type {
  CartridgeId,
  CartridgeState,
  SanitizationKind,
  SanitizationModification,
  SanitizationReport,
  SavedLink,
  TaskItem,
} from '../types/bios.js'
import { CartridgeIdSchema } from '../types/bios.js'

export const REDACTED = '[REDACTED]'

export interface SanitizeOptions {
  /**
   * Remove localLaunchCmd. MUST be true for imported cards: an imported file may
   * never choose which local application KIRO-BIOS launches.
   */
  stripLaunchCmd: boolean
}

// ---------------------------------------------------------------------------
// Allowlist projection
// ---------------------------------------------------------------------------

function projectTask(t: TaskItem): TaskItem {
  const out: TaskItem = {
    id: t.id,
    text: t.text,
    done: t.done,
    createdAt: t.createdAt,
  }
  if (t.source !== undefined) out.source = t.source
  return out
}

/** Copy only the allowlisted fields of a cartridge. Unknown properties are dropped. */
export function projectCartridge(c: CartridgeState): CartridgeState {
  const out: CartridgeState = {
    id: c.id,
    title: c.title,
    loggedMinutes: c.loggedMinutes,
    scratchpad: c.scratchpad,
    resumeBrief: [...c.resumeBrief],
    savedLinks: c.savedLinks.map((l) => ({ label: l.label, url: l.url })),
    tasks: c.tasks.map(projectTask),
    lastUpdated: c.lastUpdated,
  }
  if (c.localLaunchCmd !== undefined) out.localLaunchCmd = c.localLaunchCmd
  return out
}

// ---------------------------------------------------------------------------
// URL sanitization
// ---------------------------------------------------------------------------

type UrlFindingKind = Extract<
  SanitizationKind,
  'url_userinfo' | 'url_query' | 'url_fragment' | 'unsafe_scheme'
>

export interface UrlFinding {
  kind: UrlFindingKind
  summary: string
}

export interface UrlSanitizeResult {
  /** Cleaned URL, or null when the link must be removed entirely. */
  url: string | null
  findings: UrlFinding[]
}

const YOUTUBE_VIDEO_ID = /^[A-Za-z0-9_-]{11}$/
const YOUTUBE_WATCH_HOSTS = new Set(['youtube.com', 'www.youtube.com', 'm.youtube.com'])

/**
 * Sanitize one saved-resource URL.
 *  - Only http: and https: survive. Everything else (javascript:, data:, file:,
 *    vbscript:, blob:, ftp:, ...) and anything unparsable removes the link.
 *  - user:pass@ is removed, the query string is removed, the fragment is removed.
 *  - Exception: on youtube.com/watch the single parameter v=<11-char id> is kept.
 *    youtu.be links carry the id in the path, so stripping their query keeps them valid.
 *
 * If nothing needs to change, the ORIGINAL string is returned byte for byte, so
 * clean links are never rewritten or "normalized" without a report entry.
 */
export function sanitizeUrl(raw: string): UrlSanitizeResult {
  let u: URL
  try {
    u = new URL(raw)
  } catch {
    return {
      url: null,
      findings: [{ kind: 'unsafe_scheme', summary: 'Removed link: not a parsable URL' }],
    }
  }

  if (u.protocol !== 'http:' && u.protocol !== 'https:') {
    return {
      url: null,
      findings: [
        {
          kind: 'unsafe_scheme',
          summary: `Removed link with unsafe scheme "${u.protocol.slice(0, 20)}"`,
        },
      ],
    }
  }

  const findings: UrlFinding[] = []

  if (u.username !== '' || u.password !== '') {
    findings.push({
      kind: 'url_userinfo',
      summary: `Removed embedded credentials (user:pass@) from ${u.hostname}`,
    })
    u.username = ''
    u.password = ''
  }

  let keptSearch = ''
  if (YOUTUBE_WATCH_HOSTS.has(u.hostname) && u.pathname === '/watch') {
    const v = u.searchParams.get('v')
    if (v !== null && YOUTUBE_VIDEO_ID.test(v)) keptSearch = `?v=${v}`
  }
  if (u.search !== keptSearch) {
    findings.push({
      kind: 'url_query',
      summary:
        keptSearch !== ''
          ? `Removed query parameters from ${u.hostname} (kept YouTube video id)`
          : `Removed query string from ${u.hostname}`,
    })
    u.search = keptSearch
  }

  if (u.hash !== '') {
    findings.push({
      kind: 'url_fragment',
      summary: `Removed fragment from ${u.hostname}`,
    })
    u.hash = ''
  }

  return { url: findings.length === 0 ? raw : u.href, findings }
}

// ---------------------------------------------------------------------------
// Secret pattern scrubbing
// ---------------------------------------------------------------------------

interface SecretRule {
  label: string
  pattern: RegExp
}

/** High-confidence token formats. Order matters only for readability of the report. */
const SECRET_RULES: readonly SecretRule[] = [
  { label: 'Bearer token', pattern: /\bBearer\s+[A-Za-z0-9\-._~+/]{16,}={0,2}/gi },
  {
    label: 'JWT',
    pattern: /\beyJ[A-Za-z0-9_-]{5,}\.[A-Za-z0-9_-]{5,}\.[A-Za-z0-9_-]{5,}/g,
  },
  { label: 'sk- API key', pattern: /\bsk-[A-Za-z0-9_-]{20,}/g },
  { label: 'GitHub token', pattern: /\bgh[pousr]_[A-Za-z0-9]{36,}/g },
  { label: 'GitHub fine-grained token', pattern: /\bgithub_pat_[A-Za-z0-9_]{22,}/g },
  { label: 'AWS access key id', pattern: /\b(?:AKIA|ASIA)[A-Z0-9]{16}\b/g },
  { label: 'Google API key', pattern: /\bAIza[A-Za-z0-9_-]{35}/g },
  { label: 'Slack token', pattern: /\bxox[baprs]-[A-Za-z0-9-]{10,}/g },
]

/**
 * key=value credentials such as password=hunter2, token=abc, api_key="xyz".
 * Group 1 = key and "=", group 2 = optional opening quote, group 3 = the value.
 * Only "=" is treated as a separator: "token: refresh the page" is ordinary prose.
 */
const KEY_VALUE_PATTERN =
  /(?<![A-Za-z0-9])((?:password|passwd|pwd|secret(?:[_-]?key)?|client[_-]?secret|private[_-]?key|api[_-]?key|(?:access[_-]?|auth[_-]?|refresh[_-]?|api[_-]?)?token)\s*=\s*)(["']?)([^\s"'&;,]+)/gi

export interface ScrubResult {
  text: string
  /** Number of redactions made. 0 means the text is returned unchanged. */
  count: number
  /** Distinct rule labels that fired (never contains secret values). */
  labels: string[]
}

/** Replace high-confidence credential patterns with [REDACTED]. Idempotent. */
export function scrubSecrets(input: string): ScrubResult {
  let text = input
  let count = 0
  const labels = new Set<string>()

  for (const rule of SECRET_RULES) {
    text = text.replace(rule.pattern, () => {
      count += 1
      labels.add(rule.label)
      return REDACTED
    })
  }

  text = text.replace(
    KEY_VALUE_PATTERN,
    (match: string, key: string, quote: string, value: string) => {
      if (value === REDACTED) return match // already scrubbed, keep idempotent
      count += 1
      labels.add('key=value credential')
      return `${key}${quote}${REDACTED}`
    },
  )

  return { text, count, labels: [...labels] }
}

// ---------------------------------------------------------------------------
// Cartridge / card level sanitization
// ---------------------------------------------------------------------------

export interface SanitizedCartridge {
  cartridge: CartridgeState
  modifications: SanitizationModification[]
}

/**
 * Sanitize one cartridge. Returns a new object; the input is never mutated.
 * Covers: scratchpad, resumeBrief, task text, link labels, link URLs, localLaunchCmd.
 */
export function sanitizeCartridge(
  cartridgeId: CartridgeId,
  input: CartridgeState,
  options: SanitizeOptions,
): SanitizedCartridge {
  const out = projectCartridge(input)
  const modifications: SanitizationModification[] = []

  const note = (field: string, kind: SanitizationKind, summary: string): void => {
    modifications.push({ cartridgeId, field, kind, summary })
  }

  const scrub = (field: string, text: string): string => {
    const result = scrubSecrets(text)
    if (result.count > 0) {
      note(
        field,
        'secret_pattern',
        `Redacted ${result.count} secret-like value(s): ${result.labels.join(', ')}`,
      )
    }
    return result.text
  }

  out.scratchpad = scrub('scratchpad', out.scratchpad)
  out.resumeBrief = out.resumeBrief.map((line, i) => scrub(`resumeBrief[${i}]`, line))
  out.tasks = out.tasks.map((task, i) => ({ ...task, text: scrub(`tasks[${i}].text`, task.text) }))

  const links: SavedLink[] = []
  out.savedLinks.forEach((link, i) => {
    const label = scrub(`savedLinks[${i}].label`, link.label)
    const result = sanitizeUrl(link.url)
    for (const finding of result.findings) {
      note(`savedLinks[${i}].url`, finding.kind, finding.summary)
    }
    if (result.url !== null) links.push({ label, url: result.url })
  })
  out.savedLinks = links

  if (options.stripLaunchCmd && out.localLaunchCmd !== undefined) {
    delete out.localLaunchCmd
    note(
      'localLaunchCmd',
      'launch_cmd_stripped',
      'Removed untrusted local launch command; reconfigure it manually after import',
    )
  }

  return { cartridge: out, modifications }
}

/** Sanitize all five cartridges and build the SanitizationReport. */
export function sanitizeCartridges(
  cartridges: Record<CartridgeId, CartridgeState>,
  options: SanitizeOptions,
): { cartridges: Record<CartridgeId, CartridgeState>; report: SanitizationReport } {
  const result: Partial<Record<CartridgeId, CartridgeState>> = {}
  const modifications: SanitizationModification[] = []

  for (const id of CartridgeIdSchema.options) {
    const source = cartridges[id]
    if (!source) continue
    const sanitized = sanitizeCartridge(id, source, options)
    result[id] = sanitized.cartridge
    modifications.push(...sanitized.modifications)
  }

  return {
    cartridges: result as Record<CartridgeId, CartridgeState>,
    report: { modified: modifications.length > 0, modifications },
  }
}