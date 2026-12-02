/**
 * useBiosStore.ts
 * Zustand finite state machine for KIRO-BIOS.
 *
 * States:  IDLE → BOOTING → ACTIVE → (IDLE | CORRUPTED)
 *                                      CORRUPTED → IDLE (after resolution)
 *
 * Guards:
 * 1. Attempting to boot GAMING while CODING or STUDYING has an active timer
 *    → forces CORRUPTED with reason "ACTIVE_SESSION_GUARD".
 * 2. Importing a .kiromc whose contentHash fails verification
 *    → forces CORRUPTED with reason "HASH_MISMATCH".
 */

import { create } from 'zustand'
import type { CartridgeId, CartridgeState, BiosVisualState, MemoryCardFile } from '../types/bios'
import { deserialize, hashCartridges, serialize, verifyIntegrity } from '../engine/memoryCard'
import { detectConflict, rollbackToSnapshot, smartMerge } from '../engine/conflictResolver'
import { seedCartridges } from '../lib/seedData'

// ---------------------------------------------------------------------------
// State shape
// ---------------------------------------------------------------------------

export type CorruptedReason =
  | 'HASH_MISMATCH'
  | 'PARENT_MISMATCH'
  | 'ACTIVE_SESSION_GUARD'
  | null

export interface BiosState {
  // --- Visual state machine ---
  visualState: BiosVisualState
  activeCartridgeId: CartridgeId | null

  // --- Cartridge data ---
  cartridges: Record<CartridgeId, CartridgeState>
  slotName: string

  // --- Focus timer (seconds) ---
  focusSeconds: number
  timerRunning: boolean

  // --- Corrupted state ---
  corruptedReason: CorruptedReason
  pendingImport: MemoryCardFile | null   // held during CORRUPTED resolution

  // --- Rollback history (most-recent last) ---
  rollbackHistory: MemoryCardFile[]

  // --- UI helpers ---
  quickMenuOpen: boolean
  audioMuted: boolean

  // --- Actions ---
  selectCartridge: (id: CartridgeId) => void
  confirmBoot: () => void
  suspendCartridge: () => Promise<void>
  tickTimer: () => void
  stopTimer: () => void

  importMemoryCard: (raw: string) => Promise<void>
  resolveConflict: (action: 'overwrite' | 'merge' | 'cancel') => Promise<void>
  rollback: () => void

  updateScratchpad: (cartridgeId: CartridgeId, text: string) => void
  updateTasks: (cartridgeId: CartridgeId, tasks: CartridgeState['tasks']) => void

  toggleQuickMenu: () => void
  toggleAudio: () => void
  resetToIdle: () => void
}

// ---------------------------------------------------------------------------
// Store
// ---------------------------------------------------------------------------

export const useBiosStore = create<BiosState>((set, get) => ({
  // ---- Initial state ----
  visualState: 'IDLE',
  activeCartridgeId: null,
  cartridges: { ...seedCartridges },
  slotName: 'SLOT_A',
  focusSeconds: 0,
  timerRunning: false,
  corruptedReason: null,
  pendingImport: null,
  rollbackHistory: [],
  quickMenuOpen: false,
  audioMuted: false,

  // -------------------------------------------------------------------------
  // Cartridge lifecycle
  // -------------------------------------------------------------------------

  /**
   * Highlight a cartridge tile (moves selector, doesn't boot yet).
   */
  selectCartridge: (id) => {
    set({ activeCartridgeId: id })
  },

  /**
   * Boot the currently-selected cartridge.
   * Guard: gaming cannot boot if coding/studying timer is running.
   */
  confirmBoot: () => {
    const { activeCartridgeId, timerRunning, visualState } = get()
    if (!activeCartridgeId || visualState !== 'IDLE') return

    // Active-session guard
    if (activeCartridgeId === 'gaming' && timerRunning) {
      const { activeCartridgeId: current } = get()
      if (current === 'coding' || current === 'studying') {
        set({ visualState: 'CORRUPTED', quickMenuOpen: false, corruptedReason: 'ACTIVE_SESSION_GUARD' })
        return
      }
    }

    // Check if the currently running timer belongs to coding/studying
    const { activeCartridgeId: runningId } = get()
    if (
      activeCartridgeId === 'gaming' &&
      timerRunning &&
      (runningId === 'coding' || runningId === 'studying')
    ) {
      set({ visualState: 'CORRUPTED', quickMenuOpen: false, corruptedReason: 'ACTIVE_SESSION_GUARD' })
      return
    }

    // The Quick Menu must never sit on top of the boot transition.
    set({ visualState: 'BOOTING', quickMenuOpen: false })

    // After 900ms transition → ACTIVE
    setTimeout(() => {
      set((s) => ({
        visualState: 'ACTIVE',
        timerRunning: true,
        focusSeconds: 0,
        activeCartridgeId,
        cartridges: {
          ...s.cartridges,
          [activeCartridgeId]: {
            ...s.cartridges[activeCartridgeId],
            lastUpdated: new Date().toISOString(),
          },
        },
      }))
    }, 900)
  },

  /** @internal update lastUpdated on boot */
  _touchLastUpdated: async (
    id: CartridgeId,
    _cartridges: Record<CartridgeId, CartridgeState>,
  ) => {
    set((s) => ({
      cartridges: {
        ...s.cartridges,
        [id]: { ...s.cartridges[id], lastUpdated: new Date().toISOString() },
      },
    }))
  },

  /**
   * Clean suspend: snapshot .kiromc, flush timer minutes, return to IDLE.
   */
  suspendCartridge: async () => {
    const { activeCartridgeId, cartridges, focusSeconds, slotName, rollbackHistory } = get()
    if (!activeCartridgeId) return

    // Flush timer minutes into loggedMinutes
    const additionalMinutes = Math.floor(focusSeconds / 60)
    const updatedCartridges: Record<CartridgeId, CartridgeState> = {
      ...cartridges,
      [activeCartridgeId]: {
        ...cartridges[activeCartridgeId],
        loggedMinutes: cartridges[activeCartridgeId].loggedMinutes + additionalMinutes,
        lastUpdated: new Date().toISOString(),
      },
    }

    // Build snapshot for rollback history
    const currentHash = await hashCartridges(updatedCartridges)
    const previousSnapshot: MemoryCardFile | undefined =
      rollbackHistory.length > 0
        ? rollbackHistory[rollbackHistory.length - 1]
        : undefined
    const parentHash = previousSnapshot?.contentHash ?? null

    const snapshotJson = await serialize(updatedCartridges, slotName, parentHash)
    const snapshot = JSON.parse(snapshotJson) as MemoryCardFile

    set({
      visualState: 'IDLE',
      activeCartridgeId: null,
      timerRunning: false,
      focusSeconds: 0,
      cartridges: updatedCartridges,
      rollbackHistory: [...rollbackHistory, snapshot],
    })

    void currentHash // consumed above
  },

  // -------------------------------------------------------------------------
  // Focus timer
  // -------------------------------------------------------------------------

  tickTimer: () => {
    set((s) => ({ focusSeconds: s.focusSeconds + 1 }))
  },

  stopTimer: () => {
    set({ timerRunning: false })
  },

  // -------------------------------------------------------------------------
  // Memory Card import / conflict resolution
  // -------------------------------------------------------------------------

  /**
   * Import a raw .kiromc JSON string.
   * Runs Zod validation → integrity check → conflict detection.
   */
  importMemoryCard: async (raw: string) => {
    let incoming: MemoryCardFile
    try {
      incoming = deserialize(raw)
    } catch {
      // Invalid schema — treat as corrupted
      set({ visualState: 'CORRUPTED', quickMenuOpen: false, corruptedReason: 'HASH_MISMATCH', pendingImport: null })
      return
    }

    const { cartridges } = get()

    // 1. Structural integrity: does the file's own hash check out?
    const intact = await verifyIntegrity(incoming)
    if (!intact) {
      set({
        visualState: 'CORRUPTED', quickMenuOpen: false,
        corruptedReason: 'HASH_MISMATCH',
        pendingImport: incoming,
      })
      return
    }

    // 2. Conflict with local state?
    const diff = await detectConflict(cartridges, incoming)
    if (diff.kind !== 'NO_CONFLICT') {
      set({
        visualState: 'CORRUPTED', quickMenuOpen: false,
        corruptedReason: diff.kind,
        pendingImport: incoming,
      })
      return
    }

    // No conflict — apply directly
    set({
      cartridges: incoming.cartridges as Record<CartridgeId, CartridgeState>,
      slotName: incoming.slotName,
      corruptedReason: null,
      pendingImport: null,
    })
  },

  /**
   * Resolve a conflict while in CORRUPTED state.
   * [Y] overwrite | [N] merge | [Esc] cancel
   */
  resolveConflict: async (action) => {
    const { pendingImport, cartridges, slotName, rollbackHistory } = get()

    if (action === 'cancel' || !pendingImport) {
      set({ visualState: 'IDLE', corruptedReason: null, pendingImport: null })
      return
    }

    if (action === 'overwrite') {
      // Snapshot current state before overwriting for rollback
      const snapshotJson = await serialize(cartridges, slotName, null)
      const snapshot = JSON.parse(snapshotJson) as MemoryCardFile

      set({
        cartridges: pendingImport.cartridges as Record<CartridgeId, CartridgeState>,
        slotName: pendingImport.slotName,
        rollbackHistory: [...rollbackHistory, snapshot],
        visualState: 'IDLE',
        corruptedReason: null,
        pendingImport: null,
      })
      return
    }

    if (action === 'merge') {
      const { merged } = await smartMerge(cartridges, pendingImport)

      set({
        cartridges: merged,
        visualState: 'IDLE',
        corruptedReason: null,
        pendingImport: null,
      })
    }
  },

  /**
   * 1-click rollback: restores the most-recent snapshot from rollback history.
   */
  rollback: () => {
    const { rollbackHistory } = get()
    const snapshot = rollbackToSnapshot(rollbackHistory)
    if (!snapshot) return

    set({
      cartridges: snapshot.cartridges as Record<CartridgeId, CartridgeState>,
      slotName: snapshot.slotName,
      rollbackHistory: rollbackHistory.slice(0, -1),
      visualState: 'IDLE',
    })
  },

  // -------------------------------------------------------------------------
  // Per-cartridge mutations
  // -------------------------------------------------------------------------

  updateScratchpad: (cartridgeId, text) => {
    set((s) => ({
      cartridges: {
        ...s.cartridges,
        [cartridgeId]: {
          ...s.cartridges[cartridgeId],
          scratchpad: text,
          lastUpdated: new Date().toISOString(),
        },
      },
    }))
  },

  updateTasks: (cartridgeId, tasks) => {
    set((s) => ({
      cartridges: {
        ...s.cartridges,
        [cartridgeId]: {
          ...s.cartridges[cartridgeId],
          tasks,
          lastUpdated: new Date().toISOString(),
        },
      },
    }))
  },

  // -------------------------------------------------------------------------
  // UI toggles
  // -------------------------------------------------------------------------

  // Closing is always allowed. Opening is refused while a blocking modal
  // (BOOTING / CORRUPTED) owns the screen, so the drawer can never cover it.
  toggleQuickMenu: () =>
    set((s) => {
      const modalActive = s.visualState === 'CORRUPTED' || s.visualState === 'BOOTING'
      if (!s.quickMenuOpen && modalActive) return s
      return { quickMenuOpen: !s.quickMenuOpen }
    }),
  toggleAudio: () => set((s) => ({ audioMuted: !s.audioMuted })),
  resetToIdle: () =>
    set({
      visualState: 'IDLE',
      corruptedReason: null,
      pendingImport: null,
      timerRunning: false,
      focusSeconds: 0,
    }),
}))
