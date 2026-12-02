/**
 * MistAndWaves.tsx
 * Volumetric-style mist plane + flowing translucent light-ribbon waves.
 *
 * Uses vertex-animated planes — no shader files required (pure JS).
 * Colors lerp smoothly between states via useFrame.
 *
 * State palette:
 *   IDLE       → cobalt mist  #1545B8 / #1D5CFF
 *   BOOTING    → cyan surge   #4DEEEA
 *   ACTIVE     → teal pulse   #34D399
 *   CORRUPTED  → amber-red    #FF3B30 / #D9480F
 */

import { useFrame } from '@react-three/fiber'
import { useMemo, useRef } from 'react'
import * as THREE from 'three'
import { useBiosStore } from '../../store/useBiosStore'
import type { BiosVisualState } from '../../types/bios'

// ---------------------------------------------------------------------------
// Colour lookup per state
// ---------------------------------------------------------------------------

const STATE_COLORS: Record<BiosVisualState, { mist: THREE.Color; wave: THREE.Color }> = {
  IDLE:      { mist: new THREE.Color('#1545B8'), wave: new THREE.Color('#1D5CFF') },
  BOOTING:   { mist: new THREE.Color('#4DEEEA'), wave: new THREE.Color('#4DEEEA') },
  ACTIVE:    { mist: new THREE.Color('#34D399'), wave: new THREE.Color('#4DEEEA') },
  CORRUPTED: { mist: new THREE.Color('#D9480F'), wave: new THREE.Color('#FF3B30') },
}

// ---------------------------------------------------------------------------
// Wave ribbon config
// ---------------------------------------------------------------------------

interface WaveConfig {
  y: number
  z: number
  speed: number
  amplitude: number
  phase: number
  opacity: number
  width: number
}

const WAVE_CONFIGS: WaveConfig[] = [
  { y: -0.8, z:  0.5, speed: 0.28, amplitude: 0.12, phase: 0.0,  opacity: 0.22, width: 32 },
  { y: -1.0, z:  0.2, speed: 0.19, amplitude: 0.08, phase: 1.4,  opacity: 0.18, width: 28 },
  { y: -1.2, z: -0.4, speed: 0.34, amplitude: 0.14, phase: 2.8,  opacity: 0.14, width: 24 },
  { y: -1.35, z:-0.9, speed: 0.15, amplitude: 0.06, phase: 0.9,  opacity: 0.10, width: 20 },
]

// ---------------------------------------------------------------------------
// Mist plane component
// ---------------------------------------------------------------------------

function MistPlane({ mistColor }: { mistColor: { current: THREE.Color } }) {
  const matRef = useRef<THREE.MeshBasicMaterial>(null)

  useFrame(() => {
    if (matRef.current) {
      matRef.current.color.copy(mistColor.current)
    }
  })

  return (
    <mesh position={[0, -1.4, -1]} rotation={[-Math.PI / 2.4, 0, 0]}>
      <planeGeometry args={[36, 14, 1, 1]} />
      <meshBasicMaterial
        ref={matRef}
        color="#1545B8"
        transparent
        opacity={0.13}
        depthWrite={false}
        side={THREE.DoubleSide}
      />
    </mesh>
  )
}

// ---------------------------------------------------------------------------
// Single animated wave ribbon
// ---------------------------------------------------------------------------

interface WaveRibbonProps {
  config: WaveConfig
  waveColor: { current: THREE.Color }
  timeScale: { current: number }
}

function WaveRibbon({ config, waveColor, timeScale }: WaveRibbonProps) {
  const matRef = useRef<THREE.MeshBasicMaterial>(null)
  const posRef = useRef<THREE.BufferAttribute>(null)
  const geoRef = useRef<THREE.PlaneGeometry>(null)

  const geo = useMemo(() => {
    const g = new THREE.PlaneGeometry(config.width, 0.18, 64, 1)
    return g
  }, [config.width])

  useFrame(({ clock }) => {
    // Colour
    if (matRef.current) {
      matRef.current.color.copy(waveColor.current)
    }

    // Animate vertex Y offsets for wave motion
    const positions = geo.attributes.position as THREE.BufferAttribute
    const count = positions.count
    const t = clock.elapsedTime * config.speed * timeScale.current + config.phase

    for (let i = 0; i < count; i++) {
      const x = positions.getX(i)
      const wave = Math.sin(x * 0.5 + t) * config.amplitude
        + Math.sin(x * 0.9 + t * 1.4) * config.amplitude * 0.4
      positions.setY(i, wave)
    }
    positions.needsUpdate = true
    geo.computeVertexNormals()
  })

  return (
    <mesh
      ref={(m) => {
        if (m) {
          // Store geo ref
          ;(geoRef as React.MutableRefObject<THREE.PlaneGeometry | null>).current =
            m.geometry as THREE.PlaneGeometry
          ;(posRef as React.MutableRefObject<THREE.BufferAttribute | null>).current =
            m.geometry.attributes.position as THREE.BufferAttribute
        }
      }}
      geometry={geo}
      position={[0, config.y, config.z]}
      rotation={[0, 0, 0]}
    >
      <meshBasicMaterial
        ref={matRef}
        color="#1D5CFF"
        transparent
        opacity={config.opacity}
        depthWrite={false}
        side={THREE.DoubleSide}
      />
    </mesh>
  )
}

// ---------------------------------------------------------------------------
// Main export
// ---------------------------------------------------------------------------

export function MistAndWaves() {
  const visualState = useBiosStore((s) => s.visualState)

  const mistColor = useRef(new THREE.Color(STATE_COLORS.IDLE.mist))
  const waveColor = useRef(new THREE.Color(STATE_COLORS.IDLE.wave))
  const targetMist = useRef(new THREE.Color(STATE_COLORS.IDLE.mist))
  const targetWave = useRef(new THREE.Color(STATE_COLORS.IDLE.wave))

  // Speed scalar — ramps up during BOOTING / ACTIVE
  const timeScale = useRef(1.0)
  const targetTimeScale = useRef(1.0)

  useFrame((_s, delta) => {
    const target = STATE_COLORS[visualState] ?? STATE_COLORS.IDLE
    targetMist.current.copy(target.mist)
    targetWave.current.copy(target.wave)

    const lerpK = 1 - Math.pow(0.03, delta)
    mistColor.current.lerp(targetMist.current, lerpK)
    waveColor.current.lerp(targetWave.current, lerpK)

    targetTimeScale.current = visualState === 'BOOTING' || visualState === 'ACTIVE' ? 2.4 : 1.0
    timeScale.current += (targetTimeScale.current - timeScale.current) * Math.min(1, delta * 2)
  })

  return (
    <group>
      <MistPlane mistColor={mistColor} />
      {WAVE_CONFIGS.map((cfg, i) => (
        <WaveRibbon key={i} config={cfg} waveColor={waveColor} timeScale={timeScale} />
      ))}
    </group>
  )
}

// Make TypeScript happy about the React import in JSX
import type React from 'react'
