/**
 * ActiveWorkspace.tsx — State C
 * Translucent cobalt-glass workspace overlay.
 *
 * Phase 4 additions:
 *   - AgentTerminal: live status log  FETCHING → ANALYZING → GENERATING → WRITING MEMORY CARD
 *     shown for both Cross-Cartridge Extract and Smart Suspend briefing.
 *   - Suspend now calls /api/agent/brief first, writes resumeBrief back into
 *     the store, then snapshots the .kiromc.
 */

import { useEffect, useRef, useState } from 'react'
import {
  Clock, CheckSquare, Square, ExternalLink,
  FileDown, Video, ArrowRight,
} from 'lucide-react'
import { useBiosStore } from '../../store/useBiosStore'
import { playSuspendChime, playSelectClick } from '../../lib/audioSynth'
import { launchCartridgeApp, exportMemoryCardFile } from '../../lib/runtime'
import { serialize } from '../../engine/memoryCard'
import type { CartridgeId, TaskItem } from '../../types/bios'

// ─────────────────────────────────────────────────────────────────────────────
// Design tokens
// ─────────────────────────────────────────────────────────────────────────────

const CARTRIDGE_COLORS: Record<CartridgeId, string> = {
  coding:   '#4DEEEA',
  studying: '#34D399',
  youtube:  '#F87171',
  gaming:   '#A78BFA',
  work:     '#60A5FA',
}

// ─────────────────────────────────────────────────────────────────────────────
// Agent terminal log — phase-based progress display
// ─────────────────────────────────────────────────────────────────────────────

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

function AgentTerminal({
  lines,
  color,
}: {
  lines: TerminalLine[]
  color: string
}) {
  const bottomRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' })
  }, [lines])

  if (lines.length === 0) return null

  const phaseColor = (p: AgentPhase) => {
    switch (p) {
      case 'FETCHING':             return '#60A5FA'
      case 'ANALYZING':            return '#A78BFA'
      case 'GENERATING':           return color
      case 'WRITING MEMORY CARD':  return '#34D399'
      case 'DONE':                 return '#34D399'
      case 'ERROR':                return '#FF3B30'
      default:                     return 'rgba(255,255,255,0.4)'
    }
  }

  return (
    <div
      className="flex flex-col gap-0.5 overflow-y-auto"
      style={{
        maxHeight: 100,
        background: 'rgba(0,0,0,0.35)',
        border: `1px solid ${color}20`,
        padding: '6px 10px',
      }}
    >
      {lines.map((l, i) => (
        <div key={i} className="flex items-start gap-2 leading-none">
          <span
            style={{
              fontFamily: '"JetBrains Mono", monospace',
              fontSize: '9px',
              color: 'rgba(255,255,255,0.25)',
              flexShrink: 0,
            }}
          >
            {l.ts}
          </span>
          <span
            style={{
              fontFamily: '"JetBrains Mono", monospace',
              fontSize: '9px',
              color: phaseColor(l.phase),
              flexShrink: 0,
              letterSpacing: '0.08em',
            }}
          >
            [{l.phase}]
          </span>
          <span
            style={{
              fontFamily: '"JetBrains Mono", monospace',
              fontSize: '9px',
              color: 'rgba(255,255,255,0.55)',
            }}
          >
            {l.msg}
          </span>
        </div>
      ))}
      <div ref={bottomRef} />
    </div>
  )
}

// ─────────────────────────────────────────────────────────────────────────────
// Hook: manage terminal lines + push helper
// ─────────────────────────────────────────────────────────────────────────────

function useAgentTerminal() {
  const [lines, setLines] = useState<TerminalLine[]>([])

  const push = (phase: AgentPhase, msg: string) => {
    const ts = new Date().toISOString().slice(11, 19)
    setLines((prev) => [...prev, { ts, phase, msg }])
  }

  const clear = () => setLines([])

  return { lines, push, clear }
}

// ─────────────────────────────────────────────────────────────────────────────
// Focus Timer
// ─────────────────────────────────────────────────────────────────────────────

function TimerDisplay({ seconds, color }: { seconds: number; color: string }) {
  const hh = Math.floor(seconds / 3600).toString().padStart(2, '0')
  const mm = Math.floor((seconds % 3600) / 60).toString().padStart(2, '0')
  const ss = (seconds % 60).toString().padStart(2, '0')
  return (
    <div className="flex items-center gap-2">
      <Clock size={14} color={color} strokeWidth={1.5} />
      <span
        className="tabular-nums"
        style={{ fontFamily: '"JetBrains Mono", monospace', fontSize: '15px', color, letterSpacing: '0.12em' }}
      >
        {hh}:{mm}:{ss}
      </span>
    </div>
  )
}

// ─────────────────────────────────────────────────────────────────────────────
// Task list
// ─────────────────────────────────────────────────────────────────────────────

function TaskList({ cartridgeId, color }: { cartridgeId: CartridgeId; color: string }) {
  const tasks       = useBiosStore((s) => s.cartridges[cartridgeId]?.tasks ?? [])
  const updateTasks = useBiosStore((s) => s.updateTasks)

  const toggle = (task: TaskItem) => {
    playSelectClick()
    updateTasks(cartridgeId, tasks.map((t) => t.id === task.id ? { ...t, done: !t.done } : t))
  }

  if (tasks.length === 0) return null

  return (
    <div className="flex flex-col gap-1.5">
      <span style={{ fontFamily: '"JetBrains Mono", monospace', fontSize: '9px', color: color + '80', letterSpacing: '0.2em' }}>
        TASKS
      </span>
      <div className="flex flex-col gap-1" style={{ maxHeight: 160, overflowY: 'auto' }}>
        {tasks.map((task) => (
          <button
            key={task.id}
            onClick={() => toggle(task)}
            className="flex items-start gap-2 text-left hover:bg-white/5 px-1 py-0.5 transition-colors"
            style={{ background: 'none', border: 'none', cursor: 'pointer', borderRadius: 0 }}
          >
            {task.done
              ? <CheckSquare size={12} color={color} strokeWidth={1.5} style={{ flexShrink: 0, marginTop: 2 }} />
              : <Square      size={12} color="rgba(255,255,255,0.3)" strokeWidth={1.5} style={{ flexShrink: 0, marginTop: 2 }} />
            }
            <span
              style={{
                fontFamily: '"Plus Jakarta Sans", system-ui, sans-serif',
                fontSize: '11px',
                color: task.done ? 'rgba(255,255,255,0.3)' : 'rgba(255,255,255,0.75)',
                textDecoration: task.done ? 'line-through' : 'none',
                lineHeight: 1.5,
              }}
            >
              {task.text}
              {task.source && (
                <span style={{ color: color + '80', fontSize: '9px', marginLeft: 6 }}>← {task.source}</span>
              )}
            </span>
          </button>
        ))}
      </div>
    </div>
  )
}

// ─────────────────────────────────────────────────────────────────────────────
// Saved links
// ─────────────────────────────────────────────────────────────────────────────

function SavedLinks({ cartridgeId, color }: { cartridgeId: CartridgeId; color: string }) {
  const links = useBiosStore((s) => s.cartridges[cartridgeId]?.savedLinks ?? [])
  if (links.length === 0) return null
  return (
    <div className="flex flex-col gap-1.5">
      <span style={{ fontFamily: '"JetBrains Mono", monospace', fontSize: '9px', color: color + '80', letterSpacing: '0.2em' }}>
        SAVED LINKS
      </span>
      {links.slice(0, 4).map((link, i) => (
        <a
          key={i}
          href={link.url}
          target="_blank"
          rel="noopener noreferrer"
          className="flex items-center gap-2 hover:opacity-80 transition-opacity"
          onClick={() => playSelectClick()}
          style={{ textDecoration: 'none' }}
        >
          <ExternalLink size={10} color={color + '80'} />
          <span style={{ fontFamily: '"Plus Jakarta Sans", system-ui, sans-serif', fontSize: '11px', color: 'rgba(255,255,255,0.55)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
            {link.label}
          </span>
        </a>
      ))}
    </div>
  )
}

// ─────────────────────────────────────────────────────────────────────────────
// YouTube panel — with streaming terminal
// ─────────────────────────────────────────────────────────────────────────────

function YouTubePanel({ color }: { color: string }) {
  const cartridges  = useBiosStore((s) => s.cartridges)
  const updateTasks = useBiosStore((s) => s.updateTasks)
  const { lines, push, clear } = useAgentTerminal()

  const [url, setUrl]           = useState(cartridges.youtube?.savedLinks[0]?.url ?? '')
  const [extracting, setExtracting] = useState(false)
  const [target, setTarget]     = useState<'coding' | 'studying'>('coding')

  const youtubeEmbedId = (() => {
    try {
      const u = new URL(url)
      return u.searchParams.get('v') ?? u.pathname.slice(1)
    } catch { return null }
  })()

  const handleExtract = async () => {
    if (!url.trim()) return
    setExtracting(true)
    clear()
    playSelectClick()

    push('FETCHING', `Sending notes from ${cartridges.youtube?.title ?? 'YouTube'} to agent...`)

    try {
      push('ANALYZING', 'Parsing video notes and scratchpad content...')
      const res = await fetch('/api/agent/extract', {
        method:  'POST',
        headers: { 'Content-Type': 'application/json' },
        body:    JSON.stringify({
          sourceMode: 'youtube',
          targetMode: target,
          rawNotes:   cartridges.youtube?.scratchpad ?? '',
          videoTitle: url,
        }),
      })

      push('GENERATING', `Generating ${target} tasks from agent response...`)

      if (res.ok) {
        const data = await res.json() as { items: TaskItem[]; summary: string }
        push('WRITING MEMORY CARD', `Writing ${data.items.length} task(s) → ${target} cartridge...`)
        const existing = cartridges[target]?.tasks ?? []
        updateTasks(target, [...existing, ...data.items])
        push('DONE', `${data.items.length} task(s) written. Summary: ${data.summary.slice(0, 60)}...`)
      } else {
        push('ERROR', `Agent returned ${res.status} — check Vercel logs.`)
      }
    } catch (err) {
      push('ERROR', `Network error: ${String(err).slice(0, 60)}`)
    } finally {
      setExtracting(false)
    }
  }

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-col gap-1.5">
        <span style={{ fontFamily: '"JetBrains Mono", monospace', fontSize: '9px', color: color + '80', letterSpacing: '0.2em' }}>
          VIDEO URL
        </span>
        <div className="flex gap-2">
          <input
            type="text"
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            placeholder="https://youtube.com/watch?v=..."
            className="flex-1 bg-black/40 text-white/80 outline-none px-3 py-1.5 text-[11px] placeholder:text-white/20"
            style={{ border: `1px solid ${color}30`, borderRadius: 0, fontFamily: '"JetBrains Mono", monospace' }}
          />
          {url && (
            <a
              href={url}
              target="_blank"
              rel="noopener noreferrer"
              className="flex items-center px-3"
              style={{ border: `1px solid ${color}40`, color, background: color + '15' }}
            >
              <Video size={14} />
            </a>
          )}
        </div>
      </div>

      {youtubeEmbedId && (
        <div className="relative" style={{ aspectRatio: '16/9', background: '#000', border: `1px solid ${color}20` }}>
          <iframe
            src={`https://www.youtube.com/embed/${youtubeEmbedId}`}
            className="absolute inset-0 w-full h-full"
            allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
            allowFullScreen
            title="YouTube player"
          />
        </div>
      )}

      <div className="flex items-center gap-2 flex-wrap">
        <span style={{ fontFamily: '"JetBrains Mono", monospace', fontSize: '9px', color: 'rgba(255,255,255,0.3)', letterSpacing: '0.15em' }}>
          EXTRACT TO
        </span>
        {(['coding', 'studying'] as const).map((t) => (
          <button
            key={t}
            onClick={() => setTarget(t)}
            className="px-2.5 py-1 text-[10px] tracking-widest transition-all"
            style={{
              borderRadius: 0,
              border: target === t ? `1px solid ${color}` : '1px solid rgba(255,255,255,0.15)',
              background: target === t ? color + '18' : 'transparent',
              color: target === t ? color : 'rgba(255,255,255,0.4)',
              fontFamily: '"JetBrains Mono", monospace',
              cursor: 'pointer',
            }}
          >
            {t.toUpperCase()}
          </button>
        ))}
        <button
          onClick={() => { void handleExtract() }}
          disabled={extracting || !url}
          className="flex items-center gap-1.5 px-3 py-1 text-[10px] tracking-widest transition-all disabled:opacity-40"
          style={{
            borderRadius: 0,
            border: `1px solid ${color}`,
            background: color + '18',
            color,
            fontFamily: '"JetBrains Mono", monospace',
            cursor: extracting ? 'wait' : 'pointer',
          }}
        >
          {extracting ? 'Running...' : 'Extract'} <ArrowRight size={10} />
        </button>
      </div>

      {/* Live agent terminal */}
      <AgentTerminal lines={lines} color={color} />
    </div>
  )
}

// ─────────────────────────────────────────────────────────────────────────────
// Scratchpad
// ─────────────────────────────────────────────────────────────────────────────

function Scratchpad({ cartridgeId, color }: { cartridgeId: CartridgeId; color: string }) {
  const scratchpad       = useBiosStore((s) => s.cartridges[cartridgeId]?.scratchpad ?? '')
  const updateScratchpad = useBiosStore((s) => s.updateScratchpad)
  return (
    <div className="flex flex-col gap-1.5">
      <span style={{ fontFamily: '"JetBrains Mono", monospace', fontSize: '9px', color: color + '80', letterSpacing: '0.2em' }}>
        SCRATCHPAD
      </span>
      <textarea
        value={scratchpad}
        onChange={(e) => updateScratchpad(cartridgeId, e.target.value)}
        rows={4}
        className="bg-black/30 text-white/70 outline-none px-3 py-2 text-[11px] resize-none leading-relaxed"
        style={{ border: `1px solid ${color}20`, borderRadius: 0, fontFamily: '"JetBrains Mono", monospace' }}
        placeholder="Type notes here..."
      />
    </div>
  )
}

// ─────────────────────────────────────────────────────────────────────────────
// Main export
// ─────────────────────────────────────────────────────────────────────────────

export function ActiveWorkspace() {
  const visualState       = useBiosStore((s) => s.visualState)
  const activeId          = useBiosStore((s) => s.activeCartridgeId)
  const focusSeconds      = useBiosStore((s) => s.focusSeconds)
  const timerRunning      = useBiosStore((s) => s.timerRunning)
  const tickTimer         = useBiosStore((s) => s.tickTimer)
  const suspendCartridge  = useBiosStore((s) => s.suspendCartridge)
  const cartridges        = useBiosStore((s) => s.cartridges)
  const slotName          = useBiosStore((s) => s.slotName)
  const updateScratchpad  = useBiosStore((s) => s.updateScratchpad)

  const { lines: suspendLines, push: pushSuspend, clear: clearSuspend } = useAgentTerminal()
  const [suspending, setSuspending] = useState(false)

  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null)

  // Run the focus timer
  useEffect(() => {
    if (timerRunning) {
      timerRef.current = setInterval(tickTimer, 1000)
    } else {
      if (timerRef.current) clearInterval(timerRef.current)
    }
    return () => { if (timerRef.current) clearInterval(timerRef.current) }
  }, [timerRunning, tickTimer])

  if (visualState !== 'ACTIVE' || !activeId) return null

  const color = CARTRIDGE_COLORS[activeId] ?? '#4DEEEA'
  const cart  = cartridges[activeId]

  // ---- Smart Suspend with live terminal + AI brief ----
  const handleSuspend = async () => {
    if (suspending) return
    setSuspending(true)
    clearSuspend()
    playSuspendChime()

    // Phase 1: call AI brief agent
    pushSuspend('ANALYZING', `Compressing ${activeId} scratchpad for resume brief...`)
    try {
      const briefRes = await fetch('/api/agent/brief', {
        method:  'POST',
        headers: { 'Content-Type': 'application/json' },
        body:    JSON.stringify({
          mode:       activeId,
          scratchpad: cart?.scratchpad ?? '',
          tasks:      cart?.tasks ?? [],
        }),
      })

      if (briefRes.ok) {
        pushSuspend('GENERATING', 'AI generated "Previously On..." bullets...')
        const brief = await briefRes.json() as { bullets: [string, string, string] }
        // Write bullets back into scratchpad store field (resumeBrief lives on CartridgeState)
        // We update the scratchpad with appended brief marker so it round-trips cleanly.
        const briefBlock = `\n\n── Previously On ──\n${brief.bullets.map((b, i) => `${i + 1}. ${b}`).join('\n')}`
        if (cart && !cart.scratchpad.includes('── Previously On ──')) {
          updateScratchpad(activeId, cart.scratchpad + briefBlock)
        }
        pushSuspend('GENERATING', `Brief: "${brief.bullets[0].slice(0, 55)}..."`)
      } else {
        pushSuspend('ANALYZING', 'Agent unavailable — using local brief fallback.')
      }
    } catch {
      pushSuspend('ANALYZING', 'No network — skipping AI brief, saving state directly.')
    }

    // Phase 2: serialize + export
    pushSuspend('WRITING MEMORY CARD', `Serialising ${slotName}_${activeId}.kiromc...`)
    try {
      const json = await serialize(cartridges, slotName, null)
      await exportMemoryCardFile(`${slotName}_${activeId}`, json)
      pushSuspend('WRITING MEMORY CARD', 'Snapshot written to disk / downloaded.')
    } catch {
      pushSuspend('WRITING MEMORY CARD', 'Export failed — state saved in memory only.')
    }

    pushSuspend('DONE', 'Session suspended. Tower height updated.')

    // Brief delay so user can read the terminal
    await new Promise<void>((r) => setTimeout(r, 900))
    setSuspending(false)
    await suspendCartridge()
  }

  return (
    <div
      className="fixed inset-0 z-30 flex items-start justify-center pt-24 px-4 pb-6 overflow-hidden"
      style={{ pointerEvents: 'none' }}
    >
      <div
        className="flex flex-col gap-5 w-full"
        style={{
          maxWidth: 520,
          pointerEvents: 'auto',
          background: 'linear-gradient(160deg, #0d2d7375 0%, #02040Acc 100%)',
          border: `1px solid ${color}30`,
          boxShadow: `0 0 40px ${color}18`,
          padding: '20px 24px',
          overflowY: 'auto',
          maxHeight: 'calc(100vh - 112px)',
        }}
      >
        {/* Header */}
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-3">
            <span className="w-2 h-2 rounded-full animate-pulse" style={{ backgroundColor: color, flexShrink: 0 }} />
            <span style={{ fontFamily: '"Plus Jakarta Sans", system-ui, sans-serif', fontSize: '12px', color: 'rgba(255,255,255,0.9)', letterSpacing: '0.2em', textTransform: 'uppercase' }}>
              {cart?.title ?? activeId}
            </span>
          </div>
          <TimerDisplay seconds={focusSeconds} color={color} />
        </div>

        <div style={{ height: 1, background: `linear-gradient(to right, ${color}40, transparent)` }} />

        {activeId === 'youtube' && <YouTubePanel color={color} />}
        <Scratchpad cartridgeId={activeId} color={color} />
        <TaskList cartridgeId={activeId} color={color} />
        <SavedLinks cartridgeId={activeId} color={color} />

        <div style={{ height: 1, background: `linear-gradient(to right, ${color}20, transparent)` }} />

        {/* Suspend terminal — shown while suspending */}
        {suspendLines.length > 0 && (
          <AgentTerminal lines={suspendLines} color={color} />
        )}

        {/* Actions */}
        <div className="flex gap-3">
          <button
            onClick={() => { void handleSuspend() }}
            disabled={suspending}
            className="flex items-center gap-2 px-5 py-2.5 text-[11px] tracking-[0.2em] transition-all hover:opacity-90 active:scale-95 disabled:opacity-60 disabled:cursor-wait"
            style={{
              border: `1px solid ${color}`,
              background: `${color}18`,
              color,
              borderRadius: 0,
              fontFamily: '"Plus Jakarta Sans", system-ui, sans-serif',
              cursor: suspending ? 'wait' : 'pointer',
              letterSpacing: '0.2em',
            }}
          >
            <FileDown size={13} />
            {suspending ? 'SAVING...' : '[ESC] SUSPEND & SAVE STATE'}
          </button>
          {cart?.localLaunchCmd && (
            <button
              onClick={() => { void launchCartridgeApp(cart.localLaunchCmd, cart.savedLinks) }}
              className="px-4 py-2.5 text-[11px] tracking-widest transition-all hover:opacity-80"
              style={{
                border: '1px solid rgba(255,255,255,0.15)',
                background: 'rgba(255,255,255,0.04)',
                color: 'rgba(255,255,255,0.4)',
                borderRadius: 0,
                fontFamily: '"Plus Jakarta Sans", system-ui, sans-serif',
                cursor: 'pointer',
              }}
            >
              LAUNCH ↗
            </button>
          )}
        </div>
      </div>
    </div>
  )
}
