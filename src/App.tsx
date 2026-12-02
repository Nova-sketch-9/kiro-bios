/**
 * App.tsx — Phase 3
 * Mounts the full HUD over the 3D canvas.
 * Handles all dual-input navigation: mouse + keyboard.
 *
 * Keyboard map (matches PC-native hints in design-system.md):
 *   ArrowLeft / ArrowRight  → cycle cartridge selection
 *   Enter                   → boot selected cartridge
 *   Tab                     → open/close Quick Menu
 *   Escape                  → suspend active cartridge (or close modal)
 *   Y                       → [Y] Overwrite in CORRUPTED state
 *   N                       → [N] Smart Merge in CORRUPTED state
 */

import { useEffect, useCallback } from 'react'
import { KiroBiosCanvas }     from './components/scene/KiroBiosCanvas'
import { TopStatusBar }       from './components/hud/TopStatusBar'
import { CartridgeRibbon }    from './components/hud/CartridgeRibbon'
import { BootModal }          from './components/hud/BootModal'
import { ActiveWorkspace }    from './components/hud/ActiveWorkspace'
import { CorruptedModal }     from './components/hud/CorruptedModal'
import { QuickMenu }          from './components/hud/QuickMenu'
import { useBiosStore }       from './store/useBiosStore'
import {
  startAmbientDrone,
  setMuted,
  playHoverBlip,
  playSelectClick,
  playBootChord,
  setDroneState,
} from './lib/audioSynth'

// All 5 cartridge IDs in ribbon order
import type { CartridgeId } from './types/bios'
const CARTRIDGE_ORDER: CartridgeId[] = ['coding', 'studying', 'youtube', 'gaming', 'work']

export default function App() {
  const visualState       = useBiosStore((s) => s.visualState)
  const activeId          = useBiosStore((s) => s.activeCartridgeId)
  const audioMuted        = useBiosStore((s) => s.audioMuted)
  const selectCartridge   = useBiosStore((s) => s.selectCartridge)
  const confirmBoot       = useBiosStore((s) => s.confirmBoot)
  const suspendCartridge  = useBiosStore((s) => s.suspendCartridge)
  const resolveConflict   = useBiosStore((s) => s.resolveConflict)
  const toggleQuickMenu   = useBiosStore((s) => s.toggleQuickMenu)
  const quickMenuOpen     = useBiosStore((s) => s.quickMenuOpen)

  // ---- Sync drone state with visual state changes ----
  useEffect(() => {
    setDroneState(visualState)
    if (visualState === 'BOOTING') {
      playBootChord()
    }
  }, [visualState])

  // ---- Sync mute toggle ----
  useEffect(() => {
    setMuted(audioMuted)
  }, [audioMuted])

  // ---- Keyboard navigation ----
  const handleKeyDown = useCallback(
    (e: KeyboardEvent) => {
      // Don't steal focus from text inputs / textareas
      const target = e.target as HTMLElement
      const isEditing = target.tagName === 'INPUT' || target.tagName === 'TEXTAREA'

      switch (e.key) {
        case 'ArrowLeft':
        case 'ArrowRight': {
          if (isEditing || visualState !== 'IDLE') break
          e.preventDefault()
          playHoverBlip()
          const idx = activeId ? CARTRIDGE_ORDER.indexOf(activeId) : -1
          const next = e.key === 'ArrowRight'
            ? (idx + 1) % CARTRIDGE_ORDER.length
            : (idx - 1 + CARTRIDGE_ORDER.length) % CARTRIDGE_ORDER.length
          selectCartridge(CARTRIDGE_ORDER[next])
          break
        }

        case 'Enter': {
          if (isEditing) break
          if (visualState === 'IDLE' && activeId) {
            e.preventDefault()
            playSelectClick()
            confirmBoot()
          }
          break
        }

        case 'Tab': {
          e.preventDefault()
          playSelectClick()
          toggleQuickMenu()
          break
        }

        case 'Escape': {
          if (isEditing) break
          e.preventDefault()
          if (quickMenuOpen) {
            playSelectClick()
            toggleQuickMenu()
          } else if (visualState === 'ACTIVE') {
            playSelectClick()
            void suspendCartridge()
          } else if (visualState === 'CORRUPTED') {
            playSelectClick()
            void resolveConflict('cancel')
          }
          break
        }

        case 'y':
        case 'Y': {
          if (isEditing || visualState !== 'CORRUPTED') break
          playSelectClick()
          void resolveConflict('overwrite')
          break
        }

        case 'n':
        case 'N': {
          if (isEditing || visualState !== 'CORRUPTED') break
          playSelectClick()
          void resolveConflict('merge')
          break
        }
      }
    },
    [
      visualState, activeId, quickMenuOpen,
      selectCartridge, confirmBoot, suspendCartridge,
      resolveConflict, toggleQuickMenu,
    ],
  )

  useEffect(() => {
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [handleKeyDown])

  // ---- First interaction: start ambient drone ----
  const handleFirstInteraction = useCallback(() => {
    startAmbientDrone()
  }, [])

  useEffect(() => {
    window.addEventListener('click', handleFirstInteraction, { once: true })
    window.addEventListener('keydown', handleFirstInteraction, { once: true })
    return () => {
      window.removeEventListener('click', handleFirstInteraction)
      window.removeEventListener('keydown', handleFirstInteraction)
    }
  }, [handleFirstInteraction])

  return (
    <>
      {/* ━━ Layer 0: fullscreen 3D canvas ━━ */}
      <KiroBiosCanvas />

      {/* ━━ Layer 1: always-visible top bar ━━ */}
      <TopStatusBar />

      {/* ━━ Layer 2: state-conditional HUD ━━ */}
      <CartridgeRibbon />
      <BootModal />
      <ActiveWorkspace />
      <CorruptedModal />
      <QuickMenu />

      {/* ━━ Layer 3: PC control hints (bottom-left) ━━ */}
      <ControlHints />
    </>
  )
}

// ---------------------------------------------------------------------------
// PC-native control hints overlay
// ---------------------------------------------------------------------------

function ControlHints() {
  const visualState  = useBiosStore((s) => s.visualState)
  const quickMenuOpen = useBiosStore((s) => s.quickMenuOpen)

  if (quickMenuOpen) return null

  const hints: string[] = []

  switch (visualState) {
    case 'IDLE':
      hints.push('[←/→] Select', '[Enter] Boot', '[Tab] Quick Menu')
      break
    case 'ACTIVE':
      hints.push('[Esc] Suspend & Save', '[Tab] Quick Menu')
      break
    case 'CORRUPTED':
      hints.push('[Y] Overwrite', '[N] Merge', '[Esc] Cancel')
      break
    case 'BOOTING':
      // No hints during boot transition
      break
  }

  if (hints.length === 0) return null

  return (
    <div
      className="fixed bottom-5 left-5 z-30 flex items-center gap-4"
      style={{
        fontFamily: '"JetBrains Mono", monospace',
        fontSize: '10px',
        color: 'rgba(255,255,255,0.28)',
        letterSpacing: '0.15em',
        pointerEvents: 'none',
      }}
    >
      {hints.map((h) => (
        <span key={h}>{h}</span>
      ))}
    </div>
  )
}
