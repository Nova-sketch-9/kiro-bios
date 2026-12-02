/**
 * QuickMenu.tsx - [Tab] slide-out drawer (z-30)
 *
 * Sections, separated by dividers:
 *   Memory Card     export current .kiromc
 *   Import          drag-and-drop / file picker
 *   Rollback        snapshot history with 1-click restore
 *   Judge Sandbox   "Simulate Corrupted Import"
 *
 * The drawer never renders while BOOTING or CORRUPTED, so its backdrop can
 * never sit on top of BootModal / CorruptedModal (both z-50).
 */

import { useCallback, useRef, useState } from 'react'
import { Download, Upload, RotateCcw, AlertTriangle, X } from 'lucide-react'
import { useBiosStore } from '../../store/useBiosStore'
import { playSelectClick } from '../../lib/audioSynth'
import { exportMemoryCardFile, readFileAsText } from '../../lib/runtime'
import { serialize } from '../../engine/memoryCard'
import { generateConflictingMemoryCard } from '../../lib/seedData'

const MONO = '"JetBrains Mono", ui-monospace, monospace'

// ---------------------------------------------------------------------------
// Component
// ---------------------------------------------------------------------------

export function QuickMenu() {
  const visualState      = useBiosStore((s) => s.visualState)
  const quickMenuOpen    = useBiosStore((s) => s.quickMenuOpen)
  const toggleQuickMenu  = useBiosStore((s) => s.toggleQuickMenu)
  const cartridges       = useBiosStore((s) => s.cartridges)
  const slotName         = useBiosStore((s) => s.slotName)
  const rollbackHistory  = useBiosStore((s) => s.rollbackHistory)
  const rollback         = useBiosStore((s) => s.rollback)
  const importMemoryCard = useBiosStore((s) => s.importMemoryCard)

  const [isDragging, setIsDragging] = useState(false)
  const [status, setStatus]         = useState('')
  const fileInputRef                = useRef<HTMLInputElement>(null)

  const flash = useCallback((message: string, ms = 2500) => {
    setStatus(message)
    setTimeout(() => setStatus(''), ms)
  }, [])

  // ---- Export ----
  const handleExport = async () => {
    playSelectClick()
    setStatus('Exporting...')
    try {
      const json = await serialize(cartridges, slotName, null)
      await exportMemoryCardFile(`${slotName}_export`, json)
      flash('Exported')
    } catch {
      flash('Export failed')
    }
  }

  // ---- Import file ----
  const handleFile = useCallback(
    async (file: File) => {
      if (!file.name.endsWith('.kiromc') && !file.name.endsWith('.json')) {
        flash('Invalid file type. Use a .kiromc file.')
        return
      }
      setStatus('Importing...')
      try {
        const raw = await readFileAsText(file)
        await importMemoryCard(raw)
        flash('Import complete')
      } catch {
        flash('Import error')
      }
    },
    [importMemoryCard, flash],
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
    await importMemoryCard(JSON.stringify(generateConflictingMemoryCard()))
  }

  // Never draw over the boot / conflict modals.
  if (!quickMenuOpen || visualState === 'CORRUPTED' || visualState === 'BOOTING') return null

  const hasHistory = rollbackHistory.length > 0

  return (
    <div
      className="fixed inset-0 z-30 flex justify-end bg-[#02040A]/55 backdrop-blur-[3px]"
      onClick={(e) => {
        if (e.target === e.currentTarget) { playSelectClick(); toggleQuickMenu() }
      }}
    >
      <aside
        className="kiro-scroll flex h-full w-[340px] max-w-full flex-col gap-7 overflow-y-auto border-l border-sky-300/35 bg-linear-to-b from-[#0d2d73]/90 to-[#02040A]/97 p-6 shadow-[-24px_0_60px_rgba(2,4,10,0.6)]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <header className="flex items-center justify-between">
          <div className="flex items-center gap-3">
            <h2 className="font-sans text-sm font-semibold uppercase tracking-[0.2em] text-white">
              Quick Menu
            </h2>
            <kbd
              className="border border-sky-200/40 px-1.5 py-px text-[10px] text-sky-100/80"
              style={{ fontFamily: MONO }}
            >
              Tab
            </kbd>
          </div>
          <button
            onClick={() => { playSelectClick(); toggleQuickMenu() }}
            aria-label="Close Quick Menu"
            className="cursor-pointer border-0 bg-transparent p-1 text-sky-100/70 transition-colors hover:text-white"
          >
            <X size={18} />
          </button>
        </header>

        {status && (
          <div className="border border-sky-300/40 bg-sky-300/10 px-3 py-2 font-sans text-xs text-sky-50">
            {status}
          </div>
        )}

        {/* Export */}
        <Section label="Memory Card">
          <ActionButton icon={<Download size={14} />} label="Export .kiromc" onClick={() => { void handleExport() }} />
        </Section>

        {/* Import */}
        <Section label="Import">
          <div
            role="button"
            tabIndex={0}
            onDragOver={(e) => { e.preventDefault(); setIsDragging(true) }}
            onDragLeave={() => setIsDragging(false)}
            onDrop={onDrop}
            onClick={() => fileInputRef.current?.click()}
            onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') fileInputRef.current?.click() }}
            className={[
              'flex cursor-pointer flex-col items-center justify-center gap-2 border border-dashed px-4 py-6 text-center transition-colors',
              isDragging
                ? 'border-[#4DEEEA] bg-[#4DEEEA]/10'
                : 'border-sky-200/45 hover:border-sky-100/80 hover:bg-sky-200/5',
            ].join(' ')}
          >
            <Upload size={20} className={isDragging ? 'text-[#4DEEEA]' : 'text-sky-100/80'} />
            <span className="font-sans text-[13px] text-white/90">Drop a .kiromc file here</span>
            <span className="font-sans text-[11px] text-sky-200/70">or click to browse</span>
          </div>
          <input
            ref={fileInputRef}
            type="file"
            accept=".kiromc,.json"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0]
              if (f) void handleFile(f)
              e.target.value = ''
            }}
          />
        </Section>

        {/* Rollback history */}
        <Section label="Rollback History">
          {hasHistory ? (
            <div className="flex flex-col gap-2">
              {rollbackHistory.slice().reverse().map((snap, i) => (
                <div
                  key={snap.contentHash}
                  className="flex items-center justify-between gap-3 border border-sky-300/25 bg-sky-200/5 px-3 py-2.5"
                >
                  <div className="flex min-w-0 flex-col gap-1">
                    <span className="truncate font-sans text-xs font-medium text-white/90">
                      {snap.slotName}
                    </span>
                    <span className="text-[10px] text-sky-200/70" style={{ fontFamily: MONO }}>
                      {snap.exportedAt.slice(0, 16).replace('T', ' ')}
                    </span>
                  </div>
                  {i === 0 && (
                    <button
                      onClick={() => { playSelectClick(); rollback() }}
                      className="flex shrink-0 cursor-pointer items-center gap-1.5 rounded-none border border-[#4DEEEA]/60 bg-[#4DEEEA]/10 px-2.5 py-1 font-sans text-[10px] font-semibold uppercase tracking-widest text-[#4DEEEA] transition-colors hover:bg-[#4DEEEA]/20"
                    >
                      <RotateCcw size={11} />
                      Restore
                    </button>
                  )}
                </div>
              ))}
            </div>
          ) : (
            <p className="font-sans text-xs text-sky-200/70">
              No snapshots yet. One is saved every time you suspend a cartridge.
            </p>
          )}
        </Section>

        {/* Judge demo */}
        <Section label="Judge Sandbox">
          <button
            onClick={() => { void handleSimulateCorrupt() }}
            className="flex w-full cursor-pointer items-center gap-3 rounded-none border border-[#FF3B30]/60 bg-[#FF3B30]/12 px-4 py-3 text-left transition-colors hover:bg-[#FF3B30]/20"
          >
            <AlertTriangle size={16} strokeWidth={1.75} className="shrink-0 text-[#FF6B60]" />
            <span className="flex flex-col gap-0.5">
              <span className="font-sans text-[13px] font-medium text-white">Simulate Corrupted Import</span>
              <span className="font-sans text-[11px] text-red-200/80">Triggers the conflict resolver (State D)</span>
            </span>
          </button>
        </Section>
      </aside>
    </div>
  )
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function Section({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <section className="flex flex-col gap-3 border-t border-sky-200/20 pt-6 first-of-type:border-t-0 first-of-type:pt-0">
      <h3 className="font-sans text-[11px] font-semibold uppercase tracking-[0.2em] text-sky-200/80">
        {label}
      </h3>
      {children}
    </section>
  )
}

function ActionButton({
  icon, label, onClick,
}: {
  icon: React.ReactNode
  label: string
  onClick: () => void
}) {
  return (
    <button
      onClick={onClick}
      className="flex w-full cursor-pointer items-center gap-3 rounded-none border border-[#4DEEEA]/55 bg-[#4DEEEA]/10 px-4 py-2.5 text-left font-sans text-[13px] font-medium text-[#4DEEEA] transition-colors hover:bg-[#4DEEEA]/20"
    >
      {icon}
      {label}
    </button>
  )
}

import type React from 'react'
