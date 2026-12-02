/**
 * AgentOrbs.tsx
 * Delicate glowing light motes (cyan, emerald, amber) drifting between towers.
 *
 * - One InstancedMesh; each orb has its own colour through instanceColor.
 * - Radius is ~40% of the previous design so they read as motes, not balls.
 * - The Y-range stays in the lower part of the scene so orbs never sit on top of
 *   the cartridge tiles or their text (the HUD occupies the upper half of the screen).
 * - Speed rises while BOOTING / ACTIVE and falls in CORRUPTED.
 */

import { useFrame } from '@react-three/fiber'
import { useLayoutEffect, useMemo, useRef } from 'react'
import * as THREE from 'three'
import { useBiosStore } from '../../store/useBiosStore'

// ---------------------------------------------------------------------------
// Orb field
// ---------------------------------------------------------------------------

const ORB_COUNT = 22
const ORB_RADIUS = 0.026          // was 0.065

// Keep orbs low: between the floor and just above the shorter towers.
const Y_MIN = -1.15
const Y_MAX = 1.1
const X_LIMIT = 11
const Z_MIN = -4
const Z_MAX = 2.5

interface OrbState {
  x: number
  y: number
  z: number
  vx: number
  vy: number
  vz: number
  speedMult: number
  phase: number
}

// Bright (above 1.0) so the Bloom pass picks them up as glints.
const ORB_COLORS = [
  new THREE.Color('#4DEEEA').multiplyScalar(2.6), // cyan
  new THREE.Color('#34D399').multiplyScalar(2.4), // emerald
  new THREE.Color('#FBBF24').multiplyScalar(2.4), // amber
]

function seededRng(seed: number) {
  let s = seed >>> 0
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0
    return s / 0x100000000
  }
}

function buildOrbs(): OrbState[] {
  const rng = seededRng(0xcafe1234)
  const orbs: OrbState[] = []
  for (let i = 0; i < ORB_COUNT; i++) {
    orbs.push({
      x: (rng() - 0.5) * X_LIMIT * 2,
      y: Y_MIN + rng() * (Y_MAX - Y_MIN),
      z: Z_MIN + rng() * (Z_MAX - Z_MIN),
      vx: (rng() - 0.5) * 0.7,
      vy: (rng() - 0.5) * 0.12,
      vz: (rng() - 0.5) * 0.25,
      speedMult: 0.5 + rng(),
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

  const geometry = useMemo(() => new THREE.SphereGeometry(ORB_RADIUS, 10, 10), [])
  const material = useMemo(
    () => new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false, fog: false }),
    [],
  )
  const dummy = useMemo(() => new THREE.Object3D(), [])

  // Per-orb colour, assigned once.
  useLayoutEffect(() => {
    const mesh = meshRef.current
    if (!mesh) return
    for (let i = 0; i < ORB_COUNT; i++) {
      mesh.setColorAt(i, ORB_COLORS[i % ORB_COLORS.length])
    }
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true
  }, [])

  const speedTarget = useRef(1)
  const speed = useRef(1)

  useFrame(({ clock }, delta) => {
    switch (visualState) {
      case 'BOOTING':   speedTarget.current = 2.8; break
      case 'ACTIVE':    speedTarget.current = 1.8; break
      case 'CORRUPTED': speedTarget.current = 0.5; break
      default:          speedTarget.current = 1
    }
    speed.current += (speedTarget.current - speed.current) * Math.min(1, delta * 2.5)

    const mesh = meshRef.current
    if (!mesh) return
    const t = clock.elapsedTime

    orbsRef.current.forEach((orb, i) => {
      const step = delta * speed.current * orb.speedMult

      orb.x += orb.vx * step + Math.sin(t * 0.4 + orb.phase) * 0.003
      orb.y += orb.vy * step + Math.cos(t * 0.3 + orb.phase * 1.3) * 0.0025
      orb.z += orb.vz * step

      if (orb.x > X_LIMIT) orb.x = -X_LIMIT
      if (orb.x < -X_LIMIT) orb.x = X_LIMIT
      if (orb.y > Y_MAX) { orb.y = Y_MAX; orb.vy = -Math.abs(orb.vy) }
      if (orb.y < Y_MIN) { orb.y = Y_MIN; orb.vy = Math.abs(orb.vy) }
      if (orb.z > Z_MAX || orb.z < Z_MIN) orb.vz *= -1

      // Stretch into a short streak when moving fast.
      const streak = 1 + (speed.current - 1) * 0.9
      dummy.position.set(orb.x, orb.y, orb.z)
      dummy.scale.set(streak, 1, 1)
      dummy.rotation.set(0, 0, 0)
      dummy.updateMatrix()
      mesh.setMatrixAt(i, dummy.matrix)
    })
    mesh.instanceMatrix.needsUpdate = true
  })

  return <instancedMesh ref={meshRef} args={[geometry, material, ORB_COUNT]} frustumCulled={false} />
}
