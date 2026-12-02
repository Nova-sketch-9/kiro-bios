/**
 * conflictResolver.ts
 * Deterministic diff detection, Smart Merge, and 1-click rollback.
 *
 * All functions are pure and side-effect-free. They operate on plain data
 * objects and return new objects. They never mutate inputs.
 *
 * Merge input should come from inspectAndValidateImport().sanitizedCard so that
 * imported data has already passed the strict schema, integrity check and sanitizer.
 */

import type { CartridgeId, CartridgeState, MemoryCardFile, TaskItem } from '../types/bios'
import { hashCartridges } from './memoryCard'

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export type ConflictKind =
  | 'HASH_MISMATCH'      // incoming state diverges from the local state
  | 'PARENT_MISMATCH'    // reserved: version chain mismatch
  | 'NO_CONFLICT'

export interface DiffResult {
  kind: ConflictKind
  localHash: string
  incomingHash: string
  parentHash: string | null
}

// ---------------------------------------------------------------------------
// Diff detection
// ---------------------------------------------------------------------------

/**
 * Compare a locally-held cartridge map against an incoming .kiromc file.
 * No conflict when the hashes agree (identical state) or the incoming card
 * descends directly from the local state (parentHash === localHash).
 */
export async function detectConflict(
  localCartridges: Record<CartridgeId, CartridgeState>,
  incoming: MemoryCardFile,
): Promise<DiffResult> {
  const localHash = await hashCartridges(localCartridges)
  const incomingHash = incoming.contentHash

  if (localHash === incomingHash || incoming.parentHash === localHash) {
    return { kind: 'NO_CONFLICT', localHash, incomingHash, parentHash: incoming.parentHash }
  }

  return { kind: 'HASH_MISMATCH', localHash, incomingHash, parentHash: incoming.parentHash }
}

// ---------------------------------------------------------------------------
// Smart Merge helpers
// ---------------------------------------------------------------------------

/**
 * Resolve one task id that exists on both sides.
 *  - Text/metadata come from the more recent createdAt (incoming wins a tie).
 *  - done is OR-ed: completing a task on either side is never undone by a merge.
 */
function mergeTask(existing: TaskItem, incoming: TaskItem): TaskItem {
  const incomingIsNewer = Date.parse(incoming.createdAt) >= Date.parse(existing.createdAt)
  const base = incomingIsNewer ? incoming : existing
  return { ...base, done: existing.done || incoming.done }
}

/**
 * Union of two task arrays by id: every task from both sides is kept exactly once.
 * Order: local tasks first, then novel incoming tasks appended.
 */
function mergeTasks(local: TaskItem[], incoming: TaskItem[]): TaskItem[] {
  const merged = new Map<string, TaskItem>()

  for (const task of local) merged.set(task.id, task)

  for (const task of incoming) {
    const existing = merged.get(task.id)
    merged.set(task.id, existing ? mergeTask(existing, task) : task)
  }

  return Array.from(merged.values())
}

export const SCRATCHPAD_DIVIDER = '\n\n--- [Smart Merge: divergent content below] ---\n\n'

/**
 * Keep the local scratchpad as is and append only the incoming segments that are
 * not already present. Idempotent: merging the same incoming text again changes
 * nothing, so repeated merges cannot grow the scratchpad.
 */
function mergeScratchpads(local: string, incoming: string): string {
  if (local === incoming) return local

  const present = new Set(local.split(SCRATCHPAD_DIVIDER))
  const missing = incoming
    .split(SCRATCHPAD_DIVIDER)
    .filter((segment) => segment.length > 0 && !present.has(segment))

  if (missing.length === 0) return local
  return local === ''
    ? missing.join(SCRATCHPAD_DIVIDER)
    : [local, ...missing].join(SCRATCHPAD_DIVIDER)
}

/**
 * Merge two CartridgeState objects:
 * - loggedMinutes: Math.max (never lose time)
 * - tasks: lossless union by id (no duplicates)
 * - scratchpad: local text plus any missing incoming segments, joined by a divider
 * - resumeBrief: take incoming when present (fresher)
 * - savedLinks: union by url
 * - lastUpdated: whichever is more recent
 */
function mergeCartridge(local: CartridgeState, incoming: CartridgeState): CartridgeState {
  const linkMap = new Map(local.savedLinks.map((l) => [l.url, l]))
  for (const link of incoming.savedLinks) {
    if (!linkMap.has(link.url)) linkMap.set(link.url, link)
  }

  const lastUpdated =
    Date.parse(local.lastUpdated) >= Date.parse(incoming.lastUpdated)
      ? local.lastUpdated
      : incoming.lastUpdated

  return {
    ...local,
    loggedMinutes: Math.max(local.loggedMinutes, incoming.loggedMinutes),
    tasks: mergeTasks(local.tasks, incoming.tasks),
    scratchpad: mergeScratchpads(local.scratchpad, incoming.scratchpad),
    savedLinks: Array.from(linkMap.values()),
    resumeBrief: incoming.resumeBrief.length > 0 ? incoming.resumeBrief : local.resumeBrief,
    lastUpdated,
  }
}

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

/**
 * Smart Merge: produce a new cartridge map that is the lossless union of local
 * and incoming. Never drops tasks, never duplicates ids, takes Math.max of
 * loggedMinutes. Idempotent: smartMerge(smartMerge(a, b), b) equals smartMerge(a, b).
 */
export async function smartMerge(
  localCartridges: Record<CartridgeId, CartridgeState>,
  incoming: MemoryCardFile,
): Promise<{ merged: Record<CartridgeId, CartridgeState>; newHash: string }> {
  const merged = { ...localCartridges }

  for (const id of Object.keys(incoming.cartridges) as CartridgeId[]) {
    const incomingCartridge = incoming.cartridges[id]
    if (!incomingCartridge) continue

    const localCartridge = merged[id]
    merged[id] = localCartridge ? mergeCartridge(localCartridge, incomingCartridge) : incomingCartridge
  }

  return { merged, newHash: await hashCartridges(merged) }
}

/**
 * Rollback: returns the most recent snapshot in the rollback stack, or null when
 * the stack is empty. The caller owns the history stack (see useBiosStore.ts).
 */
export function rollbackToSnapshot(history: MemoryCardFile[]): MemoryCardFile | null {
  if (history.length === 0) return null
  return history[history.length - 1]
}