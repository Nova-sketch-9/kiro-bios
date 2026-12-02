/**
 * TowerSkyline.tsx
 * Data-driven instanced monolith skyline.
 *
 * Uses a SINGLE InstancedMesh for each material tier (glass / obsidian) so the
 * GPU draw-call count stays at 2 regardless of tower count.
 *
 * Layout:
 *   - 5 primary towers (one per cartridge) in the foreground, dynamically
 *     scaled by loggedMinutes via skylineMath.ts.
 *   - 32 background monoliths for atmospheric depth (fixed heights, random spread).
 */

import { useFrame } from '@react-three/fiber'
import { useMemo, useRef } from 'react'
import * as THREE from 'three'
import { minutesToTowerHeight } from '../../engine/skylineMath'
import { useBiosStore } from '../../store/useBiosStore'
import type { CartridgeId } from '../../types/bios'

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

const CARTRIDGE_IDS: CartridgeId[] = ['coding', 'studying', 'youtube', 'gaming', 'work']

// Primary tower X positions — spread across the horizon
const PRIMARY_X = [-5.6, -2.8, 0, 2.8, 5.6]

// Tower base dimensions [width, depth]
const TOWER_BASE: [number, number] = [0.72, 0.72]

const BG_COUNT = 32

// ---------------------------------------------------------------------------
// Background tower seed (stable across renders — computed once)
// ---------------------------------------------------------------------------

interface BgTower {
  x: number
  z: number
  width: number
  depth: number
  height: number
}

function seededRandom(seed: number) {
  let s = seed
  return () => {
    s = (s * 1664525 + 1013904223) & 0xffffffff
    return (s >>> 0) / 0xffffffff
  }
}

function buildBgTowers(): BgTower[] {
  const rng = seededRandom(0xdeadbeef)
  const towers: BgTower[] = []
  for (let i = 0; i < BG_COUNT; i++) {
    towers.push({
      x: (rng() - 0.5) * 24,
      z: -(2 + rng() * 18),
      width: 0.3 + rng() * 0.6,
      depth: 0.3 + rng() * 0.6,
      height: 0.5 + rng() * 4.0,
    })
  }
  return towers
}

const BG_TOWERS = buildBgTowers()

// ---------------------------------------------------------------------------
// Colour palette (hex → Three Color)
// ---------------------------------------------------------------------------

const COLOR_GLASS_DEFAULT = new THREE.Color('#1545b8')   // cobalt glass
const COLOR_GLASS_ACTIVE  = new THREE.Color('#4deeea')   // cyan active
const COLOR_GLASS_CORRUPT = new THREE.Color('#ff3b30')   // warning red
const COLOR_OBSIDIAN      = new THREE.Color('#08101e')   // near-black

// ---------------------------------------------------------------------------
// Component
// ---------------------------------------------------------------------------

export function TowerSkyline() {
  const visualState = useBiosStore((s) => s.visualState)
  const cartridges  = useBiosStore((s) => s.cartridges)
  const activeId    = useBiosStore((s) => s.activeCartridgeId)

  // ---- refs for the two instanced meshes ----
  const glassRef   = useRef<THREE.InstancedMesh>(null)
  const bgRef      = useRef<THREE.InstancedMesh>(null)

  // Shared geometry — unit box, we scale per instance
  const boxGeo = useMemo(() => new THREE.BoxGeometry(1, 1, 1), [])

  // Materials
  const glassMat = useMemo(
    () =>
      new THREE.MeshStandardMaterial({
        color: COLOR_GLASS_DEFAULT,
        transparent: true,
        opacity: 0.55,
        roughness: 0.08,
        metalness: 0.4,
        emissive: COLOR_GLASS_DEFAULT,
        emissiveIntensity: 0.3,
      }),
    [],
  )
  const obsidMat = useMemo(
    () =>
      new THREE.MeshStandardMaterial({
        color: COLOR_OBSIDIAN,
        roughness: 0.9,
        metalness: 0.1,
        transparent: true,
        opacity: 0.85,
      }),
    [],
  )

  // Target glass colour (lerped in useFrame)
  const targetColor = useRef(new THREE.Color(COLOR_GLASS_DEFAULT))
  const currentColor = useRef(new THREE.Color(COLOR_GLASS_DEFAULT))

  const dummy = useMemo(() => new THREE.Object3D(), [])

  // ---------------------------------------------------------------------------
  // useFrame — update instance matrices + colour lerp every frame
  // ---------------------------------------------------------------------------
  useFrame((_state, delta) => {
    // ---- Determine target colour from visual state ----
    switch (visualState) {
      case 'BOOTING':
      case 'ACTIVE':
        targetColor.current.copy(COLOR_GLASS_ACTIVE)
        break
      case 'CORRUPTED':
        targetColor.current.copy(COLOR_GLASS_CORRUPT)
        break
      default:
        targetColor.current.copy(COLOR_GLASS_DEFAULT)
    }
    currentColor.current.lerp(targetColor.current, 1 - Math.pow(0.04, delta))
    glassMat.color.copy(currentColor.current)
    glassMat.emissive.copy(currentColor.current)

    // ---- Primary glass towers (instances 0–4) ----
    if (glassRef.current) {
      const mesh = glassRef.current
      CARTRIDGE_IDS.forEach((id, i) => {
        const mins = cartridges[id]?.loggedMinutes ?? 0
        const h = minutesToTowerHeight(mins)
        const isActive = id === activeId
        const sx = isActive ? TOWER_BASE[0] * 1.12 : TOWER_BASE[0]
        const sz = isActive ? TOWER_BASE[1] * 1.12 : TOWER_BASE[1]

        dummy.position.set(PRIMARY_X[i], h / 2 - 1.5, 0)
        dummy.scale.set(sx, h, sz)
        dummy.rotation.set(0, 0, 0)
        dummy.updateMatrix()
        mesh.setMatrixAt(i, dummy.matrix)
      })
      mesh.instanceMatrix.needsUpdate = true
    }

    // ---- Background obsidian towers ----
    if (bgRef.current) {
      const mesh = bgRef.current
      BG_TOWERS.forEach((t, i) => {
        dummy.position.set(t.x, t.height / 2 - 2.5, t.z)
        dummy.scale.set(t.width, t.height, t.depth)
        dummy.rotation.set(0, 0, 0)
        dummy.updateMatrix()
        mesh.setMatrixAt(i, dummy.matrix)
      })
      mesh.instanceMatrix.needsUpdate = true
    }
  })

  return (
    <group>
      {/* Primary glass towers */}
      <instancedMesh ref={glassRef} args={[boxGeo, glassMat, 5]} castShadow receiveShadow />

      {/* Background obsidian towers */}
      <instancedMesh ref={bgRef} args={[boxGeo, obsidMat, BG_COUNT]} receiveShadow />

      {/* Floor plane */}
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -1.5, 0]} receiveShadow>
        <planeGeometry args={[60, 60]} />
        <meshStandardMaterial
          color="#020810"
          roughness={0.95}
          metalness={0.05}
          transparent
          opacity={0.9}
        />
      </mesh>
    </group>
  )
}

// End of TowerSkyline
