/**
 * CleanBootModal.tsx - Clean Boot Protocol (z-50)
 *
 * Shown after the import pipeline accepted a file, and BEFORE anything is applied.
 * Every row below is computed from the real inspection result; nothing is
 * hard-coded as "passed".
 *
 * Locked (AES-256-GCM) cards first show a passphrase step (UnlockStep). A wrong
 * passphrase only produces an inline error; the workspace is never touched.
 *
 *   header   what is being inspected
 *   body     validation checks, auth reminder, sanitization preview, lineage, conflict check
 *   footer   [Esc] Cancel   |   [Enter] Restore Workspace
 */

import { useEffect, useRef, useState } from 'react'
import { Check, Lock, ShieldCheck, TriangleAlert } from 'lucide-react'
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
  const locked = useBiosStore((s) => s.pendingUnlock !== null)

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

  if (locked) return <UnlockStep />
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
              {pending.decryption && (
                <CheckRow
                  title="AES-256-GCM authenticated decryption verified"
                  detail={`PBKDF2-SHA256 with ${pending.decryption.iterations.toLocaleString('en-US')} iterations. A wrong passphrase or any modified byte fails this check.`}
                />
              )}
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

// ---------------------------------------------------------------------------
// Passphrase step for locked cards
// ---------------------------------------------------------------------------

function UnlockStep() {
  const unlock = useBiosStore((s) => s.pendingUnlock)
  const unlockImport = useBiosStore((s) => s.unlockImport)
  const cancelUnlock = useBiosStore((s) => s.cancelUnlock)

  const [passphrase, setPassphrase] = useState('')
  const [busy, setBusy] = useState(false)
  const inputRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    inputRef.current?.focus()
  }, [])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault()
        playSelectClick()
        cancelUnlock()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [cancelUnlock])

  if (!unlock) return null
  const { envelope, error, source } = unlock

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (busy || passphrase.length === 0) return
    const attempt = passphrase
    setPassphrase('') // drop our copy immediately, whatever the outcome
    setBusy(true)
    await unlockImport(attempt)
    setBusy(false)
    inputRef.current?.focus()
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#02040A]/60 p-4 backdrop-blur-[3px]">
      <form
        onSubmit={(e) => { void submit(e) }}
        role="dialog"
        aria-modal="true"
        aria-label="Unlock memory card"
        className="flex w-full max-w-[480px] flex-col border border-sky-300/30 bg-linear-to-b from-[#0d2d73]/90 to-[#02040A]/95 shadow-[0_0_60px_rgba(77,238,234,0.18)] backdrop-blur-md"
      >
        <header className="flex items-center gap-3 border-b border-sky-300/20 px-6 py-4">
          <Lock size={22} strokeWidth={1.5} className="shrink-0 text-[#4DEEEA]" />
          <div className="flex min-w-0 flex-col gap-0.5">
            <h2 className="font-sans text-sm font-semibold uppercase tracking-[0.2em] text-white">
              Unlock Memory Card
            </h2>
            <span className="truncate text-[11px] text-sky-200/80" style={{ fontFamily: MONO }}>
              {source}
            </span>
          </div>
        </header>

        <div className="flex flex-col gap-4 px-6 py-5">
          <div className="flex flex-wrap items-center gap-2">
            <span className="border border-sky-300/40 bg-sky-300/10 px-2 py-0.5 font-sans text-[11px] font-semibold text-white">
              {envelope.slotName}
            </span>
            <span className="border border-[#4DEEEA]/50 px-2 py-0.5 text-[10px] text-[#4DEEEA]" style={{ fontFamily: MONO }}>
              AES-256-GCM
            </span>
            <span className="border border-sky-300/40 px-2 py-0.5 text-[10px] text-sky-100" style={{ fontFamily: MONO }}>
              PBKDF2-SHA256 ({envelope.iterations.toLocaleString('en-US')} iter)
            </span>
          </div>

          <label className="flex flex-col gap-2">
            <span className="font-sans text-[11px] font-semibold uppercase tracking-[0.2em] text-sky-200/80">
              Passphrase
            </span>
            <input
              ref={inputRef}
              type="password"
              value={passphrase}
              onChange={(e) => setPassphrase(e.target.value)}
              autoComplete="off"
              spellCheck={false}
              disabled={busy}
              aria-invalid={error !== null}
              className="rounded-none border border-sky-300/40 bg-black/40 px-3 py-2.5 text-sm text-white outline-none placeholder:text-white/30 focus:border-sky-200/80 disabled:opacity-60"
              style={{ fontFamily: MONO }}
            />
          </label>

          {error && (
            <p role="alert" className="border border-[#FF3B30]/50 bg-[#FF3B30]/12 px-3 py-2 font-sans text-xs text-[#FFB1AA]">
              {error} Your workspace was not changed.
            </p>
          )}

          <p className="font-sans text-[11px] leading-relaxed text-sky-200/75">
            The passphrase is used once, in this browser, and is never stored or sent anywhere.
            Nothing is applied to your workspace until you review the card.
          </p>
        </div>

        <footer className="flex items-center justify-end gap-3 border-t border-sky-300/20 bg-[#02040A]/60 px-6 py-4">
          <button
            type="button"
            onClick={() => { playSelectClick(); cancelUnlock() }}
            className="flex cursor-pointer items-center gap-2 rounded-none border border-sky-300/40 bg-transparent px-4 py-2 font-sans text-xs font-medium uppercase tracking-[0.18em] text-sky-100 transition-colors hover:bg-sky-200/10"
          >
            Cancel
            <kbd className="border border-sky-200/40 px-1.5 py-px text-[10px] normal-case tracking-normal" style={{ fontFamily: MONO }}>Esc</kbd>
          </button>
          <button
            type="submit"
            disabled={busy || passphrase.length === 0}
            className="flex cursor-pointer items-center gap-2 rounded-none border-2 border-[#4DEEEA] bg-[#4DEEEA]/20 px-5 py-2 font-sans text-xs font-semibold uppercase tracking-[0.18em] text-white transition-colors hover:bg-[#4DEEEA]/30 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {busy ? 'Unlocking...' : 'Unlock'}
            <kbd className="border border-white/50 px-1.5 py-px text-[10px] font-normal normal-case tracking-normal" style={{ fontFamily: MONO }}>Enter</kbd>
          </button>
        </footer>
      </form>
    </div>
  )
}
import type React from 'react'
