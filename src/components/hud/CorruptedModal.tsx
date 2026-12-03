/**
 * CorruptedModal.tsx - State D (z-50)
 * Crimson-tinted glass alert. Two flavours:
 *
 *   conflict   HASH_MISMATCH / PARENT_MISMATCH / ACTIVE_SESSION_GUARD
 *              [Y] Overwrite, [N] Smart Merge, [Esc] Cancel
 *
 *   rejection  IMPORT_REJECTED: the file failed size / schema / integrity checks.
 *              Nothing was applied, so there is nothing to overwrite or merge:
 *              only [Esc] Dismiss, with the exact reason shown.
 *
 * This component owns the Y / N / Esc keys while State D is on screen.
 */

import { useEffect } from 'react'
import { AlertTriangle } from 'lucide-react'
import { useBiosStore } from '../../store/useBiosStore'
import { playCorruptAlert, playSelectClick } from '../../lib/audioSynth'
import type { CorruptedReason, ImportRejection } from '../../store/useBiosStore'

// ---------------------------------------------------------------------------
// Copy
// ---------------------------------------------------------------------------

function reasonTitle(reason: CorruptedReason, rejection: ImportRejection | null): string {
  switch (reason) {
    case 'HASH_MISMATCH':        return 'DATA INTEGRITY CONFLICT'
    case 'PARENT_MISMATCH':      return 'VERSION CHAIN MISMATCH'
    case 'ACTIVE_SESSION_GUARD': return 'ACTIVE SESSION GUARD'
    case 'IMPORT_REJECTED':
      return rejection?.errorCode === 'INTEGRITY_FAILED' ? 'CARD REJECTED: INTEGRITY CHECK FAILED' : 'CARD REJECTED'
    default:                     return 'DATA ERROR'
  }
}

function rejectionBody(rejection: ImportRejection | null): string {
  switch (rejection?.errorCode) {
    case 'PAYLOAD_TOO_LARGE':
      return 'This file is larger than the 2 MB memory card limit, so it was not opened.'
    case 'MALFORMED_JSON':
      return 'This file is not valid JSON, so it cannot be a memory card.'
    case 'INVALID_SCHEMA':
      return 'This file does not match the .kiromc format, or it carries fields a memory card must never contain.'
    case 'INTEGRITY_FAILED':
      return 'The card\'s SHA-256 hash does not match its contents. It was edited after it was saved, or it is corrupted.'
    case 'DECRYPTION_FAILED':
      return 'This locked card could not be decrypted: the passphrase is wrong or the file was modified.'
    default:
      return 'This file could not be safely inspected.'
  }
}

function reasonBody(reason: CorruptedReason, rejection: ImportRejection | null): string {
  switch (reason) {
    case 'HASH_MISMATCH':
      return 'The cleaned import differs from your current workspace. Both copies contain unique data.'
    case 'PARENT_MISMATCH':
      return 'This .kiromc snapshot diverges from the local version history. Both copies contain unique data.'
    case 'ACTIVE_SESSION_GUARD':
      return 'A focus session is currently active on a Coding or Studying cartridge. Switching to Gaming would abandon unsaved progress.'
    case 'IMPORT_REJECTED':
      return rejectionBody(rejection)
    default:
      return 'An unexpected data conflict was detected.'
  }
}

const SANS = '"Plus Jakarta Sans", system-ui, sans-serif'
const MONO = '"JetBrains Mono", monospace'

// ---------------------------------------------------------------------------
// Component
// ---------------------------------------------------------------------------

export function CorruptedModal() {
  const visualState     = useBiosStore((s) => s.visualState)
  const corruptedReason = useBiosStore((s) => s.corruptedReason)
  const resolveConflict = useBiosStore((s) => s.resolveConflict)
  const pendingImport   = useBiosStore((s) => s.pendingImport)
  const rejection       = useBiosStore((s) => s.importRejection)

  const isRejection = corruptedReason === 'IMPORT_REJECTED'

  useEffect(() => {
    if (visualState === 'CORRUPTED') playCorruptAlert()
  }, [visualState])

  // Keyboard: Y / N / Esc (Y and N only when there is something to resolve)
  useEffect(() => {
    if (visualState !== 'CORRUPTED') return

    const handler = (e: KeyboardEvent) => {
      const key = e.key.toLowerCase()
      if (key === 'escape' || (isRejection && key === 'enter')) {
        e.preventDefault()
        playSelectClick()
        void resolveConflict('cancel')
      } else if (!isRejection && key === 'y') {
        playSelectClick()
        void resolveConflict('overwrite')
      } else if (!isRejection && key === 'n') {
        playSelectClick()
        void resolveConflict('merge')
      }
    }
    window.addEventListener('keydown', handler)
    return () => window.removeEventListener('keydown', handler)
  }, [visualState, isRejection, resolveConflict])

  if (visualState !== 'CORRUPTED') return null

  const title = reasonTitle(corruptedReason, rejection)
  const body = reasonBody(corruptedReason, rejection)
  const canMerge =
    (corruptedReason === 'HASH_MISMATCH' || corruptedReason === 'PARENT_MISMATCH') && pendingImport !== null

  const handleOverwrite = () => { playSelectClick(); void resolveConflict('overwrite') }
  const handleMerge     = () => { playSelectClick(); void resolveConflict('merge') }
  const handleCancel    = () => { playSelectClick(); void resolveConflict('cancel') }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center"
      style={{ background: 'rgba(36,7,10,0.34)', backdropFilter: 'blur(3px)' }}
    >
      <div
        className="flex flex-col gap-6 px-10 py-9"
        style={{
          border: '1px solid #FF3B3050',
          background: 'linear-gradient(135deg, #2a050888 0%, #02040Acc 100%)',
          boxShadow: '0 0 60px #FF3B3028, inset 0 0 40px #FF3B300a',
          borderRadius: 0,
          maxWidth: 440,
          width: '100%',
        }}
      >
        {/* Header */}
        <div className="flex items-start gap-3">
          <AlertTriangle size={22} color="#FF3B30" strokeWidth={1.5} style={{ flexShrink: 0, marginTop: 2 }} />
          <div className="flex flex-col gap-1.5">
            <span
              style={{
                fontFamily: MONO,
                fontSize: '12px',
                color: '#FF6B60',
                letterSpacing: '0.2em',
                textTransform: 'uppercase',
              }}
            >
              {title}
            </span>
            <span style={{ fontFamily: SANS, fontSize: '12.5px', color: 'rgba(255,255,255,0.78)', lineHeight: 1.6 }}>
              {body}
            </span>
          </div>
        </div>

        {/* Rejection: the exact reason, and an explicit "nothing changed" */}
        {isRejection && rejection && (
          <div className="flex flex-col gap-2 border border-[#FF3B30]/30 bg-[#FF3B30]/8 px-3 py-2.5">
            <span style={{ fontFamily: MONO, fontSize: '10px', color: 'rgba(255,255,255,0.75)', letterSpacing: '0.08em' }}>
              {rejection.errorCode}: {rejection.message}
            </span>
            <span style={{ fontFamily: MONO, fontSize: '10px', color: 'rgba(255,255,255,0.5)', letterSpacing: '0.08em' }}>
              source: {rejection.source}
            </span>
            <span style={{ fontFamily: SANS, fontSize: '12px', color: '#9FF5F0' }}>
              Your workspace was not changed.
            </span>
          </div>
        )}

        {/* Conflict: incoming card info */}
        {!isRejection && pendingImport && (
          <div className="border border-[#FF3B30]/25 bg-[#FF3B30]/8 px-3 py-2">
            <span style={{ fontFamily: MONO, fontSize: '10px', color: 'rgba(255,255,255,0.6)', letterSpacing: '0.1em' }}>
              INCOMING: {pendingImport.slotName} · {pendingImport.exportedAt.slice(0, 10)} · {pendingImport.contentHash.slice(0, 8)}
            </span>
          </div>
        )}

        <div style={{ height: 1, background: 'linear-gradient(to right, #FF3B3040, transparent)' }} />

        {/* Actions */}
        <div className="flex flex-col gap-2">
          {!isRejection && (
            <button
              onClick={handleOverwrite}
              className="flex cursor-pointer items-center justify-between rounded-none px-4 py-2.5 transition-all hover:opacity-90 active:scale-[0.98]"
              style={{ border: '1px solid #FF3B3080', background: '#FF3B3018', color: '#FF8A80' }}
            >
              <span style={{ fontFamily: SANS, fontSize: '12.5px', letterSpacing: '0.04em' }}>
                Overwrite local state with incoming
              </span>
              <span style={{ fontFamily: MONO, fontSize: '11px', letterSpacing: '0.15em' }}>[Y]</span>
            </button>
          )}

          {canMerge && (
            <button
              onClick={handleMerge}
              className="flex cursor-pointer items-center justify-between rounded-none px-4 py-2.5 transition-all hover:opacity-90 active:scale-[0.98]"
              style={{ border: '1px solid rgba(255,255,255,0.3)', background: 'rgba(255,255,255,0.08)', color: 'rgba(255,255,255,0.9)' }}
            >
              <span style={{ fontFamily: SANS, fontSize: '12.5px', letterSpacing: '0.04em' }}>
                Smart Merge: union tasks, keep all data
              </span>
              <span style={{ fontFamily: MONO, fontSize: '11px', letterSpacing: '0.15em', color: '#4DEEEA' }}>[N]</span>
            </button>
          )}

          <button
            onClick={handleCancel}
            className="flex cursor-pointer items-center justify-between rounded-none px-4 py-2.5 transition-all hover:opacity-90 active:scale-[0.98]"
            style={{ border: '1px solid rgba(255,255,255,0.22)', background: 'transparent', color: 'rgba(255,255,255,0.7)' }}
          >
            <span style={{ fontFamily: SANS, fontSize: '12.5px', letterSpacing: '0.04em' }}>
              {isRejection ? 'Dismiss' : 'Cancel: discard import, return to previous state'}
            </span>
            <span style={{ fontFamily: MONO, fontSize: '11px', letterSpacing: '0.15em' }}>[Esc]</span>
          </button>
        </div>
      </div>
    </div>
  )
}
