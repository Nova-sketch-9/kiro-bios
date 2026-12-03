/**
 * memoryCard.ts
 * Pure Memory Card serialization, hashing, safe export and import inspection.
 *
 * Everything here is free of UI and store dependencies. The only environment
 * requirement is Web Crypto (crypto.subtle), present in browsers and Node 18+.
 *
 * Two serialization paths exist on purpose:
 *   - serialize()              LOCAL snapshots (rollback history). Lossless, NOT sanitized.
 *   - exportSafeMemoryCard()   anything that leaves the app (file download, disk write).
 *                              Allowlist projection + sanitization BEFORE hashing.
 * Use inspectAndValidateImport() for every file that enters the app.
 */

import type { ZodError } from 'zod'
import type {
  CartridgeId,
  CartridgeState,
  MemoryCardFile,
  SanitizationReport,
} from '../types/bios'
import { CartridgeIdSchema, MemoryCardFileSchema } from '../types/bios'
import { projectCartridge, sanitizeCartridges } from './sanitizer'

/** Hard cap on a .kiromc payload: 2 MB of UTF-8. Checked BEFORE JSON.parse. */
export const MAX_MEMORY_CARD_BYTES = 2 * 1024 * 1024

// ---------------------------------------------------------------------------
// Canonical serialization + hashing
// ---------------------------------------------------------------------------

/**
 * Deterministic JSON: object keys sorted by UTF-16 code unit (locale independent),
 * undefined properties dropped, no whitespace. Same logical value => same bytes.
 */
export function canonicalStringify(value: unknown): string {
  if (value === null || typeof value !== 'object') {
    if (typeof value === 'number' && !Number.isFinite(value)) {
      throw new TypeError('Cannot canonicalize a non-finite number')
    }
    const text = JSON.stringify(value)
    if (text === undefined) throw new TypeError('Cannot canonicalize a non-JSON value')
    return text
  }
  if (Array.isArray(value)) {
    return `[${value.map((v) => (v === undefined ? 'null' : canonicalStringify(v))).join(',')}]`
  }
  const record = value as Record<string, unknown>
  const keys = Object.keys(record)
    .filter((k) => record[k] !== undefined)
    .sort()
  return `{${keys.map((k) => `${JSON.stringify(k)}:${canonicalStringify(record[k])}`).join(',')}}`
}

/** Tasks sorted by id (ties broken by canonical content) so task order never affects the hash. */
function sortTasksCanonically(tasks: CartridgeState['tasks']): CartridgeState['tasks'] {
  return tasks
    .map((task) => ({ task, key: canonicalStringify(task) }))
    .sort((a, b) => {
      if (a.task.id !== b.task.id) return a.task.id < b.task.id ? -1 : 1
      return a.key < b.key ? -1 : a.key > b.key ? 1 : 0
    })
    .map((entry) => entry.task)
}

function canonicalCartridgeJSON(cartridges: Record<CartridgeId, CartridgeState>): string {
  const ordered: Record<string, CartridgeState> = {}
  for (const id of CartridgeIdSchema.options) {
    const cartridge = cartridges[id]
    if (cartridge) ordered[id] = { ...cartridge, tasks: sortTasksCanonically(cartridge.tasks) }
  }
  return canonicalStringify(ordered)
}

/** SHA-256 over a UTF-8 string, lowercase hex. */
export async function sha256Hex(input: string): Promise<string> {
  const data = new TextEncoder().encode(input)
  const hashBuffer = await globalThis.crypto.subtle.digest('SHA-256', data)
  return Array.from(new Uint8Array(hashBuffer))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('')
}

/** The deterministic content hash stored in MemoryCardFile.contentHash. */
export async function hashCartridges(
  cartridges: Record<CartridgeId, CartridgeState>,
): Promise<string> {
  return sha256Hex(canonicalCartridgeJSON(cartridges))
}

/** True when the card's stored contentHash matches a fresh hash of its cartridges. */
export async function verifyIntegrity(file: MemoryCardFile): Promise<boolean> {
  return (await hashCartridges(file.cartridges)) === file.contentHash
}

// ---------------------------------------------------------------------------
// Size guard
// ---------------------------------------------------------------------------

/** True when raw would exceed MAX_MEMORY_CARD_BYTES as UTF-8. Cheap for the common cases. */
export function exceedsByteLimit(raw: string): boolean {
  // UTF-8 bytes >= UTF-16 code units, so a longer string is certainly too big.
  if (raw.length > MAX_MEMORY_CARD_BYTES) return true
  // A UTF-16 code unit encodes to at most 3 UTF-8 bytes, so this is certainly fine.
  if (raw.length * 3 <= MAX_MEMORY_CARD_BYTES) return false
  return new TextEncoder().encode(raw).length > MAX_MEMORY_CARD_BYTES
}

// ---------------------------------------------------------------------------
// Local (lossless) serialization
// ---------------------------------------------------------------------------

/**
 * Serialize cartridges for LOCAL use (rollback snapshots). Lossless: it does NOT
 * sanitize. Never write its output to a file the user will share; use
 * exportSafeMemoryCard() for that.
 */
export async function serialize(
  cartridges: Record<CartridgeId, CartridgeState>,
  slotName: string,
  parentHash: string | null = null,
): Promise<string> {
  const file: MemoryCardFile = {
    schemaVersion: 1,
    slotName,
    exportedAt: new Date().toISOString(),
    contentHash: await hashCartridges(cartridges),
    parentHash,
    cartridges,
  }
  return JSON.stringify(file, null, 2)
}

/**
 * Parse + strictly validate a .kiromc string. Throws on oversize, bad JSON or
 * schema violations. Does NOT check the hash and does NOT sanitize; callers that
 * handle untrusted files should use inspectAndValidateImport() instead.
 */
export function deserialize(raw: string): MemoryCardFile {
  if (exceedsByteLimit(raw)) {
    throw new RangeError(`Memory card exceeds ${MAX_MEMORY_CARD_BYTES} bytes`)
  }
  return MemoryCardFileSchema.parse(JSON.parse(raw))
}

// ---------------------------------------------------------------------------
// Safe export
// ---------------------------------------------------------------------------

export interface ExportOptions {
  parentHash?: string | null
  /** ISO timestamp; defaults to now. Pass it to make the export fully deterministic. */
  exportedAt?: string
}

export interface SafeExport {
  card: MemoryCardFile
  json: string
  /** Everything that was removed or redacted, for a pre-export preview. */
  report: SanitizationReport
}

/**
 * Build a shareable .kiromc card.
 *   1. Project allowlisted fields only (unknown properties are dropped).
 *   2. Sanitize (URLs, secret patterns) BEFORE canonical serialization.
 *   3. Hash the SANITIZED canonical payload, so the card verifies as exported.
 * The local launch command is allowlisted data, not a secret, so it is kept on
 * export and stripped again when the card is imported.
 * Throws if the resulting card violates the strict schema (programmer error).
 */
export async function exportSafeMemoryCard(
  cartridges: Record<CartridgeId, CartridgeState>,
  slotName: string,
  options: ExportOptions = {},
): Promise<SafeExport> {
  const projected = {} as Record<CartridgeId, CartridgeState>
  for (const id of CartridgeIdSchema.options) {
    const source = cartridges[id]
    if (source) projected[id] = projectCartridge(source)
  }

  const { cartridges: clean, report } = sanitizeCartridges(projected, { stripLaunchCmd: false })

  const card = MemoryCardFileSchema.parse({
    schemaVersion: 1,
    slotName,
    exportedAt: options.exportedAt ?? new Date().toISOString(),
    contentHash: await hashCartridges(clean),
    parentHash: options.parentHash ?? null,
    cartridges: clean,
  })

  return { card, json: JSON.stringify(card, null, 2), report }
}

// ---------------------------------------------------------------------------
// Import inspection
// ---------------------------------------------------------------------------

export type ImportErrorCode =
  | 'PAYLOAD_TOO_LARGE'
  | 'MALFORMED_JSON'
  | 'INVALID_SCHEMA'
  | 'INTEGRITY_FAILED'
  | 'DECRYPTION_FAILED'
  | 'INTERNAL_ERROR'

export interface ImportInspectionOk {
  ok: true
  /** The card exactly as validated from the file. */
  originalCard: MemoryCardFile
  /** Clean preview candidate. Equal to originalCard when nothing needed sanitizing. */
  sanitizedCard: MemoryCardFile
  report: SanitizationReport
  /** Always true here: a card that fails the hash check is returned as ok:false. */
  integrityValid: true
  /** True when sanitization changed the card and a new contentHash was issued. */
  hashChangedBySanitization: boolean
}

export interface ImportInspectionFailure {
  ok: false
  errorCode: ImportErrorCode
  message: string
}

export type ImportInspection = ImportInspectionOk | ImportInspectionFailure

function failure(errorCode: ImportErrorCode, message: string): ImportInspectionFailure {
  return { ok: false, errorCode, message }
}

export function summarizeIssues(error: ZodError): string {
  const text = error.issues
    .slice(0, 3)
    .map((issue) => `${issue.path.map(String).join('.') || '(root)'}: ${issue.message}`)
    .join('; ')
  return text.slice(0, 300)
}

/**
 * Inspect an untrusted .kiromc string and produce a preview. Pure: it never
 * touches the store, the disk or its argument, so a failure leaves the app exactly
 * as it was (failure atomicity). Never throws.
 *
 * Order matters:
 *   1. size check (before JSON.parse)
 *   2. JSON.parse + strict schema validation
 *   3. integrity of the ORIGINAL card (before any sanitization)
 *   4. sanitization (strips launch commands, scrubs secrets, cleans URLs)
 *   5. if sanitization changed anything: new contentHash, parentHash = original hash
 */
export async function inspectAndValidateImport(raw: string): Promise<ImportInspection> {
  try {
    if (typeof raw !== 'string') {
      return failure('MALFORMED_JSON', 'Import payload must be a string')
    }
    if (exceedsByteLimit(raw)) {
      return failure(
        'PAYLOAD_TOO_LARGE',
        `Memory card is larger than the ${MAX_MEMORY_CARD_BYTES / (1024 * 1024)} MB limit`,
      )
    }

    let json: unknown
    try {
      json = JSON.parse(raw)
    } catch {
      return failure('MALFORMED_JSON', 'File is not valid JSON')
    }

    const parsed = MemoryCardFileSchema.safeParse(json)
    if (!parsed.success) {
      return failure('INVALID_SCHEMA', summarizeIssues(parsed.error))
    }
    const originalCard = parsed.data

    const computed = await hashCartridges(originalCard.cartridges)
    if (computed !== originalCard.contentHash) {
      return failure('INTEGRITY_FAILED', 'contentHash does not match the card contents')
    }

    const { cartridges, report } = sanitizeCartridges(originalCard.cartridges, {
      stripLaunchCmd: true,
    })

    let sanitizedCard: MemoryCardFile = originalCard
    if (report.modified) {
      const rebuilt = MemoryCardFileSchema.safeParse({
        ...originalCard,
        cartridges,
        contentHash: await hashCartridges(cartridges),
        parentHash: originalCard.contentHash,
      })
      if (!rebuilt.success) {
        return failure('INTERNAL_ERROR', 'Sanitized card failed validation')
      }
      sanitizedCard = rebuilt.data
    }

    return {
      ok: true,
      originalCard,
      sanitizedCard,
      report,
      integrityValid: true,
      hashChangedBySanitization: sanitizedCard.contentHash !== originalCard.contentHash,
    }
  } catch {
    return failure('INTERNAL_ERROR', 'Unexpected error while inspecting the import')
  }
}