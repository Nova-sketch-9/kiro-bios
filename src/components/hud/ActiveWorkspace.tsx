/**
 * ActiveWorkspace.tsx - State C
 * Translucent cobalt-glass workspace overlay.
 *
 * Layout (never clips the primary action):
 *   header  fixed   title, live focus timer, quick app launch
 *   body    scrolls AI mode, scratchpad, tasks, saved links (+ YouTube player in YouTube mode)
 *   footer  pinned  agent terminal + "Suspend & Export Standard .kiromc" (unencrypted;
 *                   the encrypted export lives in the Quick Menu)
 *
 * Smart features:
 *   - Local Smart Extract (src/lib/localAgent.ts) is the default: instant, in-browser,
 *     rule-based. It is not a language model and never touches the network.
 *   - Cloud AI is opt-in and falls back to Local Smart Extract on any failure.
 *   - Extracted tasks are PREVIEWED; nothing is written to a cartridge until confirmed.
 *   - Suspend exports through exportSafeMemoryCard() and reports every cleanup.
 *
 * Typography: Plus Jakarta Sans for headings/UI copy, JetBrains Mono only for
 * the timer, URLs and terminal logs.
 */

import { useCallback, useEffect, useRef, useState } from 'react'
import {
  Clock, CheckSquare, Square, ExternalLink,
  FileDown, Video, ArrowRight,
} from 'lucide-react'
import { useBiosStore } from '../../store/useBiosStore'
import { playSuspendChime, playSelectClick } from '../../lib/audioSynth'
import { launchCartridgeApp, exportMemoryCardFile } from '../../lib/runtime'
import { exportSafeMemoryCard } from '../../engine/memoryCard'
import { scrubSecrets } from '../../engine/sanitizer'
import { LOCAL_AGENT_LABEL, localBrief, localExtract } from '../../lib/localAgent'
import type { ExtractProposal } from '../../lib/localAgent'
import { cloudBrief, cloudExtract } from '../../lib/cloudAgent'
import { summarizeReport } from '../../lib/reportSummary'
import type { CartridgeId, TaskItem } from '../../types/bios'

// ---------------------------------------------------------------------------
// Design tokens
// ---------------------------------------------------------------------------

const CARTRIDGE_COLORS: Record<CartridgeId, string> = {
  coding:   '#4DEEEA',
  studying: '#34D399',
  youtube:  '#F87171',
  gaming:   '#A78BFA',
  work:     '#60A5FA',
}

const MONO = '"JetBrains Mono", ui-monospace, monospace'

/** High-contrast ice-blue section heading (Plus Jakarta Sans). */
function SectionLabel({ children }: { children: React.ReactNode }) {
  return (
    <span className="font-sans text-[11px] font-semibold uppercase tracking-[0.18em] text-sky-200/80">
      {children}
    </span>
  )
}

// ---------------------------------------------------------------------------
// YouTube URL parsing (strict: only a real 11-char video id is ever embedded)
// ---------------------------------------------------------------------------

const YOUTUBE_ID = /^[A-Za-z0-9_-]{11}$/

/** Extract a video id from watch / youtu.be / embed / shorts / live links, else null. */
function parseYouTubeId(input: string): string | null {
  let u: URL
  try {
    u = new URL(input.trim())
  } catch {
    return null
  }
  if (u.protocol !== 'https:' && u.protocol !== 'http:') return null

  const host = u.hostname.replace(/^(www|m)\./, '')
  let id: string | null = null

  if (host === 'youtube.com' || host === 'youtube-nocookie.com') {
    if (u.pathname === '/watch') {
      id = u.searchParams.get('v')
    } else {
      const match = u.pathname.match(/^\/(?:embed|shorts|live)\/([^/?#]+)/)
      id = match ? match[1] : null
    }
  } else if (host === 'youtu.be') {
    id = u.pathname.slice(1).split('/')[0] || null
  }

  return id !== null && YOUTUBE_ID.test(id) ? id : null
}

// ---------------------------------------------------------------------------
// Agent terminal log - phase-based progress display
// ---------------------------------------------------------------------------

export type AgentPhase =
  | 'IDLE'
  | 'FETCHING'
  | 'ANALYZING'
  | 'GENERATING'
  | 'WRITING MEMORY CARD'
  | 'DONE'
  | 'ERROR'

interface TerminalLine {
  ts:    string
  phase: AgentPhase
  msg:   string
}

function AgentTerminal({ lines, color }: { lines: TerminalLine[]; color: string }) {
  const bottomRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' })
  }, [lines])

  if (lines.length === 0) return null

  const phaseColor = (p: AgentPhase) => {
    switch (p) {
      case 'FETCHING':             return '#7CB8FF'
      case 'ANALYZING':            return '#C4B5FD'
      case 'GENERATING':           return color
      case 'WRITING MEMORY CARD':  return '#34D399'
      case 'DONE':                 return '#34D399'
      case 'ERROR':                return '#FF6B60'
      default:                     return 'rgba(255,255,255,0.6)'
    }
  }

  return (
    <div
      className="kiro-scroll flex max-h-[84px] flex-col gap-1 overflow-y-auto border border-sky-300/20 bg-black/40 px-3 py-2"
      style={{ fontFamily: MONO }}
    >
      {lines.map((l, i) => (
        <div key={i} className="flex items-start gap-2 text-[10px] leading-snug">
          <span className="shrink-0 text-white/40">{l.ts}</span>
          <span className="shrink-0 tracking-wide" style={{ color: phaseColor(l.phase) }}>
            [{l.phase}]
          </span>
          <span className="text-white/75">{l.msg}</span>
        </div>
      ))}
      <div ref={bottomRef} />
    </div>
  )
}

function useAgentTerminal() {
  const [lines, setLines] = useState<TerminalLine[]>([])

  const push = useCallback((phase: AgentPhase, msg: string) => {
    const ts = new Date().toISOString().slice(11, 19)
    setLines((prev) => [...prev, { ts, phase, msg }])
  }, [])
  const clear = useCallback(() => setLines([]), [])

  return { lines, push, clear }
}

// ---------------------------------------------------------------------------
// Focus Timer
// ---------------------------------------------------------------------------

function TimerDisplay({ seconds, color }: { seconds: number; color: string }) {
  const hh = Math.floor(seconds / 3600).toString().padStart(2, '0')
  const mm = Math.floor((seconds % 3600) / 60).toString().padStart(2, '0')
  const ss = (seconds % 60).toString().padStart(2, '0')
  return (
    <div className="flex items-center gap-2">
      <Clock size={14} color={color} strokeWidth={1.75} />
      <span
        className="tabular-nums text-[15px] tracking-[0.12em]"
        style={{ fontFamily: MONO, color }}
      >
        {hh}:{mm}:{ss}
      </span>
    </div>
  )
}

// ---------------------------------------------------------------------------
// AI mode: Local Smart Extract (default) vs opt-in Cloud AI
// ---------------------------------------------------------------------------

function AiModeToggle() {
  const optIn = useBiosStore((s) => s.cloudAiOptIn)
  const setOptIn = useBiosStore((s) => s.setCloudAiOptIn)

  return (
    <section className="flex flex-col gap-1.5 border border-sky-300/20 bg-black/25 px-3 py-2.5">
      <label className="flex cursor-pointer items-center gap-2.5">
        <input
          type="checkbox"
          checked={optIn}
          onChange={(e) => setOptIn(e.target.checked)}
          className="h-3.5 w-3.5 cursor-pointer accent-sky-300"
        />
        <span className="font-sans text-xs font-medium text-white">
          Use Cloud AI instead of {LOCAL_AGENT_LABEL}
        </span>
      </label>
      <p className="font-sans text-[11px] leading-relaxed text-sky-200/75">
        {optIn
          ? `Secret-scrubbed notes go to a third-party model, and only if this deployment allows it. Otherwise ${LOCAL_AGENT_LABEL} is used.`
          : `${LOCAL_AGENT_LABEL} is rule-based and runs in your browser. Nothing leaves this device.`}
      </p>
    </section>
  )
}

// ---------------------------------------------------------------------------
// Task list
// ---------------------------------------------------------------------------

function TaskList({ cartridgeId, color }: { cartridgeId: CartridgeId; color: string }) {
  const tasks       = useBiosStore((s) => s.cartridges[cartridgeId]?.tasks ?? [])
  const updateTasks = useBiosStore((s) => s.updateTasks)

  const toggle = (task: TaskItem) => {
    playSelectClick()
    updateTasks(cartridgeId, tasks.map((t) => (t.id === task.id ? { ...t, done: !t.done } : t)))
  }

  if (tasks.length === 0) return null

  return (
    <section className="flex flex-col gap-2">
      <SectionLabel>Tasks</SectionLabel>
      <div className="flex flex-col gap-0.5">
        {tasks.map((task) => (
          <button
            key={task.id}
            onClick={() => toggle(task)}
            className="flex cursor-pointer items-start gap-2.5 rounded-none border-0 bg-transparent px-1.5 py-1 text-left transition-colors hover:bg-sky-200/10"
          >
            {task.done ? (
              <CheckSquare size={14} color={color} strokeWidth={1.75} className="mt-0.5 shrink-0" />
            ) : (
              <Square size={14} color="rgba(186,230,253,0.6)" strokeWidth={1.75} className="mt-0.5 shrink-0" />
            )}
            <span
              className={`font-sans text-[13px] leading-snug ${
                task.done ? 'text-white/45 line-through' : 'text-white/90'
              }`}
            >
              {task.text}
              {task.source && (
                <span className="ml-2 text-[10px] text-sky-200/70">from {task.source}</span>
              )}
            </span>
          </button>
        ))}
      </div>
    </section>
  )
}

// ---------------------------------------------------------------------------
// Saved links
// ---------------------------------------------------------------------------

function SavedLinks({ cartridgeId }: { cartridgeId: CartridgeId }) {
  const links = useBiosStore((s) => s.cartridges[cartridgeId]?.savedLinks ?? [])
  if (links.length === 0) return null

  return (
    <section className="flex flex-col gap-2">
      <SectionLabel>Saved Links</SectionLabel>
      <div className="flex flex-col gap-1.5">
        {links.slice(0, 4).map((link, i) => (
          <a
            key={i}
            href={link.url}
            target="_blank"
            rel="noopener noreferrer"
            onClick={() => playSelectClick()}
            className="flex items-center gap-2 px-1.5 text-white/85 no-underline transition-colors hover:text-white"
          >
            <ExternalLink size={12} className="shrink-0 text-sky-200/70" />
            <span className="truncate font-sans text-[13px]">{link.label}</span>
          </a>
        ))}
      </div>
    </section>
  )
}

// ---------------------------------------------------------------------------
// YouTube panel: privacy-enhanced embed (never autoplays) + extract with preview
// ---------------------------------------------------------------------------

interface ExtractPreview {
  target: 'coding' | 'studying'
  items: TaskItem[]
  summary: string
  via: string
}

function YouTubePanel({ color }: { color: string }) {
  const updateTasks = useBiosStore((s) => s.updateTasks)
  const initialUrl  = useBiosStore((s) => s.cartridges.youtube?.savedLinks[0]?.url ?? '')
  const optIn       = useBiosStore((s) => s.cloudAiOptIn)
  const { lines, push, clear } = useAgentTerminal()

  const [url, setUrl]               = useState(initialUrl)
  const [extracting, setExtracting] = useState(false)
  const [target, setTarget]         = useState<'coding' | 'studying'>('coding')
  const [preview, setPreview]       = useState<ExtractPreview | null>(null)
  const [selected, setSelected]     = useState<Set<string>>(new Set())

  const videoId = parseYouTubeId(url)

  const handleExtract = async () => {
    if (extracting || !url.trim()) return
    setExtracting(true)
    setPreview(null)
    clear()
    playSelectClick()

    const state = useBiosStore.getState()
    const input = {
      sourceMode: 'youtube' as const,
      targetMode: target,
      rawNotes: state.cartridges.youtube?.scratchpad ?? '',
      videoTitle: url,
    }

    let proposal: ExtractProposal | null = null
    let via = LOCAL_AGENT_LABEL

    if (state.cloudAiOptIn) {
      push('FETCHING', 'Sending secret-scrubbed notes to Cloud AI...')
      const result = await cloudExtract(input)
      if (result.ok) {
        proposal = result.data
        via = 'Cloud AI'
        push('GENERATING', 'Cloud AI proposed tasks.')
      } else {
        push('ANALYZING', `${result.message} Using ${LOCAL_AGENT_LABEL}.`)
      }
    }

    if (!proposal) {
      push('ANALYZING', `${LOCAL_AGENT_LABEL}: reading your notes in the browser...`)
      proposal = localExtract(input)
      push('GENERATING', `${LOCAL_AGENT_LABEL}: ${proposal.summary}`)
    }

    setPreview({ target, items: proposal.items, summary: proposal.summary, via })
    setSelected(new Set(proposal.items.map((t) => t.id)))
    push('DONE', `${proposal.items.length} task(s) proposed. Review them below; nothing is written until you confirm.`)
    setExtracting(false)
  }

  const toggleSelected = (id: string) => {
    setSelected((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  const confirmPreview = () => {
    if (!preview) return
    playSelectClick()
    const existing = useBiosStore.getState().cartridges[preview.target].tasks
    const known = new Set(existing.map((t) => t.id))
    const fresh = preview.items.filter((t) => selected.has(t.id) && !known.has(t.id))

    push('WRITING MEMORY CARD', `Writing ${fresh.length} task(s) to the ${preview.target} cartridge...`)
    updateTasks(preview.target, [...existing, ...fresh])
    push('DONE', fresh.length === 0 ? 'Nothing new to add.' : `${fresh.length} task(s) added to ${preview.target}.`)
    setPreview(null)
  }

  const discardPreview = () => {
    playSelectClick()
    setPreview(null)
    push('DONE', 'Discarded. Nothing was written.')
  }

  const chosenCount = preview ? preview.items.filter((t) => selected.has(t.id)).length : 0

  return (
    <section className="flex flex-col gap-3">
      <div className="flex flex-col gap-2">
        <SectionLabel>Video URL</SectionLabel>
        <div className="flex gap-2">
          <input
            type="text"
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            placeholder="https://www.youtube.com/watch?v=..."
            spellCheck={false}
            className="flex-1 rounded-none border border-sky-300/30 bg-black/40 px-3 py-2 text-xs text-white/90 outline-none placeholder:text-white/30 focus:border-sky-200/70"
            style={{ fontFamily: MONO }}
          />
          {videoId && (
            <a
              href={`https://www.youtube.com/watch?v=${videoId}`}
              target="_blank"
              rel="noopener noreferrer"
              aria-label="Open on YouTube"
              className="flex items-center border px-3"
              style={{ borderColor: `${color}80`, color, background: `${color}1f` }}
            >
              <Video size={14} />
            </a>
          )}
        </div>
      </div>

      {videoId ? (
        <div
          className="relative w-full border border-sky-300/20 bg-black"
          style={{ aspectRatio: '16 / 9' }}
        >
          <iframe
            key={videoId}
            src={`https://www.youtube-nocookie.com/embed/${videoId}`}
            className="absolute inset-0 h-full w-full border-0"
            allow="encrypted-media; picture-in-picture; clipboard-write"
            referrerPolicy="strict-origin-when-cross-origin"
            allowFullScreen
            loading="lazy"
            title="YouTube player"
          />
        </div>
      ) : (
        url.trim() !== '' && (
          <p className="font-sans text-xs text-amber-200/90">
            That does not look like a YouTube video link.
          </p>
        )
      )}

      <p className="font-sans text-[11px] leading-relaxed text-sky-200/70">
        Paste any YouTube link (watch, youtu.be, embed or shorts) to load it here.
        Uses the privacy-enhanced player; playback never starts on its own.
      </p>

      <div className="flex flex-wrap items-center gap-2">
        <span className="font-sans text-[11px] font-semibold uppercase tracking-[0.18em] text-sky-200/80">
          Extract to
        </span>
        {(['coding', 'studying'] as const).map((t) => (
          <button
            key={t}
            onClick={() => setTarget(t)}
            className="cursor-pointer rounded-none border px-3 py-1 font-sans text-[11px] font-medium uppercase tracking-widest transition-colors"
            style={{
              borderColor: target === t ? color : 'rgba(186,230,253,0.3)',
              background: target === t ? `${color}26` : 'transparent',
              color: target === t ? '#fff' : 'rgba(255,255,255,0.7)',
            }}
          >
            {t}
          </button>
        ))}
        <button
          onClick={() => { void handleExtract() }}
          disabled={extracting || !url.trim()}
          className="flex items-center gap-1.5 rounded-none border px-3 py-1 font-sans text-[11px] font-medium uppercase tracking-widest text-white transition-colors disabled:opacity-40"
          style={{
            borderColor: color,
            background: `${color}2e`,
            cursor: extracting ? 'wait' : 'pointer',
          }}
        >
          {extracting ? 'Working...' : optIn ? 'Extract (Cloud AI)' : 'Local Smart Extract'} <ArrowRight size={11} />
        </button>
      </div>

      {/* Preview: nothing is written until the user confirms */}
      {preview && (
        <div className="flex flex-col gap-2.5 border border-[#4DEEEA]/40 bg-[#4DEEEA]/8 p-3">
          <div className="flex items-center justify-between gap-3">
            <SectionLabel>Proposed tasks for {preview.target}</SectionLabel>
            <span className="font-sans text-[10px] text-sky-200/80">{preview.via}</span>
          </div>
          <div className="flex flex-col gap-0.5">
            {preview.items.map((item) => {
              const on = selected.has(item.id)
              return (
                <button
                  key={item.id}
                  onClick={() => toggleSelected(item.id)}
                  className="flex cursor-pointer items-start gap-2.5 rounded-none border-0 bg-transparent px-1.5 py-1 text-left transition-colors hover:bg-sky-200/10"
                >
                  {on ? (
                    <CheckSquare size={14} color="#4DEEEA" strokeWidth={1.75} className="mt-0.5 shrink-0" />
                  ) : (
                    <Square size={14} color="rgba(186,230,253,0.6)" strokeWidth={1.75} className="mt-0.5 shrink-0" />
                  )}
                  <span className={`font-sans text-[13px] leading-snug ${on ? 'text-white/90' : 'text-white/45'}`}>
                    {item.text}
                  </span>
                </button>
              )
            })}
          </div>
          <div className="flex gap-2">
            <button
              onClick={confirmPreview}
              disabled={chosenCount === 0}
              className="cursor-pointer rounded-none border-2 border-[#4DEEEA] bg-[#4DEEEA]/20 px-3 py-1.5 font-sans text-[11px] font-semibold uppercase tracking-widest text-white transition-colors hover:bg-[#4DEEEA]/30 disabled:cursor-not-allowed disabled:opacity-40"
            >
              Add {chosenCount} to {preview.target}
            </button>
            <button
              onClick={discardPreview}
              className="cursor-pointer rounded-none border border-sky-300/40 bg-transparent px-3 py-1.5 font-sans text-[11px] font-medium uppercase tracking-widest text-sky-100 transition-colors hover:bg-sky-200/10"
            >
              Discard
            </button>
          </div>
        </div>
      )}

      <AgentTerminal lines={lines} color={color} />
    </section>
  )
}

// ---------------------------------------------------------------------------
// Scratchpad
// ---------------------------------------------------------------------------

function Scratchpad({ cartridgeId }: { cartridgeId: CartridgeId }) {
  const scratchpad       = useBiosStore((s) => s.cartridges[cartridgeId]?.scratchpad ?? '')
  const updateScratchpad = useBiosStore((s) => s.updateScratchpad)

  return (
    <section className="flex flex-col gap-2">
      <SectionLabel>Scratchpad</SectionLabel>
      <textarea
        value={scratchpad}
        onChange={(e) => updateScratchpad(cartridgeId, e.target.value)}
        rows={5}
        placeholder="Type notes here..."
        className="kiro-scroll resize-none rounded-none border border-sky-300/25 bg-black/35 px-3 py-2.5 font-sans text-[13px] leading-relaxed text-white/90 outline-none placeholder:text-white/30 focus:border-sky-200/60"
      />
    </section>
  )
}

// ---------------------------------------------------------------------------
// Main export
// ---------------------------------------------------------------------------

export function ActiveWorkspace() {
  const visualState       = useBiosStore((s) => s.visualState)
  const activeId          = useBiosStore((s) => s.activeCartridgeId)
  const focusSeconds      = useBiosStore((s) => s.focusSeconds)
  const timerRunning      = useBiosStore((s) => s.timerRunning)
  const tickTimer         = useBiosStore((s) => s.tickTimer)
  const suspendCartridge  = useBiosStore((s) => s.suspendCartridge)
  const setResumeBrief    = useBiosStore((s) => s.setResumeBrief)
  const markSaved         = useBiosStore((s) => s.markSaved)
  const cartridges        = useBiosStore((s) => s.cartridges)

  const { lines: suspendLines, push: pushSuspend, clear: clearSuspend } = useAgentTerminal()
  const [suspending, setSuspending] = useState(false)

  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null)

  // Run the focus timer
  useEffect(() => {
    if (timerRunning) {
      timerRef.current = setInterval(tickTimer, 1000)
    } else if (timerRef.current) {
      clearInterval(timerRef.current)
    }
    return () => { if (timerRef.current) clearInterval(timerRef.current) }
  }, [timerRunning, tickTimer])

  // A freshly booted cartridge must not inherit the previous one's suspend log.
  useEffect(() => {
    if (visualState === 'BOOTING') clearSuspend()
  }, [visualState, clearSuspend])

  // ---- Smart Suspend: brief -> safe export -> snapshot ----
  const handleSuspend = async () => {
    if (suspending || visualState !== 'ACTIVE' || !activeId) return
    setSuspending(true)
    clearSuspend()
    playSuspendChime()

    const cart = cartridges[activeId]
    const briefInput = { mode: activeId, scratchpad: cart?.scratchpad ?? '', tasks: cart?.tasks ?? [] }

    // 1. "Previously On..." brief (Local Smart Extract unless Cloud AI is opted in)
    let bullets: string[] | null = null
    if (useBiosStore.getState().cloudAiOptIn) {
      pushSuspend('FETCHING', 'Asking Cloud AI for the brief (notes are secret-scrubbed first)...')
      const result = await cloudBrief(briefInput)
      if (result.ok) {
        bullets = result.data.bullets.map((b) => scrubSecrets(b).text)
        pushSuspend('GENERATING', 'Cloud AI brief received.')
      } else {
        pushSuspend('ANALYZING', `${result.message} Using ${LOCAL_AGENT_LABEL}.`)
      }
    }
    if (!bullets) {
      pushSuspend('ANALYZING', `${LOCAL_AGENT_LABEL}: summarizing ${activeId} notes...`)
      bullets = localBrief(briefInput)
      pushSuspend('GENERATING', `${LOCAL_AGENT_LABEL}: wrote 3 "Previously On..." bullets.`)
    }
    setResumeBrief(activeId, bullets)

    // 2. Safe export: allowlist + sanitization BEFORE hashing, with a visible summary
    let reportModified = false
    pushSuspend('WRITING MEMORY CARD', 'Building a cleaned .kiromc export...')
    try {
      const latest = useBiosStore.getState()
      const { json, report } = await exportSafeMemoryCard(latest.cartridges, latest.slotName)
      await exportMemoryCardFile(`${latest.slotName}_${activeId}`, json)
      // Only a successful export clears the unsaved flag; if it failed, the edits are still memory-only.
      markSaved()
      reportModified = report.modified
      pushSuspend(
        'WRITING MEMORY CARD',
        report.modified ? `Export cleaned: ${summarizeReport(report)}.` : 'Export written. Nothing needed cleaning.',
      )
      for (const m of report.modifications.slice(0, 3)) {
        pushSuspend('WRITING MEMORY CARD', `${m.cartridgeId}/${m.field}: ${m.summary}`)
      }
      if (report.modifications.length > 3) {
        pushSuspend('WRITING MEMORY CARD', `+${report.modifications.length - 3} more change(s).`)
      }
    } catch {
      pushSuspend('ERROR', 'Export failed. The state is still saved in memory.')
    }

    // 3. Internal lossless snapshot happens inside suspendCartridge()
    pushSuspend('DONE', 'Session suspended. Tower height updated.')

    // Leave time to read the summary when something was cleaned
    await new Promise<void>((r) => setTimeout(r, reportModified ? 2600 : 900))
    setSuspending(false)
    await suspendCartridge()
  }

  // Esc (handled once, in App) asks the workspace to run the SAME flow as the button.
  const suspendRef = useRef(handleSuspend)
  useEffect(() => {
    suspendRef.current = handleSuspend
  })
  useEffect(() => {
    const onRequest = () => { void suspendRef.current() }
    window.addEventListener('kiro:request-suspend', onRequest)
    return () => window.removeEventListener('kiro:request-suspend', onRequest)
  }, [])

  if (visualState !== 'ACTIVE' || !activeId) return null

  const color = CARTRIDGE_COLORS[activeId] ?? '#4DEEEA'
  const cart  = cartridges[activeId]
  const canLaunch = Boolean(cart?.localLaunchCmd) || (cart?.savedLinks.length ?? 0) > 0

  return (
    <div className="pointer-events-none fixed inset-0 z-30 flex items-start justify-center px-4 pt-24">
      <div
        className="pointer-events-auto flex max-h-[calc(100vh-132px)] w-full max-w-[540px] flex-col border border-sky-300/25 bg-linear-to-b from-[#0d2d73]/80 to-[#02040A]/92 backdrop-blur-md"
        style={{ boxShadow: `0 0 48px ${color}22` }}
      >
        {/* ---- Fixed header ---- */}
        <header className="flex shrink-0 items-center justify-between gap-4 border-b border-sky-300/20 px-6 py-4">
          <div className="flex min-w-0 items-center gap-3">
            <span
              className="h-2 w-2 shrink-0 animate-pulse rounded-full"
              style={{ backgroundColor: color }}
            />
            <h2 className="truncate font-sans text-sm font-semibold uppercase tracking-[0.2em] text-white">
              {cart?.title ?? activeId}
            </h2>
          </div>
          <div className="flex shrink-0 items-center gap-4">
            <TimerDisplay seconds={focusSeconds} color={color} />
            {canLaunch && (
              <button
                onClick={() => { void launchCartridgeApp(cart?.localLaunchCmd, cart?.savedLinks ?? []) }}
                className="flex cursor-pointer items-center gap-1.5 rounded-none border border-sky-300/30 bg-transparent px-2.5 py-1 font-sans text-[11px] font-medium uppercase tracking-widest text-sky-100 transition-colors hover:bg-sky-200/10"
              >
                Launch <ExternalLink size={11} />
              </button>
            )}
          </div>
        </header>

        {/* ---- Scrollable body ---- */}
        <div className="kiro-scroll flex min-h-0 flex-1 flex-col gap-6 overflow-y-auto px-6 py-5">
          <AiModeToggle />
          {activeId === 'youtube' && <YouTubePanel color={color} />}
          <Scratchpad cartridgeId={activeId} />
          <TaskList cartridgeId={activeId} color={color} />
          <SavedLinks cartridgeId={activeId} />
        </div>

        {/* ---- Pinned footer ---- */}
        <footer className="flex shrink-0 flex-col gap-3 border-t border-sky-300/20 bg-[#02040A]/60 px-6 py-4">
          <AgentTerminal lines={suspendLines} color={color} />
          <button
            onClick={() => { void handleSuspend() }}
            disabled={suspending}
            className="flex w-full cursor-pointer items-center justify-center gap-2.5 rounded-none border-2 px-5 py-2.5 font-sans text-xs font-semibold uppercase tracking-[0.2em] text-white transition-opacity hover:opacity-90 active:scale-[0.99] disabled:cursor-wait disabled:opacity-60"
            style={{ borderColor: color, background: `${color}33` }}
          >
            <FileDown size={14} />
            {suspending ? 'Exporting...' : 'Suspend & Export Standard .kiromc'}
            <kbd className="border border-white/40 px-1.5 py-px text-[10px] font-normal normal-case tracking-normal" style={{ fontFamily: MONO }}>
              Esc
            </kbd>
          </button>
          <p className="-mt-1 text-center font-sans text-[11px] text-sky-200/70">
            Downloads sanitized unencrypted card • Press [Tab] for AES-256-GCM encrypted export
          </p>
        </footer>
      </div>
    </div>
  )
}

import type React from 'react'
