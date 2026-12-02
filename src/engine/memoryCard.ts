/**
 * memoryCard.ts
 * Pure, side-effect-free Memory Card serialization and hashing engine.
 *
 * All functions are synchronous-compatible wrappers over async crypto.subtle so
 * callers can await them. They run identically in a browser and in Vitest's
 * Node environment (Node 18+ ships crypto.subtle globally).
 */

import type { CartridgeId, CartridgeState, MemoryCardFile } from '../types/bios'
import { CartridgeIdSchema, MemoryCardFileSchema } from '../types/bios'

// ---------------------------------------------------------------------------
// Internal helpers
// ---------------------------------------------------------------------------

/**
 * Produces a canonical, deterministic JSON string of the cartridge map.
 * Keys are sorted so the same logical state always yields the same bytes.
 */
function canonicalCartridgeJSON(
  cartridges: Record<CartridgeId, CartridgeState>,
): string {
  const orderedIds = CartridgeIdSchema.options.slice().sort()
  const ordered: Partial<Record<CartridgeId, CartridgeState>> = {}
  for (const id of orderedIds) {
    if (cartridges[id]) ordered[id] = cartridges[id]
  }
  // Deep-sort task arrays by id so order doesn't affect hash
  const stable = JSON.parse(JSON.stringify(ordered)) as Record<string, CartridgeState>
  for (const key of Object.keys(stable)) {
    stable[key].tasks = [...stable[key].tasks].sort((a, b) =>
      a.id.localeCompare(b.id),
    )
  }
  return JSON.stringify(stable)
}

/**
 * SHA-256 over a UTF-8 string.  Uses the Web Crypto API available in both
 * browsers (window.crypto.subtle) and Node 18+ (globalThis.crypto.subtle).
 */
export async function sha256Hex(input: string): Promise<string> {
  const encoder = new TextEncoder()
  const data = encoder.encode(input)
  const hashBuffer = await globalThis.crypto.subtle.digest('SHA-256', data)
  const hashArray = Array.from(new Uint8Array(hashBuffer))
  return hashArray.map((b) => b.toString(16).padStart(2, '0')).join('')
}

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

/**
 * Compute the deterministic SHA-256 content hash for a cartridge map.
 * This is what gets stored in MemoryCardFile.contentHash.
 */
export async function hashCartridges(
  cartridges: Record<CartridgeId, CartridgeState>,
): Promise<string> {
  return sha256Hex(canonicalCartridgeJSON(cartridges))
}

/**
 * Serialize a complete MemoryCardFile to a JSON string ready for disk / download.
 * Automatically computes contentHash from the current cartridges.
 */
export async function serialize(
  cartridges: Record<CartridgeId, CartridgeState>,
  slotName: string,
  parentHash: string | null = null,
): Promise<string> {
  const contentHash = await hashCartridges(cartridges)
  const file: MemoryCardFile = {
    schemaVersion: 1,
    slotName,
    exportedAt: new Date().toISOString(),
    contentHash,
    parentHash,
    cartridges,
  }
  return JSON.stringify(file, null, 2)
}

/**
 * Deserialize + Zod-validate a raw JSON string from a .kiromc file.
 * Throws a ZodError (or SyntaxError) on invalid input — callers must handle.
 */
export function deserialize(raw: string): MemoryCardFile {
  const parsed: unknown = JSON.parse(raw)
  return MemoryCardFileSchema.parse(parsed)
}

/**
 * Verify that the contentHash stored in a file matches a freshly-computed hash
 * over its cartridges.  Returns true if the file is intact.
 */
export async function verifyIntegrity(file: MemoryCardFile): Promise<boolean> {
  const expected = await hashCartridges(file.cartridges)
  return expected === file.contentHash
}
