/**
 * App.tsx
 * Mounts the full HUD over the 3D canvas and routes global keyboard input.
 *
 * Keyboard map (PC-native hints from design-system.md):
 *   ArrowLeft / ArrowRight  select cartridge (Home)
 *   Enter                   boot the selected cartridge (Home)
 *   Tab                     open / close the Quick Menu
 *   Escape                  close the Quick Menu, or suspend the active cartridge
 *
 * Keys owned elsewhere, deliberately NOT handled here (handling them twice would
 * resolve a conflict twice):
 *   State D (CorruptedModal)        Y / N / Esc
 *   Clean Boot Protocol modal       Enter / Esc
 */

import { useEffect, useCallback } from 'react'
import { KiroBiosCanvas }     from './components/scene/KiroBiosCanvas'
import { TopStatusBar }       from './components/hud/TopStatusBar'
import { CartridgeRibbon }    from './components/hud/CartridgeRibbon'
import { BootModal }          from './components/hud/BootModal'
import { ActiveWorkspace }    from './components/hud/ActiveWorkspace'
import { CorruptedModal }     from './components/hud/CorruptedModal'
import { CleanBootModal }     from './components/hud/CleanBootModal'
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

/** True when the user is typing; checkboxes and buttons do not count. */
function isTextEntry(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null
  if (!el) return false
  if (el.tagName === 'TEXTAREA') return true
  if (el.tagName !== 'INPUT') return false
  const type = (el as HTMLInputElement).type
  return !['checkbox', 'radio', 'button', 'submit', 'file'].includes(type)
}

export default function App() {
  const visualState       = useBiosStore((s) => s.visualState)
  const activeId          = useBiosStore((s) => s.activeCartridgeId)
  const audioMuted        = useBiosStore((s) => s.audioMuted)
  const selectCartridge   = useBiosStore((s) => s.selectCartridge)
  const confirmBoot       = useBiosStore((s) => s.confirmBoot)
  const toggleQuickMenu   = useBiosStore((s) => s.toggleQuickMenu)
  const quickMenuOpen     = useBiosStore((s) => s.quickMenuOpen)
  const cleanBootOpen     = useBiosStore((s) => s.pendingCleanBoot !== null || s.pendingUnlock !== null)
  const hasUnsavedChanges = useBiosStore((s) => s.hasUnsavedChanges)

  // ---- Unsaved-changes guard ----
  // The workspace lives in memory only. The listener exists ONLY while there are edits
  // that were never exported, so browsing or Judge Sandbox demos never trigger a prompt.
  useEffect(() => {
    if (!hasUnsavedChanges) return
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault()
      e.returnValue = '' // older browsers need this to show the native prompt
    }
    window.addEventListener('beforeunload', onBeforeUnload)
    return () => window.removeEventListener('beforeunload', onBeforeUnload)
  }, [hasUnsavedChanges])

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
      // A modal that owns the keyboard (State D, Clean Boot Protocol) handles its own keys.
      if (cleanBootOpen || visualState === 'CORRUPTED') return

      const isEditing = isTextEntry(e.target)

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
          if (isEditing || quickMenuOpen) break
          if (visualState === 'IDLE' && activeId) {
            e.preventDefault()
            playSelectClick()
            confirmBoot()
          }
          break
        }

        case 'Tab': {
          if (isEditing) break // let Tab move between fields while typing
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
            // The workspace owns the suspend flow (AI brief, safe export, snapshot).
            playSelectClick()
            window.dispatchEvent(new CustomEvent('kiro:request-suspend'))
          }
          break
        }
      }
    },
    [visualState, activeId, quickMenuOpen, cleanBootOpen, selectCartridge, confirmBoot, toggleQuickMenu],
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
      {/* Layer 0: fullscreen 3D canvas */}
      <KiroBiosCanvas />

      {/* Layer 1: always-visible top bar */}
      <TopStatusBar />

      {/* Layer 2: state-conditional HUD */}
      <CartridgeRibbon />
      <BootModal />
      <ActiveWorkspace />
      <QuickMenu />

      {/* Layer 3: blocking modals (z-50) */}
      <CleanBootModal />
      <CorruptedModal />

      {/* PC control hints (bottom-left) */}
      <ControlHints />
    </>
  )
}

// ---------------------------------------------------------------------------
// PC-native control hints overlay
// ---------------------------------------------------------------------------

function ControlHints() {
  const visualState   = useBiosStore((s) => s.visualState)
  const quickMenuOpen = useBiosStore((s) => s.quickMenuOpen)
  const cleanBootOpen = useBiosStore((s) => s.pendingCleanBoot !== null || s.pendingUnlock !== null)
  const rejected      = useBiosStore((s) => s.corruptedReason === 'IMPORT_REJECTED')

  if (quickMenuOpen || cleanBootOpen) return null

  const hints: string[] = []

  switch (visualState) {
    case 'IDLE':
      hints.push('[←/→] Select', '[Enter] Boot', '[Tab] Quick Menu')
      break
    case 'ACTIVE':
      hints.push('[Esc] Suspend & Export', '[Tab] Quick Menu')
      break
    case 'CORRUPTED':
      if (rejected) hints.push('[Esc] Dismiss')
      else hints.push('[Y] Overwrite', '[N] Merge', '[Esc] Cancel')
      break
    case 'BOOTING':
      // No hints during boot transition
      break
  }

  if (hints.length === 0) return null

  return (
    <div
      className="fixed bottom-5 left-5 z-20 flex items-center gap-4"
      style={{
        fontFamily: '"JetBrains Mono", monospace',
        fontSize: '10px',
        color: 'rgba(255,255,255,0.5)',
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
