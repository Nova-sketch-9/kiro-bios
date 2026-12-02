/**
 * QuickMenu.tsx — [Tab] slide-out drawer
 *
 * Contents:
 *   - Export current .kiromc
 *   - Drag-and-drop / file-picker import .kiromc
 *   - Rollback history list
 *   - 1-click "Simulate Corrupted Import" (judge demo button)
 */

import { useCallback, useRef, useState } from 'react'
import { Download, Upload, RotateCcw, AlertTriangle, X } from 'lucide-react'
import { useBiosStore } from '../../store/useBiosStore'
import { playSelectClick } from '../../lib/audioSynth'
import { exportMemoryCardFile, readFileAsText } from '../../lib/runtime'
import { serialize } from '../../engine/memoryCard'
import { generateConflictingMemoryCard } from '../../lib/seedData'

// ---------------------------------------------------------------------------
// Component
// ---------------------------------------------------------------------------

export function QuickMenu() {
  const quickMenuOpen   = useBiosStore((s) => s.quickMenuOpen)
  const toggleQuickMenu = useBiosStore((s) => s.toggleQuickMenu)
  const cartridges      = useBiosStore((s) => s.cartridges)
  const slotName        = useBiosStore((s) => s.slotName)
  const rollbackHistory = useBiosStore((s) => s.rollbackHistory)
  const rollback        = useBiosStore((s) => s.rollback)
  const importMemoryCard = useBiosStore((s) => s.importMemoryCard)

  const [isDragging, setIsDragging] = useState(false)
  const [status, setStatus]         = useState('')
  const fileInputRef                = useRef<HTMLInputElement>(null)

  // ---- Export ----
  const handleExport = async () => {
    playSelectClick()
    setStatus('Exporting...')
    try {
      const json = await serialize(cartridges, slotName, null)
      await exportMemoryCardFile(`${slotName}_export`, json)
      setStatus('Exported ✓')
    } catch {
      setStatus('Export failed')
    }
    setTimeout(() => setStatus(''), 2500)
  }

  // ---- Import file ----
  const handleFile = useCallback(
    async (file: File) => {
      if (!file.name.endsWith('.kiromc') && !file.name.endsWith('.json')) {
        setStatus('Invalid file type — use .kiromc')
        setTimeout(() => setStatus(''), 2500)
        return
      }
      setStatus('Importing...')
      try {
        const raw = await readFileAsText(file)
        await importMemoryCard(raw)
        setStatus('Import complete ✓')
      } catch {
        setStatus('Import error')
      }
      setTimeout(() => setStatus(''), 2500)
    },
    [importMemoryCard],
  )

  // ---- Drag-drop ----
  const onDrop = useCallback(
    (e: React.DragEvent) => {
      e.preventDefault()
      setIsDragging(false)
      const file = e.dataTransfer.files[0]
      if (file) void handleFile(file)
    },
    [handleFile],
  )

  // ---- Simulate corrupted import ----
  const handleSimulateCorrupt = async () => {
    playSelectClick()
    setStatus('Simulating conflict...')
    const conflicting = generateConflictingMemoryCard()
    const raw = JSON.stringify(conflicting)
    await importMemoryCard(raw)
    setTimeout(() => setStatus(''), 1500)
  }

  if (!quickMenuOpen) return null

  const hasHistory = rollbackHistory.length > 0

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end"
      style={{ background: 'rgba(2,4,10,0.55)', backdropFilter: 'blur(4px)' }}
      onClick={(e) => { if (e.target === e.currentTarget) { playSelectClick(); toggleQuickMenu() } }}
    >
      <div
        className="flex flex-col h-full overflow-y-auto"
        style={{
          width: 320,
          background: 'linear-gradient(180deg, #0d2d7388 0%, #02040Af0 100%)',
          borderLeft: '1px solid rgba(77,238,234,0.18)',
          boxShadow: '-20px 0 60px rgba(2,4,10,0.6)',
          padding: '20px 0',
        }}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between px-6 pb-4" style={{ borderBottom: '1px solid rgba(255,255,255,0.08)' }}>
          <span
            style={{
              fontFamily: '"JetBrains Mono", monospace',
              fontSize: '10px',
              letterSpacing: '0.3em',
              color: '#4DEEEA',
            }}
          >
            [TAB] QUICK MENU
          </span>
          <button
            onClick={() => { playSelectClick(); toggleQuickMenu() }}
            style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'rgba(255,255,255,0.4)', padding: 0 }}
            aria-label="Close Quick Menu"
          >
            <X size={16} />
          </button>
        </div>

        <div className="flex flex-col gap-6 px-6 pt-5">

          {/* Status line */}
          {status && (
            <div
              style={{
                fontFamily: '"JetBrains Mono", monospace',
                fontSize: '10px',
                color: '#4DEEEA',
                letterSpacing: '0.15em',
                padding: '6px 10px',
                border: '1px solid #4DEEEA30',
                background: '#4DEEEA0a',
              }}
            >
              {status}
            </div>
          )}

          {/* Export */}
          <Section label="MEMORY CARD">
            <MenuButton icon={<Download size={13} />} label="Export .kiromc" onClick={() => { void handleExport() }} color="#4DEEEA" />
          </Section>

          {/* Import */}
          <Section label="IMPORT">
            {/* Drag-drop zone */}
            <div
              onDragOver={(e) => { e.preventDefault(); setIsDragging(true) }}
              onDragLeave={() => setIsDragging(false)}
              onDrop={onDrop}
              onClick={() => fileInputRef.current?.click()}
              className="flex flex-col items-center justify-center gap-2 py-5 cursor-pointer transition-colors"
              style={{
                border: `1px dashed ${isDragging ? '#4DEEEA' : 'rgba(255,255,255,0.15)'}`,
                background: isDragging ? '#4DEEEA0a' : 'transparent',
              }}
            >
              <Upload size={18} color={isDragging ? '#4DEEEA' : 'rgba(255,255,255,0.3)'} />
              <span
                style={{
                  fontFamily: '"Plus Jakarta Sans", system-ui, sans-serif',
                  fontSize: '11px',
                  color: isDragging ? '#4DEEEA' : 'rgba(255,255,255,0.3)',
                  textAlign: 'center',
                }}
              >
                Drop .kiromc here
                <br />
                <span style={{ fontSize: '9px', letterSpacing: '0.1em', fontFamily: '"JetBrains Mono", monospace' }}>
                  or click to browse
                </span>
              </span>
            </div>
            <input
              ref={fileInputRef}
              type="file"
              accept=".kiromc,.json"
              className="hidden"
              onChange={(e) => { const f = e.target.files?.[0]; if (f) void handleFile(f) }}
            />
          </Section>

          {/* Rollback history */}
          <Section label="ROLLBACK HISTORY">
            {hasHistory ? (
              <div className="flex flex-col gap-1.5">
                {rollbackHistory.slice().reverse().map((snap, i) => (
                  <div
                    key={snap.contentHash}
                    className="flex items-center justify-between px-3 py-2"
                    style={{ border: '1px solid rgba(255,255,255,0.08)', background: 'rgba(255,255,255,0.03)' }}
                  >
                    <div className="flex flex-col gap-0.5">
                      <span style={{ fontFamily: '"JetBrains Mono", monospace', fontSize: '9px', color: 'rgba(255,255,255,0.5)', letterSpacing: '0.12em' }}>
                        {snap.slotName}
                      </span>
                      <span style={{ fontFamily: '"JetBrains Mono", monospace', fontSize: '9px', color: 'rgba(255,255,255,0.3)', letterSpacing: '0.08em' }}>
                        {snap.exportedAt.slice(0, 16).replace('T', ' ')}
                      </span>
                    </div>
                    {i === 0 && (
                      <button
                        onClick={() => { playSelectClick(); rollback() }}
                        className="flex items-center gap-1 px-2.5 py-1 text-[9px] tracking-widest transition-all hover:opacity-80"
                        style={{
                          border: '1px solid rgba(77,238,234,0.4)',
                          background: 'rgba(77,238,234,0.08)',
                          color: '#4DEEEA',
                          borderRadius: 0,
                          cursor: 'pointer',
                          fontFamily: '"JetBrains Mono", monospace',
                          letterSpacing: '0.15em',
                        }}
                      >
                        <RotateCcw size={10} />
                        RESTORE
                      </button>
                    )}
                  </div>
                ))}
              </div>
            ) : (
              <span style={{ fontFamily: '"JetBrains Mono", monospace', fontSize: '10px', color: 'rgba(255,255,255,0.2)', letterSpacing: '0.12em' }}>
                No snapshots yet
              </span>
            )}
          </Section>

          {/* Judge demo button */}
          <Section label="JUDGE SANDBOX">
            <button
              onClick={() => { void handleSimulateCorrupt() }}
              className="flex items-center gap-2.5 w-full px-4 py-3 text-left transition-all hover:opacity-90 active:scale-[0.98]"
              style={{
                border: '1px solid #FF3B3050',
                background: '#FF3B3010',
                color: '#FF3B30',
                borderRadius: 0,
                cursor: 'pointer',
              }}
            >
              <AlertTriangle size={14} strokeWidth={1.5} style={{ flexShrink: 0 }} />
              <div className="flex flex-col gap-0.5">
                <span style={{ fontFamily: '"Plus Jakarta Sans", system-ui, sans-serif', fontSize: '11px', letterSpacing: '0.08em' }}>
                  Simulate Corrupted Import
                </span>
                <span style={{ fontFamily: '"JetBrains Mono", monospace', fontSize: '9px', color: 'rgba(255,59,48,0.6)', letterSpacing: '0.1em' }}>
                  Triggers State D conflict resolver
                </span>
              </div>
            </button>
          </Section>

        </div>
      </div>
    </div>
  )
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function Section({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-3">
      <span
        style={{
          fontFamily: '"JetBrains Mono", monospace',
          fontSize: '9px',
          color: 'rgba(255,255,255,0.3)',
          letterSpacing: '0.3em',
          textTransform: 'uppercase',
        }}
      >
        {label}
      </span>
      {children}
    </div>
  )
}

function MenuButton({
  icon, label, onClick, color,
}: {
  icon: React.ReactNode
  label: string
  onClick: () => void
  color: string
}) {
  return (
    <button
      onClick={onClick}
      className="flex items-center gap-3 w-full px-4 py-2.5 transition-all hover:opacity-90 active:scale-[0.98]"
      style={{
        border: `1px solid ${color}40`,
        background: `${color}0a`,
        color,
        borderRadius: 0,
        cursor: 'pointer',
        textAlign: 'left',
      }}
    >
      {icon}
      <span style={{ fontFamily: '"Plus Jakarta Sans", system-ui, sans-serif', fontSize: '12px', letterSpacing: '0.08em' }}>
        {label}
      </span>
    </button>
  )
}

import type React from 'react'
