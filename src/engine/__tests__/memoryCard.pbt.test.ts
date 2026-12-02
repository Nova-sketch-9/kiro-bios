/**
 * memoryCard.pbt.test.ts
 * Property-Based Tests using Vitest + fast-check.
 *
 * Properties verified:
 * 1. Round-trip fidelity: deserialize(serialize(x)) deeply equals x.
 * 2. hashCartridges is deterministic: same input always produces same hash.
 * 3. Smart Merge invariants:
 *    a. Never drops tasks from either side.
 *    b. No duplicate task IDs in merged result.
 *    c. loggedMinutes ≥ Math.max(local, incoming).
 *    d. Merged hash is a valid 64-char hex string.
 * 4. Skyline bounds: minutesToTowerHeight ∈ [MIN, MAX] for any finite number.
 * 5. Skyline edge cases: 0, negative, NaN, Infinity → still bounded.
 */

import { describe, expect, it } from 'vitest'
import * as fc from 'fast-check'

import { deserialize, hashCartridges, serialize } from '../memoryCard'
import { smartMerge } from '../conflictResolver'
import {
  MAX_TOWER_HEIGHT,
  MIN_TOWER_HEIGHT,
  minutesToTowerHeight,
} from '../skylineMath'
import type { CartridgeId, CartridgeState, MemoryCardFile, TaskItem } from '../../types/bios'

// ---------------------------------------------------------------------------
// fast-check arbitraries
// ---------------------------------------------------------------------------

const cartridgeIdArb = fc.constantFrom<CartridgeId>(
  'coding', 'studying', 'youtube', 'gaming', 'work',
)

// Generate valid ISO dates by picking a millisecond offset from a known-good epoch.
// Using fc.date() risks generating "Invalid Date" edge cases in fast-check v4,
// so we generate via integer offsets instead.
const EPOCH_MS = new Date('2024-01-01T00:00:00.000Z').getTime()
const SIX_YEARS_MS = 6 * 365.25 * 24 * 60 * 60 * 1000

const isoDateArb = fc
  .integer({ min: 0, max: Math.floor(SIX_YEARS_MS) })
  .map((offset) => new Date(EPOCH_MS + offset).toISOString())

const taskItemArb: fc.Arbitrary<TaskItem> = fc.record({
  id: fc.uuid(),
  text: fc.string({ minLength: 1, maxLength: 120 }),
  done: fc.boolean(),
  source: fc.option(cartridgeIdArb, { nil: undefined }),
  createdAt: isoDateArb,
})

const savedLinkArb = fc.record({
  label: fc.string({ minLength: 1, maxLength: 60 }),
  url: fc.webUrl(),
})

const cartridgeStateArb = (id: CartridgeId): fc.Arbitrary<CartridgeState> =>
  fc.record({
    id: fc.constant(id),
    title: fc.string({ minLength: 1, maxLength: 40 }),
    loggedMinutes: fc.nat({ max: 100_000 }),
    scratchpad: fc.string({ maxLength: 2000 }),
    resumeBrief: fc.array(fc.string({ maxLength: 200 }), { maxLength: 3 }),
    savedLinks: fc.array(savedLinkArb, { maxLength: 10 }),
    localLaunchCmd: fc.option(
      fc.constantFrom<'vscode' | 'terminal' | 'steam' | 'browser'>(
        'vscode', 'terminal', 'steam', 'browser',
      ),
      { nil: undefined },
    ),
    tasks: fc.array(taskItemArb, { maxLength: 20 }),
    lastUpdated: isoDateArb,
  })

const allCartridgesArb: fc.Arbitrary<Record<CartridgeId, CartridgeState>> = fc
  .tuple(
    cartridgeStateArb('coding'),
    cartridgeStateArb('studying'),
    cartridgeStateArb('youtube'),
    cartridgeStateArb('gaming'),
    cartridgeStateArb('work'),
  )
  .map(([coding, studying, youtube, gaming, work]) => ({
    coding, studying, youtube, gaming, work,
  }))

const slotNameArb = fc.string({ minLength: 1, maxLength: 20 })

// ---------------------------------------------------------------------------
// 1. Round-trip serialization fidelity
// ---------------------------------------------------------------------------

describe('Round-trip serialization', () => {
  it('deserialize(serialize(x)) deeply equals x', async () => {
    await fc.assert(
      fc.asyncProperty(allCartridgesArb, slotNameArb, async (cartridges, slotName) => {
        const json = await serialize(cartridges, slotName, null)
        const restored = deserialize(json)

        // The rehydrated file should match the serialized one field-by-field
        // (exportedAt may differ if ran across a second boundary, so we compare
        //  the structural fields that must be stable)
        expect(restored.schemaVersion).toBe(1)
        expect(restored.slotName).toBe(slotName)
        expect(restored.parentHash).toBeNull()
        expect(restored.contentHash).toHaveLength(64)

        // Deep-equality on cartridges (the core payload)
        for (const id of Object.keys(cartridges) as CartridgeId[]) {
          expect(restored.cartridges[id]).toEqual(cartridges[id])
        }
      }),
      { numRuns: 50 },
    )
  })

  it('hashCartridges is deterministic (same input → same hash)', async () => {
    await fc.assert(
      fc.asyncProperty(allCartridgesArb, async (cartridges) => {
        const h1 = await hashCartridges(cartridges)
        const h2 = await hashCartridges(cartridges)
        expect(h1).toBe(h2)
        expect(h1).toHaveLength(64)
        expect(h1).toMatch(/^[0-9a-f]{64}$/)
      }),
      { numRuns: 50 },
    )
  })

  it('different cartridge data produces different hashes', async () => {
    await fc.assert(
      fc.asyncProperty(
        allCartridgesArb,
        fc.string({ minLength: 1, maxLength: 10 }),
        async (cartridges, suffix) => {
          const h1 = await hashCartridges(cartridges)
          // Modify one cartridge's scratchpad
          const modified: Record<CartridgeId, CartridgeState> = {
            ...cartridges,
            coding: { ...cartridges.coding, scratchpad: cartridges.coding.scratchpad + suffix },
          }
          const h2 = await hashCartridges(modified)
          // With overwhelming probability hashes differ (unless suffix is empty — but minLength: 1)
          expect(h1).not.toBe(h2)
        },
      ),
      { numRuns: 30 },
    )
  })
})

// ---------------------------------------------------------------------------
// 2. Smart Merge invariants
// ---------------------------------------------------------------------------

describe('Smart Merge invariants', () => {
  /**
   * Build a minimal valid MemoryCardFile from cartridges (without real hash
   * verification, just for merge testing).
   */
  async function buildFile(
    cartridges: Record<CartridgeId, CartridgeState>,
  ): Promise<MemoryCardFile> {
    const hash = await hashCartridges(cartridges)
    return {
      schemaVersion: 1,
      slotName: 'TEST',
      exportedAt: new Date().toISOString(),
      contentHash: hash,
      parentHash: null,
      cartridges,
    }
  }

  it('never drops tasks from either side', async () => {
    await fc.assert(
      fc.asyncProperty(allCartridgesArb, allCartridgesArb, async (localC, incomingC) => {
        const incomingFile = await buildFile(incomingC)
        const { merged } = await smartMerge(localC, incomingFile)

        for (const id of Object.keys(localC) as CartridgeId[]) {
          const localTasks = localC[id].tasks
          const mergedTasks = merged[id]?.tasks ?? []
          const mergedIds = new Set(mergedTasks.map((t) => t.id))

          for (const task of localTasks) {
            expect(mergedIds.has(task.id)).toBe(true)
          }

          const incomingTasks = incomingC[id]?.tasks ?? []
          for (const task of incomingTasks) {
            expect(mergedIds.has(task.id)).toBe(true)
          }
        }
      }),
      { numRuns: 40 },
    )
  })

  it('no duplicate task IDs in merged result', async () => {
    await fc.assert(
      fc.asyncProperty(allCartridgesArb, allCartridgesArb, async (localC, incomingC) => {
        const incomingFile = await buildFile(incomingC)
        const { merged } = await smartMerge(localC, incomingFile)

        for (const id of Object.keys(merged) as CartridgeId[]) {
          const tasks = merged[id]?.tasks ?? []
          const ids = tasks.map((t) => t.id)
          const unique = new Set(ids)
          expect(unique.size).toBe(ids.length)
        }
      }),
      { numRuns: 40 },
    )
  })

  it('loggedMinutes ≥ Math.max(local, incoming) after merge', async () => {
    await fc.assert(
      fc.asyncProperty(allCartridgesArb, allCartridgesArb, async (localC, incomingC) => {
        const incomingFile = await buildFile(incomingC)
        const { merged } = await smartMerge(localC, incomingFile)

        for (const id of Object.keys(merged) as CartridgeId[]) {
          const localMin = localC[id]?.loggedMinutes ?? 0
          const incomingMin = incomingC[id]?.loggedMinutes ?? 0
          expect(merged[id].loggedMinutes).toBeGreaterThanOrEqual(
            Math.max(localMin, incomingMin),
          )
        }
      }),
      { numRuns: 40 },
    )
  })

  it('merged contentHash is a valid 64-char lowercase hex string', async () => {
    await fc.assert(
      fc.asyncProperty(allCartridgesArb, allCartridgesArb, async (localC, incomingC) => {
        const incomingFile = await buildFile(incomingC)
        const { newHash } = await smartMerge(localC, incomingFile)
        expect(newHash).toHaveLength(64)
        expect(newHash).toMatch(/^[0-9a-f]{64}$/)
      }),
      { numRuns: 40 },
    )
  })
})

// ---------------------------------------------------------------------------
// 3. Skyline height bounds
// ---------------------------------------------------------------------------

describe('Skyline height bounds', () => {
  it('height is always within [MIN, MAX] for any finite non-negative number', () => {
    fc.assert(
      fc.property(fc.nat({ max: 1_000_000 }), (minutes) => {
        const h = minutesToTowerHeight(minutes)
        expect(Number.isFinite(h)).toBe(true)
        expect(h).toBeGreaterThanOrEqual(MIN_TOWER_HEIGHT)
        expect(h).toBeLessThanOrEqual(MAX_TOWER_HEIGHT)
      }),
      { numRuns: 1000 },
    )
  })

  it('height is bounded for extremely large values (up to 10M minutes)', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 100_000, max: 10_000_000 }),
        (minutes) => {
          const h = minutesToTowerHeight(minutes)
          expect(h).toBeLessThanOrEqual(MAX_TOWER_HEIGHT)
          expect(h).toBeGreaterThanOrEqual(MIN_TOWER_HEIGHT)
        },
      ),
      { numRuns: 200 },
    )
  })

  it('edge cases: 0, negative, NaN, Infinity → MIN_TOWER_HEIGHT or clamped', () => {
    for (const edge of [0, -1, -999, NaN, Infinity, -Infinity]) {
      const h = minutesToTowerHeight(edge)
      expect(Number.isFinite(h)).toBe(true)
      expect(h).toBeGreaterThanOrEqual(MIN_TOWER_HEIGHT)
      expect(h).toBeLessThanOrEqual(MAX_TOWER_HEIGHT)
    }
  })

  it('height is monotonically non-decreasing with more minutes', () => {
    fc.assert(
      fc.property(
        fc.nat({ max: 50_000 }),
        fc.nat({ max: 50_000 }),
        (a, b) => {
          const lo = Math.min(a, b)
          const hi = Math.max(a, b)
          expect(minutesToTowerHeight(lo)).toBeLessThanOrEqual(minutesToTowerHeight(hi))
        },
      ),
      { numRuns: 500 },
    )
  })
})
