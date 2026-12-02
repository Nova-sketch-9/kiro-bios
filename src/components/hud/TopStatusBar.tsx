/**
 * TopStatusBar.tsx
 * Floating borderless HUD bar across the top of the viewport.
 *
 * Left:   KIRO geometric SVG mark + "MEMORY SLOT 1 • KIRO-BIOS"
 * Center: active mode/agent badge (fades in when ACTIVE)
 * Right:  telemetry / sandbox indicator + mute toggle + live clock
 */

import { useEffect, useRef, useState } from 'react'
import { useBiosStore } from '../../store/useBiosStore'
import { getTelemetry, isTauri } from '../../lib/runtime'
import { setMuted } from '../../lib/audioSynth'
import type { TelemetrySnapshot } from '../../lib/runtime'

// ---------------------------------------------------------------------------
// KIRO geometric SVG mark — original design, zero trademarks
// ---------------------------------------------------------------------------

function KiroMark({ size = 22 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      aria-label="KIRO mark"
    >
      {/* K */}
      <rect x="2" y="3" width="2.5" height="18" fill="white" opacity="0.9" />
      <rect x="4.5" y="11" width="6" height="2" fill="white" opacity="0.9" />
      <rect
        x="4.5" y="3" width="8" height="2.5"
        fill="white" opacity="0.9"
        transform="rotate(45 4.5 3)"
      />
      {/* Geometric accent bar — cobalt */}
      <rect x="14" y="3" width="8" height="2" fill="#4DEEEA" opacity="0.85" />
      <rect x="14" y="11" width="8" height="2" fill="#4DEEEA" opacity="0.65" />
      <rect x="14" y="19" width="8" height="2" fill="#4DEEEA" opacity="0.45" />
    </svg>
  )
}

// ---------------------------------------------------------------------------
// Mode badge colour
// ---------------------------------------------------------------------------

const MODE_COLORS: Record<string, string> = {
  coding:   '#4DEEEA',
  studying: '#34D399',
  youtube:  '#F87171',
  gaming:   '#A78BFA',
  work:     '#60A5FA',
}

// ---------------------------------------------------------------------------
// Component
// ---------------------------------------------------------------------------

export function TopStatusBar() {
  const visualState       = useBiosStore((s) => s.visualState)
  const activeId          = useBiosStore((s) => s.activeCartridgeId)
  const slotName          = useBiosStore((s) => s.slotName)
  const audioMuted        = useBiosStore((s) => s.audioMuted)
  const toggleAudio       = useBiosStore((s) => s.toggleAudio)
  const cartridges        = useBiosStore((s) => s.cartridges)

  const [telemetry, setTelemetry] = useState<TelemetrySnapshot | null>(null)
  const [clock, setClock]         = useState('')
  const intervalRef               = useRef<ReturnType<typeof setInterval> | null>(null)
  const telIntervalRef            = useRef<ReturnType<typeof setInterval> | null>(null)

  // Clock
  useEffect(() => {
    const tick = () => {
      const d = new Date()
      const hh = d.getHours().toString().padStart(2, '0')
      const mm = d.getMinutes().toString().padStart(2, '0')
      const ss = d.getSeconds().toString().padStart(2, '0')
      setClock(`${hh}:${mm}:${ss}`)
    }
    tick()
    intervalRef.current = setInterval(tick, 1000)
    return () => { if (intervalRef.current) clearInterval(intervalRef.current) }
  }, [])

  // Telemetry — poll every 4 seconds
  useEffect(() => {
    const fetch = async () => {
      const t = await getTelemetry()
      setTelemetry(t)
    }
    void fetch()
    telIntervalRef.current = setInterval(() => { void fetch() }, 4000)
    return () => { if (telIntervalRef.current) clearInterval(telIntervalRef.current) }
  }, [])

  const handleMuteToggle = () => {
    toggleAudio()
    setMuted(!audioMuted)
  }

  const activeTitle = activeId ? cartridges[activeId]?.title : null
  const modeColor   = activeId ? (MODE_COLORS[activeId] ?? '#4DEEEA') : '#4DEEEA'

  return (
    <div
      className="fixed top-0 left-0 right-0 z-40 flex items-center justify-between px-5 py-2.5"
      style={{
        fontFamily: '"Plus Jakarta Sans", system-ui, sans-serif',
        background: 'linear-gradient(to bottom, rgba(2,4,10,0.85) 0%, transparent 100%)',
        backdropFilter: 'blur(0px)',
        pointerEvents: 'none',
      }}
    >
      {/* ---- Left: KIRO mark + slot label ---- */}
      <div className="flex items-center gap-3" style={{ pointerEvents: 'auto' }}>
        <KiroMark size={20} />
        <div className="flex flex-col leading-none">
          <span
            className="text-white font-semibold tracking-[0.18em] text-[12px]"
            style={{ letterSpacing: '0.18em' }}
          >
            KIRO-BIOS
          </span>
          <span
            className="text-white/40 tracking-widest"
            style={{ fontSize: '9px', fontFamily: '"JetBrains Mono", monospace', letterSpacing: '0.15em' }}
          >
            {slotName} • MEMORY CARD
          </span>
        </div>
      </div>

      {/* ---- Center: active mode badge ---- */}
      <div className="flex items-center gap-2" style={{ pointerEvents: 'none' }}>
        {(visualState === 'ACTIVE' || visualState === 'BOOTING') && activeTitle && (
          <div
            className="flex items-center gap-1.5 px-3 py-1 border"
            style={{
              borderColor: modeColor + '60',
              backgroundColor: modeColor + '12',
              color: modeColor,
              fontFamily: '"JetBrains Mono", monospace',
              fontSize: '10px',
              letterSpacing: '0.2em',
            }}
          >
            <span
              className="w-1.5 h-1.5 rounded-full inline-block animate-pulse"
              style={{ backgroundColor: modeColor }}
            />
            {activeTitle.toUpperCase()}
          </div>
        )}
        {visualState === 'CORRUPTED' && (
          <div
            className="flex items-center gap-1.5 px-3 py-1 border"
            style={{
              borderColor: '#FF3B3060',
              backgroundColor: '#FF3B3012',
              color: '#FF3B30',
              fontFamily: '"JetBrains Mono", monospace',
              fontSize: '10px',
              letterSpacing: '0.2em',
            }}
          >
            <span className="w-1.5 h-1.5 rounded-full inline-block bg-[#FF3B30] animate-pulse" />
            DATA CORRUPTED
          </div>
        )}
      </div>

      {/* ---- Right: telemetry + mute + clock ---- */}
      <div
        className="flex items-center gap-4"
        style={{
          fontFamily: '"JetBrains Mono", monospace',
          fontSize: '10px',
          color: 'rgba(255,255,255,0.4)',
          letterSpacing: '0.12em',
          pointerEvents: 'auto',
        }}
      >
        {/* Sandbox indicator or telemetry */}
        {telemetry ? (
          telemetry.isSandbox ? (
            <span className="text-[#4DEEEA]/60">WEB SANDBOX</span>
          ) : (
            <span>
              CPU {Math.round(telemetry.cpuUsage)}% &nbsp;MEM {Math.round(telemetry.memoryUsedPct)}%
            </span>
          )
        ) : null}

        {/* Tauri badge */}
        {isTauri() && (
          <span className="text-[#34D399]/60">NATIVE</span>
        )}

        {/* Mute toggle */}
        <button
          onClick={handleMuteToggle}
          className="transition-colors hover:text-white/80 select-none"
          style={{ pointerEvents: 'auto', cursor: 'pointer', background: 'none', border: 'none', padding: 0, color: 'inherit', fontSize: 'inherit', fontFamily: 'inherit', letterSpacing: 'inherit' }}
          aria-label={audioMuted ? 'Unmute audio' : 'Mute audio'}
        >
          {audioMuted ? '[MUTE]' : '[AUDIO]'}
        </button>

        {/* Clock */}
        <span className="text-white/50 tabular-nums">{clock}</span>
      </div>
    </div>
  )
}
