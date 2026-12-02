/**
 * TowerSkyline.tsx
 * Data-driven instanced monolith skyline.
 *
 * Two InstancedMesh objects, so the skyline costs two draw calls:
 *   - glass:    5 translucent cobalt-glass towers, one per cartridge, whose
 *               heights come from loggedMinutes via skylineMath.ts
 *   - obsidian: a field of dark glossy monoliths receding into the fog
 *
 * Both materials are patched (onBeforeCompile) with a Fresnel rim, crisp world-space
 * edge highlights and a soft glow toward the top, so the boxes read as sleek glass
 * and polished stone instead of flat blue blocks.
 *
 * Layout is tuned for the elevated, gently downward camera in KiroBiosCanvas: the
 * tower tops stay in the lower half of the viewport and frame the HUD.
 */

import { useFrame } from '@react-three/fiber'
import { useLayoutEffect, useMemo, useRef } from 'react'
import * as THREE from 'three'
import { MIN_TOWER_HEIGHT, minutesToTowerHeight } from '../../engine/skylineMath'
import { useBiosStore } from '../../store/useBiosStore'
import type { BiosVisualState, CartridgeId } from '../../types/bios'

// ---------------------------------------------------------------------------
// Layout constants
// ---------------------------------------------------------------------------

const CARTRIDGE_IDS: CartridgeId[] = ['coding', 'studying', 'youtube', 'gaming', 'work']

const FLOOR_Y = -1.5

// Primary tower positions, spread across the foreground, each turned a little
const PRIMARY_X = [-5.6, -2.8, 0, 2.8, 5.6]
const PRIMARY_YAW = [0.14, -0.1, 0.06, -0.16, 0.11]
const PRIMARY_WIDTH = 0.92

const BG_COUNT = 64

// ---------------------------------------------------------------------------
// Background monoliths (deterministic, computed once)
// ---------------------------------------------------------------------------

interface BgTower {
  x: number
  z: number
  width: number
  depth: number
  height: number
  yaw: number
  tilt: number
}

function seededRandom(seed: number) {
  let s = seed >>> 0
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0
    return s / 0x100000000
  }
}

function buildBgTowers(): BgTower[] {
  const rng = seededRandom(0xdeadbeef)
  const towers: BgTower[] = []
  for (let i = 0; i < BG_COUNT; i++) {
    const depth = 3.5 + rng() * 44                     // distance behind the primary row
    const spread = 18 + depth * 0.9                    // field widens with the view frustum
    // slightly taller with distance so far silhouettes layer behind near ones,
    // but capped so tops stay below the HUD zone
    const height = Math.min(4.4, (0.9 + rng() * 2.9) * (0.8 + (depth / 47) * 0.45))
    towers.push({
      x: (rng() - 0.5) * spread * 2,
      z: -depth,
      width: 0.45 + rng() * 0.95,
      depth: 0.45 + rng() * 0.95,
      height,
      yaw: (rng() - 0.5) * 1.3,
      tilt: (rng() - 0.5) * 0.07,
    })
  }
  return towers
}

const BG_TOWERS = buildBgTowers()

// ---------------------------------------------------------------------------
// Palette per visual state
// ---------------------------------------------------------------------------

interface TowerPalette {
  glass: THREE.Color
  rim: THREE.Color
  obsidianRim: THREE.Color
}

const PALETTE: Record<BiosVisualState, TowerPalette> = {
  IDLE: {
    glass: new THREE.Color('#1a4fcf'),
    rim: new THREE.Color('#9cc4ff').multiplyScalar(1.5),
    obsidianRim: new THREE.Color('#2b63ff').multiplyScalar(0.9),
  },
  BOOTING: {
    glass: new THREE.Color('#1ea8c8'),
    rim: new THREE.Color('#4DEEEA').multiplyScalar(1.6),
    obsidianRim: new THREE.Color('#2ad9d4').multiplyScalar(1.0),
  },
  ACTIVE: {
    glass: new THREE.Color('#1ea8c8'),
    rim: new THREE.Color('#4DEEEA').multiplyScalar(1.5),
    obsidianRim: new THREE.Color('#2ad9d4').multiplyScalar(0.9),
  },
  CORRUPTED: {
    glass: new THREE.Color('#c2281d'),
    rim: new THREE.Color('#ff8a5c').multiplyScalar(1.6),
    obsidianRim: new THREE.Color('#ff4a2e').multiplyScalar(1.0),
  },
}

// ---------------------------------------------------------------------------
// Glass / edge shader patch
// ---------------------------------------------------------------------------

interface RimSettings {
  color: { value: THREE.Color }
  /** Fresnel rim strength (silhouette glow). */
  fresnel: number
  /** Crisp edge line strength. */
  edge: number
  /** Soft emissive gradient toward the top of each tower. */
  topGlow: number
}

/**
 * Adds, to a MeshStandardMaterial:
 *  - a Fresnel rim,
 *  - crisp edge lines measured in WORLD units (so tall boxes do not get stretched edges),
 *  - a glow that rises toward the top of each box.
 * The rim colour is a shared uniform so the caller can lerp it every frame.
 */
function patchGlassMaterial(material: THREE.MeshStandardMaterial, rim: RimSettings) {
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uRimColor = rim.color
    shader.uniforms.uFresnel = { value: rim.fresnel }
    shader.uniforms.uEdge = { value: rim.edge }
    shader.uniforms.uTopGlow = { value: rim.topGlow }

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
varying vec3 vLocal;
varying vec3 vBoxScale;`,
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
vLocal = position;
#ifdef USE_INSTANCING
  vBoxScale = vec3(
    length(instanceMatrix[0].xyz),
    length(instanceMatrix[1].xyz),
    length(instanceMatrix[2].xyz)
  );
#else
  vBoxScale = vec3(1.0);
#endif`,
      )

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
varying vec3 vLocal;
varying vec3 vBoxScale;
uniform vec3 uRimColor;
uniform float uFresnel;
uniform float uEdge;
uniform float uTopGlow;`,
      )
      .replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
{
  float facing = saturate(dot(normalize(normal), normalize(vViewPosition)));
  float fresnel = pow(1.0 - facing, 2.5);

  // distance (world units) from this fragment to each pair of box faces
  vec3 d = (0.5 - abs(vLocal)) * vBoxScale;
  float nearest = min(min(d.x, d.y), d.z);
  float farthest = max(max(d.x, d.y), d.z);
  float secondNearest = d.x + d.y + d.z - nearest - farthest;
  float edge = 1.0 - smoothstep(0.0, 0.04, secondNearest);

  float top = smoothstep(0.35, 1.0, vLocal.y + 0.5);

  totalEmissiveRadiance += uRimColor * (fresnel * uFresnel + edge * uEdge + top * uTopGlow);
}`,
      )
  }
  material.customProgramCacheKey = () => 'kiro-glass-rim-v1'
}

// ---------------------------------------------------------------------------
// Component
// ---------------------------------------------------------------------------

export function TowerSkyline() {
  const visualState = useBiosStore((s) => s.visualState)
  const cartridges  = useBiosStore((s) => s.cartridges)
  const activeId    = useBiosStore((s) => s.activeCartridgeId)

  const glassRef = useRef<THREE.InstancedMesh>(null)
  const bgRef    = useRef<THREE.InstancedMesh>(null)

  const boxGeo = useMemo(() => new THREE.BoxGeometry(1, 1, 1), [])

  // Shared, lerped uniforms
  const glassRim    = useRef({ value: PALETTE.IDLE.rim.clone() })
  const obsidianRim = useRef({ value: PALETTE.IDLE.obsidianRim.clone() })

  const glassMat = useMemo(() => {
    const m = new THREE.MeshStandardMaterial({
      color: PALETTE.IDLE.glass.clone(),
      transparent: true,
      opacity: 0.62,
      roughness: 0.06,
      metalness: 0.55,
      emissive: PALETTE.IDLE.glass.clone(),
      emissiveIntensity: 0.32,
    })
    patchGlassMaterial(m, { color: glassRim.current, fresnel: 0.9, edge: 1.4, topGlow: 0.4 })
    return m
  }, [])

  const obsidianMat = useMemo(() => {
    const m = new THREE.MeshStandardMaterial({
      color: new THREE.Color('#070d1c'),
      roughness: 0.2,
      metalness: 0.85,
    })
    patchGlassMaterial(m, { color: obsidianRim.current, fresnel: 0.7, edge: 0.9, topGlow: 0.18 })
    return m
  }, [])

  const dummy = useMemo(() => new THREE.Object3D(), [])

  // Eased heights: towers grow in on load and glide when minutes change.
  const heights = useRef<number[]>(CARTRIDGE_IDS.map(() => MIN_TOWER_HEIGHT))

  // Static background field: write the matrices once.
  useLayoutEffect(() => {
    const mesh = bgRef.current
    if (!mesh) return
    BG_TOWERS.forEach((t, i) => {
      dummy.position.set(t.x, FLOOR_Y + t.height / 2 - 0.05, t.z)
      dummy.scale.set(t.width, t.height, t.depth)
      dummy.rotation.set(0, t.yaw, t.tilt)
      dummy.updateMatrix()
      mesh.setMatrixAt(i, dummy.matrix)
    })
    mesh.instanceMatrix.needsUpdate = true
  }, [dummy])

  useFrame((_state, delta) => {
    const palette = PALETTE[visualState] ?? PALETTE.IDLE
    const k = 1 - Math.pow(0.04, delta)

    glassMat.color.lerp(palette.glass, k)
    glassMat.emissive.lerp(palette.glass, k)
    glassRim.current.value.lerp(palette.rim, k)
    obsidianRim.current.value.lerp(palette.obsidianRim, k)

    const mesh = glassRef.current
    if (!mesh) return

    CARTRIDGE_IDS.forEach((id, i) => {
      const target = minutesToTowerHeight(cartridges[id]?.loggedMinutes ?? 0)
      heights.current[i] += (target - heights.current[i]) * Math.min(1, delta * 3)
      const h = heights.current[i]

      const emphasis = id === activeId ? 1.1 : 1
      dummy.position.set(PRIMARY_X[i], FLOOR_Y + h / 2 - 0.05, 0)
      dummy.scale.set(PRIMARY_WIDTH * emphasis, h, PRIMARY_WIDTH * emphasis)
      dummy.rotation.set(0, PRIMARY_YAW[i], 0)
      dummy.updateMatrix()
      mesh.setMatrixAt(i, dummy.matrix)
    })
    mesh.instanceMatrix.needsUpdate = true
  })

  return (
    <group>
      <instancedMesh
        ref={bgRef}
        args={[boxGeo, obsidianMat, BG_COUNT]}
        frustumCulled={false}
      />
      <instancedMesh
        ref={glassRef}
        args={[boxGeo, glassMat, CARTRIDGE_IDS.length]}
        frustumCulled={false}
      />

      {/* Glossy floor: huge so its edge always disappears into the fog */}
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, FLOOR_Y, 0]}>
        <planeGeometry args={[400, 400]} />
        <meshStandardMaterial color="#040b1d" roughness={0.38} metalness={0.65} />
      </mesh>
    </group>
  )
}
