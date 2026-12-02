/**
 * CartridgeRibbon.tsx
 * Five sharp-cornered (rounded-none) glossy cobalt cartridge tiles.
 *
 * Layout rules (design-system.md):
 *   - Single horizontal row in the upper-middle of the screen.
 *   - Active tile: larger, 2px white glow border, downward arrow indicator.
 *   - Below active tile: title, KB/status line, up-to-3 "Previously On..." bullets.
 *   - Lower 60% of screen stays completely open — no content below the detail strip.
 *   - Zero SaaS bento grids, zero rounded corners.
 *   - Icons: Lucide only (no third-party glyphs).
 */

import {
  Code2,
  BookOpen,
  PlaySquare,
  Gamepad2,
  Briefcase,
  ChevronDown,
} from 'lucide-react'
import type { CartridgeId } from '../../types/bios'
import { useBiosStore } from '../../store/useBiosStore'
import { playHoverBlip, playSelectClick } from '../../lib/audioSynth'
import { launchCartridgeApp } from '../../lib/runtime'

// ---------------------------------------------------------------------------
// Config
// ---------------------------------------------------------------------------

interface TileConfig {
  id: CartridgeId
  label: string
  Icon: React.ElementType
  color: string
}

const TILES: TileConfig[] = [
  { id: 'coding',   label: 'Coding',   Icon: Code2,     color: '#4DEEEA' },
  { id: 'studying', label: 'Studying', Icon: BookOpen,  color: '#34D399' },
  { id: 'youtube',  label: 'YouTube',  Icon: PlaySquare,   color: '#F87171' },
  { id: 'gaming',   label: 'Gaming',   Icon: Gamepad2,  color: '#A78BFA' },
  { id: 'work',     label: 'Work',     Icon: Briefcase, color: '#60A5FA' },
]

// Approximate KB sizes for display
const KB_SIZES: Record<CartridgeId, string> = {
  coding:   '12.4 KB',
  studying: '8.1 KB',
  youtube:  '5.3 KB',
  gaming:   '6.8 KB',
  work:     '9.2 KB',
}

// ---------------------------------------------------------------------------
// Individual tile
// ---------------------------------------------------------------------------

interface TileProps {
  config: TileConfig
  isActive: boolean
  isRunning: boolean
  onSelect: () => void
  onBoot: () => void
}

function CartridgeTile({ config, isActive, isRunning, onSelect, onBoot }: TileProps) {
  const { Icon, label, color } = config

  return (
    <div className="flex flex-col items-center select-none" style={{ userSelect: 'none' }}>
      {/* Tile */}
      <button
        onClick={() => { onSelect(); }}
        onDoubleClick={() => { onBoot(); }}
        onMouseEnter={() => { playHoverBlip(); }}
        className="relative flex flex-col items-center justify-center transition-all duration-200"
        aria-label={`Select ${label} cartridge`}
        style={{
          width:  isActive ? 92 : 76,
          height: isActive ? 92 : 76,
          background: isActive
            ? `linear-gradient(135deg, ${color}22 0%, #0d2d73cc 100%)`
            : 'linear-gradient(135deg, #0d2d7399 0%, #02040Acc 100%)',
          border: isActive
            ? `2px solid ${color}`
            : '1px solid rgba(255,255,255,0.12)',
          borderRadius: 0,
          boxShadow: isActive
            ? `0 0 24px ${color}44, inset 0 0 12px ${color}18`
            : 'none',
          transition: 'all 0.2s ease',
          cursor: 'pointer',
        }}
      >
        <Icon
          size={isActive ? 26 : 20}
          color={isActive ? color : 'rgba(255,255,255,0.45)'}
          strokeWidth={1.5}
        />
        {/* Running indicator dot */}
        {isRunning && (
          <span
            className="absolute top-1.5 right-1.5 w-1.5 h-1.5 rounded-full animate-pulse"
            style={{ backgroundColor: color }}
          />
        )}
      </button>

      {/* Label below tile */}
      <span
        className="mt-1.5 tracking-widest"
        style={{
          fontFamily: '"Plus Jakarta Sans", system-ui, sans-serif',
          fontSize: '9px',
          color: isActive ? 'rgba(255,255,255,0.9)' : 'rgba(255,255,255,0.3)',
          letterSpacing: '0.18em',
          textTransform: 'uppercase',
        }}
      >
        {label}
      </span>

      {/* Active indicator arrow */}
      {isActive && (
        <ChevronDown
          size={12}
          color={color}
          strokeWidth={2}
          className="mt-0.5 animate-bounce"
          style={{ animationDuration: '1.8s' }}
        />
      )}
    </div>
  )
}

// ---------------------------------------------------------------------------
// Detail strip — shown below active tile
// ---------------------------------------------------------------------------

function ActiveDetailStrip({ activeId }: { activeId: CartridgeId }) {
  const cartridges   = useBiosStore((s) => s.cartridges)
  const confirmBoot  = useBiosStore((s) => s.confirmBoot)
  const cart         = cartridges[activeId]
  const tile         = TILES.find((t) => t.id === activeId)!

  const handleBoot = () => {
    playSelectClick()
    void confirmBoot()
  }

  const handleLaunch = () => {
    void launchCartridgeApp(cart.localLaunchCmd, cart.savedLinks)
  }

  return (
    <div
      className="flex flex-col items-center mt-5 gap-3"
      style={{ maxWidth: 480, width: '100%' }}
    >
      {/* Title + meta */}
      <div className="flex flex-col items-center gap-1">
        <h2
          className="text-white font-light tracking-[0.22em] text-sm"
          style={{ fontFamily: '"Plus Jakarta Sans", system-ui, sans-serif', textTransform: 'uppercase' }}
        >
          {cart.title}
        </h2>
        <p
          style={{
            fontFamily: '"JetBrains Mono", monospace',
            fontSize: '10px',
            color: 'rgba(255,255,255,0.35)',
            letterSpacing: '0.12em',
          }}
        >
          {KB_SIZES[activeId]} &nbsp;•&nbsp; Ready to Boot
          {cart.loggedMinutes > 0 && ` &nbsp;•&nbsp; ${Math.floor(cart.loggedMinutes / 60)}h ${cart.loggedMinutes % 60}m logged`}
        </p>
      </div>

      {/* Previously On bullets */}
      {cart.resumeBrief.length > 0 && (
        <div className="flex flex-col gap-1 w-full" style={{ maxWidth: 400 }}>
          <span
            style={{
              fontFamily: '"JetBrains Mono", monospace',
              fontSize: '9px',
              color: tile.color + '80',
              letterSpacing: '0.2em',
              textTransform: 'uppercase',
            }}
          >
            Previously On...
          </span>
          {cart.resumeBrief.map((bullet, i) => (
            <div
              key={i}
              className="flex items-start gap-2"
            >
              <span style={{ color: tile.color, fontSize: '10px', marginTop: 1, flexShrink: 0 }}>›</span>
              <span
                style={{
                  fontFamily: '"Plus Jakarta Sans", system-ui, sans-serif',
                  fontSize: '11px',
                  color: 'rgba(255,255,255,0.65)',
                  lineHeight: 1.5,
                }}
              >
                {bullet}
              </span>
            </div>
          ))}
        </div>
      )}

      {/* Boot + Launch row */}
      <div className="flex gap-3 mt-1">
        <button
          onClick={handleBoot}
          className="px-5 py-2 text-[11px] tracking-[0.2em] transition-all hover:opacity-90 active:scale-95"
          style={{
            border: `1px solid ${tile.color}`,
            background: `${tile.color}18`,
            color: tile.color,
            borderRadius: 0,
            fontFamily: '"Plus Jakarta Sans", system-ui, sans-serif',
            letterSpacing: '0.2em',
            cursor: 'pointer',
          }}
        >
          [ENTER] BOOT
        </button>
        {cart.localLaunchCmd && (
          <button
            onClick={handleLaunch}
            className="px-4 py-2 text-[11px] tracking-[0.2em] transition-all hover:opacity-90 active:scale-95"
            style={{
              border: '1px solid rgba(255,255,255,0.18)',
              background: 'rgba(255,255,255,0.05)',
              color: 'rgba(255,255,255,0.5)',
              borderRadius: 0,
              fontFamily: '"Plus Jakarta Sans", system-ui, sans-serif',
              letterSpacing: '0.2em',
              cursor: 'pointer',
            }}
          >
            LAUNCH APP ↗
          </button>
        )}
      </div>
    </div>
  )
}

// ---------------------------------------------------------------------------
// Main export
// ---------------------------------------------------------------------------

export function CartridgeRibbon() {
  const visualState    = useBiosStore((s) => s.visualState)
  const activeId       = useBiosStore((s) => s.activeCartridgeId)
  const timerRunning   = useBiosStore((s) => s.timerRunning)
  const selectCartridge = useBiosStore((s) => s.selectCartridge)
  const confirmBoot    = useBiosStore((s) => s.confirmBoot)

  if (visualState !== 'IDLE') return null

  return (
    <div
      className="fixed z-30 flex flex-col items-center"
      style={{
        top: '12%',
        left: 0,
        right: 0,
        pointerEvents: 'none',
      }}
    >
      {/* Tile row */}
      <div
        className="flex items-end gap-4"
        style={{ pointerEvents: 'auto' }}
      >
        {TILES.map((tile) => (
          <CartridgeTile
            key={tile.id}
            config={tile}
            isActive={activeId === tile.id}
            isRunning={timerRunning && activeId === tile.id}
            onSelect={() => selectCartridge(tile.id)}
            onBoot={confirmBoot}
          />
        ))}
      </div>

      {/* Detail strip — only when a tile is selected */}
      {activeId && (
        <div style={{ pointerEvents: 'auto' }}>
          <ActiveDetailStrip activeId={activeId} />
        </div>
      )}
    </div>
  )
}

// Keep React import for JSX
import type React from 'react'
