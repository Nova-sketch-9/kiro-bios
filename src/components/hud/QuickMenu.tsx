/**
 * QuickMenu.tsx - [Tab] slide-out drawer (z-30)
 *
 * Sections, separated by dividers:
 *   Memory Card     safe export of the current workspace (.kiromc), optionally locked
 *                   with a passphrase (AES-256-GCM)
 *   Import          drag-and-drop / file picker -> Clean Boot Protocol
 *   Rollback        snapshot history (timestamp, short hash, task count) with 1-click restore
 *   Judge Sandbox   "Operation: Resurrection Demo", "Simulate Tampered Card" and
 *                   "Test Locked Card (AES-256-GCM)"
 *
 * The drawer renders nothing while BOOTING, CORRUPTED or the Clean Boot Protocol is open,
 * so its backdrop can never sit on top of those modals (all z-50).
 */

import { useCallback, useEffect, useRef, useState } from 'react'
import { Download, Upload, RotateCcw, AlertTriangle, Sparkles, Lock, X } from 'lucide-react'
import { useBiosStore } from '../../store/useBiosStore'
import { playSelectClick } from '../../lib/audioSynth'
import { exportMemoryCardFile, readFileAsText } from '../../lib/runtime'
import { exportSafeMemoryCard } from '../../engine/memoryCard'
import { MIN_PASSPHRASE_LENGTH, exportEncryptedMemoryCard, isAcceptablePassphrase } from '../../engine/cryptoCard'
import { DEMO_PASSPHRASE, buildLockedDemoCard, buildResurrectionDemoCard, buildTamperedCard } from '../../lib/seedData'
import { summarizeReport } from '../../lib/reportSummary'
import type { MemoryCardFile, SanitizationModification } from '../../types/bios'
import { ModificationList } from './ModificationList'

const MONO = '"JetBrains Mono", ui-monospace, monospace'

function totalTasks(card: Pick<MemoryCardFile, 'cartridges'>): number {
  return Object.values(card.cartridges).reduce((n, c) => n + c.tasks.length, 0)
}

interface ExportInfo {
  title: string
  summary: string
  modifications: SanitizationModification[]
}

// ---------------------------------------------------------------------------
// Component
// ---------------------------------------------------------------------------

export function QuickMenu() {
  const visualState      = useBiosStore((s) => s.visualState)
  const quickMenuOpen    = useBiosStore((s) => s.quickMenuOpen)
  const cleanBootOpen    = useBiosStore((s) => s.pendingCleanBoot !== null || s.pendingUnlock !== null)
  const toggleQuickMenu  = useBiosStore((s) => s.toggleQuickMenu)
  const cartridges       = useBiosStore((s) => s.cartridges)
  const slotName         = useBiosStore((s) => s.slotName)
  const rollbackHistory  = useBiosStore((s) => s.rollbackHistory)
  const rollback         = useBiosStore((s) => s.rollback)
  const importMemoryCard = useBiosStore((s) => s.importMemoryCard)
  const markSaved        = useBiosStore((s) => s.markSaved)

  const [isDragging, setIsDragging] = useState(false)
  const [status, setStatus]         = useState('')
  const [exportInfo, setExportInfo] = useState<ExportInfo | null>(null)
  const [encrypt, setEncrypt]       = useState(false)
  const [passphrase, setPassphrase] = useState('')
  const [confirm, setConfirm]       = useState('')
  const [lockingDemo, setLockingDemo] = useState(false)
  const fileInputRef                = useRef<HTMLInputElement>(null)

  // Forget the last export summary, and any typed passphrase, once the drawer closes.
  useEffect(() => {
    if (!quickMenuOpen) {
      setExportInfo(null)
      setPassphrase('')
      setConfirm('')
    }
  }, [quickMenuOpen])

  const passphraseOk = isAcceptablePassphrase(passphrase)
  const passphraseMatches = passphrase === confirm
  const canExport = !encrypt || (passphraseOk && passphraseMatches)

  const flash = useCallback((message: string, ms = 2500) => {
    setStatus(message)
    setTimeout(() => setStatus(''), ms)
  }, [])

  // ---- Safe export: allowlist projection + sanitization BEFORE hashing ----
  const handleExport = async () => {
    playSelectClick()
    setExportInfo(null)

    if (encrypt) {
      if (!canExport) return
      const secret = passphrase
      // Drop the component's copies right away; the value lives only in this call.
      setPassphrase('')
      setConfirm('')
      setStatus('Encrypting (key derivation takes a moment)...')
      try {
        const result = await exportEncryptedMemoryCard(cartridges, slotName, secret)
        if (!result.ok) {
          flash(result.message)
          return
        }
        await exportMemoryCardFile(`${slotName}_export_locked`, result.json)
        markSaved()
        setStatus('')
        setExportInfo({
          title: 'Exported and locked with AES-256-GCM. ',
          summary: summarizeReport(result.report),
          modifications: result.report.modifications,
        })
      } catch {
        flash('Export failed')
      }
      return
    }

    setStatus('Exporting...')
    try {
      const { json, report } = await exportSafeMemoryCard(cartridges, slotName)
      await exportMemoryCardFile(`${slotName}_export`, json)
      markSaved()
      setStatus('')
      setExportInfo({
        title: report.modifications.length === 0 ? 'Exported. ' : 'Exported with changes: ',
        summary: summarizeReport(report),
        modifications: report.modifications,
      })
    } catch {
      flash('Export failed')
    }
  }


  // ---- Import: everything goes through the Clean Boot Protocol ----
  const handleFile = useCallback(
    async (file: File) => {
      if (!file.name.endsWith('.kiromc') && !file.name.endsWith('.json')) {
        flash('Invalid file type. Use a .kiromc file.')
        return
      }
      try {
        await importMemoryCard(await readFileAsText(file), file.name)
      } catch {
        flash('Could not read that file')
      }
    },
    [importMemoryCard, flash],
  )

  const onDrop = useCallback(
    (e: React.DragEvent) => {
      e.preventDefault()
      setIsDragging(false)
      const file = e.dataTransfer.files[0]
      if (file) void handleFile(file)
    },
    [handleFile],
  )

  // ---- Judge Sandbox ----
  const handleResurrection = async () => {
    playSelectClick()
    await importMemoryCard(await buildResurrectionDemoCard(cartridges), 'Operation: Resurrection Demo')
  }

  const handleTampered = async () => {
    playSelectClick()
    await importMemoryCard(await buildTamperedCard(cartridges), 'Simulated tampered card')
  }

  // Real export path: sanitize -> hash -> PBKDF2 (600,000 iterations) -> AES-256-GCM,
  // then the encrypted JSON goes through the same import pipeline as a dropped file.
  const handleLockedDemo = async () => {
    if (lockingDemo) return
    playSelectClick()
    setLockingDemo(true)
    setStatus('Locking a demo card (PBKDF2, 600,000 iterations)...')
    try {
      const locked = await buildLockedDemoCard(cartridges)
      setStatus('')
      await importMemoryCard(locked, 'Locked demo card (AES-256-GCM)')
    } catch {
      flash('Could not build the locked demo card')
    } finally {
      setLockingDemo(false)
    }
  }

  if (!quickMenuOpen || visualState === 'CORRUPTED' || visualState === 'BOOTING' || cleanBootOpen) {
    return null
  }

  const currentTasks = totalTasks({ cartridges })
  const snapshots = rollbackHistory.slice().reverse()

  return (
    <div
      className="fixed inset-0 z-30 flex justify-end bg-[#02040A]/55 backdrop-blur-[3px]"
      onClick={(e) => {
        if (e.target === e.currentTarget) { playSelectClick(); toggleQuickMenu() }
      }}
    >
      <aside
        className="kiro-scroll flex h-full w-[360px] max-w-full flex-col gap-7 overflow-y-auto border-l border-sky-300/35 bg-linear-to-b from-[#0d2d73]/90 to-[#02040A]/97 p-6 shadow-[-24px_0_60px_rgba(2,4,10,0.6)]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <header className="flex items-center justify-between">
          <div className="flex items-center gap-3">
            <h2 className="font-sans text-sm font-semibold uppercase tracking-[0.2em] text-white">
              Quick Menu
            </h2>
            <kbd className="border border-sky-200/40 px-1.5 py-px text-[10px] text-sky-100/80" style={{ fontFamily: MONO }}>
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
          <label className="flex cursor-pointer items-center gap-2.5">
            <input
              type="checkbox"
              checked={encrypt}
              onChange={(e) => {
                setEncrypt(e.target.checked)
                if (!e.target.checked) { setPassphrase(''); setConfirm('') }
              }}
              className="h-3.5 w-3.5 cursor-pointer accent-sky-300"
            />
            <Lock size={13} className="shrink-0 text-sky-200" />
            <span className="font-sans text-xs font-medium text-white">Encrypt with passphrase (AES-256-GCM)</span>
          </label>

          {encrypt && (
            <div className="flex flex-col gap-2">
              <input
                type="password"
                value={passphrase}
                onChange={(e) => setPassphrase(e.target.value)}
                placeholder={`Passphrase (min ${MIN_PASSPHRASE_LENGTH} characters)`}
                autoComplete="new-password"
                spellCheck={false}
                aria-label="Passphrase"
                className="rounded-none border border-sky-300/40 bg-black/40 px-3 py-2 text-xs text-white outline-none placeholder:text-white/35 focus:border-sky-200/80"
                style={{ fontFamily: MONO }}
              />
              <input
                type="password"
                value={confirm}
                onChange={(e) => setConfirm(e.target.value)}
                placeholder="Confirm passphrase"
                autoComplete="new-password"
                spellCheck={false}
                aria-label="Confirm passphrase"
                className="rounded-none border border-sky-300/40 bg-black/40 px-3 py-2 text-xs text-white outline-none placeholder:text-white/35 focus:border-sky-200/80"
                style={{ fontFamily: MONO }}
              />
              {passphrase.length > 0 && !passphraseOk && (
                <p className="font-sans text-[11px] text-amber-200">Use at least {MIN_PASSPHRASE_LENGTH} characters.</p>
              )}
              {confirm.length > 0 && !passphraseMatches && (
                <p className="font-sans text-[11px] text-amber-200">The two passphrases do not match.</p>
              )}
              <p className="font-sans text-[11px] leading-relaxed text-amber-100/90">
                There is no recovery. A lost passphrase cannot be reset, and the card cannot be opened without it.
              </p>
            </div>
          )}

          <ActionButton
            icon={encrypt ? <Lock size={14} /> : <Download size={14} />}
            label={encrypt ? 'Export Encrypted .kiromc (AES-256-GCM)' : 'Export Standard .kiromc'}
            disabled={!canExport}
            onClick={() => { void handleExport() }}
          />

          {encrypt && (
            <p className="font-sans text-[11px] leading-relaxed text-sky-200/80">
              Protects the locked .kiromc file at rest or in transit. Does not protect active browser storage, process memory, or a compromised device.
            </p>
          )}

          <p className="font-sans text-[11px] leading-relaxed text-sky-200/70">
            Exports are cleaned first: secrets are redacted and link credentials, queries and fragments are removed.
          </p>

          {exportInfo && (
            <div className="flex flex-col gap-2 border border-[#4DEEEA]/35 bg-[#4DEEEA]/8 px-3 py-2.5">
              <span className="font-sans text-xs font-medium text-white">
                {exportInfo.title}
                <span className="font-normal text-sky-100/90">{exportInfo.summary}</span>
              </span>
              {exportInfo.modifications.length > 0 && (
                <ModificationList modifications={exportInfo.modifications} max={4} />
              )}
            </div>
          )}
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
            <span className="font-sans text-[11px] text-sky-200/70">or click to browse. Files are inspected before anything is applied.</span>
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
          {snapshots.length > 0 ? (
            <div className="flex flex-col gap-2">
              {snapshots.map((snap, i) => {
                const tasks = totalTasks(snap)
                const delta = tasks - currentTasks
                const isBaseline = i === snapshots.length - 1
                return (
                  <div
                    // two snapshots can legitimately share a hash (e.g. state before and after a no-op), so the position is part of the key
                    key={`${snapshots.length - 1 - i}:${snap.contentHash}`}
                    className="flex items-center justify-between gap-3 border border-sky-300/25 bg-sky-200/5 px-3 py-2.5"
                  >
                    <div className="flex min-w-0 flex-col gap-1">
                      <span className="flex items-center gap-2 font-sans text-xs font-medium text-white/90">
                        {snap.slotName}
                        {isBaseline && (
                          <span className="border border-sky-300/40 px-1 py-px text-[9px] font-semibold uppercase tracking-widest text-sky-200">
                            Baseline
                          </span>
                        )}
                      </span>
                      <span className="text-[10px] text-sky-200/80" style={{ fontFamily: MONO }}>
                        {snap.exportedAt.slice(0, 16).replace('T', ' ')} · #{snap.contentHash.slice(0, 8)}
                      </span>
                      <span className="font-sans text-[11px] text-sky-100/80">
                        {tasks} task{tasks === 1 ? '' : 's'}
                        {delta !== 0 && (
                          <span className="text-sky-200/60"> ({delta > 0 ? '+' : ''}{delta} vs now)</span>
                        )}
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
                )
              })}
            </div>
          ) : (
            <p className="font-sans text-xs text-sky-200/70">
              No snapshots yet. One is saved every time you suspend a cartridge or restore a card.
            </p>
          )}
        </Section>

        {/* Judge demo */}
        <Section label="Judge Sandbox">
          <button
            onClick={() => { void handleResurrection() }}
            className="flex w-full cursor-pointer items-center gap-3 rounded-none border border-[#4DEEEA]/60 bg-[#4DEEEA]/10 px-4 py-3 text-left transition-colors hover:bg-[#4DEEEA]/20"
          >
            <Sparkles size={16} strokeWidth={1.75} className="shrink-0 text-[#4DEEEA]" />
            <span className="flex flex-col gap-0.5">
              <span className="font-sans text-[13px] font-medium text-white">Operation: Resurrection Demo</span>
              <span className="font-sans text-[11px] text-sky-100/80">
                A dirty snapshot (mock key, tokenized link, launch command) goes through the Clean Boot Protocol and conflict resolver.
              </span>
            </span>
          </button>

          <button
            onClick={() => { void handleTampered() }}
            className="flex w-full cursor-pointer items-center gap-3 rounded-none border border-[#FF3B30]/60 bg-[#FF3B30]/12 px-4 py-3 text-left transition-colors hover:bg-[#FF3B30]/20"
          >
            <AlertTriangle size={16} strokeWidth={1.75} className="shrink-0 text-[#FF6B60]" />
            <span className="flex flex-col gap-0.5">
              <span className="font-sans text-[13px] font-medium text-white">Simulate Tampered Card</span>
              <span className="font-sans text-[11px] text-red-100/80">
                A card edited after hashing. Rejected as INTEGRITY_FAILED; your workspace is not touched.
              </span>
            </span>
          </button>

          <button
            onClick={() => { void handleLockedDemo() }}
            disabled={lockingDemo}
            className="flex w-full cursor-pointer items-center gap-3 rounded-none border border-sky-300/60 bg-sky-300/10 px-4 py-3 text-left transition-colors hover:bg-sky-300/20 disabled:cursor-wait disabled:opacity-60"
          >
            <Lock size={16} strokeWidth={1.75} className="shrink-0 text-sky-200" />
            <span className="flex flex-col gap-0.5">
              <span className="font-sans text-[13px] font-medium text-white">Test Locked Card (AES-256-GCM)</span>
              <span className="text-[11px] text-sky-100/80" style={{ fontFamily: MONO }}>
                Demo passphrase: {DEMO_PASSPHRASE}
              </span>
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
  icon, label, onClick, disabled = false,
}: {
  icon: React.ReactNode
  label: string
  onClick: () => void
  disabled?: boolean
}) {
  return (
    <button
      onClick={onClick}
      disabled={disabled}
      className="flex w-full cursor-pointer items-center gap-3 rounded-none border border-[#4DEEEA]/55 bg-[#4DEEEA]/10 px-4 py-2.5 text-left font-sans text-[13px] font-medium text-[#4DEEEA] transition-colors hover:bg-[#4DEEEA]/20 disabled:cursor-not-allowed disabled:opacity-40"
    >
      {icon}
      {label}
    </button>
  )
}

import type React from 'react'
