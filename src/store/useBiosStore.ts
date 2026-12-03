/**
 * useBiosStore.ts
 * Zustand finite state machine for KIRO-BIOS.
 *
 * Visual states:  IDLE -> BOOTING -> ACTIVE -> IDLE
 *                 any  -> CORRUPTED (conflict / rejected import) -> back to where it came from
 *
 * Import pipeline (trust boundary, see engine/memoryCard.ts):
 *   importMemoryCard(raw)
 *     -> inspectRawCardInput()               size, envelope check, or plain inspection
 *        ok:false         -> State D with the exact reason. NOTHING in the workspace changes.
 *        NEEDS_PASSPHRASE -> pendingUnlock (passphrase step inside the Clean Boot modal)
 *        ok:true          -> pendingCleanBoot (Clean Boot Protocol modal). NOTHING is applied yet.
 *   unlockImport(passphrase)
 *     -> decryptAndInspectImport()           AES-256-GCM decrypt, then the same inspection
 *        wrong passphrase -> inline error, still locked, workspace untouched
 *   confirmCleanBoot()
 *     -> detectConflict(local, sanitizedCard)
 *        NO_CONFLICT   -> snapshot current state, apply the sanitized card
 *        HASH_MISMATCH -> State D: [Y] Overwrite / [N] Smart Merge / [Esc] Cancel
 *                         (always using the SANITIZED card, never the raw file)
 *
 * serialize() is used here ONLY for internal, lossless rollback snapshots.
 * Anything shared with the outside world goes through exportSafeMemoryCard().
 */

import { create } from 'zustand'
import type {
  CartridgeId,
  CartridgeState,
  BiosVisualState,
  EncryptedMemoryCard,
  MemoryCardFile,
} from '../types/bios'
import { serialize } from '../engine/memoryCard'
import { decryptAndInspectImport, inspectRawCardInput } from '../engine/cryptoCard'
import type { ImportErrorCode, ImportInspectionOk } from '../engine/memoryCard'
import { detectConflict, rollbackToSnapshot, smartMerge } from '../engine/conflictResolver'
import { seedCartridges } from '../lib/seedData'

// ---------------------------------------------------------------------------
// State shape
// ---------------------------------------------------------------------------

export type CorruptedReason =
  | 'HASH_MISMATCH'
  | 'PARENT_MISMATCH'
  | 'ACTIVE_SESSION_GUARD'
  | 'IMPORT_REJECTED'
  | null

/** Why an imported file was refused. The workspace was not touched. */
export interface ImportRejection {
  errorCode: ImportErrorCode
  message: string
  /** File name or demo label, for display. */
  source: string
}

/** A validated + sanitized import waiting for the user's decision. */
export interface CleanBootRequest {
  inspection: ImportInspectionOk
  payloadBytes: number
  source: string
  /** Set when the card was AES-256-GCM encrypted and has been successfully decrypted. */
  decryption: { iterations: number } | null
}

/** A locked .kiromc waiting for its passphrase. Holds only the (non-secret) envelope. */
export interface PendingUnlock {
  envelope: EncryptedMemoryCard
  payloadBytes: number
  source: string
  /** Inline error from the last failed attempt; the workspace has not been touched. */
  error: string | null
}

export interface BiosState {
  // --- Visual state machine ---
  visualState: BiosVisualState
  /** Focused tile on Home, and the running cartridge while ACTIVE. */
  activeCartridgeId: CartridgeId | null
  /** Where to go back to when State D is dismissed. */
  returnState: 'IDLE' | 'ACTIVE'

  // --- Cartridge data ---
  cartridges: Record<CartridgeId, CartridgeState>
  slotName: string

  // --- Focus timer (seconds) ---
  focusSeconds: number
  timerRunning: boolean

  // --- Corrupted state ---
  corruptedReason: CorruptedReason
  /** Sanitized card held while the user resolves a conflict. */
  pendingImport: MemoryCardFile | null
  importRejection: ImportRejection | null

  // --- Clean Boot Protocol ---
  pendingCleanBoot: CleanBootRequest | null
  pendingUnlock: PendingUnlock | null

  // --- Rollback history (most-recent last) ---
  rollbackHistory: MemoryCardFile[]

  // --- Explicit save-point model ---
  /**
   * True after a user edit (scratchpad, tasks, confirmed extracted tasks) that has not
   * been written to a .kiromc yet. The workspace lives in memory only, so this drives the
   * unsaved indicator and the beforeunload prompt. Cleared by markSaved() after a
   * successful export, and by restoring an imported card.
   */
  hasUnsavedChanges: boolean

  // --- UI helpers ---
  quickMenuOpen: boolean
  audioMuted: boolean
  /** Opt-in. Local Smart Extract is the default; cloud AI only when this is on AND the server allows it. */
  cloudAiOptIn: boolean

  // --- Actions ---
  selectCartridge: (id: CartridgeId) => void
  confirmBoot: () => void
  suspendCartridge: () => Promise<void>
  tickTimer: () => void
  stopTimer: () => void

  importMemoryCard: (raw: string, source?: string) => Promise<void>
  confirmCleanBoot: () => Promise<void>
  cancelCleanBoot: () => void
  unlockImport: (passphrase: string) => Promise<boolean>
  cancelUnlock: () => void
  resolveConflict: (action: 'overwrite' | 'merge' | 'cancel') => Promise<void>
  rollback: () => void

  updateScratchpad: (cartridgeId: CartridgeId, text: string) => void
  updateTasks: (cartridgeId: CartridgeId, tasks: CartridgeState['tasks']) => void
  setResumeBrief: (cartridgeId: CartridgeId, bullets: string[]) => void
  /** Call after a .kiromc export (standard or encrypted) succeeded. */
  markSaved: () => void

  toggleQuickMenu: () => void
  toggleAudio: () => void
  setCloudAiOptIn: (value: boolean) => void
  resetToIdle: () => void
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/** Lossless internal snapshot (NOT sanitized: it never leaves the app). */
async function snapshotOf(
  cartridges: Record<CartridgeId, CartridgeState>,
  slotName: string,
  history: MemoryCardFile[],
): Promise<MemoryCardFile> {
  const parentHash = history.length > 0 ? history[history.length - 1].contentHash : null
  return JSON.parse(await serialize(cartridges, slotName, parentHash)) as MemoryCardFile
}

/** Patch that moves to State D, remembers where to return, and closes the Quick Menu. */
function enterCorrupted(s: BiosState): Pick<BiosState, 'visualState' | 'quickMenuOpen' | 'returnState'> {
  return {
    visualState: 'CORRUPTED',
    quickMenuOpen: false,
    returnState:
      s.visualState === 'CORRUPTED' ? s.returnState : s.visualState === 'ACTIVE' ? 'ACTIVE' : 'IDLE',
  }
}

let resolving = false

// ---------------------------------------------------------------------------
// Store
// ---------------------------------------------------------------------------

export const useBiosStore = create<BiosState>((set, get) => ({
  // ---- Initial state ----
  visualState: 'IDLE',
  activeCartridgeId: 'coding', // Home opens with Coding focused
  returnState: 'IDLE',
  cartridges: { ...seedCartridges },
  slotName: 'SLOT_A',
  focusSeconds: 0,
  timerRunning: false,
  corruptedReason: null,
  pendingImport: null,
  importRejection: null,
  pendingCleanBoot: null,
  pendingUnlock: null,
  rollbackHistory: [], // a baseline snapshot is added right after the store is created
  hasUnsavedChanges: false,
  quickMenuOpen: false,
  audioMuted: false,
  cloudAiOptIn: false,

  // -------------------------------------------------------------------------
  // Cartridge lifecycle
  // -------------------------------------------------------------------------

  /** Highlight a cartridge tile (moves the selector, does not boot yet). */
  selectCartridge: (id) => {
    set({ activeCartridgeId: id })
  },

  /**
   * Boot the currently-selected cartridge.
   * Guard: gaming cannot boot while a coding/studying timer is running.
   */
  confirmBoot: () => {
    const { activeCartridgeId, timerRunning, visualState } = get()
    if (!activeCartridgeId || visualState !== 'IDLE') return

    if (activeCartridgeId === 'gaming' && timerRunning) {
      set((s) => ({ ...enterCorrupted(s), corruptedReason: 'ACTIVE_SESSION_GUARD' }))
      return
    }

    // The Quick Menu must never sit on top of the boot transition.
    set({ visualState: 'BOOTING', quickMenuOpen: false })

    // After 900ms transition -> ACTIVE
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

  /** Clean suspend: snapshot, flush timer minutes, return Home with the same tile focused. */
  suspendCartridge: async () => {
    const { activeCartridgeId, cartridges, focusSeconds, slotName, rollbackHistory } = get()
    if (!activeCartridgeId) return

    const additionalMinutes = Math.floor(focusSeconds / 60)
    const updatedCartridges: Record<CartridgeId, CartridgeState> = {
      ...cartridges,
      [activeCartridgeId]: {
        ...cartridges[activeCartridgeId],
        loggedMinutes: cartridges[activeCartridgeId].loggedMinutes + additionalMinutes,
        lastUpdated: new Date().toISOString(),
      },
    }

    const snapshot = await snapshotOf(updatedCartridges, slotName, rollbackHistory)

    set((s) => ({
      visualState: 'IDLE',
      timerRunning: false,
      focusSeconds: 0,
      cartridges: updatedCartridges,
      rollbackHistory: [...s.rollbackHistory, snapshot],
    }))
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
  // Import: Clean Boot Protocol
  // -------------------------------------------------------------------------

  /**
   * Inspect an untrusted .kiromc string. Never applies anything by itself.
   *  - rejected  -> State D with the exact reason; cartridges and history untouched
   *  - accepted  -> pendingCleanBoot, so the user can review every check and change
   */
  importMemoryCard: async (raw, source = 'imported file') => {
    const result = await inspectRawCardInput(raw)

    // Locked card: ask for the passphrase. Nothing is derived or applied yet.
    if (result.ok === 'NEEDS_PASSPHRASE') {
      set({
        pendingUnlock: {
          envelope: result.envelope,
          payloadBytes: new TextEncoder().encode(raw).length,
          source,
          error: null,
        },
        pendingCleanBoot: null,
        importRejection: null,
        pendingImport: null,
        quickMenuOpen: false,
      })
      return
    }

    if (!result.ok) {
      set((s) => ({
        ...enterCorrupted(s),
        corruptedReason: 'IMPORT_REJECTED',
        importRejection: { errorCode: result.errorCode, message: result.message, source },
        pendingImport: null,
        pendingCleanBoot: null,
      }))
      return
    }

    set({
      pendingCleanBoot: {
        inspection: result,
        payloadBytes: new TextEncoder().encode(raw).length,
        source,
        decryption: null,
      },
      pendingUnlock: null,
      importRejection: null,
      pendingImport: null,
      quickMenuOpen: false,
    })
  },

  /** "Restore Workspace": apply the sanitized card, or hand a conflict to State D. */
  confirmCleanBoot: async () => {
    const pending = get().pendingCleanBoot
    if (!pending || resolving) return
    resolving = true
    try {
      const card = pending.inspection.sanitizedCard
      const { cartridges, slotName, rollbackHistory } = get()

      const diff = await detectConflict(cartridges, card)
      if (get().pendingCleanBoot !== pending) return // cancelled while we were checking

      if (diff.kind === 'NO_CONFLICT') {
        const snapshot = await snapshotOf(cartridges, slotName, rollbackHistory)
        set((s) => ({
          cartridges: card.cartridges,
          slotName: card.slotName,
          rollbackHistory: [...s.rollbackHistory, snapshot],
          pendingCleanBoot: null,
          pendingImport: null,
          corruptedReason: null,
          hasUnsavedChanges: false, // the workspace now equals the restored card
        }))
        return
      }

      const reason = diff.kind // narrowed to HASH_MISMATCH | PARENT_MISMATCH here
      set((s) => ({
        ...enterCorrupted(s),
        corruptedReason: reason,
        pendingImport: card,
        pendingCleanBoot: null,
        importRejection: null,
      }))
    } finally {
      resolving = false
    }
  },

  cancelCleanBoot: () => {
    set({ pendingCleanBoot: null })
  },

  /**
   * Try a passphrase on the pending locked card. Returns true when it unlocked.
   *  - wrong passphrase / modified file: inline error, stays locked, nothing else changes
   *  - unlocked but the inner card is invalid or tampered: State D with the exact reason
   *  - unlocked and valid: continues into the normal Clean Boot Protocol
   * The passphrase is only used for this one call; it is never stored in the store.
   */
  unlockImport: async (passphrase) => {
    const pending = get().pendingUnlock
    if (!pending || resolving) return false
    resolving = true
    try {
      const result = await decryptAndInspectImport(pending.envelope, passphrase)
      if (get().pendingUnlock !== pending) return false // cancelled while deriving the key

      if (result.ok) {
        set({
          pendingUnlock: null,
          pendingCleanBoot: {
            inspection: result,
            payloadBytes: pending.payloadBytes,
            source: pending.source,
            decryption: { iterations: pending.envelope.iterations },
          },
        })
        return true
      }

      if (result.errorCode === 'DECRYPTION_FAILED') {
        set({ pendingUnlock: { ...pending, error: result.message } })
        return false
      }

      set((s) => ({
        ...enterCorrupted(s),
        corruptedReason: 'IMPORT_REJECTED',
        importRejection: { errorCode: result.errorCode, message: result.message, source: pending.source },
        pendingUnlock: null,
        pendingCleanBoot: null,
        pendingImport: null,
      }))
      return false
    } finally {
      resolving = false
    }
  },

  cancelUnlock: () => {
    set({ pendingUnlock: null })
  },

  /**
   * Resolve State D. [Y] overwrite | [N] merge | [Esc] cancel.
   * Overwrite and merge both snapshot the current state first, so both can be rolled back.
   */
  resolveConflict: async (action) => {
    if (resolving) return
    resolving = true
    try {
      const { pendingImport, cartridges, slotName, rollbackHistory, returnState } = get()
      const leave = {
        visualState: returnState,
        corruptedReason: null,
        pendingImport: null,
        importRejection: null,
      } as const

      if (action === 'cancel' || !pendingImport) {
        set(leave)
        return
      }

      const snapshot = await snapshotOf(cartridges, slotName, rollbackHistory)

      if (action === 'overwrite') {
        set((s) => ({
          ...leave,
          cartridges: pendingImport.cartridges,
          slotName: pendingImport.slotName,
          rollbackHistory: [...s.rollbackHistory, snapshot],
          hasUnsavedChanges: false, // the workspace now equals the restored card
        }))
        return
      }

      // Merge keeps hasUnsavedChanges as it was: local edits that were never exported
      // are still not on disk, and a merge alone does not count as an edit.
      const { merged } = await smartMerge(cartridges, pendingImport)
      set((s) => ({
        ...leave,
        cartridges: merged,
        rollbackHistory: [...s.rollbackHistory, snapshot],
      }))
    } finally {
      resolving = false
    }
  },

  /** 1-click rollback: restores the most recent snapshot and removes it from the stack. */
  rollback: () => {
    const { rollbackHistory } = get()
    const snapshot = rollbackToSnapshot(rollbackHistory)
    if (!snapshot) return

    set({
      cartridges: snapshot.cartridges,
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
      hasUnsavedChanges: true,
    }))
  },

  /** Every task change in the UI (toggle, confirmed extracted tasks) goes through here. */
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
      hasUnsavedChanges: true,
    }))
  },

  /** Store the "Previously On..." bullets (max 3, enforced by the schema on export). */
  setResumeBrief: (cartridgeId, bullets) => {
    set((s) => ({
      cartridges: {
        ...s.cartridges,
        [cartridgeId]: {
          ...s.cartridges[cartridgeId],
          resumeBrief: bullets.slice(0, 3),
          lastUpdated: new Date().toISOString(),
        },
      },
    }))
  },

  markSaved: () => set({ hasUnsavedChanges: false }),

  // -------------------------------------------------------------------------
  // UI toggles
  // -------------------------------------------------------------------------

  // Closing is always allowed. Opening is refused while a blocking modal
  // (BOOTING, CORRUPTED or the Clean Boot Protocol) owns the screen.
  toggleQuickMenu: () =>
    set((s) => {
      const modalActive =
        s.visualState === 'CORRUPTED' ||
        s.visualState === 'BOOTING' ||
        s.pendingCleanBoot !== null ||
        s.pendingUnlock !== null
      if (!s.quickMenuOpen && modalActive) return s
      return { quickMenuOpen: !s.quickMenuOpen }
    }),
  toggleAudio: () => set((s) => ({ audioMuted: !s.audioMuted })),
  setCloudAiOptIn: (value) => set({ cloudAiOptIn: value }),
  resetToIdle: () =>
    set({
      visualState: 'IDLE',
      corruptedReason: null,
      pendingImport: null,
      importRejection: null,
      pendingCleanBoot: null,
      pendingUnlock: null,
      timerRunning: false,
      focusSeconds: 0,
    }),
}))

// ---------------------------------------------------------------------------
// Baseline snapshot: the Rollback list is never empty on first boot, so the
// feature is visible immediately (and judges can see how it works).
// ---------------------------------------------------------------------------

void (async () => {
  const { cartridges, slotName } = useBiosStore.getState()
  const baseline = await snapshotOf(cartridges, slotName, [])
  useBiosStore.setState((s) => (s.rollbackHistory.length === 0 ? { rollbackHistory: [baseline] } : s))
})()
