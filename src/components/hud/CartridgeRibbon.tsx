/**
 * CartridgeRibbon.tsx
 * Home screen: five sharp-cornered (rounded-none) glossy cobalt glass tiles.
 *
 * Design rules (design.md / design-system.md):
 *   - One horizontal row in the upper-middle of the screen.
 *   - 96px idle tiles, 114px focused tile with a crisp 2px white border,
 *     cyan glow, white icon and a downward tab notch.
 *   - Directly below: airy title, mono metadata row, compact "Previously On..."
 *     preview and the boot action. Nothing else, so the lower 55-60% of the
 *     screen stays open for the 3D skyline.
 *   - Icons are Lucide only. No third-party marks or console button glyphs.
 */

import {
  Code2,
  BookOpen,
  PlaySquare,
  Gamepad2,
  Briefcase,
  ChevronDown,
} from 'lucide-react'
import type { CartridgeId, CartridgeState } from '../../types/bios'
import { useBiosStore } from '../../store/useBiosStore'
import { playHoverBlip, playSelectClick } from '../../lib/audioSynth'

// ---------------------------------------------------------------------------
// Config
// ---------------------------------------------------------------------------

interface TileConfig {
  id: CartridgeId
  label: string
  Icon: React.ElementType
  /** Accent used only for the "timer running" dot. */
  color: string
}

const TILES: TileConfig[] = [
  { id: 'coding',   label: 'Coding',   Icon: Code2,      color: '#4DEEEA' },
  { id: 'studying', label: 'Studying', Icon: BookOpen,   color: '#34D399' },
  { id: 'youtube',  label: 'YouTube',  Icon: PlaySquare, color: '#F87171' },
  { id: 'gaming',   label: 'Gaming',   Icon: Gamepad2,   color: '#A78BFA' },
  { id: 'work',     label: 'Work',     Icon: Briefcase,  color: '#60A5FA' },
]

const TILE_IDLE_PX = 96
const TILE_FOCUS_PX = 114

const MONO = '"JetBrains Mono", ui-monospace, monospace'

/** Size of the cartridge's saved state, shown as the console-style "XX KB". */
function cartridgeKb(cart: CartridgeState): string {
  const bytes = new TextEncoder().encode(JSON.stringify(cart)).length
  return `${(bytes / 1024).toFixed(1)} KB`
}

// ---------------------------------------------------------------------------
// Tile
// ---------------------------------------------------------------------------

interface TileProps {
  config: TileConfig
  isFocused: boolean
  isRunning: boolean
  onSelect: () => void
  onBoot: () => void
}

function CartridgeTile({ config, isFocused, isRunning, onSelect, onBoot }: TileProps) {
  const { Icon, label, color } = config
  const size = isFocused ? TILE_FOCUS_PX : TILE_IDLE_PX

  return (
    <div className="relative select-none">
      <button
        onClick={onSelect}
        onDoubleClick={onBoot}
        onMouseEnter={playHoverBlip}
        aria-label={`Select ${label} cartridge`}
        aria-pressed={isFocused}
        className={[
          'relative flex cursor-pointer flex-col items-center justify-center gap-2.5 rounded-none',
          'bg-linear-to-b from-[#194BB8]/75 to-[#0A2054]/85 backdrop-blur-md',
          'transition-all duration-200 ease-out',
          isFocused
            ? 'border-2 border-white shadow-[0_0_28px_rgba(77,238,234,0.45)]'
            : 'border border-sky-300/25 hover:border-sky-200/60',
        ].join(' ')}
        style={{ width: size, height: size }}
      >
        {/* glass sheen */}
        <span className="pointer-events-none absolute inset-x-0 top-0 h-1/2 bg-linear-to-b from-white/15 to-transparent" />

        <Icon
          size={isFocused ? 36 : 30}
          strokeWidth={1.5}
          className={isFocused ? 'text-white' : 'text-sky-100/70'}
        />
        <span
          className={[
            'font-sans text-[10px] font-medium uppercase tracking-[0.18em]',
            isFocused ? 'text-white' : 'text-sky-100/60',
          ].join(' ')}
        >
          {label}
        </span>

        {isRunning && (
          <span
            className="absolute right-2 top-2 h-1.5 w-1.5 animate-pulse rounded-full"
            style={{ backgroundColor: color }}
          />
        )}
      </button>

      {/* downward indicator notch: a tab hanging off the focused tile */}
      {isFocused && (
        <span
          aria-hidden
          className="pointer-events-none absolute left-1/2 top-full flex h-4 w-9 -translate-x-1/2 items-center justify-center border-2 border-t-0 border-white bg-[#0A2054]/90"
        >
          <ChevronDown size={12} strokeWidth={3} className="text-white" />
        </span>
      )}
    </div>
  )
}

// ---------------------------------------------------------------------------
// Detail strip (kept compact on purpose)
// ---------------------------------------------------------------------------

function ActiveDetailStrip({ cartId }: { cartId: CartridgeId }) {
  const cart = useBiosStore((s) => s.cartridges[cartId])
  const confirmBoot = useBiosStore((s) => s.confirmBoot)

  if (!cart) return null

  const brief = cart.resumeBrief.slice(0, 3)

  const handleBoot = () => {
    playSelectClick()
    confirmBoot()
  }

  return (
    <div className="mt-7 flex w-full max-w-[520px] flex-col items-center gap-2 px-4 text-center">
      <h2 className="font-sans text-2xl font-light tracking-wide text-white [text-shadow:0_2px_14px_rgba(2,4,10,0.85)]">
        {cart.title}
      </h2>

      <p
        className="text-[11px] tracking-wide text-sky-100/80"
        style={{ fontFamily: MONO }}
      >
        Start • {cartridgeKb(cart)} • {cart.loggedMinutes}m logged • Ready to Boot
      </p>

      {brief.length > 0 && (
        <div className="mt-1 w-full max-w-[440px] text-left">
          <span className="font-sans text-[10px] font-semibold uppercase tracking-[0.2em] text-sky-200/80">
            Previously On...
          </span>
          <ul className="mt-1 flex flex-col gap-0.5">
            {brief.map((line, i) => (
              <li
                key={i}
                title={line}
                className={[
                  'line-clamp-1 font-sans text-xs leading-5 text-white/85',
                  // third bullet drops out on short screens to keep the lower area open
                  i === 2 ? '[@media(max-height:900px)]:hidden' : '',
                ].join(' ')}
              >
                <span className="mr-1.5 text-sky-300">›</span>
                {line}
              </li>
            ))}
          </ul>
        </div>
      )}

      <button
        onClick={handleBoot}
        className="mt-1 cursor-pointer rounded-none border border-white/70 bg-white/10 px-6 py-2 font-sans text-xs font-medium uppercase tracking-[0.2em] text-white transition-colors hover:bg-white/20 active:scale-[0.98]"
      >
        [Enter] Boot Cartridge
      </button>
    </div>
  )
}

// ---------------------------------------------------------------------------
// Main export
// ---------------------------------------------------------------------------

export function CartridgeRibbon() {
  const visualState     = useBiosStore((s) => s.visualState)
  const activeId        = useBiosStore((s) => s.activeCartridgeId)
  const timerRunning    = useBiosStore((s) => s.timerRunning)
  const selectCartridge = useBiosStore((s) => s.selectCartridge)
  const confirmBoot     = useBiosStore((s) => s.confirmBoot)

  if (visualState !== 'IDLE') return null

  return (
    <div
      className="pointer-events-none fixed inset-x-0 z-20 flex flex-col items-center"
      style={{ top: 'clamp(80px, 9vh, 112px)' }}
    >
      {/* Fixed-height row so the focused tile can grow without shifting the layout */}
      <div
        className="pointer-events-auto flex items-center gap-5"
        style={{ height: TILE_FOCUS_PX }}
      >
        {TILES.map((tile) => (
          <CartridgeTile
            key={tile.id}
            config={tile}
            isFocused={activeId === tile.id}
            isRunning={timerRunning && activeId === tile.id}
            onSelect={() => selectCartridge(tile.id)}
            onBoot={confirmBoot}
          />
        ))}
      </div>

      {activeId && (
        <div className="pointer-events-auto">
          <ActiveDetailStrip cartId={activeId} />
        </div>
      )}
    </div>
  )
}

import type React from 'react'
