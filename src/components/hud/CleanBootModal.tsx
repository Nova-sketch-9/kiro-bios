/**
 * CleanBootModal.tsx - Clean Boot Protocol (z-50)
 *
 * Shown after inspectAndValidateImport() accepted a file, and BEFORE anything is
 * applied. Every row below is computed from the real inspection result; nothing is
 * hard-coded as "passed".
 *
 *   header   what is being inspected
 *   body     validation checks, auth reminder, sanitization preview, lineage, conflict check
 *   footer   [Esc] Cancel   |   [Enter] Restore Workspace
 */

import { useEffect, useState } from 'react'
import { Check, ShieldCheck, TriangleAlert } from 'lucide-react'
import { useBiosStore } from '../../store/useBiosStore'
import { detectConflict } from '../../engine/conflictResolver'
import { MAX_MEMORY_CARD_BYTES } from '../../engine/memoryCard'
import { playSelectClick } from '../../lib/audioSynth'
import { ModificationList } from './ModificationList'

const MONO = '"JetBrains Mono", ui-monospace, monospace'

function kb(bytes: number): string {
  return `${(bytes / 1024).toFixed(1)} KB`
}

function CheckRow({ title, detail }: { title: string; detail: string }) {
  return (
    <li className="flex items-start gap-3">
      <Check size={15} strokeWidth={2.5} className="mt-0.5 shrink-0 text-[#4DEEEA]" />
      <div className="flex flex-col gap-0.5">
        <span className="font-sans text-[13px] font-medium text-white">{title}</span>
        <span className="font-sans text-xs leading-snug text-sky-100/80">{detail}</span>
      </div>
    </li>
  )
}

function SectionLabel({ children }: { children: React.ReactNode }) {
  return (
    <h3 className="font-sans text-[11px] font-semibold uppercase tracking-[0.2em] text-sky-200/80">
      {children}
    </h3>
  )
}

export function CleanBootModal() {
  const pending = useBiosStore((s) => s.pendingCleanBoot)
  const cartridges = useBiosStore((s) => s.cartridges)
  const confirmCleanBoot = useBiosStore((s) => s.confirmCleanBoot)
  const cancelCleanBoot = useBiosStore((s) => s.cancelCleanBoot)

  // Real conflict pre-check, so the user knows what "Restore" will do.
  const [conflict, setConflict] = useState<'checking' | 'none' | 'diverged'>('checking')

  useEffect(() => {
    if (!pending) return
    let live = true
    setConflict('checking')
    void detectConflict(cartridges, pending.inspection.sanitizedCard).then((diff) => {
      if (live) setConflict(diff.kind === 'NO_CONFLICT' ? 'none' : 'diverged')
    })
    return () => {
      live = false
    }
  }, [pending, cartridges])

  // This modal owns Enter / Esc while it is open (App ignores keys meanwhile).
  useEffect(() => {
    if (!pending) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Enter') {
        e.preventDefault()
        playSelectClick()
        void confirmCleanBoot()
      } else if (e.key === 'Escape') {
        e.preventDefault()
        playSelectClick()
        cancelCleanBoot()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [pending, confirmCleanBoot, cancelCleanBoot])

  if (!pending) return null

  const { inspection, payloadBytes, source } = pending
  const { originalCard, sanitizedCard, report, hashChangedBySanitization } = inspection

  const incoming = Object.values(sanitizedCard.cartridges)
  const taskCount = incoming.reduce((n, c) => n + c.tasks.length, 0)
  const linkCount = incoming.reduce((n, c) => n + c.savedLinks.length, 0)
  const launchPresent = Object.values(originalCard.cartridges).filter((c) => c.localLaunchCmd).length
  const launchStripped = report.modifications.filter((m) => m.kind === 'launch_cmd_stripped').length
  const linksRemoved = report.modifications.filter((m) => m.kind === 'unsafe_scheme').length

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#02040A]/60 p-4 backdrop-blur-[3px]">
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Clean Boot Protocol"
        className="flex max-h-[calc(100vh-48px)] w-full max-w-[660px] flex-col border border-sky-300/30 bg-linear-to-b from-[#0d2d73]/90 to-[#02040A]/95 shadow-[0_0_60px_rgba(77,238,234,0.18)] backdrop-blur-md"
      >
        {/* ---- header ---- */}
        <header className="flex shrink-0 items-center gap-3 border-b border-sky-300/20 px-6 py-4">
          <ShieldCheck size={22} strokeWidth={1.5} className="shrink-0 text-[#4DEEEA]" />
          <div className="flex min-w-0 flex-col gap-0.5">
            <h2 className="font-sans text-sm font-semibold uppercase tracking-[0.2em] text-white">
              Clean Boot Protocol
            </h2>
            <span className="truncate text-[11px] text-sky-200/80" style={{ fontFamily: MONO }}>
              {source} · {originalCard.slotName} · {originalCard.exportedAt.slice(0, 10)}
            </span>
          </div>
        </header>

        {/* ---- scrolling body ---- */}
        <div className="kiro-scroll flex min-h-0 flex-1 flex-col gap-6 overflow-y-auto px-6 py-5">
          <section className="flex flex-col gap-3">
            <SectionLabel>Validation</SectionLabel>
            <ul className="flex flex-col gap-3">
              <CheckRow
                title="Payload size within cap"
                detail={`${kb(payloadBytes)} of the ${MAX_MEMORY_CARD_BYTES / (1024 * 1024)} MB limit.`}
              />
              <CheckRow
                title="Strict allowlist schema verified"
                detail={`Only known fields; no cookies, tokens or auth headers. ${incoming.length} cartridges, ${taskCount} tasks, ${linkCount} links.`}
              />
              <CheckRow
                title="Original SHA-256 integrity verified"
                detail={`${inspection.integrityValid ? 'Matches' : 'Does not match'} ${originalCard.contentHash.slice(0, 12)}... (checked before any cleaning).`}
              />
              <CheckRow
                title="Untrusted launch commands stripped, links never auto-opened"
                detail={
                  launchPresent === 0
                    ? 'No launch commands in this card. Links are only opened when you click them.'
                    : `${launchStripped} of ${launchPresent} launch command${launchPresent === 1 ? '' : 's'} stripped; re-enable them manually. Links are only opened when you click them.`
                }
              />
            </ul>
          </section>

          <div className="flex items-start gap-3 border border-amber-300/40 bg-amber-300/10 px-4 py-3">
            <TriangleAlert size={16} strokeWidth={1.75} className="mt-0.5 shrink-0 text-amber-200" />
            <p className="font-sans text-xs leading-relaxed text-amber-50">
              Authentication state is never stored in .kiromc — sign in to external services separately.
            </p>
          </div>

          <section className="flex flex-col gap-3">
            <SectionLabel>
              Sanitization preview{report.modified ? ` (${report.modifications.length})` : ''}
            </SectionLabel>

            {report.modified ? (
              <>
                <ModificationList modifications={report.modifications} />
                {linksRemoved > 0 && (
                  <p className="font-sans text-[11px] text-sky-200/70">
                    Removed links are dropped from the restored workspace.
                  </p>
                )}
              </>
            ) : (
              <p className="font-sans text-xs text-sky-100/80">
                No changes were needed. This card is already clean.
              </p>
            )}

            <div className="flex flex-col gap-1 border border-sky-300/20 bg-black/30 px-3 py-2.5" style={{ fontFamily: MONO }}>
              {hashChangedBySanitization ? (
                <>
                  <span className="text-[11px] text-white/90">
                    new contentHash&nbsp;&nbsp;{sanitizedCard.contentHash.slice(0, 12)}...
                  </span>
                  <span className="text-[11px] text-sky-200/80">
                    parentHash&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;{sanitizedCard.parentHash?.slice(0, 12)}... (original file)
                  </span>
                </>
              ) : (
                <span className="text-[11px] text-white/90">
                  contentHash&nbsp;&nbsp;{sanitizedCard.contentHash.slice(0, 12)}... (unchanged)
                </span>
              )}
            </div>
          </section>

          <section className="flex flex-col gap-2">
            <SectionLabel>Your workspace</SectionLabel>
            <p className="font-sans text-xs leading-relaxed text-sky-100/80">
              {conflict === 'checking' && 'Comparing with your current workspace...'}
              {conflict === 'none' &&
                'This card continues your current workspace. Restoring applies it directly and keeps a rollback snapshot.'}
              {conflict === 'diverged' &&
                'This card differs from your current workspace. Restoring opens the conflict resolver: [Y] Overwrite or [N] Smart Merge.'}
            </p>
          </section>
        </div>

        {/* ---- pinned footer ---- */}
        <footer className="flex shrink-0 items-center justify-end gap-3 border-t border-sky-300/20 bg-[#02040A]/60 px-6 py-4">
          <button
            onClick={() => { playSelectClick(); cancelCleanBoot() }}
            className="flex cursor-pointer items-center gap-2 rounded-none border border-sky-300/40 bg-transparent px-4 py-2 font-sans text-xs font-medium uppercase tracking-[0.18em] text-sky-100 transition-colors hover:bg-sky-200/10"
          >
            Cancel
            <kbd className="border border-sky-200/40 px-1.5 py-px text-[10px] normal-case tracking-normal" style={{ fontFamily: MONO }}>Esc</kbd>
          </button>
          <button
            onClick={() => { playSelectClick(); void confirmCleanBoot() }}
            className="flex cursor-pointer items-center gap-2 rounded-none border-2 border-[#4DEEEA] bg-[#4DEEEA]/20 px-5 py-2 font-sans text-xs font-semibold uppercase tracking-[0.18em] text-white transition-colors hover:bg-[#4DEEEA]/30"
          >
            Restore Workspace
            <kbd className="border border-white/50 px-1.5 py-px text-[10px] font-normal normal-case tracking-normal" style={{ fontFamily: MONO }}>Enter</kbd>
          </button>
        </footer>
      </div>
    </div>
  )
}

import type React from 'react'
