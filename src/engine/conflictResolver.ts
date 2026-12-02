/**
 * conflictResolver.ts
 * Deterministic diff detection, Smart Merge, and 1-click rollback.
 *
 * All functions are pure and side-effect-free. They operate on plain data
 * objects and return new objects — they never mutate inputs.
 */

import type { CartridgeId, CartridgeState, MemoryCardFile, TaskItem } from '../types/bios'
import { hashCartridges } from './memoryCard'

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export type ConflictKind =
  | 'HASH_MISMATCH'      // contentHash in file doesn't match locally-computed hash
  | 'PARENT_MISMATCH'    // parentHash doesn't match either local hash or parent hash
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
 * Returns a DiffResult describing the conflict (or lack thereof).
 */
export async function detectConflict(
  localCartridges: Record<CartridgeId, CartridgeState>,
  incoming: MemoryCardFile,
): Promise<DiffResult> {
  const localHash = await hashCartridges(localCartridges)
  const incomingHash = incoming.contentHash

  // No conflict: hashes agree (identical state) or incoming descends from local
  if (localHash === incomingHash || incoming.parentHash === localHash) {
    return { kind: 'NO_CONFLICT', localHash, incomingHash, parentHash: incoming.parentHash }
  }

  return { kind: 'HASH_MISMATCH', localHash, incomingHash, parentHash: incoming.parentHash }
}

// ---------------------------------------------------------------------------
// Smart Merge helpers
// ---------------------------------------------------------------------------

/**
 * Merge two task arrays:
 * - Union by id: every task from both sides is kept exactly once.
 * - If a task id appears in both sides, the "done" state from the more-recent
 *   createdAt timestamp wins (or the incoming wins on a tie — always deterministic).
 * - Order: local tasks first, then novel incoming tasks appended.
 */
function mergeTasks(local: TaskItem[], incoming: TaskItem[]): TaskItem[] {
  const merged = new Map<string, TaskItem>()

  for (const task of local) {
    merged.set(task.id, task)
  }

  for (const task of incoming) {
    const existing = merged.get(task.id)
    if (!existing) {
      merged.set(task.id, task)
    } else {
      // Keep the version whose createdAt is more recent; incoming wins on tie
      const existingTime = new Date(existing.createdAt).getTime()
      const incomingTime = new Date(task.createdAt).getTime()
      if (incomingTime >= existingTime) {
        merged.set(task.id, task)
      }
    }
  }

  return Array.from(merged.values())
}

const SCRATCHPAD_DIVIDER =
  '\n\n--- [Smart Merge: divergent content below] ---\n\n'

/**
 * Merge two CartridgeState objects:
 * - loggedMinutes: Math.max (never lose time)
 * - tasks: lossless union by id (no duplicates)
 * - scratchpad: concatenate with divider if divergent
 * - resumeBrief: take incoming (fresher)
 * - savedLinks: union by url
 * - lastUpdated: take whichever is more recent
 */
function mergeCartridge(
  local: CartridgeState,
  incoming: CartridgeState,
): CartridgeState {
  const loggedMinutes = Math.max(local.loggedMinutes, incoming.loggedMinutes)

  const tasks = mergeTasks(local.tasks, incoming.tasks)

  const scratchpad =
    local.scratchpad === incoming.scratchpad
      ? local.scratchpad
      : local.scratchpad + SCRATCHPAD_DIVIDER + incoming.scratchpad

  // Union savedLinks by URL
  const linkMap = new Map(local.savedLinks.map((l) => [l.url, l]))
  for (const link of incoming.savedLinks) {
    if (!linkMap.has(link.url)) linkMap.set(link.url, link)
  }
  const savedLinks = Array.from(linkMap.values())

  const lastUpdated =
    new Date(local.lastUpdated).getTime() >=
    new Date(incoming.lastUpdated).getTime()
      ? local.lastUpdated
      : incoming.lastUpdated

  return {
    ...local,
    loggedMinutes,
    tasks,
    scratchpad,
    savedLinks,
    resumeBrief: incoming.resumeBrief.length > 0
      ? incoming.resumeBrief
      : local.resumeBrief,
    lastUpdated,
  }
}

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

/**
 * Smart Merge: produce a new cartridge map that is the lossless union of
 * local and incoming. Never drops tasks, never duplicates IDs, always
 * takes Math.max of loggedMinutes.
 *
 * Returns the merged cartridges AND the new contentHash.
 */
export async function smartMerge(
  localCartridges: Record<CartridgeId, CartridgeState>,
  incoming: MemoryCardFile,
): Promise<{ merged: Record<CartridgeId, CartridgeState>; newHash: string }> {
  const merged = { ...localCartridges }

  const ids = Object.keys(incoming.cartridges) as CartridgeId[]
  for (const id of ids) {
    const incomingCartridge = incoming.cartridges[id]
    if (!incomingCartridge) continue

    const localCartridge = merged[id]
    if (localCartridge) {
      merged[id] = mergeCartridge(localCartridge, incomingCartridge)
    } else {
      merged[id] = incomingCartridge
    }
  }

  const newHash = await hashCartridges(merged)
  return { merged, newHash }
}

/**
 * Rollback: returns the cartridges from the most-recent snapshot in the
 * rollback stack, or null if the stack is empty.
 *
 * The caller is responsible for maintaining the rollback history stack
 * (see useBiosStore.ts). This function is kept here for testability.
 */
export function rollbackToSnapshot(
  history: MemoryCardFile[],
): MemoryCardFile | null {
  if (history.length === 0) return null
  return history[history.length - 1]
}
