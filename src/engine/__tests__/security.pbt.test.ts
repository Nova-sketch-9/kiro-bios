/**
 * security.pbt.test.ts
 * Adversarial unit + property-based tests for the memory card trust boundary:
 * strict schemas, export sanitization, import inspection, URL/secret hygiene,
 * size limits, failure atomicity and merge idempotence.
 */

import { describe, expect, it, vi } from 'vitest'
import * as fc from 'fast-check'

import { MemoryCardFileSchema } from '../../types/bios'
import type { CartridgeId, CartridgeState, MemoryCardFile, TaskItem } from '../../types/bios'
import {
  MAX_MEMORY_CARD_BYTES,
  deserialize,
  exportSafeMemoryCard,
  hashCartridges,
  inspectAndValidateImport,
  serialize,
  verifyIntegrity,
} from '../memoryCard'
import type { ImportInspection, ImportInspectionOk } from '../memoryCard'
import { REDACTED, sanitizeCartridges, sanitizeUrl, scrubSecrets } from '../sanitizer'
import { SCRATCHPAD_DIVIDER, smartMerge } from '../conflictResolver'

// ---------------------------------------------------------------------------
// Fixtures and helpers
// ---------------------------------------------------------------------------

const NOW = '2026-01-15T10:00:00.000Z'
const IDS: CartridgeId[] = ['coding', 'studying', 'youtube', 'gaming', 'work']

function task(id: string, text: string, done = false): TaskItem {
  return { id, text, done, createdAt: NOW }
}

function cartridge(id: CartridgeId, patch: Partial<CartridgeState> = {}): CartridgeState {
  return {
    id,
    title: id,
    loggedMinutes: 10,
    scratchpad: 'plain notes',
    resumeBrief: ['all good'],
    savedLinks: [{ label: 'Docs', url: 'https://example.com/docs' }],
    tasks: [task(`${id}-1`, 'do the thing')],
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

function expectOk(result: ImportInspection): ImportInspectionOk {
  if (!result.ok) throw new Error(`expected ok, got ${result.errorCode}: ${result.message}`)
  return result
}

function deepFreeze<T>(value: T): T {
  if (value !== null && typeof value === 'object' && !Object.isFrozen(value)) {
    Object.freeze(value)
    for (const child of Object.values(value as object)) deepFreeze(child)
  }
  return value
}

/** Assign an own, enumerable property even for "__proto__" (plain assignment would not). */
function inject(target: object, key: string, value: unknown): void {
  Object.defineProperty(target, key, {
    value,
    enumerable: true,
    configurable: true,
    writable: true,
  })
}

type Json = Record<string, any> // eslint-disable-line @typescript-eslint/no-explicit-any

// ---------------------------------------------------------------------------
// 1. Strict allowlist schema
// ---------------------------------------------------------------------------

describe('Strict schema rejects unknown fields', () => {
  const INJECTED_KEYS = [
    'cookies',
    'accessToken',
    'authHeader',
    'sessionId',
    'password',
    'refreshToken',
    '__proto__',
  ]
  const LEVELS = ['card', 'cartridges', 'cartridge', 'task', 'link'] as const

  function targetAt(card: Json, level: (typeof LEVELS)[number]): object {
    switch (level) {
      case 'card':
        return card
      case 'cartridges':
        return card.cartridges
      case 'cartridge':
        return card.cartridges.coding
      case 'task':
        return card.cartridges.coding.tasks[0]
      case 'link':
        return card.cartridges.coding.savedLinks[0]
    }
  }

  it('rejects an injected auth field at every nesting level (import + deserialize)', async () => {
    const baseRaw = await serialize(cartridges(), 'SLOT_T', null)

    await fc.assert(
      fc.asyncProperty(
        fc.constantFrom(...INJECTED_KEYS),
        fc.constantFrom(...LEVELS),
        fc.oneof(fc.string(), fc.integer(), fc.boolean(), fc.constant({ nested: 'x' })),
        async (key, level, value) => {
          const card = JSON.parse(baseRaw) as Json
          inject(targetAt(card, level), key, value)
          const raw = JSON.stringify(card)

          expect(MemoryCardFileSchema.safeParse(JSON.parse(raw)).success).toBe(false)
          expect(() => deserialize(raw)).toThrow()

          const result = await inspectAndValidateImport(raw)
          expect(result.ok).toBe(false)
          if (!result.ok) expect(result.errorCode).toBe('INVALID_SCHEMA')
        },
      ),
      { numRuns: 60 },
    )
  })

  it('rejects a cartridge stored under the wrong slot key', async () => {
    const card = JSON.parse(await serialize(cartridges(), 'SLOT_T', null)) as Json
    card.cartridges.coding.id = 'work'
    const result = await inspectAndValidateImport(JSON.stringify(card))
    expect(result.ok).toBe(false)
    if (!result.ok) expect(result.errorCode).toBe('INVALID_SCHEMA')
  })

  it('rejects an extra cartridge slot and a non-lowercase hash', async () => {
    const base = await serialize(cartridges(), 'SLOT_T', null)

    const extraSlot = JSON.parse(base) as Json
    extraSlot.cartridges.admin = extraSlot.cartridges.coding
    expect((await inspectAndValidateImport(JSON.stringify(extraSlot))).ok).toBe(false)

    const upperHash = JSON.parse(base) as Json
    upperHash.contentHash = String(upperHash.contentHash).toUpperCase()
    expect((await inspectAndValidateImport(JSON.stringify(upperHash))).ok).toBe(false)
  })

  it('export drops unknown fields instead of carrying them into the card', async () => {
    const dirty = cartridges()
    const coding = dirty.coding as unknown as Json
    coding.cookies = 'session=abc'
    coding.accessToken = 'tok'
    ;(coding.tasks[0] as Json).sessionId = 'sid'
    ;(coding.savedLinks[0] as Json).authHeader = 'Bearer zzz'

    const { card, json } = await exportSafeMemoryCard(dirty, 'SLOT_T', { exportedAt: NOW })

    for (const leaked of ['cookies', 'accessToken', 'sessionId', 'authHeader', 'session=abc']) {
      expect(json).not.toContain(leaked)
    }
    expect(MemoryCardFileSchema.safeParse(JSON.parse(json)).success).toBe(true)
    expect(await verifyIntegrity(card)).toBe(true)
  })
})

// ---------------------------------------------------------------------------
// 2. URL sanitization
// ---------------------------------------------------------------------------

describe('sanitizeUrl', () => {
  const kinds = (raw: string) => sanitizeUrl(raw).findings.map((f) => f.kind).sort()

  it('removes links with non-http(s) schemes', () => {
    for (const raw of [
      'javascript:alert(1)',
      'JaVaScRiPt:alert(1)',
      'java\nscript:alert(1)',
      'data:text/html,<script>alert(1)</script>',
      'file:///etc/passwd',
      'vbscript:msgbox(1)',
      'blob:https://example.com/uuid',
      'ftp://files.example.com/x',
      'about:blank',
    ]) {
      const result = sanitizeUrl(raw)
      expect(result.url, raw).toBeNull()
      expect(kinds(raw), raw).toEqual(['unsafe_scheme'])
    }
  })

  it('removes unparsable URLs', () => {
    expect(sanitizeUrl('not a url').url).toBeNull()
    expect(sanitizeUrl('').url).toBeNull()
  })

  it('strips userinfo, query and fragment from http(s) URLs and reports each', () => {
    const result = sanitizeUrl('https://alice:s3cret@example.com/a/b?x=1&token=abc#section')
    expect(result.url).toBe('https://example.com/a/b')
    expect(result.findings.map((f) => f.kind).sort()).toEqual([
      'url_fragment',
      'url_query',
      'url_userinfo',
    ])
    for (const finding of result.findings) {
      expect(finding.summary).not.toContain('s3cret')
      expect(finding.summary).not.toContain('token=abc')
    }
  })

  it('leaves clean URLs byte-for-byte unchanged (no silent normalization)', () => {
    for (const raw of ['https://example.com', 'http://Example.com/Path', 'https://example.com/a/']) {
      const result = sanitizeUrl(raw)
      expect(result.url).toBe(raw)
      expect(result.findings).toEqual([])
    }
  })

  it('keeps only a valid YouTube video id on youtube.com/watch', () => {
    const id = 'dQw4w9WgXcQ'
    expect(sanitizeUrl(`https://www.youtube.com/watch?v=${id}`).url).toBe(
      `https://www.youtube.com/watch?v=${id}`,
    )
    expect(kinds(`https://www.youtube.com/watch?v=${id}`)).toEqual([])

    const noisy = sanitizeUrl(
      `https://www.youtube.com/watch?v=${id}&list=PLabc&t=42s&si=track#comments`,
    )
    expect(noisy.url).toBe(`https://www.youtube.com/watch?v=${id}`)
    expect(noisy.findings.map((f) => f.kind).sort()).toEqual(['url_fragment', 'url_query'])
  })

  it('strips everything when the YouTube v parameter is not a safe 11-char id', () => {
    for (const v of ['short', 'waytoolongvideoid', 'bad%20chars!!', '']) {
      const result = sanitizeUrl(`https://www.youtube.com/watch?v=${v}&x=1`)
      expect(result.url, v).toBe('https://www.youtube.com/watch')
    }
  })

  it('keeps the id in youtu.be paths and strips their query', () => {
    expect(sanitizeUrl('https://youtu.be/dQw4w9WgXcQ?t=42&si=abc').url).toBe(
      'https://youtu.be/dQw4w9WgXcQ',
    )
  })

  it('does not preserve v= on other YouTube paths or other hosts', () => {
    expect(sanitizeUrl('https://www.youtube.com/playlist?list=PLabc').url).toBe(
      'https://www.youtube.com/playlist',
    )
    expect(sanitizeUrl('https://evil.example/watch?v=dQw4w9WgXcQ').url).toBe(
      'https://evil.example/watch',
    )
  })

  const label = fc.stringMatching(/^[a-z0-9]{1,8}$/)
  const urlPieces = fc.record({
    scheme: fc.constantFrom('http', 'https'),
    host: fc.domain(),
    path: fc.array(label, { maxLength: 3 }).map((p) => '/' + p.join('/')),
    userinfo: fc.option(fc.tuple(label, label), { nil: null }),
    query: fc.option(fc.stringMatching(/^[a-z]{1,6}=[a-z0-9]{1,8}$/), { nil: null }),
    fragment: fc.option(label, { nil: null }),
  })

  it('PBT: http(s) URLs lose userinfo/query/fragment, and every removal is reported', () => {
    fc.assert(
      fc.property(urlPieces, (p) => {
        const raw =
          `${p.scheme}://${p.userinfo ? `${p.userinfo[0]}:${p.userinfo[1]}@` : ''}${p.host}${p.path}` +
          `${p.query ? `?${p.query}` : ''}${p.fragment ? `#${p.fragment}` : ''}`

        const result = sanitizeUrl(raw)
        expect(result.url).not.toBeNull()

        const cleaned = new URL(result.url as string)
        expect(['http:', 'https:']).toContain(cleaned.protocol)
        expect(cleaned.username).toBe('')
        expect(cleaned.password).toBe('')
        expect(cleaned.search).toBe('')
        expect(cleaned.hash).toBe('')
        expect(cleaned.hostname).toBe(new URL(raw).hostname)

        const found = new Set(result.findings.map((f) => f.kind))
        expect(found.has('url_userinfo')).toBe(p.userinfo !== null)
        expect(found.has('url_query')).toBe(p.query !== null)
        expect(found.has('url_fragment')).toBe(p.fragment !== null)

        // idempotent: a cleaned URL needs no further changes
        const again = sanitizeUrl(result.url as string)
        expect(again.findings).toEqual([])
        expect(again.url).toBe(result.url)
      }),
      { numRuns: 300 },
    )
  })

  it('PBT: unsafe schemes are always removed', () => {
    fc.assert(
      fc.property(
        fc.constantFrom('javascript', 'data', 'file', 'vbscript', 'blob', 'ftp', 'about', 'ws', 'chrome'),
        fc.stringMatching(/^[a-z0-9/.:,;=-]{0,20}$/),
        (scheme, rest) => {
          const result = sanitizeUrl(`${scheme}:${rest}`)
          expect(result.url).toBeNull()
          expect(result.findings.map((f) => f.kind)).toEqual(['unsafe_scheme'])
        },
      ),
      { numRuns: 200 },
    )
  })

  it('PBT: for ANY input the output is null or a clean http(s) URL', () => {
    fc.assert(
      fc.property(
        fc.oneof(
          fc.string(),
          fc.webUrl({
            authoritySettings: { withUserInfo: true },
            withQueryParameters: true,
            withFragments: true,
          }),
        ),
        (raw) => {
          const { url } = sanitizeUrl(raw)
          if (url === null) return
          const u = new URL(url)
          expect(['http:', 'https:']).toContain(u.protocol)
          expect(u.username).toBe('')
          expect(u.password).toBe('')
          expect(u.hash).toBe('')
          expect(u.search === '' || /^\?v=[A-Za-z0-9_-]{11}$/.test(u.search)).toBe(true)
        },
      ),
      { numRuns: 300 },
    )
  })
})

// ---------------------------------------------------------------------------
// 3. Secret scrubbing
// ---------------------------------------------------------------------------

describe('scrubSecrets', () => {
  const alnum = (min: number, max: number) =>
    fc.stringMatching(new RegExp(`^[A-Za-z0-9]{${min},${max}}$`))
  const b64url = (min: number, max: number) =>
    fc.stringMatching(new RegExp(`^[A-Za-z0-9_-]{${min},${max}}$`))

  const secretCases: Array<[string, fc.Arbitrary<string>]> = [
    ['sk- key', alnum(24, 48).map((s) => `sk-${s}`)],
    ['ghp_ token', alnum(36, 40).map((s) => `ghp_${s}`)],
    ['github_pat_ token', fc.stringMatching(/^[A-Za-z0-9_]{22,60}$/).map((s) => `github_pat_${s}`)],
    ['AKIA key id', fc.stringMatching(/^[A-Z0-9]{16}$/).map((s) => `AKIA${s}`)],
    ['AIza key', b64url(35, 35).map((s) => `AIza${s}`)],
    ['slack token', fc.stringMatching(/^[A-Za-z0-9-]{12,40}$/).map((s) => `xoxb-${s}`)],
    [
      'JWT',
      fc
        .tuple(b64url(8, 30), b64url(8, 30), b64url(8, 30))
        .map(([h, p, s]) => `eyJ${h}.${p}.${s}`),
    ],
    [
      'Bearer token',
      fc.stringMatching(/^[A-Za-z0-9._~+\/-]{20,40}$/).map((s) => `Bearer ${s}`),
    ],
    [
      'key=value',
      fc
        .tuple(
          fc.constantFrom('password', 'token', 'api_key', 'secret', 'access_token', 'client_secret'),
          alnum(6, 16),
        )
        .map(([k, v]) => `${k}=${v}`),
    ],
  ]

  const filler = fc.stringMatching(/^[a-z ]{0,20}$/)

  for (const [name, arb] of secretCases) {
    it(`PBT: scrubs ${name}, reports it, and is idempotent`, () => {
      fc.assert(
        fc.property(filler, arb, filler, (pre, secret, post) => {
          const text = `${pre} ${secret} ${post}`
          const result = scrubSecrets(text)

          expect(result.text).not.toContain(secret)
          expect(result.text).toContain(REDACTED)
          expect(result.count).toBeGreaterThanOrEqual(1)
          expect(result.labels.length).toBeGreaterThanOrEqual(1)

          const again = scrubSecrets(result.text)
          expect(again.count).toBe(0)
          expect(again.text).toBe(result.text)
        }),
        { numRuns: 100 },
      )
    })
  }

  it('keeps the key name for key=value pairs and handles quotes', () => {
    expect(scrubSecrets('password=hunter22 ok').text).toBe('password=[REDACTED] ok')
    expect(scrubSecrets('my_token="abcdef123456"').text).toBe('my_token="[REDACTED]"')
    expect(scrubSecrets('API_KEY=abc123xyz&x=1').text).toBe('API_KEY=[REDACTED]&x=1')
  })

  it('leaves ordinary prose and short look-alikes alone', () => {
    for (const text of [
      'Fix task-runner flaky test',
      'risk-assessment-for-production-rollout',
      'the bearer of bad news arrived',
      'refresh token: rotate monthly',
      'password policy review',
      'AKIA is a prefix',
      'skip this sk- prefix',
    ]) {
      const result = scrubSecrets(text)
      expect(result.text, text).toBe(text)
      expect(result.count, text).toBe(0)
    }
  })
})

// ---------------------------------------------------------------------------
// 4. sanitizeCartridges coverage + purity
// ---------------------------------------------------------------------------

describe('sanitizeCartridges', () => {
  const secret = 'sk-' + 'Ab12Cd34Ef56Gh78Ij90Kl12'

  it('scrubs scratchpad, resumeBrief, task text and link labels, and reports each field', () => {
    const dirty = cartridges({
      coding: {
        scratchpad: `deploy with ${secret}`,
        resumeBrief: ['fine', `key ${secret}`],
        tasks: [task('t1', `rotate ${secret}`)],
        savedLinks: [{ label: `console ${secret}`, url: 'https://example.com/' }],
      },
    })
    const { cartridges: clean, report } = sanitizeCartridges(dirty, { stripLaunchCmd: false })

    expect(JSON.stringify(clean)).not.toContain(secret)
    expect(report.modified).toBe(true)
    const fields = report.modifications.map((m) => m.field).sort()
    expect(fields).toEqual([
      'resumeBrief[1]',
      'savedLinks[0].label',
      'scratchpad',
      'tasks[0].text',
    ])
    for (const m of report.modifications) {
      expect(m.cartridgeId).toBe('coding')
      expect(m.kind).toBe('secret_pattern')
      expect(m.summary).not.toContain(secret)
    }
  })

  it('reports an unsafe link removal against the right index and drops the link', () => {
    const dirty = cartridges({
      work: {
        savedLinks: [
          { label: 'ok', url: 'https://example.com/ok' },
          { label: 'bad', url: 'javascript:alert(1)' },
        ],
      },
    })
    const { cartridges: clean, report } = sanitizeCartridges(dirty, { stripLaunchCmd: false })
    expect(clean.work.savedLinks).toEqual([{ label: 'ok', url: 'https://example.com/ok' }])
    expect(report.modifications).toEqual([
      expect.objectContaining({
        cartridgeId: 'work',
        field: 'savedLinks[1].url',
        kind: 'unsafe_scheme',
      }),
    ])
  })

  it('strips localLaunchCmd only when asked to', () => {
    const withCmd = cartridges({ coding: { localLaunchCmd: 'vscode' }, gaming: { localLaunchCmd: 'steam' } })

    const kept = sanitizeCartridges(withCmd, { stripLaunchCmd: false })
    expect(kept.cartridges.coding.localLaunchCmd).toBe('vscode')
    expect(kept.report.modified).toBe(false)

    const stripped = sanitizeCartridges(withCmd, { stripLaunchCmd: true })
    expect(stripped.cartridges.coding.localLaunchCmd).toBeUndefined()
    expect('localLaunchCmd' in stripped.cartridges.gaming).toBe(false)
    expect(stripped.report.modifications.map((m) => m.kind)).toEqual([
      'launch_cmd_stripped',
      'launch_cmd_stripped',
    ])
  })

  it('never mutates its input (deep-frozen input does not throw and is unchanged)', () => {
    const input = deepFreeze(
      cartridges({
        coding: {
          scratchpad: `x ${secret}`,
          localLaunchCmd: 'vscode',
          savedLinks: [{ label: 'a', url: 'https://u:p@example.com/?q=1#f' }],
        },
      }),
    )
    const snapshot = structuredClone(input)
    expect(() => sanitizeCartridges(input, { stripLaunchCmd: true })).not.toThrow()
    expect(input).toEqual(snapshot)
  })

  it('is idempotent: sanitizing sanitized data reports nothing', () => {
    const dirty = cartridges({
      coding: {
        scratchpad: `a ${secret} password=hunter22`,
        savedLinks: [{ label: 'a', url: 'https://u:p@example.com/?q=1#f' }],
        localLaunchCmd: 'terminal',
      },
    })
    const first = sanitizeCartridges(dirty, { stripLaunchCmd: true })
    const second = sanitizeCartridges(first.cartridges, { stripLaunchCmd: true })
    expect(second.report).toEqual({ modified: false, modifications: [] })
    expect(second.cartridges).toEqual(first.cartridges)
  })
})

// ---------------------------------------------------------------------------
// 5. Export boundary
// ---------------------------------------------------------------------------

describe('exportSafeMemoryCard', () => {
  const secretArb = fc.oneof(
    fc.stringMatching(/^[A-Za-z0-9]{24,40}$/).map((s) => `sk-${s}`),
    fc.stringMatching(/^[A-Za-z0-9]{36}$/).map((s) => `ghp_${s}`),
    fc.stringMatching(/^[A-Z0-9]{16}$/).map((s) => `AKIA${s}`),
  )
  const junkUrlArb = fc
    .tuple(fc.domain(), fc.stringMatching(/^[a-z0-9]{1,8}$/), fc.stringMatching(/^[a-z0-9]{1,8}$/))
    .map(([host, user, q]) => `https://${user}:${q}@${host}/page?k=${q}#${user}`)

  it('PBT: sanitizes BEFORE hashing, never leaks, and verifies cleanly', async () => {
    await fc.assert(
      fc.asyncProperty(secretArb, junkUrlArb, async (secret, junkUrl) => {
        const dirty = cartridges({
          coding: { scratchpad: `note ${secret} end` },
          studying: { resumeBrief: [`brief ${secret}`] },
          youtube: { tasks: [task('y1', `todo ${secret}`)] },
          gaming: { savedLinks: [{ label: 'g', url: junkUrl }] },
        })

        const { card, json, report } = await exportSafeMemoryCard(dirty, 'SLOT_T', {
          exportedAt: NOW,
        })

        expect(json).not.toContain(secret)
        expect(report.modified).toBe(true)

        // hash covers the sanitized payload, not the raw one
        expect(card.contentHash).toBe(await hashCartridges(card.cartridges))
        expect(card.contentHash).not.toBe(await hashCartridges(dirty))
        expect(await verifyIntegrity(card)).toBe(true)

        // file round-trips through the strict schema, and is already clean
        const reparsed = deserialize(json)
        expect(reparsed).toEqual(card)
        expect(sanitizeCartridges(card.cartridges, { stripLaunchCmd: false }).report.modified).toBe(false)

        for (const link of card.cartridges.gaming.savedLinks) {
          const u = new URL(link.url)
          expect([u.username, u.password, u.search, u.hash]).toEqual(['', '', '', ''])
        }
      }),
      { numRuns: 60 },
    )
  })

  it('keeps the parent hash chain and does not mutate its input', async () => {
    const input = deepFreeze(cartridges({ coding: { scratchpad: 'api_key=abcdef123456' } }))
    const parent = 'b'.repeat(64)
    const { card } = await exportSafeMemoryCard(input, 'SLOT_T', { parentHash: parent })
    expect(card.parentHash).toBe(parent)
    expect(card.cartridges.coding.scratchpad).toBe('api_key=[REDACTED]')
    expect(input.coding.scratchpad).toBe('api_key=abcdef123456')
  })

  it('produces a card the import pipeline accepts with a valid hash', async () => {
    const { json } = await exportSafeMemoryCard(cartridges({ coding: { scratchpad: 'token=abcd1234' } }), 'SLOT_T')
    const result = expectOk(await inspectAndValidateImport(json))
    expect(result.integrityValid).toBe(true)
    expect(result.report.modified).toBe(false)
  })
})

// ---------------------------------------------------------------------------
// 6. Import pipeline
// ---------------------------------------------------------------------------

describe('inspectAndValidateImport', () => {
  const secret = 'ghp_' + 'A1b2C3d4E5f6G7h8I9j0K1l2M3n4O5p6Q7r8'

  async function dirtyRaw(): Promise<string> {
    return serialize(
      cartridges({
        coding: {
          scratchpad: `token ${secret}`,
          localLaunchCmd: 'vscode',
          savedLinks: [{ label: 'x', url: 'https://example.com/a?token=abc#frag' }],
        },
        work: { savedLinks: [{ label: 'bad', url: 'javascript:alert(1)' }] },
      }),
      'SLOT_T',
      null,
    )
  }

  it('validates the ORIGINAL first, then issues a new hash with parentHash lineage', async () => {
    const result = expectOk(await inspectAndValidateImport(await dirtyRaw()))

    expect(result.integrityValid).toBe(true)
    expect(result.report.modified).toBe(true)
    expect(result.hashChangedBySanitization).toBe(true)

    expect(await verifyIntegrity(result.originalCard)).toBe(true)
    expect(await verifyIntegrity(result.sanitizedCard)).toBe(true)
    expect(result.sanitizedCard.contentHash).not.toBe(result.originalCard.contentHash)
    expect(result.sanitizedCard.parentHash).toBe(result.originalCard.contentHash)

    // the preview candidate is clean; the original is preserved for comparison
    expect(JSON.stringify(result.sanitizedCard)).not.toContain(secret)
    expect(JSON.stringify(result.originalCard)).toContain(secret)

    const kinds = new Set(result.report.modifications.map((m) => m.kind))
    expect(kinds).toEqual(
      new Set(['secret_pattern', 'url_query', 'url_fragment', 'launch_cmd_stripped', 'unsafe_scheme']),
    )
    for (const m of result.report.modifications) expect(m.summary).not.toContain(secret)
  })

  it('checks integrity against the original, not against sanitized content', async () => {
    // Attacker (or bug) hashes the SANITIZED payload but ships the unsanitized one.
    const dirty = cartridges({ coding: { scratchpad: `k ${secret}` } })
    const sanitizedHash = await hashCartridges(
      sanitizeCartridges(dirty, { stripLaunchCmd: true }).cartridges,
    )
    const card = JSON.parse(await serialize(dirty, 'SLOT_T', null)) as Json
    card.contentHash = sanitizedHash

    const result = await inspectAndValidateImport(JSON.stringify(card))
    expect(result.ok).toBe(false)
    if (!result.ok) expect(result.errorCode).toBe('INTEGRITY_FAILED')
  })

  it('keeps contentHash and parentHash untouched when nothing needs sanitizing', async () => {
    const parent = 'c'.repeat(64)
    const raw = await serialize(cartridges(), 'SLOT_T', parent)
    const result = expectOk(await inspectAndValidateImport(raw))

    expect(result.report).toEqual({ modified: false, modifications: [] })
    expect(result.hashChangedBySanitization).toBe(false)
    expect(result.sanitizedCard).toEqual(result.originalCard)
    expect(result.sanitizedCard.contentHash).toBe(result.originalCard.contentHash)
    expect(result.sanitizedCard.parentHash).toBe(parent)
  })

  it('strips localLaunchCmd from every cartridge of an imported card', async () => {
    const raw = await serialize(
      cartridges({
        coding: { localLaunchCmd: 'vscode' },
        gaming: { localLaunchCmd: 'steam' },
        work: { localLaunchCmd: 'browser' },
      }),
      'SLOT_T',
      null,
    )
    const result = expectOk(await inspectAndValidateImport(raw))

    for (const id of IDS) expect(result.sanitizedCard.cartridges[id].localLaunchCmd).toBeUndefined()
    expect(result.originalCard.cartridges.coding.localLaunchCmd).toBe('vscode')
    expect(result.report.modifications.filter((m) => m.kind === 'launch_cmd_stripped')).toHaveLength(3)
    expect(await verifyIntegrity(result.sanitizedCard)).toBe(true)
  })

  it('export keeps the allowlisted launch command, import strips it again', async () => {
    const { card, json } = await exportSafeMemoryCard(
      cartridges({ coding: { localLaunchCmd: 'vscode' } }),
      'SLOT_T',
    )
    expect(card.cartridges.coding.localLaunchCmd).toBe('vscode')

    const result = expectOk(await inspectAndValidateImport(json))
    expect(result.sanitizedCard.cartridges.coding.localLaunchCmd).toBeUndefined()
    expect(result.hashChangedBySanitization).toBe(true)
    expect(result.sanitizedCard.parentHash).toBe(card.contentHash)
  })

  const safeText = fc.stringMatching(/^[a-z ]{0,30}$/)
  const safeCartridge = (id: CartridgeId): fc.Arbitrary<CartridgeState> =>
    fc.record({
      id: fc.constant(id),
      title: fc.stringMatching(/^[a-z]{1,10}$/),
      loggedMinutes: fc.nat({ max: 100_000 }),
      scratchpad: safeText,
      resumeBrief: fc.array(safeText, { maxLength: 3 }),
      savedLinks: fc.constant([{ label: 'docs', url: 'https://example.com/docs' }]),
      tasks: fc.array(
        fc.record({ id: fc.uuid(), text: safeText, done: fc.boolean(), createdAt: fc.constant(NOW) }),
        { maxLength: 5 },
      ),
      lastUpdated: fc.constant(NOW),
    })

  it('PBT: clean cards pass through byte-identical with no report', async () => {
    const arb = fc
      .tuple(
        safeCartridge('coding'),
        safeCartridge('studying'),
        safeCartridge('youtube'),
        safeCartridge('gaming'),
        safeCartridge('work'),
      )
      .map(([coding, studying, youtube, gaming, work]) => ({ coding, studying, youtube, gaming, work }))

    await fc.assert(
      fc.asyncProperty(arb, async (cs) => {
        const result = expectOk(await inspectAndValidateImport(await serialize(cs, 'SLOT_T', null)))
        expect(result.report.modified).toBe(false)
        expect(result.sanitizedCard).toEqual(result.originalCard)
        expect(result.hashChangedBySanitization).toBe(false)
      }),
      { numRuns: 50 },
    )
  })

  // ---- size limit -------------------------------------------------------

  it('rejects oversized payloads BEFORE calling JSON.parse', async () => {
    const spy = vi.spyOn(JSON, 'parse')
    try {
      const result = await inspectAndValidateImport('x'.repeat(MAX_MEMORY_CARD_BYTES + 1))
      expect(result.ok).toBe(false)
      if (!result.ok) expect(result.errorCode).toBe('PAYLOAD_TOO_LARGE')
      expect(spy).not.toHaveBeenCalled()
    } finally {
      spy.mockRestore()
    }
  })

  it('measures UTF-8 bytes, not characters', async () => {
    // fewer than 2M characters but more than 2 MB once encoded
    const euros = '\u20AC'.repeat(Math.floor(MAX_MEMORY_CARD_BYTES / 3) + 1)
    expect(euros.length).toBeLessThan(MAX_MEMORY_CARD_BYTES)
    const result = await inspectAndValidateImport(euros)
    expect(result.ok).toBe(false)
    if (!result.ok) expect(result.errorCode).toBe('PAYLOAD_TOO_LARGE')
    expect(() => deserialize(euros)).toThrow(RangeError)
  })

  it('accepts a payload of exactly 2 MB and rejects one byte more', async () => {
    const compact = JSON.stringify(JSON.parse(await serialize(cartridges(), 'SLOT_T', null)))
    const used = new TextEncoder().encode(compact).length
    const exact = compact + ' '.repeat(MAX_MEMORY_CARD_BYTES - used)

    expect(new TextEncoder().encode(exact).length).toBe(MAX_MEMORY_CARD_BYTES)
    expect((await inspectAndValidateImport(exact)).ok).toBe(true)

    const over = await inspectAndValidateImport(exact + ' ')
    expect(over.ok).toBe(false)
    if (!over.ok) expect(over.errorCode).toBe('PAYLOAD_TOO_LARGE')
  })

  // ---- failure atomicity ------------------------------------------------

  it('returns clean failures for malformed, tampered and invalid input', async () => {
    const base = JSON.parse(await serialize(cartridges(), 'SLOT_T', null)) as Json
    const expectFail = async (raw: string, code: string) => {
      const result = await inspectAndValidateImport(raw)
      expect(result.ok, code).toBe(false)
      if (!result.ok) {
        expect(result.errorCode).toBe(code)
        expect(result.message.length).toBeGreaterThan(0)
      }
    }

    for (const raw of ['', '{', '{"a":', 'not json', '\u0000']) await expectFail(raw, 'MALFORMED_JSON')
    for (const raw of ['null', '[]', '42', '"str"', '{}']) await expectFail(raw, 'INVALID_SCHEMA')

    const flipped = structuredClone(base)
    flipped.contentHash = (flipped.contentHash[0] === 'a' ? 'b' : 'a') + flipped.contentHash.slice(1)
    await expectFail(JSON.stringify(flipped), 'INTEGRITY_FAILED')

    const edited = structuredClone(base)
    edited.cartridges.coding.loggedMinutes += 1
    await expectFail(JSON.stringify(edited), 'INTEGRITY_FAILED')

    const badVersion = structuredClone(base)
    badVersion.schemaVersion = 2
    await expectFail(JSON.stringify(badVersion), 'INVALID_SCHEMA')

    const badDate = structuredClone(base)
    badDate.exportedAt = 'yesterday'
    await expectFail(JSON.stringify(badDate), 'INVALID_SCHEMA')

    const missing = structuredClone(base)
    delete missing.cartridges.work
    await expectFail(JSON.stringify(missing), 'INVALID_SCHEMA')

    const negative = structuredClone(base)
    negative.cartridges.coding.loggedMinutes = -5
    await expectFail(JSON.stringify(negative), 'INVALID_SCHEMA')

    const tooManyBullets = structuredClone(base)
    tooManyBullets.cartridges.coding.resumeBrief = ['a', 'b', 'c', 'd']
    await expectFail(JSON.stringify(tooManyBullets), 'INVALID_SCHEMA')
  })

  it('PBT: never throws on arbitrary or corrupted input', async () => {
    const valid = await serialize(cartridges(), 'SLOT_T', null)

    await fc.assert(
      fc.asyncProperty(
        fc.oneof(
          fc.string(),
          fc.json(),
          fc.jsonValue().map((v) => JSON.stringify(v)),
          fc.nat({ max: valid.length - 1 }).map((cut) => valid.slice(0, cut)),
          fc
            .tuple(fc.nat({ max: valid.length - 1 }), fc.string({ minLength: 1, maxLength: 3 }))
            .map(([at, junk]) => valid.slice(0, at) + junk + valid.slice(at + 1)),
        ),
        async (raw) => {
          const result = await inspectAndValidateImport(raw)
          expect(typeof result.ok).toBe('boolean')
          if (!result.ok) expect(typeof result.errorCode).toBe('string')
        },
      ),
      { numRuns: 200 },
    )
  })

  it('PBT: any strict truncation of a valid card fails as MALFORMED_JSON', async () => {
    const valid = await serialize(cartridges(), 'SLOT_T', null)
    await fc.assert(
      fc.asyncProperty(fc.nat({ max: valid.length - 1 }), async (cut) => {
        const result = await inspectAndValidateImport(valid.slice(0, cut))
        expect(result.ok).toBe(false)
        if (!result.ok) expect(result.errorCode).toBe('MALFORMED_JSON')
      }),
      { numRuns: 100 },
    )
  })
})

// ---------------------------------------------------------------------------
// 7. Smart Merge idempotence
// ---------------------------------------------------------------------------

describe('smartMerge idempotence', () => {
  const isoArb = fc
    .integer({ min: 0, max: 5 * 365 * 24 * 3600 * 1000 })
    .map((offset) => new Date(Date.UTC(2024, 0, 1) + offset).toISOString())

  // Small id space on purpose: local and incoming SHARE task ids.
  const taskArb = fc.record({
    id: fc.stringMatching(/^[a-d][0-9]$/),
    text: fc.stringMatching(/^[a-z ]{0,15}$/),
    done: fc.boolean(),
    createdAt: isoArb,
  })

  const scratchpadArb = fc
    .array(fc.stringMatching(/^[a-z]{1,6}$/), { maxLength: 3 })
    .map((segments) => segments.join(SCRATCHPAD_DIVIDER))

  const cartridgeArb = (id: CartridgeId): fc.Arbitrary<CartridgeState> =>
    fc.record({
      id: fc.constant(id),
      title: fc.stringMatching(/^[a-z]{1,8}$/),
      loggedMinutes: fc.nat({ max: 5000 }),
      scratchpad: scratchpadArb,
      resumeBrief: fc.array(fc.stringMatching(/^[a-z ]{1,12}$/), { maxLength: 3 }),
      savedLinks: fc.uniqueArray(
        fc.record({
          label: fc.stringMatching(/^[a-z]{1,6}$/),
          url: fc.constantFrom(
            'https://a.example/x',
            'https://b.example/y',
            'https://c.example/z',
            'https://d.example/w',
          ),
        }),
        { selector: (l) => l.url, maxLength: 3 },
      ),
      tasks: fc.uniqueArray(taskArb, { selector: (t) => t.id, maxLength: 6 }),
      lastUpdated: isoArb,
    })

  const setArb: fc.Arbitrary<Record<CartridgeId, CartridgeState>> = fc
    .tuple(
      cartridgeArb('coding'),
      cartridgeArb('studying'),
      cartridgeArb('youtube'),
      cartridgeArb('gaming'),
      cartridgeArb('work'),
    )
    .map(([coding, studying, youtube, gaming, work]) => ({ coding, studying, youtube, gaming, work }))

  async function asCard(cs: Record<CartridgeId, CartridgeState>): Promise<MemoryCardFile> {
    return {
      schemaVersion: 1,
      slotName: 'SLOT_T',
      exportedAt: NOW,
      contentHash: await hashCartridges(cs),
      parentHash: null,
      cartridges: cs,
    }
  }

  it('PBT: merging a card with its own state changes nothing', async () => {
    await fc.assert(
      fc.asyncProperty(setArb, async (local) => {
        const { merged, newHash } = await smartMerge(local, await asCard(local))
        expect(merged).toEqual(local)
        expect(newHash).toBe(await hashCartridges(local))
      }),
      { numRuns: 60 },
    )
  })

  it('PBT: merging the same incoming card twice equals merging it once', async () => {
    await fc.assert(
      fc.asyncProperty(setArb, setArb, async (local, incoming) => {
        const card = await asCard(incoming)
        const once = await smartMerge(local, card)
        const twice = await smartMerge(once.merged, card)

        expect(twice.merged).toEqual(once.merged)
        expect(twice.newHash).toBe(once.newHash)

        for (const id of IDS) {
          const tasks = twice.merged[id].tasks
          const ids = tasks.map((t) => t.id)
          expect(new Set(ids).size).toBe(ids.length)

          // nothing lost: every id from either side survives, and done never regresses
          for (const source of [local[id].tasks, incoming[id].tasks]) {
            for (const t of source) {
              const kept = tasks.find((x) => x.id === t.id)
              expect(kept).toBeDefined()
              if (t.done) expect(kept?.done).toBe(true)
            }
          }

          // every non-empty scratchpad segment from both sides is preserved
          const segments = new Set(twice.merged[id].scratchpad.split(SCRATCHPAD_DIVIDER))
          for (const s of [...local[id].scratchpad.split(SCRATCHPAD_DIVIDER), ...incoming[id].scratchpad.split(SCRATCHPAD_DIVIDER)]) {
            if (s.length > 0) expect(segments.has(s)).toBe(true)
          }

          expect(twice.merged[id].loggedMinutes).toBe(
            Math.max(local[id].loggedMinutes, incoming[id].loggedMinutes),
          )
        }
      }),
      { numRuns: 80 },
    )
  })

  it('does not un-complete a task the user already finished locally', async () => {
    const local = cartridges({ coding: { tasks: [{ ...task('t', 'ship it'), done: true }] } })
    const incoming = cartridges({ coding: { tasks: [{ ...task('t', 'ship it'), done: false }] } })
    const { merged } = await smartMerge(local, await asCard(incoming))
    expect(merged.coding.tasks).toEqual([{ ...task('t', 'ship it'), done: true }])
  })

  it('does not grow the scratchpad when the same incoming text is merged repeatedly', async () => {
    const local = cartridges({ coding: { scratchpad: 'mine' } })
    const card = await asCard(cartridges({ coding: { scratchpad: 'theirs' } }))

    let state = local
    for (let i = 0; i < 4; i++) state = (await smartMerge(state, card)).merged

    expect(state.coding.scratchpad).toBe(`mine${SCRATCHPAD_DIVIDER}theirs`)
  })
})