/**
 * MistAndWaves.tsx
 * Smooth, curved, diagonally sweeping translucent light ribbons that glide behind
 * the skyline. Rendered with additive blending and a soft alpha falloff across the
 * ribbon width and toward both ends, so there is no hard plane edge anywhere.
 *
 * Two kinds of ribbon:
 *   wave  narrow, brighter, faster light sweeps
 *   mist  wide, faint, slow veils that give the base of the skyline a luminous haze
 *
 * Colours lerp per visual state:
 *   IDLE       royal cobalt          #1545B8 / #1D5CFF
 *   BOOTING    cyan / teal surge     #4DEEEA
 *   ACTIVE     teal with cyan crest  #34D399 / #4DEEEA
 *   CORRUPTED  warning amber-red     #D9480F / #FF3B30
 */

import { useFrame } from '@react-three/fiber'
import { useEffect, useMemo, useRef } from 'react'
import * as THREE from 'three'
import { useBiosStore } from '../../store/useBiosStore'
import type { BiosVisualState } from '../../types/bios'

// ---------------------------------------------------------------------------
// Colour lookup per state
// ---------------------------------------------------------------------------

interface RibbonColors {
  mist: THREE.Color
  wave: THREE.Color
}

const STATE_COLORS: Record<BiosVisualState, RibbonColors> = {
  IDLE:      { mist: new THREE.Color('#1545B8'), wave: new THREE.Color('#1D5CFF') },
  BOOTING:   { mist: new THREE.Color('#4DEEEA'), wave: new THREE.Color('#4DEEEA') },
  ACTIVE:    { mist: new THREE.Color('#34D399'), wave: new THREE.Color('#4DEEEA') },
  CORRUPTED: { mist: new THREE.Color('#D9480F'), wave: new THREE.Color('#FF3B30') },
}

// ---------------------------------------------------------------------------
// Ribbon layout
// ---------------------------------------------------------------------------

interface RibbonSpec {
  kind: 'wave' | 'mist'
  /** Depth: negative z is behind the primary tower row. */
  z: number
  /** Centre-line height at the left and right end (a diagonal sweep when they differ). */
  y0: number
  y1: number
  width: number
  amplitude: number
  speed: number
  phase: number
  opacity: number
  length: number
}

const RIBBONS: RibbonSpec[] = [
  // y0/y1 are chosen so the slope is clearly visible across the ~30 world units on screen
  { kind: 'wave', z: -10, y0: -2.0, y1:  2.8, width: 1.2, amplitude: 0.38, speed: 0.22, phase: 0.0, opacity: 0.9,  length: 64 },
  { kind: 'wave', z: -14, y0:  3.2, y1: -1.8, width: 0.9, amplitude: 0.30, speed: 0.17, phase: 2.1, opacity: 0.75, length: 72 },
  { kind: 'wave', z: -19, y0: -1.4, y1:  3.0, width: 1.7, amplitude: 0.46, speed: 0.12, phase: 4.0, opacity: 0.55, length: 84 },
  { kind: 'mist', z: -12, y0: -1.0, y1:  0.1, width: 3.6, amplitude: 0.25, speed: 0.08, phase: 1.0, opacity: 0.32, length: 70 },
  { kind: 'mist', z: -24, y0:  0.0, y1: -0.5, width: 5.0, amplitude: 0.32, speed: 0.06, phase: 3.0, opacity: 0.26, length: 96 },
]

const SEGMENTS = 160

/** Flat strip along x (u = 0..1), two vertices across (v = -1..1). Width and waves live in the shader. */
function buildRibbonGeometry(spec: RibbonSpec): THREE.BufferGeometry {
  const positions = new Float32Array((SEGMENTS + 1) * 2 * 3)
  const uvs = new Float32Array((SEGMENTS + 1) * 2 * 2)
  const indices: number[] = []

  for (let i = 0; i <= SEGMENTS; i++) {
    const u = i / SEGMENTS
    const x = (u - 0.5) * spec.length
    const y = spec.y0 + (spec.y1 - spec.y0) * u
    for (let side = 0; side < 2; side++) {
      const v = side === 0 ? -1 : 1
      const vi = i * 2 + side
      positions.set([x, y, spec.z], vi * 3)
      uvs.set([u, v], vi * 2)
    }
    if (i < SEGMENTS) {
      const a = i * 2
      indices.push(a, a + 1, a + 2, a + 1, a + 3, a + 2)
    }
  }

  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3))
  geometry.setAttribute('uv', new THREE.BufferAttribute(uvs, 2))
  geometry.setIndex(indices)
  return geometry
}

// Note: ShaderMaterial already declares `position` and `uv` attributes.
const VERTEX_SHADER = /* glsl */ `
uniform float uTime;
uniform float uWidth;
uniform float uAmp;
uniform float uSpeed;
uniform float uPhase;
varying vec2 vUv;
varying float vWorldY;

void main() {
  vUv = uv;
  float u = uv.x;
  float v = uv.y;

  vec3 p = position;
  float taper = pow(sin(3.14159265 * u), 0.7);

  p.y += sin(u * 7.0 + uTime * uSpeed * 3.0 + uPhase) * uAmp;
  p.y += sin(u * 13.0 - uTime * uSpeed * 2.0) * uAmp * 0.35;
  p.y += v * uWidth * 0.5 * taper;

  vWorldY = (modelMatrix * vec4(p, 1.0)).y;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
}
`

const FRAGMENT_SHADER = /* glsl */ `
uniform vec3 uColor;
uniform float uOpacity;
uniform float uTime;
uniform float uSpeed;
varying vec2 vUv;
varying float vWorldY;

void main() {
  float across = pow(1.0 - abs(vUv.y), 1.8);
  float ends = smoothstep(0.0, 0.18, vUv.x) * smoothstep(1.0, 0.82, vUv.x);
  float flow = 0.65 + 0.35 * sin(vUv.x * 14.0 - uTime * uSpeed * 5.0);
  // fade out as the ribbon approaches the floor plane (y = -1.5) instead of being cut by it
  float aboveFloor = smoothstep(-1.5, -0.5, vWorldY);
  float a = across * ends * flow * aboveFloor * uOpacity;
  gl_FragColor = vec4(uColor, a);
}
`

function createRibbonMaterial(spec: RibbonSpec): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uWidth: { value: spec.width },
      uAmp: { value: spec.amplitude },
      uSpeed: { value: spec.speed },
      uPhase: { value: spec.phase },
      uColor: { value: new THREE.Color('#1D5CFF') },
      uOpacity: { value: spec.opacity },
    },
    vertexShader: VERTEX_SHADER,
    fragmentShader: FRAGMENT_SHADER,
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.DoubleSide,
    fog: false,
  })
}

// ---------------------------------------------------------------------------
// Component
// ---------------------------------------------------------------------------

export function MistAndWaves() {
  const visualState = useBiosStore((s) => s.visualState)

  const ribbons = useMemo(
    () =>
      RIBBONS.map((spec) => ({
        spec,
        geometry: buildRibbonGeometry(spec),
        material: createRibbonMaterial(spec),
      })),
    [],
  )

  useEffect(
    () => () => {
      for (const r of ribbons) {
        r.geometry.dispose()
        r.material.dispose()
      }
    },
    [ribbons],
  )

  const mistColor = useRef(STATE_COLORS.IDLE.mist.clone())
  const waveColor = useRef(STATE_COLORS.IDLE.wave.clone())

  // Accumulated animation clock so a speed change never makes the waves jump.
  const clock = useRef(0)
  const timeScale = useRef(1)

  useFrame((_s, delta) => {
    const target = STATE_COLORS[visualState] ?? STATE_COLORS.IDLE
    const k = 1 - Math.pow(0.03, delta)
    mistColor.current.lerp(target.mist, k)
    waveColor.current.lerp(target.wave, k)

    const targetScale = visualState === 'BOOTING' || visualState === 'ACTIVE' ? 2.2 : 1
    timeScale.current += (targetScale - timeScale.current) * Math.min(1, delta * 2)
    clock.current += delta * timeScale.current

    // Corrupted light is a touch stronger so State D reads clearly.
    const boost = visualState === 'CORRUPTED' ? 1.25 : 1

    for (const { spec, material } of ribbons) {
      const u = material.uniforms
      u.uTime.value = clock.current
      u.uColor.value.copy(spec.kind === 'wave' ? waveColor.current : mistColor.current)
      u.uOpacity.value = spec.opacity * boost
    }
  })

  return (
    <group>
      {ribbons.map(({ geometry, material }, i) => (
        <mesh
          key={i}
          geometry={geometry}
          material={material}
          frustumCulled={false}
          renderOrder={-5 + i}
        />
      ))}
    </group>
  )
}
