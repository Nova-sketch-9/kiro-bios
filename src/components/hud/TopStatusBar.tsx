/**
 * TopStatusBar.tsx
 * Floating borderless HUD bar across the top of the viewport (z-20).
 *
 * Left:   KIRO geometric SVG mark + "KIRO-BIOS" / "MEMORY SLOT 1"   (Plus Jakarta Sans)
 * Center: active mode / state badge                                 (Plus Jakarta Sans)
 * Right:  desktop telemetry, in-memory / unsaved indicator, audio toggle, live clock (JetBrains Mono)
 */

import { useEffect, useState } from 'react'
import { useBiosStore } from '../../store/useBiosStore'
import { getTelemetry, isTauri } from '../../lib/runtime'
import { setMuted } from '../../lib/audioSynth'
import type { TelemetrySnapshot } from '../../lib/runtime'

// ---------------------------------------------------------------------------
// KIRO geometric SVG mark - original design, zero trademarks
// ---------------------------------------------------------------------------

function KiroMark({ size = 22 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-label="KIRO mark">
      <rect x="2" y="3" width="2.5" height="18" fill="white" opacity="0.95" />
      <rect x="4.5" y="11" width="6" height="2" fill="white" opacity="0.95" />
      <rect x="4.5" y="3" width="8" height="2.5" fill="white" opacity="0.95" transform="rotate(45 4.5 3)" />
      <rect x="14" y="3" width="8" height="2" fill="#4DEEEA" opacity="0.9" />
      <rect x="14" y="11" width="8" height="2" fill="#4DEEEA" opacity="0.7" />
      <rect x="14" y="19" width="8" height="2" fill="#4DEEEA" opacity="0.5" />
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

const MONO = '"JetBrains Mono", ui-monospace, monospace'

const PERSISTENCE_TOOLTIP =
  'Session lives in memory. Export a .kiromc Memory Card to save across reloads or devices.'

// ---------------------------------------------------------------------------
// Component
// ---------------------------------------------------------------------------

export function TopStatusBar() {
  const visualState = useBiosStore((s) => s.visualState)
  const activeId    = useBiosStore((s) => s.activeCartridgeId)
  const slotName    = useBiosStore((s) => s.slotName)
  const audioMuted  = useBiosStore((s) => s.audioMuted)
  const toggleAudio = useBiosStore((s) => s.toggleAudio)
  const cartridges  = useBiosStore((s) => s.cartridges)
  const hasUnsavedChanges = useBiosStore((s) => s.hasUnsavedChanges)

  const [telemetry, setTelemetry] = useState<TelemetrySnapshot | null>(null)
  const [clock, setClock]         = useState('')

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
    const id = setInterval(tick, 1000)
    return () => clearInterval(id)
  }, [])

  // Telemetry - poll every 4 seconds
  useEffect(() => {
    const poll = async () => setTelemetry(await getTelemetry())
    void poll()
    const id = setInterval(() => { void poll() }, 4000)
    return () => clearInterval(id)
  }, [])

  const handleMuteToggle = () => {
    toggleAudio()
    setMuted(!audioMuted)
  }

  const activeTitle = activeId ? cartridges[activeId]?.title : null
  const modeColor   = activeId ? (MODE_COLORS[activeId] ?? '#4DEEEA') : '#4DEEEA'

  return (
    <div
      className="pointer-events-none fixed inset-x-0 top-0 z-20 flex items-center justify-between px-8 py-5"
      style={{ background: 'linear-gradient(to bottom, rgba(2,4,10,0.72) 0%, transparent 100%)' }}
    >
      {/* ---- Left: KIRO mark + brand ---- */}
      <div className="pointer-events-auto flex items-center gap-3.5">
        <KiroMark size={26} />
        <div className="flex flex-col gap-1 leading-none">
          <span className="font-sans text-[13px] font-semibold tracking-[0.2em] text-white">
            KIRO-BIOS
          </span>
          <span
            className="font-sans text-[10px] font-medium uppercase tracking-[0.22em] text-sky-200/70"
            title={slotName}
          >
            Memory Slot 1
          </span>
        </div>
      </div>

      {/* ---- Center: mode badge ---- */}
      <div className="flex items-center gap-2">
        {(visualState === 'ACTIVE' || visualState === 'BOOTING') && activeTitle && (
          <div
            className="flex items-center gap-2 border px-3.5 py-1 font-sans text-[11px] font-semibold uppercase tracking-[0.2em]"
            style={{
              borderColor: `${modeColor}80`,
              backgroundColor: `${modeColor}1f`,
              color: modeColor,
            }}
          >
            <span
              className="inline-block h-1.5 w-1.5 animate-pulse rounded-full"
              style={{ backgroundColor: modeColor }}
            />
            {activeTitle}
          </div>
        )}
        {visualState === 'CORRUPTED' && (
          <div className="flex items-center gap-2 border border-[#FF3B30]/60 bg-[#FF3B30]/15 px-3.5 py-1 font-sans text-[11px] font-semibold uppercase tracking-[0.2em] text-[#FF6B60]">
            <span className="inline-block h-1.5 w-1.5 animate-pulse rounded-full bg-[#FF3B30]" />
            Data Corrupted
          </div>
        )}
      </div>

      {/* ---- Right: telemetry + audio + clock ---- */}
      <div
        className="pointer-events-auto flex items-center gap-5 text-[11px] tracking-[0.12em] text-white/60"
        style={{ fontFamily: MONO }}
      >
        {telemetry && !telemetry.isSandbox && (
          <span>
            CPU {Math.round(telemetry.cpuUsage)}% &nbsp;MEM {Math.round(telemetry.memoryUsedPct)}%
          </span>
        )}

        {/* Persistence model: nothing is auto-saved; a .kiromc export is the save point. */}
        <span
          role="status"
          title={PERSISTENCE_TOOLTIP}
          aria-label={`${hasUnsavedChanges ? 'In-memory, unsaved changes' : 'In-memory, no unsaved changes'}. ${PERSISTENCE_TOOLTIP}`}
          className={`flex cursor-help items-center gap-2 ${hasUnsavedChanges ? 'text-amber-200' : 'text-[#4DEEEA]/80'}`}
        >
          {hasUnsavedChanges ? (
            <>
              <span className="inline-block h-1.5 w-1.5 rounded-full bg-amber-300" />
              IN-MEMORY • UNSAVED
            </>
          ) : (
            `${isTauri() ? 'DESKTOP' : 'WEB APP'} • IN-MEMORY`
          )}
        </span>

        {isTauri() && <span className="text-[#34D399]/80">NATIVE</span>}

        <button
          onClick={handleMuteToggle}
          aria-label={audioMuted ? 'Unmute audio' : 'Mute audio'}
          className="cursor-pointer select-none border-0 bg-transparent p-0 tracking-[inherit] text-inherit transition-colors hover:text-white"
          style={{ font: 'inherit' }}
        >
          {audioMuted ? '[MUTE]' : '[AUDIO]'}
        </button>

        <span className="tabular-nums text-white/75">{clock}</span>
      </div>
    </div>
  )
}
