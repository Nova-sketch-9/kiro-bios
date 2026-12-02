/**
 * BootModal.tsx — State B
 * Centered translucent cobalt glass boot transition overlay.
 * Shown while visualState === 'BOOTING'.
 */

import { useBiosStore } from '../../store/useBiosStore'

function KiroMarkSmall() {
  return (
    <svg width="28" height="28" viewBox="0 0 24 24" fill="none" aria-hidden>
      <rect x="2"  y="3"  width="2.5" height="18" fill="white" opacity="0.9" />
      <rect x="4.5" y="11" width="6"  height="2"  fill="white" opacity="0.9" />
      <rect x="14" y="3"  width="8"  height="2"   fill="#4DEEEA" opacity="0.9" />
      <rect x="14" y="11" width="8"  height="2"   fill="#4DEEEA" opacity="0.65" />
      <rect x="14" y="19" width="8"  height="2"   fill="#4DEEEA" opacity="0.4" />
    </svg>
  )
}

const CARTRIDGE_LABELS: Record<string, string> = {
  coding:   'CODING',
  studying: 'STUDYING',
  youtube:  'YOUTUBE',
  gaming:   'GAMING',
  work:     'WORK',
}

const CARTRIDGE_COLORS: Record<string, string> = {
  coding:   '#4DEEEA',
  studying: '#34D399',
  youtube:  '#F87171',
  gaming:   '#A78BFA',
  work:     '#60A5FA',
}

export function BootModal() {
  const visualState = useBiosStore((s) => s.visualState)
  const activeId    = useBiosStore((s) => s.activeCartridgeId)

  if (visualState !== 'BOOTING') return null

  const label = activeId ? CARTRIDGE_LABELS[activeId] ?? activeId.toUpperCase() : '...'
  const color = activeId ? CARTRIDGE_COLORS[activeId] ?? '#4DEEEA' : '#4DEEEA'

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center"
      style={{ background: 'rgba(2,12,24,0.40)', backdropFilter: 'blur(3px)' }}
    >
      <div
        className="flex flex-col items-center gap-6 px-16 py-12"
        style={{
          border: `1px solid ${color}40`,
          background: `linear-gradient(135deg, #0d2d7388 0%, #02040Acc 100%)`,
          boxShadow: `0 0 60px ${color}22, inset 0 0 40px ${color}0a`,
          borderRadius: 0,
          minWidth: 320,
        }}
      >
        <KiroMarkSmall />

        <div className="flex flex-col items-center gap-2">
          <span
            style={{
              fontFamily: '"Plus Jakarta Sans", system-ui, sans-serif',
              fontSize: '10px',
              letterSpacing: '0.3em',
              color: 'rgba(255,255,255,0.45)',
              textTransform: 'uppercase',
            }}
          >
            Booting Cartridge
          </span>
          <span
            style={{
              fontFamily: '"JetBrains Mono", monospace',
              fontSize: '18px',
              letterSpacing: '0.22em',
              color,
              textTransform: 'uppercase',
            }}
          >
            {label}
          </span>
        </div>

        {/* Spinner */}
        <div className="relative w-10 h-10">
          <svg
            className="absolute inset-0 w-full h-full"
            style={{ animation: 'spin 1.1s linear infinite' }}
            viewBox="0 0 40 40"
            fill="none"
          >
            <circle cx="20" cy="20" r="16" stroke="rgba(255,255,255,0.08)" strokeWidth="2" />
            <path
              d="M20 4 A16 16 0 0 1 36 20"
              stroke={color}
              strokeWidth="2"
              strokeLinecap="square"
            />
          </svg>
        </div>

        <span
          style={{
            fontFamily: '"JetBrains Mono", monospace',
            fontSize: '9px',
            letterSpacing: '0.2em',
            color: 'rgba(255,255,255,0.25)',
          }}
        >
          INITIALISING WORKSPACE...
        </span>
      </div>

      <style>{`
        @keyframes spin { from { transform: rotate(0deg); } to { transform: rotate(360deg); } }
      `}</style>
    </div>
  )
}
