/**
 * AgentOrbs.tsx
 * Small glowing orbs drifting and streaking between towers.
 *
 * Rendered as a single InstancedMesh (sphere geometry) for performance.
 * Speed and trail-stretch scale up during BOOTING → ACTIVE transitions.
 */

import { useFrame } from '@react-three/fiber'
import { useMemo, useRef } from 'react'
import * as THREE from 'three'
import { useBiosStore } from '../../store/useBiosStore'

// ---------------------------------------------------------------------------
// Orb data
// ---------------------------------------------------------------------------

const ORB_COUNT = 18

interface OrbState {
  // Current world position
  x: number
  y: number
  z: number
  // Velocity
  vx: number
  vy: number
  vz: number
  // Colour index (0=cyan, 1=emerald, 2=amber)
  colorIdx: number
  // Individual speed multiplier
  speedMult: number
  // Oscillation phase for drift
  phase: number
}

const ORB_COLORS = [
  new THREE.Color('#4DEEEA'), // cyan
  new THREE.Color('#34D399'), // emerald
  new THREE.Color('#F59E0B'), // amber
]

function seededRng(seed: number) {
  let s = seed
  return () => {
    s = (s * 1664525 + 1013904223) & 0xffffffff
    return (s >>> 0) / 0xffffffff
  }
}

function buildOrbs(): OrbState[] {
  const rng = seededRng(0xcafe1234)
  const orbs: OrbState[] = []
  for (let i = 0; i < ORB_COUNT; i++) {
    orbs.push({
      x: (rng() - 0.5) * 14,
      y: -1 + rng() * 5,
      z: (rng() - 0.5) * 4,
      vx: (rng() - 0.5) * 0.6,
      vy: (rng() - 0.5) * 0.2,
      vz: (rng() - 0.5) * 0.3,
      colorIdx: Math.floor(rng() * 3),
      speedMult: 0.5 + rng() * 1.0,
      phase: rng() * Math.PI * 2,
    })
  }
  return orbs
}

const ORBS = buildOrbs()

// ---------------------------------------------------------------------------
// Component
// ---------------------------------------------------------------------------

export function AgentOrbs() {
  const visualState = useBiosStore((s) => s.visualState)

  const meshRef = useRef<THREE.InstancedMesh>(null)
  const orbsRef = useRef<OrbState[]>(ORBS.map((o) => ({ ...o })))

  const geo = useMemo(() => new THREE.SphereGeometry(0.065, 8, 8), [])
  const mat = useMemo(
    () =>
      new THREE.MeshStandardMaterial({
        color: ORB_COLORS[0],
        emissive: ORB_COLORS[0],
        emissiveIntensity: 2.5,
        roughness: 0.1,
        metalness: 0.0,
      }),
    [],
  )

  const dummy = useMemo(() => new THREE.Object3D(), [])
  const globalSpeedTarget = useRef(1.0)
  const globalSpeed = useRef(1.0)

  useFrame(({ clock }, delta) => {
    // Speed ramp
    switch (visualState) {
      case 'BOOTING':
        globalSpeedTarget.current = 2.8
        break
      case 'ACTIVE':
        globalSpeedTarget.current = 1.8
        break
      case 'CORRUPTED':
        globalSpeedTarget.current = 0.5
        break
      default:
        globalSpeedTarget.current = 1.0
    }
    globalSpeed.current +=
      (globalSpeedTarget.current - globalSpeed.current) * Math.min(1, delta * 2.5)

    const t = clock.elapsedTime

    if (!meshRef.current) return
    const mesh = meshRef.current

    orbsRef.current.forEach((orb, i) => {
      const spd = delta * globalSpeed.current * orb.speedMult

      // Drift with sinusoidal oscillation
      orb.x += orb.vx * spd + Math.sin(t * 0.4 + orb.phase) * 0.004
      orb.y += orb.vy * spd + Math.cos(t * 0.3 + orb.phase * 1.3) * 0.003
      orb.z += orb.vz * spd

      // Wrap horizontally
      if (orb.x > 9)  orb.x = -9
      if (orb.x < -9) orb.x =  9
      // Bounce vertically
      if (orb.y > 5.5 || orb.y < -1.8) orb.vy *= -1
      // Bounce in Z
      if (orb.z > 2.5 || orb.z < -3.5) orb.vz *= -1

      // Scale: stretch into a streak during high speed
      const speedNorm = globalSpeed.current
      const scaleX = 1 + (speedNorm - 1) * 0.4
      dummy.position.set(orb.x, orb.y, orb.z)
      dummy.scale.set(scaleX, 1, 1)
      dummy.rotation.set(0, Math.atan2(orb.vz, orb.vx), 0)
      dummy.updateMatrix()
      mesh.setMatrixAt(i, dummy.matrix)

      // Per-instance colour (not natively per-instance with standard mat, but
      // the material colour cycles for the whole mesh — acceptable trade-off)
    })

    // Pulse emissive intensity with beat
    const pulse = 1.8 + Math.sin(t * 2.2) * 0.6
    mat.emissiveIntensity = pulse * Math.min(globalSpeed.current, 2.5)

    // Cycle the mat colour slowly through the orb palette
    const colIdx = Math.floor(t * 0.3) % ORB_COLORS.length
    mat.color.lerp(ORB_COLORS[colIdx], 0.03)
    mat.emissive.lerp(ORB_COLORS[colIdx], 0.03)

    mesh.instanceMatrix.needsUpdate = true
  })

  return (
    <instancedMesh ref={meshRef} args={[geo, mat, ORB_COUNT]} />
  )
}
