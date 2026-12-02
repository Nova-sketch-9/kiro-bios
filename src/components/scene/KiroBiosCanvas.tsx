/**
 * KiroBiosCanvas.tsx
 * Fullscreen R3F canvas with:
 *   - Mouse-parallax camera rig
 *   - Smooth forward zoom during BOOTING → ACTIVE
 *   - Bloom + Vignette postprocessing (60fps-safe settings)
 *   - Ambient + directional lighting that lerps with visual state
 */

import { Canvas, useFrame, useThree } from '@react-three/fiber'
import { EffectComposer, Bloom, Vignette } from '@react-three/postprocessing'
import { useEffect, useMemo, useRef } from 'react'
import * as THREE from 'three'
import { useBiosStore } from '../../store/useBiosStore'
import type { BiosVisualState } from '../../types/bios'
import { AgentOrbs } from './AgentOrbs'
import { MistAndWaves } from './MistAndWaves'
import { TowerSkyline } from './TowerSkyline'

// ---------------------------------------------------------------------------
// Lighting palette per state
// ---------------------------------------------------------------------------

interface LightTarget {
  ambientIntensity: number
  ambientColor: THREE.Color
  dirIntensity: number
  dirColor: THREE.Color
}

const LIGHT_TARGETS: Record<BiosVisualState, LightTarget> = {
  IDLE: {
    ambientIntensity: 0.4,
    ambientColor: new THREE.Color('#1545B8'),
    dirIntensity: 0.9,
    dirColor: new THREE.Color('#4488ff'),
  },
  BOOTING: {
    ambientIntensity: 0.65,
    ambientColor: new THREE.Color('#4DEEEA'),
    dirIntensity: 1.4,
    dirColor: new THREE.Color('#4DEEEA'),
  },
  ACTIVE: {
    ambientIntensity: 0.55,
    ambientColor: new THREE.Color('#34D399'),
    dirIntensity: 1.2,
    dirColor: new THREE.Color('#4DEEEA'),
  },
  CORRUPTED: {
    ambientIntensity: 0.5,
    ambientColor: new THREE.Color('#D9480F'),
    dirIntensity: 1.3,
    dirColor: new THREE.Color('#FF3B30'),
  },
}

// ---------------------------------------------------------------------------
// Camera rig (parallax + zoom)
// ---------------------------------------------------------------------------

function CameraRig() {
  const { camera } = useThree()
  const visualState = useBiosStore((s) => s.visualState)

  // Mouse position (normalized -1 to 1)
  const mouse = useRef({ x: 0, y: 0 })

  useEffect(() => {
    const onMove = (e: MouseEvent) => {
      mouse.current.x = (e.clientX / window.innerWidth - 0.5) * 2
      mouse.current.y = -(e.clientY / window.innerHeight - 0.5) * 2
    }
    window.addEventListener('mousemove', onMove)
    return () => window.removeEventListener('mousemove', onMove)
  }, [])

  // Target Z position based on state (zoom forward on BOOTING/ACTIVE)
  const targetZ = useRef(8)
  const currentZ = useRef(8)

  useFrame((_s, delta) => {
    switch (visualState) {
      case 'BOOTING':
        targetZ.current = 5.5
        break
      case 'ACTIVE':
        targetZ.current = 6.5
        break
      default:
        targetZ.current = 8
    }

    // Smooth zoom
    currentZ.current += (targetZ.current - currentZ.current) * Math.min(1, delta * 2.2)

    // Parallax offsets — subtle so the scene stays readable
    const targetX = mouse.current.x * 0.35
    const targetY = 1.2 + mouse.current.y * 0.2

    camera.position.x += (targetX - camera.position.x) * Math.min(1, delta * 3.5)
    camera.position.y += (targetY - camera.position.y) * Math.min(1, delta * 3.5)
    camera.position.z = currentZ.current
    camera.lookAt(0, 1.0, 0)
  })

  return null
}

// ---------------------------------------------------------------------------
// Scene lights (stateful lerp)
// ---------------------------------------------------------------------------

function SceneLights() {
  const visualState = useBiosStore((s) => s.visualState)

  const ambRef = useRef<THREE.AmbientLight>(null)
  const dirRef = useRef<THREE.DirectionalLight>(null)

  const ambColor = useRef(new THREE.Color(LIGHT_TARGETS.IDLE.ambientColor))
  const dirColor = useRef(new THREE.Color(LIGHT_TARGETS.IDLE.dirColor))
  const ambInt = useRef(LIGHT_TARGETS.IDLE.ambientIntensity)
  const dirInt = useRef(LIGHT_TARGETS.IDLE.dirIntensity)

  useFrame((_s, delta) => {
    const tgt = LIGHT_TARGETS[visualState] ?? LIGHT_TARGETS.IDLE
    const k = 1 - Math.pow(0.03, delta)

    ambColor.current.lerp(tgt.ambientColor, k)
    dirColor.current.lerp(tgt.dirColor, k)
    ambInt.current += (tgt.ambientIntensity - ambInt.current) * k
    dirInt.current += (tgt.dirIntensity - dirInt.current) * k

    if (ambRef.current) {
      ambRef.current.color.copy(ambColor.current)
      ambRef.current.intensity = ambInt.current
    }
    if (dirRef.current) {
      dirRef.current.color.copy(dirColor.current)
      dirRef.current.intensity = dirInt.current
    }
  })

  return (
    <>
      <ambientLight ref={ambRef} color="#1545B8" intensity={0.4} />
      <directionalLight
        ref={dirRef}
        position={[6, 10, 4]}
        color="#4488ff"
        intensity={0.9}
        castShadow={false}
      />
      {/* Rim light from below — gives the floor glow */}
      <pointLight position={[0, -1.2, 1]} color="#1D5CFF" intensity={1.2} distance={12} />
    </>
  )
}

// ---------------------------------------------------------------------------
// Postprocessing config (memoized to avoid effect rebuilds)
// ---------------------------------------------------------------------------

function PostFX() {
  return (
    <EffectComposer multisampling={0}>
      <Bloom
        luminanceThreshold={0.18}
        luminanceSmoothing={0.9}
        mipmapBlur
        radius={0.6}
        levels={5}
        intensity={1.4}
      />
      <Vignette
        offset={0.3}
        darkness={0.72}
      />
    </EffectComposer>
  )
}

// ---------------------------------------------------------------------------
// Scene root
// ---------------------------------------------------------------------------

function Scene() {
  return (
    <>
      <CameraRig />
      <SceneLights />
      <TowerSkyline />
      <MistAndWaves />
      <AgentOrbs />
      <PostFX />
    </>
  )
}

// ---------------------------------------------------------------------------
// Canvas wrapper — exported
// ---------------------------------------------------------------------------

export function KiroBiosCanvas() {
  const dpr = useMemo<[number, number]>(() => [1, 1.5], [])

  return (
    <Canvas
      style={{ position: 'fixed', inset: 0, width: '100%', height: '100%' }}
      camera={{ position: [0, 1.2, 8], fov: 55, near: 0.1, far: 120 }}
      dpr={dpr}
      shadows={false}
      gl={{
        antialias: false,          // MSAA off — handled by postprocessing
        powerPreference: 'high-performance',
        alpha: false,
      }}
      onCreated={({ gl }) => {
        gl.setClearColor(new THREE.Color('#02040A'), 1)
      }}
    >
      <Scene />
    </Canvas>
  )
}
