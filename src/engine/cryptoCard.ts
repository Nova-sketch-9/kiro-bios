/**
 * cryptoCard.ts
 * Optional passphrase encryption for .kiromc memory cards, using only Web Crypto
 * (no dependencies). Works in browsers and in Node 18+ (Vitest).
 *
 *   Export:  exportSafeMemoryCard()      allowlist + sanitize + canonical hash   (FIRST)
 *            -> PBKDF2-SHA256 -> AES-256-GCM encrypt the sanitized card JSON
 *   Import:  inspectRawCardInput()       size cap -> JSON -> strict envelope check
 *            -> { ok: 'NEEDS_PASSPHRASE' } for locked cards, otherwise plain inspection
 *            decryptAndInspectImport()   decrypt, then the inner card STILL goes through
 *                                        inspectAndValidateImport() (strict schema, original
 *                                        SHA-256, sanitization, launch-command stripping)
 *
 * Properties:
 *   - Order: the card is sanitized and hashed BEFORE encryption, so a locked file never
 *     contains something an unlocked export would have removed.
 *   - Bounded work: the envelope is validated (iterations between MIN and MAX, exact salt
 *     and IV lengths, no unknown fields, <= 2 MB) BEFORE any key derivation, so an
 *     attacker-supplied file cannot make the browser burn CPU on an absurd iteration count,
 *     and cannot trick it into a weak one.
 *   - Authenticated: AES-GCM with a 128-bit tag. The header fields (kdf, cipher, iterations,
 *     slotName, exportedAt) are bound to the ciphertext as additional authenticated data,
 *     so editing any of them, or the salt, IV or ciphertext, fails decryption.
 *   - Fresh salt and IV on every export; the same card and passphrase never produce the
 *     same file twice.
 *
 * WHAT THIS DOES NOT DO: it protects the locked FILE at rest or in transit. It does not
 * protect the unlocked workspace in browser memory or storage, the passphrase while you
 * type it, or a compromised device. JavaScript strings cannot be reliably wiped, so the
 * UI drops its references to the passphrase as early as it can, but that is hygiene, not
 * a guarantee. A weak passphrase is still weak: PBKDF2 only makes guessing slower.
 */

import type { CartridgeId, CartridgeState, EncryptedMemoryCard, SanitizationReport } from '../types/bios'
import {
  EncryptedMemoryCardSchema,
  IV_BYTES,
  MAX_PBKDF2_ITERATIONS,
  MIN_PBKDF2_ITERATIONS,
  PROD_PBKDF2_ITERATIONS,
  SALT_BYTES,
  base64DecodedLength,
} from '../types/bios'
import {
  canonicalStringify,
  exceedsByteLimit,
  exportSafeMemoryCard,
  inspectAndValidateImport,
  summarizeIssues,
  MAX_MEMORY_CARD_BYTES,
} from './memoryCard'
import type { ExportOptions, ImportErrorCode, ImportInspection, ImportInspectionFailure } from './memoryCard'

// Cryptographic bounds (defined beside the schema, re-exported here)
export {
  MIN_PBKDF2_ITERATIONS,
  MAX_PBKDF2_ITERATIONS,
  PROD_PBKDF2_ITERATIONS,
  SALT_BYTES,
  IV_BYTES,
}

export const MIN_PASSPHRASE_LENGTH = 8
export const DECRYPTION_FAILED_MESSAGE = 'Decryption failed: wrong passphrase or modified payload.'

const KDF = 'PBKDF2-SHA256' as const
const CIPHER = 'AES-256-GCM' as const
const TAG_BITS = 128

// ---------------------------------------------------------------------------
// Small helpers
// ---------------------------------------------------------------------------

function failure(errorCode: ImportErrorCode, message: string): ImportInspectionFailure {
  return { ok: false, errorCode, message }
}

/** Standard padded base64 of arbitrary bytes. Chunked so large payloads do not blow the call stack. */
export function bytesToBase64(bytes: Uint8Array): string {
  let binary = ''
  for (let i = 0; i < bytes.length; i += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  }
  return btoa(binary)
}

/** Strict base64 decode. Returns null for anything that is not canonical padded base64. */
export function base64ToBytes(value: string): Uint8Array<ArrayBuffer> | null {
  if (base64DecodedLength(value) < 0) return null
  try {
    const binary = atob(value)
    const out = new Uint8Array(binary.length)
    for (let i = 0; i < binary.length; i++) out[i] = binary.charCodeAt(i)
    return out
  } catch {
    return null
  }
}

/** NFKC so the "same" passphrase typed on different devices derives the same key. */
function normalizePassphrase(passphrase: string): string {
  return passphrase.normalize('NFKC')
}

/** At least 8 characters after normalization, and not just whitespace. */
export function isAcceptablePassphrase(passphrase: string): boolean {
  if (typeof passphrase !== 'string') return false
  const normalized = normalizePassphrase(passphrase)
  return Array.from(normalized).length >= MIN_PASSPHRASE_LENGTH && normalized.trim().length > 0
}

async function deriveKey(
  passphrase: string,
  salt: Uint8Array<ArrayBuffer>,
  iterations: number,
): Promise<CryptoKey> {
  const subtle = globalThis.crypto.subtle
  const material = await subtle.importKey(
    'raw',
    new TextEncoder().encode(normalizePassphrase(passphrase)),
    'PBKDF2',
    false,
    ['deriveKey'],
  )
  return subtle.deriveKey(
    { name: 'PBKDF2', hash: 'SHA-256', salt, iterations },
    material,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  )
}

/** Header fields authenticated together with the ciphertext (AES-GCM additionalData). */
function headerAad(header: {
  iterations: number
  slotName: string
  exportedAt: string
}): Uint8Array<ArrayBuffer> {
  return new TextEncoder().encode(
    canonicalStringify({
      schemaVersion: 1,
      kdf: KDF,
      cipher: CIPHER,
      iterations: header.iterations,
      slotName: header.slotName,
      exportedAt: header.exportedAt,
    }),
  )
}

// ---------------------------------------------------------------------------
// Low-level seal (exported for tests and for callers that already hold the plaintext)
// ---------------------------------------------------------------------------

/**
 * Encrypt an arbitrary UTF-8 string into a validated envelope. Fresh random salt and IV.
 * Callers are responsible for passphrase policy and iteration bounds
 * (exportEncryptedMemoryCard enforces both).
 */
export async function encryptPayload(
  plaintext: string,
  passphrase: string,
  meta: { slotName: string; exportedAt: string },
  iterations: number,
): Promise<EncryptedMemoryCard> {
  const crypto = globalThis.crypto
  const salt = crypto.getRandomValues(new Uint8Array(SALT_BYTES))
  const iv = crypto.getRandomValues(new Uint8Array(IV_BYTES))

  const key = await deriveKey(passphrase, salt, iterations)
  const ciphertext = new Uint8Array(
    await crypto.subtle.encrypt(
      {
        name: 'AES-GCM',
        iv,
        additionalData: headerAad({ iterations, slotName: meta.slotName, exportedAt: meta.exportedAt }),
        tagLength: TAG_BITS,
      },
      key,
      new TextEncoder().encode(plaintext),
    ),
  )

  return EncryptedMemoryCardSchema.parse({
    schemaVersion: 1,
    encrypted: true,
    kdf: KDF,
    iterations,
    cipher: CIPHER,
    salt: bytesToBase64(salt),
    iv: bytesToBase64(iv),
    ciphertext: bytesToBase64(ciphertext),
    slotName: meta.slotName,
    exportedAt: meta.exportedAt,
  })
}

// ---------------------------------------------------------------------------
// Export
// ---------------------------------------------------------------------------

export interface EncryptedExportOptions extends ExportOptions {
  /** PBKDF2 iterations. Defaults to PROD_PBKDF2_ITERATIONS. Must be within [MIN, MAX]. */
  iterations?: number
}

export type CryptoExportErrorCode = 'PASSPHRASE_TOO_SHORT' | 'INVALID_ITERATIONS' | 'PAYLOAD_TOO_LARGE'

export type EncryptedExport =
  | { ok: true; envelope: EncryptedMemoryCard; json: string; report: SanitizationReport }
  | { ok: false; errorCode: CryptoExportErrorCode; message: string }

/**
 * Sanitize, hash, then encrypt. Rejects a short or blank passphrase (cleanly, without
 * deriving anything) and an out-of-range iteration count.
 */
export async function exportEncryptedMemoryCard(
  cartridges: Record<CartridgeId, CartridgeState>,
  slotName: string,
  passphrase: string,
  options: EncryptedExportOptions = {},
): Promise<EncryptedExport> {
  if (!isAcceptablePassphrase(passphrase)) {
    return {
      ok: false,
      errorCode: 'PASSPHRASE_TOO_SHORT',
      message: `Passphrase must be at least ${MIN_PASSPHRASE_LENGTH} characters.`,
    }
  }

  const iterations = options.iterations ?? PROD_PBKDF2_ITERATIONS
  if (!Number.isInteger(iterations) || iterations < MIN_PBKDF2_ITERATIONS || iterations > MAX_PBKDF2_ITERATIONS) {
    return {
      ok: false,
      errorCode: 'INVALID_ITERATIONS',
      message: `Iterations must be an integer between ${MIN_PBKDF2_ITERATIONS} and ${MAX_PBKDF2_ITERATIONS}.`,
    }
  }

  // 1. allowlist + sanitization + canonical SHA-256, all BEFORE encryption
  const { card, json: plaintext, report } = await exportSafeMemoryCard(cartridges, slotName, {
    parentHash: options.parentHash,
    exportedAt: options.exportedAt,
  })

  // 2. encrypt the sanitized card JSON
  const envelope = await encryptPayload(
    plaintext,
    passphrase,
    { slotName: card.slotName, exportedAt: card.exportedAt },
    iterations,
  )

  const json = JSON.stringify(envelope, null, 2)
  if (exceedsByteLimit(json)) {
    return {
      ok: false,
      errorCode: 'PAYLOAD_TOO_LARGE',
      message: `The encrypted card would exceed the ${MAX_MEMORY_CARD_BYTES / (1024 * 1024)} MB limit.`,
    }
  }

  return { ok: true, envelope, json, report }
}

// ---------------------------------------------------------------------------
// Import
// ---------------------------------------------------------------------------

export type RawInputInspection =
  | ImportInspection
  | { ok: 'NEEDS_PASSPHRASE'; envelope: EncryptedMemoryCard }

function looksEncrypted(value: unknown): boolean {
  return (
    typeof value === 'object' &&
    value !== null &&
    !Array.isArray(value) &&
    (value as { encrypted?: unknown }).encrypted === true
  )
}

/**
 * Entry point for ANY file the user hands us.
 *   1. size cap BEFORE JSON.parse
 *   2. encrypted === true  -> strict envelope validation (still no key derivation);
 *                             valid envelopes return { ok: 'NEEDS_PASSPHRASE', envelope }
 *   3. anything else       -> inspectAndValidateImport(raw), exactly as before
 * Never throws.
 */
export async function inspectRawCardInput(raw: string): Promise<RawInputInspection> {
  try {
    if (typeof raw !== 'string') return failure('MALFORMED_JSON', 'Import payload must be a string')
    if (exceedsByteLimit(raw)) {
      return failure(
        'PAYLOAD_TOO_LARGE',
        `Memory card is larger than the ${MAX_MEMORY_CARD_BYTES / (1024 * 1024)} MB limit`,
      )
    }

    let parsed: unknown
    try {
      parsed = JSON.parse(raw)
    } catch {
      return failure('MALFORMED_JSON', 'File is not valid JSON')
    }

    if (looksEncrypted(parsed)) {
      const envelope = EncryptedMemoryCardSchema.safeParse(parsed)
      if (!envelope.success) return failure('INVALID_SCHEMA', summarizeIssues(envelope.error))
      return { ok: 'NEEDS_PASSPHRASE', envelope: envelope.data }
    }

    return await inspectAndValidateImport(raw)
  } catch {
    return failure('INTERNAL_ERROR', 'Unexpected error while inspecting the import')
  }
}

/**
 * Unlock an envelope and run the decrypted card through the normal import inspection.
 * Wrong passphrase or ANY modification (ciphertext, IV, salt, iterations, slot name,
 * timestamp) returns DECRYPTION_FAILED. Never throws and never touches app state.
 */
export async function decryptAndInspectImport(
  envelope: unknown,
  passphrase: string,
): Promise<ImportInspection> {
  // Re-validate: the caller may have kept the object around or edited it.
  const parsed = EncryptedMemoryCardSchema.safeParse(envelope)
  if (!parsed.success) return failure('INVALID_SCHEMA', summarizeIssues(parsed.error))
  const env = parsed.data

  const decryptionFailed = () => failure('DECRYPTION_FAILED', DECRYPTION_FAILED_MESSAGE)

  // A passphrase our own export would have refused cannot be the right one: skip the KDF.
  if (!isAcceptablePassphrase(passphrase)) return decryptionFailed()

  const salt = base64ToBytes(env.salt)
  const iv = base64ToBytes(env.iv)
  const ciphertext = base64ToBytes(env.ciphertext)
  if (!salt || !iv || !ciphertext) return failure('INVALID_SCHEMA', 'Envelope fields are not valid base64')

  let plaintext: ArrayBuffer
  try {
    const key = await deriveKey(passphrase, salt, env.iterations)
    plaintext = await globalThis.crypto.subtle.decrypt(
      { name: 'AES-GCM', iv, additionalData: headerAad(env), tagLength: TAG_BITS },
      key,
      ciphertext,
    )
  } catch {
    return decryptionFailed()
  }

  let text: string
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(plaintext)
  } catch {
    return failure('MALFORMED_JSON', 'Decrypted data is not valid UTF-8 text')
  }

  // The inner card gets the full treatment: size, strict schema, original SHA-256,
  // sanitization (localLaunchCmd stripped), parentHash lineage.
  return inspectAndValidateImport(text)
}
