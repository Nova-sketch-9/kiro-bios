/**
 * cryptoCard.pbt.test.ts
 * Cryptographic unit + property-based tests for optional AES-256-GCM memory cards.
 *
 * Speed note: most tests use MIN_PBKDF2_ITERATIONS (100k) so the property tests stay fast.
 * One required test runs the real production parameters (PROD_PBKDF2_ITERATIONS = 600k).
 */

import { afterEach, describe, expect, it, vi } from 'vitest'
import * as fc from 'fast-check'

import { EncryptedMemoryCardSchema } from '../../types/bios'
import type { CartridgeId, CartridgeState, EncryptedMemoryCard } from '../../types/bios'
import {
  DECRYPTION_FAILED_MESSAGE,
  IV_BYTES,
  MAX_PBKDF2_ITERATIONS,
  MIN_PBKDF2_ITERATIONS,
  PROD_PBKDF2_ITERATIONS,
  SALT_BYTES,
  base64ToBytes,
  bytesToBase64,
  decryptAndInspectImport,
  encryptPayload,
  exportEncryptedMemoryCard,
  inspectRawCardInput,
} from '../cryptoCard'
import type { RawInputInspection } from '../cryptoCard'
import {
  MAX_MEMORY_CARD_BYTES,
  exportSafeMemoryCard,
  inspectAndValidateImport,
  serialize,
  verifyIntegrity,
} from '../memoryCard'
import type { ImportInspection, ImportInspectionOk } from '../memoryCard'

// ---------------------------------------------------------------------------
// Fixtures
// ---------------------------------------------------------------------------

const NOW = '2026-01-15T10:00:00.000Z'
const IDS: CartridgeId[] = ['coding', 'studying', 'youtube', 'gaming', 'work']
const PASS = 'correct horse battery'
const FAST = MIN_PBKDF2_ITERATIONS

function cartridge(id: CartridgeId, patch: Partial<CartridgeState> = {}): CartridgeState {
  return {
    id,
    title: id,
    loggedMinutes: 10,
    scratchpad: 'private scratch notes',
    resumeBrief: ['all good'],
    savedLinks: [{ label: 'Docs', url: 'https://example.com/docs' }],
    tasks: [{ id: `${id}-1`, text: 'confidential task text', done: false, createdAt: NOW }],
    lastUpdated: NOW,
    ...patch,
  }
}

function cartridges(
  patch: Partial<Record<CartridgeId, Partial<CartridgeState>>> = {},
): Record<CartridgeId, CartridgeState> {
  const out = {} as Record<CartridgeId, CartridgeState>
  for (const id of IDS) out[id] = cartridge(id, patch[id])
  return out
}

async function lock(
  cs: Record<CartridgeId, CartridgeState> = cartridges(),
  passphrase = PASS,
  iterations = FAST,
) {
  const result = await exportEncryptedMemoryCard(cs, 'SLOT_T', passphrase, { iterations, exportedAt: NOW })
  if (!result.ok) throw new Error(`export failed: ${result.errorCode}`)
  return result
}

function expectOk(result: ImportInspection): ImportInspectionOk {
  if (!result.ok) throw new Error(`expected ok, got ${result.errorCode}: ${result.message}`)
  return result
}

function envelopeOf(result: RawInputInspection): EncryptedMemoryCard {
  if (result.ok !== 'NEEDS_PASSPHRASE') throw new Error('expected NEEDS_PASSPHRASE')
  return result.envelope
}

/** Flip bits in one byte of a base64 field. */
function corruptBase64(value: string, index: number, mask: number): string {
  const bytes = base64ToBytes(value)
  if (!bytes) throw new Error('bad base64 in test')
  bytes[index % bytes.length] ^= mask
  return bytesToBase64(bytes)
}

/** A structurally valid envelope that never went through real encryption (for schema tests). */
function fakeEnvelope(over: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    schemaVersion: 1,
    encrypted: true,
    kdf: 'PBKDF2-SHA256',
    iterations: FAST,
    cipher: 'AES-256-GCM',
    salt: bytesToBase64(new Uint8Array(SALT_BYTES).fill(1)),
    iv: bytesToBase64(new Uint8Array(IV_BYTES).fill(2)),
    ciphertext: bytesToBase64(new Uint8Array(32).fill(3)),
    slotName: 'S',
    exportedAt: NOW,
    ...over,
  }
}

/** Spy on every Web Crypto entry point that starts a key derivation. */
function spyOnKeyDerivation() {
  const subtle = Object.getPrototypeOf(globalThis.crypto.subtle) as SubtleCrypto
  return [vi.spyOn(subtle, 'importKey'), vi.spyOn(subtle, 'deriveKey'), vi.spyOn(subtle, 'deriveBits')]
}

afterEach(() => {
  vi.restoreAllMocks()
})

// ---------------------------------------------------------------------------
// Bounds
// ---------------------------------------------------------------------------

describe('cryptographic bounds', () => {
  it('exports the documented constants', () => {
    expect(MIN_PBKDF2_ITERATIONS).toBe(100_000)
    expect(MAX_PBKDF2_ITERATIONS).toBe(1_000_000)
    expect(PROD_PBKDF2_ITERATIONS).toBe(600_000)
    expect(SALT_BYTES).toBe(16)
    expect(IV_BYTES).toBe(12)
  })
})

// ---------------------------------------------------------------------------
// Round trip
// ---------------------------------------------------------------------------

describe('round trip', () => {
  it('encrypt -> NEEDS_PASSPHRASE -> decrypt -> inspect preserves the sanitized card', async () => {
    const cs = cartridges({ coding: { localLaunchCmd: 'vscode' } })
    const locked = await lock(cs)

    // the file is an envelope, and the content is not readable in it
    expect(locked.json).not.toContain('private scratch notes')
    expect(locked.json).not.toContain('confidential task text')
    expect(locked.json).not.toContain('scratchpad')

    const detected = await inspectRawCardInput(locked.json)
    const envelope = envelopeOf(detected)
    expect(envelope).toEqual(locked.envelope)
    expect(envelope.kdf).toBe('PBKDF2-SHA256')
    expect(envelope.cipher).toBe('AES-256-GCM')
    expect(envelope.slotName).toBe('SLOT_T')

    const opened = expectOk(await decryptAndInspectImport(envelope, PASS))

    // what was encrypted is exactly the safe (sanitized + hashed) export
    const { card: safeCard } = await exportSafeMemoryCard(cs, 'SLOT_T', { exportedAt: NOW })
    expect(opened.originalCard).toEqual(safeCard)
    expect(opened.integrityValid).toBe(true)
    expect(await verifyIntegrity(opened.originalCard)).toBe(true)
  })

  it('PRODUCTION parameters (600,000 iterations) round-trip end to end', async () => {
    const result = await exportEncryptedMemoryCard(cartridges(), 'SLOT_PROD', PASS, { exportedAt: NOW })
    if (!result.ok) throw new Error('export failed')
    expect(result.envelope.iterations).toBe(PROD_PBKDF2_ITERATIONS)
    expect(result.envelope.iterations).toBe(600_000)

    const envelope = envelopeOf(await inspectRawCardInput(result.json))
    const opened = expectOk(await decryptAndInspectImport(envelope, PASS))
    expect(opened.originalCard.slotName).toBe('SLOT_PROD')

    // and a wrong passphrase still fails at production cost
    const wrong = await decryptAndInspectImport(envelope, 'not the passphrase')
    expect(wrong.ok).toBe(false)
    if (!wrong.ok) expect(wrong.errorCode).toBe('DECRYPTION_FAILED')
  }, 60_000)

  it('sanitizes BEFORE encrypting: secrets never reach the plaintext', async () => {
    const key = 'sk-' + 'DEMO-NOT-A-REAL-KEY-0000000000'
    const locked = await lock(
      cartridges({
        coding: {
          scratchpad: `deploy with ${key}`,
          savedLinks: [{ label: 'dash', url: 'https://example.com/a?token=abc#frag' }],
        },
      }),
    )
    expect(locked.report.modified).toBe(true)

    const opened = expectOk(await decryptAndInspectImport(locked.envelope, PASS))
    const plaintext = JSON.stringify(opened.originalCard)
    expect(plaintext).not.toContain(key)
    expect(plaintext).not.toContain('token=abc')
    expect(plaintext).toContain('[REDACTED]')
  })

  it('treats passphrases as NFKC-normalized (the same text on another device still unlocks)', async () => {
    const locked = await lock(cartridges(), 'cafe\u0301 au lait') // e + combining accent
    const opened = await decryptAndInspectImport(locked.envelope, 'caf\u00e9 au lait') // precomposed e-acute
    expect(opened.ok).toBe(true)
  })

  it('plain cards are untouched: inspectRawCardInput delegates to inspectAndValidateImport', async () => {
    const plain = await serialize(cartridges(), 'SLOT_T', null)
    const viaRaw = await inspectRawCardInput(plain)
    const direct = await inspectAndValidateImport(plain)
    expect(viaRaw.ok).toBe(true)
    expect(viaRaw).toEqual(direct)
  })
})

// ---------------------------------------------------------------------------
// Wrong passphrase / tampering
// ---------------------------------------------------------------------------

describe('authentication failures', () => {
  it('wrong passphrase fails cleanly with DECRYPTION_FAILED and the exact message', async () => {
    const { envelope } = await lock()
    for (const wrong of ['', 'short', 'wrong passphrase!', PASS + 'x', PASS.toUpperCase()]) {
      const result = await decryptAndInspectImport(envelope, wrong)
      expect(result).toEqual({
        ok: false,
        errorCode: 'DECRYPTION_FAILED',
        message: 'Decryption failed: wrong passphrase or modified payload.',
      })
    }
    expect(DECRYPTION_FAILED_MESSAGE).toBe('Decryption failed: wrong passphrase or modified payload.')
  })

  it('PBT: any other passphrase fails', async () => {
    const { envelope } = await lock()
    await fc.assert(
      fc.asyncProperty(
        fc.string({ minLength: 8, maxLength: 24 }).filter((s) => s.normalize('NFKC') !== PASS),
        async (wrong) => {
          const result = await decryptAndInspectImport(envelope, wrong)
          expect(result.ok).toBe(false)
          if (!result.ok) expect(result.errorCode).toBe('DECRYPTION_FAILED')
        },
      ),
      { numRuns: 10 },
    )
  })

  const flip = fc.tuple(fc.nat({ max: 10_000 }), fc.integer({ min: 1, max: 255 }))

  for (const field of ['ciphertext', 'iv', 'salt'] as const) {
    it(`PBT: changing one byte of the ${field} fails with DECRYPTION_FAILED`, async () => {
      const { envelope } = await lock()
      await fc.assert(
        fc.asyncProperty(flip, async ([index, mask]) => {
          const tampered = { ...envelope, [field]: corruptBase64(envelope[field], index, mask) }
          // still structurally valid, so it reaches the cipher and must be rejected there
          expect(EncryptedMemoryCardSchema.safeParse(tampered).success).toBe(true)
          const result = await decryptAndInspectImport(tampered, PASS)
          expect(result).toMatchObject({ ok: false, errorCode: 'DECRYPTION_FAILED' })
        }),
        { numRuns: 12 },
      )
    })
  }

  it('changing iterations (still in bounds), slotName or exportedAt fails (header is authenticated)', async () => {
    const { envelope } = await lock()
    const variants = [
      { iterations: envelope.iterations + 1 },
      { slotName: 'SLOT_EVIL' },
      { exportedAt: '2030-01-01T00:00:00.000Z' },
    ]
    for (const change of variants) {
      const result = await decryptAndInspectImport({ ...envelope, ...change }, PASS)
      expect(result, JSON.stringify(change)).toMatchObject({ ok: false, errorCode: 'DECRYPTION_FAILED' })
    }
  })

  it('truncated or extended ciphertext fails', async () => {
    const { envelope } = await lock()
    const bytes = base64ToBytes(envelope.ciphertext)!
    for (const ciphertext of [
      bytesToBase64(bytes.slice(0, bytes.length - 1)),
      bytesToBase64(bytes.slice(0, 8)),
      bytesToBase64(new Uint8Array([...bytes, 0])),
    ]) {
      const result = await decryptAndInspectImport({ ...envelope, ciphertext }, PASS)
      expect(result).toMatchObject({ ok: false, errorCode: 'DECRYPTION_FAILED' })
    }
  })
})

// ---------------------------------------------------------------------------
// Rejection BEFORE key derivation
// ---------------------------------------------------------------------------

describe('envelope validation happens before any key derivation', () => {
  const badEnvelopes: Array<[string, Record<string, unknown>]> = [
    ['iterations 0', fakeEnvelope({ iterations: 0 })],
    ['iterations 50,000 (too weak)', fakeEnvelope({ iterations: 50_000 })],
    ['iterations 99,999', fakeEnvelope({ iterations: 99_999 })],
    ['iterations 1,000,001 (CPU DoS)', fakeEnvelope({ iterations: 1_000_001 })],
    ['iterations 2^31', fakeEnvelope({ iterations: 2 ** 31 })],
    ['iterations float', fakeEnvelope({ iterations: 100_000.5 })],
    ['iterations string', fakeEnvelope({ iterations: '600000' })],
    ['iterations negative', fakeEnvelope({ iterations: -1 })],
    ['salt 15 bytes', fakeEnvelope({ salt: bytesToBase64(new Uint8Array(15)) })],
    ['salt 17 bytes', fakeEnvelope({ salt: bytesToBase64(new Uint8Array(17)) })],
    ['salt not base64', fakeEnvelope({ salt: 'not base64!!' })],
    ['salt empty', fakeEnvelope({ salt: '' })],
    ['iv 11 bytes', fakeEnvelope({ iv: bytesToBase64(new Uint8Array(11)) })],
    ['iv 13 bytes', fakeEnvelope({ iv: bytesToBase64(new Uint8Array(13)) })],
    ['iv 16 bytes', fakeEnvelope({ iv: bytesToBase64(new Uint8Array(16)) })],
    ['ciphertext empty', fakeEnvelope({ ciphertext: '' })],
    ['ciphertext not base64', fakeEnvelope({ ciphertext: '***' })],
    ['unknown field', fakeEnvelope({ extra: 1 })],
    ['passphrase smuggled in', fakeEnvelope({ passphrase: 'hunter2hunter2' })],
    ['__proto__ key', JSON.parse(JSON.stringify(fakeEnvelope()).replace('{', '{"__proto__":{"x":1},')) as Record<string, unknown>],
    ['wrong kdf', fakeEnvelope({ kdf: 'PBKDF2-SHA1' })],
    ['wrong cipher', fakeEnvelope({ cipher: 'AES-128-GCM' })],
    ['schemaVersion 2', fakeEnvelope({ schemaVersion: 2 })],
    ['missing slotName', (() => { const e = fakeEnvelope(); delete e.slotName; return e })()],
    ['empty slotName', fakeEnvelope({ slotName: '' })],
    ['bad exportedAt', fakeEnvelope({ exportedAt: 'yesterday' })],
  ]

  it('the baseline fake envelope really is valid (so the rejections below are meaningful)', () => {
    expect(EncryptedMemoryCardSchema.safeParse(fakeEnvelope()).success).toBe(true)
  })

  for (const [name, bad] of badEnvelopes) {
    it(`rejects ${name} without touching Web Crypto key derivation`, async () => {
      const spies = spyOnKeyDerivation()

      const viaRaw = await inspectRawCardInput(JSON.stringify(bad))
      expect(viaRaw.ok, 'raw input').toBe(false)
      if (viaRaw.ok === false) expect(viaRaw.errorCode).toBe('INVALID_SCHEMA')

      const viaDecrypt = await decryptAndInspectImport(bad, PASS)
      expect(viaDecrypt).toMatchObject({ ok: false, errorCode: 'INVALID_SCHEMA' })

      for (const spy of spies) expect(spy).not.toHaveBeenCalled()
    })
  }

  it('rejects an oversized file BEFORE JSON.parse and before key derivation', async () => {
    const spies = spyOnKeyDerivation()
    const parse = vi.spyOn(JSON, 'parse')

    const huge = JSON.stringify(fakeEnvelope({ ciphertext: 'A'.repeat(MAX_MEMORY_CARD_BYTES + 4) }))
    for (const raw of [huge, 'x'.repeat(MAX_MEMORY_CARD_BYTES + 1)]) {
      const result = await inspectRawCardInput(raw)
      expect(result).toMatchObject({ ok: false, errorCode: 'PAYLOAD_TOO_LARGE' })
    }

    expect(parse).not.toHaveBeenCalled()
    for (const spy of spies) expect(spy).not.toHaveBeenCalled()
  })

  it('a plain-looking card that merely claims encrypted:true is rejected as INVALID_SCHEMA', async () => {
    const plain = JSON.parse(await serialize(cartridges(), 'SLOT_T', null)) as Record<string, unknown>
    const result = await inspectRawCardInput(JSON.stringify({ ...plain, encrypted: true }))
    expect(result).toMatchObject({ ok: false, errorCode: 'INVALID_SCHEMA' })
  })

  it('malformed JSON and non-envelope input never throw', async () => {
    for (const raw of ['', '{', 'null', '[]', '42', '{"encrypted":true}', '{"encrypted":"true"}']) {
      const result = await inspectRawCardInput(raw)
      expect(result.ok, raw).toBe(false)
    }
  })

  it('PBT: iterations are accepted exactly inside [MIN, MAX] and only as integers', () => {
    fc.assert(
      fc.property(fc.integer({ min: MIN_PBKDF2_ITERATIONS, max: MAX_PBKDF2_ITERATIONS }), (iterations) => {
        expect(EncryptedMemoryCardSchema.safeParse(fakeEnvelope({ iterations })).success).toBe(true)
      }),
      { numRuns: 200 },
    )
    fc.assert(
      fc.property(
        fc.oneof(
          fc.integer({ min: -2_000_000, max: MIN_PBKDF2_ITERATIONS - 1 }),
          fc.integer({ min: MAX_PBKDF2_ITERATIONS + 1, max: 2_000_000_000 }),
          fc.double({ min: MIN_PBKDF2_ITERATIONS, max: MAX_PBKDF2_ITERATIONS, noInteger: true, noNaN: true }),
        ),
        (iterations) => {
          expect(EncryptedMemoryCardSchema.safeParse(fakeEnvelope({ iterations })).success).toBe(false)
        },
      ),
      { numRuns: 300 },
    )
  })

  it('PBT: salt must decode to exactly 16 bytes and IV to exactly 12', () => {
    const bytesOf = (n: number) => fc.uint8Array({ minLength: n, maxLength: n })

    fc.assert(
      fc.property(
        fc.integer({ min: 1, max: 64 }).filter((n) => n !== SALT_BYTES).chain((n) => bytesOf(n)),
        (bytes) => {
          expect(EncryptedMemoryCardSchema.safeParse(fakeEnvelope({ salt: bytesToBase64(bytes) })).success).toBe(false)
        },
      ),
      { numRuns: 150 },
    )
    fc.assert(
      fc.property(bytesOf(SALT_BYTES), (bytes) => {
        expect(EncryptedMemoryCardSchema.safeParse(fakeEnvelope({ salt: bytesToBase64(bytes) })).success).toBe(true)
      }),
      { numRuns: 50 },
    )

    fc.assert(
      fc.property(
        fc.integer({ min: 1, max: 64 }).filter((n) => n !== IV_BYTES).chain((n) => bytesOf(n)),
        (bytes) => {
          expect(EncryptedMemoryCardSchema.safeParse(fakeEnvelope({ iv: bytesToBase64(bytes) })).success).toBe(false)
        },
      ),
      { numRuns: 150 },
    )
    fc.assert(
      fc.property(bytesOf(IV_BYTES), (bytes) => {
        expect(EncryptedMemoryCardSchema.safeParse(fakeEnvelope({ iv: bytesToBase64(bytes) })).success).toBe(true)
      }),
      { numRuns: 50 },
    )
  })
})

// ---------------------------------------------------------------------------
// Passphrase and iteration policy on export
// ---------------------------------------------------------------------------

describe('export policy', () => {
  it('rejects empty, short and blank passphrases cleanly, without deriving a key', async () => {
    const spies = spyOnKeyDerivation()
    for (const bad of ['', 'short', '1234567', '        ', '\t\t\t\t\t\t\t\t']) {
      const result = await exportEncryptedMemoryCard(cartridges(), 'SLOT_T', bad, { iterations: FAST })
      expect(result, JSON.stringify(bad)).toMatchObject({ ok: false, errorCode: 'PASSPHRASE_TOO_SHORT' })
    }
    for (const spy of spies) expect(spy).not.toHaveBeenCalled()
  })

  it('accepts exactly 8 characters (counted as characters, not UTF-16 units)', async () => {
    expect((await exportEncryptedMemoryCard(cartridges(), 'S', 'abcdefgh', { iterations: FAST })).ok).toBe(true)
    // 4 emoji = 8 UTF-16 units but only 4 characters
    expect(await exportEncryptedMemoryCard(cartridges(), 'S', '\u{1F512}\u{1F512}\u{1F512}\u{1F512}', { iterations: FAST }))
      .toMatchObject({ ok: false, errorCode: 'PASSPHRASE_TOO_SHORT' })
  })

  it('refuses iteration counts outside the bounds it would later accept', async () => {
    for (const iterations of [0, 99_999, 1_000_001, 100_000.5, Number.NaN]) {
      const result = await exportEncryptedMemoryCard(cartridges(), 'S', PASS, { iterations })
      expect(result, String(iterations)).toMatchObject({ ok: false, errorCode: 'INVALID_ITERATIONS' })
    }
  })

  it('defaults to PROD_PBKDF2_ITERATIONS when none is given', async () => {
    // not derived here (that is the production round-trip test); just check the default is wired
    const result = await exportEncryptedMemoryCard(cartridges(), 'S', PASS, { exportedAt: NOW })
    if (!result.ok) throw new Error('export failed')
    expect(result.envelope.iterations).toBe(PROD_PBKDF2_ITERATIONS)
  }, 30_000)
})

// ---------------------------------------------------------------------------
// Freshness
// ---------------------------------------------------------------------------

describe('freshness', () => {
  it('the same card and passphrase never produce the same salt, IV or ciphertext', async () => {
    const cs = cartridges()
    const a = (await lock(cs)).envelope
    const b = (await lock(cs)).envelope
    expect(a.salt).not.toBe(b.salt)
    expect(a.iv).not.toBe(b.iv)
    expect(a.ciphertext).not.toBe(b.ciphertext)
    // both still open with the same passphrase
    expect((await decryptAndInspectImport(a, PASS)).ok).toBe(true)
    expect((await decryptAndInspectImport(b, PASS)).ok).toBe(true)
  })

  it('PBT: salts and IVs are unique across many exports and always the right length', async () => {
    const seenSalts = new Set<string>()
    const seenIvs = new Set<string>()
    for (let i = 0; i < 12; i++) {
      const { envelope } = await lock()
      expect(base64ToBytes(envelope.salt)?.length).toBe(SALT_BYTES)
      expect(base64ToBytes(envelope.iv)?.length).toBe(IV_BYTES)
      seenSalts.add(envelope.salt)
      seenIvs.add(envelope.iv)
    }
    expect(seenSalts.size).toBe(12)
    expect(seenIvs.size).toBe(12)
  })
})

// ---------------------------------------------------------------------------
// The decrypted card still goes through the full import inspection
// ---------------------------------------------------------------------------

describe('decrypted cards are still inspected', () => {
  it('strips localLaunchCmd and keeps parentHash lineage', async () => {
    const locked = await lock(cartridges({ coding: { localLaunchCmd: 'vscode' }, gaming: { localLaunchCmd: 'steam' } }))
    const opened = expectOk(await decryptAndInspectImport(locked.envelope, PASS))

    expect(opened.originalCard.cartridges.coding.localLaunchCmd).toBe('vscode') // export keeps it
    expect(opened.sanitizedCard.cartridges.coding.localLaunchCmd).toBeUndefined() // import strips it
    expect(opened.sanitizedCard.cartridges.gaming.localLaunchCmd).toBeUndefined()
    expect(opened.report.modifications.filter((m) => m.kind === 'launch_cmd_stripped')).toHaveLength(2)

    expect(opened.hashChangedBySanitization).toBe(true)
    expect(opened.sanitizedCard.parentHash).toBe(opened.originalCard.contentHash)
    expect(await verifyIntegrity(opened.sanitizedCard)).toBe(true)
  })

  const seal = (plaintext: string) =>
    encryptPayload(plaintext, PASS, { slotName: 'SLOT_T', exportedAt: NOW }, FAST)

  it('a correctly encrypted but tampered inner card is rejected by the SHA-256 check', async () => {
    const card = JSON.parse(await serialize(cartridges(), 'SLOT_T', null)) as {
      cartridges: Record<string, { loggedMinutes: number }>
    }
    card.cartridges.coding.loggedMinutes += 500 // edited after hashing, then encrypted
    const result = await decryptAndInspectImport(await seal(JSON.stringify(card)), PASS)
    expect(result).toMatchObject({ ok: false, errorCode: 'INTEGRITY_FAILED' })
  })

  it('a correctly encrypted inner card with injected auth fields is rejected by the strict schema', async () => {
    const card = JSON.parse(await serialize(cartridges(), 'SLOT_T', null)) as Record<string, unknown>
    const result = await decryptAndInspectImport(await seal(JSON.stringify({ ...card, cookies: 'session=abc' })), PASS)
    expect(result).toMatchObject({ ok: false, errorCode: 'INVALID_SCHEMA' })
  })

  it('a correctly encrypted but non-JSON payload fails as MALFORMED_JSON', async () => {
    expect(await decryptAndInspectImport(await seal('this is not json'), PASS)).toMatchObject({
      ok: false,
      errorCode: 'MALFORMED_JSON',
    })
  })

  it('nested encryption is not followed: an envelope inside an envelope is just an invalid card', async () => {
    const inner = (await lock()).json
    const result = await decryptAndInspectImport(await seal(inner), PASS)
    expect(result).toMatchObject({ ok: false, errorCode: 'INVALID_SCHEMA' })
  })
})

// ---------------------------------------------------------------------------
// Encoding helpers
// ---------------------------------------------------------------------------

describe('base64 helpers', () => {
  it('PBT: bytes -> base64 -> bytes is lossless, including large payloads', () => {
    fc.assert(
      fc.property(fc.uint8Array({ minLength: 0, maxLength: 4096 }), (bytes) => {
        expect(Array.from(base64ToBytes(bytesToBase64(bytes)) ?? [])).toEqual(Array.from(bytes))
      }),
      { numRuns: 100 },
    )
    const big = new Uint8Array(300_000).map((_, i) => i % 251)
    expect(base64ToBytes(bytesToBase64(big))).toEqual(big)
  })

  it('rejects non-canonical input', () => {
    for (const bad of ['', 'abc', 'ab=c', '====', 'A', 'AA=A', 'AAAA\n', 'AA AA']) {
      expect(base64ToBytes(bad), JSON.stringify(bad)).toBeNull()
    }
  })
})
