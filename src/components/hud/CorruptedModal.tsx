/**
 * CorruptedModal.tsx — State D
 * Crimson-tinted glass alert for hash mismatches and session guards.
 * Full keyboard [Y] / [N] / [Esc] support wired to store resolveConflict.
 */

import { useEffect } from 'react'
import { AlertTriangle } from 'lucide-react'
import { useBiosStore } from '../../store/useBiosStore'
import { playCorruptAlert, playSelectClick } from '../../lib/audioSynth'
import type { CorruptedReason } from '../../store/useBiosStore'

// ---------------------------------------------------------------------------
// Copy per reason
// ---------------------------------------------------------------------------

function reasonTitle(reason: CorruptedReason): string {
  switch (reason) {
    case 'HASH_MISMATCH':      return 'DATA INTEGRITY CONFLICT'
    case 'PARENT_MISMATCH':    return 'VERSION CHAIN MISMATCH'
    case 'ACTIVE_SESSION_GUARD': return 'ACTIVE SESSION GUARD'
    default:                   return 'DATA ERROR'
  }
}

function reasonBody(reason: CorruptedReason): string {
  switch (reason) {
    case 'HASH_MISMATCH':
      return 'The imported .kiromc file hash does not match the computed hash. The save-state may be corrupted or was modified outside KIRO-BIOS.'
    case 'PARENT_MISMATCH':
      return 'This .kiromc snapshot diverges from the local version history. Both copies contain unique data.'
    case 'ACTIVE_SESSION_GUARD':
      return 'A focus session is currently active on a Coding or Studying cartridge. Switching to Gaming would abandon unsaved progress.'
    default:
      return 'An unexpected data conflict was detected.'
  }
}

function showMerge(reason: CorruptedReason): boolean {
  return reason === 'HASH_MISMATCH' || reason === 'PARENT_MISMATCH'
}

// ---------------------------------------------------------------------------
// Component
// ---------------------------------------------------------------------------

export function CorruptedModal() {
  const visualState     = useBiosStore((s) => s.visualState)
  const corruptedReason = useBiosStore((s) => s.corruptedReason)
  const resolveConflict = useBiosStore((s) => s.resolveConflict)
  const pendingImport   = useBiosStore((s) => s.pendingImport)

  // Play alert on mount
  useEffect(() => {
    if (visualState === 'CORRUPTED') {
      playCorruptAlert()
    }
  }, [visualState])

  // Keyboard handler: Y / N / Esc
  useEffect(() => {
    if (visualState !== 'CORRUPTED') return

    const handler = (e: KeyboardEvent) => {
      if (e.key === 'y' || e.key === 'Y') {
        playSelectClick()
        void resolveConflict('overwrite')
      } else if (e.key === 'n' || e.key === 'N') {
        playSelectClick()
        void resolveConflict('merge')
      } else if (e.key === 'Escape') {
        playSelectClick()
        void resolveConflict('cancel')
      }
    }
    window.addEventListener('keydown', handler)
    return () => window.removeEventListener('keydown', handler)
  }, [visualState, resolveConflict])

  if (visualState !== 'CORRUPTED') return null

  const title  = reasonTitle(corruptedReason)
  const body   = reasonBody(corruptedReason)
  const canMerge = showMerge(corruptedReason) && pendingImport !== null

  const handleOverwrite = () => { playSelectClick(); void resolveConflict('overwrite') }
  const handleMerge     = () => { playSelectClick(); void resolveConflict('merge') }
  const handleCancel    = () => { playSelectClick(); void resolveConflict('cancel') }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center"
      style={{ background: 'rgba(2,4,10,0.80)', backdropFilter: 'blur(10px)' }}
    >
      <div
        className="flex flex-col gap-6 px-10 py-9"
        style={{
          border: '1px solid #FF3B3050',
          background: 'linear-gradient(135deg, #2a050888 0%, #02040Acc 100%)',
          boxShadow: '0 0 60px #FF3B3028, inset 0 0 40px #FF3B300a',
          borderRadius: 0,
          maxWidth: 420,
          width: '100%',
        }}
      >
        {/* Header */}
        <div className="flex items-start gap-3">
          <AlertTriangle
            size={22}
            color="#FF3B30"
            strokeWidth={1.5}
            style={{ flexShrink: 0, marginTop: 2 }}
          />
          <div className="flex flex-col gap-1">
            <span
              style={{
                fontFamily: '"JetBrains Mono", monospace',
                fontSize: '12px',
                color: '#FF3B30',
                letterSpacing: '0.22em',
                textTransform: 'uppercase',
              }}
            >
              {title}
            </span>
            <span
              style={{
                fontFamily: '"Plus Jakarta Sans", system-ui, sans-serif',
                fontSize: '12px',
                color: 'rgba(255,255,255,0.6)',
                lineHeight: 1.6,
              }}
            >
              {body}
            </span>
          </div>
        </div>

        {/* Incoming file info */}
        {pendingImport && (
          <div
            className="px-3 py-2"
            style={{
              border: '1px solid rgba(255,59,48,0.2)',
              background: 'rgba(255,59,48,0.06)',
            }}
          >
            <span
              style={{
                fontFamily: '"JetBrains Mono", monospace',
                fontSize: '9px',
                color: 'rgba(255,255,255,0.35)',
                letterSpacing: '0.15em',
              }}
            >
              INCOMING: {pendingImport.slotName} &nbsp;•&nbsp; {pendingImport.exportedAt.slice(0, 10)} &nbsp;•&nbsp; v{pendingImport.schemaVersion}
            </span>
          </div>
        )}

        {/* Divider */}
        <div style={{ height: 1, background: 'linear-gradient(to right, #FF3B3040, transparent)' }} />

        {/* Actions */}
        <div className="flex flex-col gap-2">
          {/* Overwrite — available when there's a pending import OR session guard */}
          <button
            onClick={handleOverwrite}
            className="flex items-center justify-between px-4 py-2.5 transition-all hover:opacity-90 active:scale-[0.98]"
            style={{
              border: '1px solid #FF3B3060',
              background: '#FF3B3015',
              color: '#FF3B30',
              borderRadius: 0,
              cursor: 'pointer',
            }}
          >
            <span style={{ fontFamily: '"Plus Jakarta Sans", system-ui, sans-serif', fontSize: '12px', letterSpacing: '0.08em' }}>
              Overwrite local state with incoming
            </span>
            <span style={{ fontFamily: '"JetBrains Mono", monospace', fontSize: '11px', letterSpacing: '0.15em' }}>
              [Y]
            </span>
          </button>

          {/* Smart Merge — only for file conflicts */}
          {canMerge && (
            <button
              onClick={handleMerge}
              className="flex items-center justify-between px-4 py-2.5 transition-all hover:opacity-90 active:scale-[0.98]"
              style={{
                border: '1px solid rgba(255,255,255,0.2)',
                background: 'rgba(255,255,255,0.06)',
                color: 'rgba(255,255,255,0.75)',
                borderRadius: 0,
                cursor: 'pointer',
              }}
            >
              <span style={{ fontFamily: '"Plus Jakarta Sans", system-ui, sans-serif', fontSize: '12px', letterSpacing: '0.08em' }}>
                Smart Merge — union tasks, keep all data
              </span>
              <span style={{ fontFamily: '"JetBrains Mono", monospace', fontSize: '11px', letterSpacing: '0.15em', color: '#4DEEEA' }}>
                [N]
              </span>
            </button>
          )}

          {/* Cancel */}
          <button
            onClick={handleCancel}
            className="flex items-center justify-between px-4 py-2.5 transition-all hover:opacity-90 active:scale-[0.98]"
            style={{
              border: '1px solid rgba(255,255,255,0.1)',
              background: 'transparent',
              color: 'rgba(255,255,255,0.4)',
              borderRadius: 0,
              cursor: 'pointer',
            }}
          >
            <span style={{ fontFamily: '"Plus Jakarta Sans", system-ui, sans-serif', fontSize: '12px', letterSpacing: '0.08em' }}>
              Cancel — discard import, return to previous state
            </span>
            <span style={{ fontFamily: '"JetBrains Mono", monospace', fontSize: '11px', letterSpacing: '0.15em' }}>
              [Esc]
            </span>
          </button>
        </div>
      </div>
    </div>
  )
}
