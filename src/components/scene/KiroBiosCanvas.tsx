/**
 * KiroBiosCanvas.tsx
 * Fullscreen R3F canvas (z-0) with:
 *   - Elevated camera looking gently downward across the skyline, with mouse
 *     parallax and a smooth forward zoom while BOOTING
 *   - Atmosphere: exponential fog + a gradient backdrop dome with a radial horizon
 *     glow, so there is no black void and no hard horizon line
 *   - Lighting that lerps with the visual state
 *   - Bloom + Vignette only (60fps-safe)
 *
 * State palettes (backdrop / fog / glow):
 *   IDLE       deep midnight cobalt #03091A, royal-cobalt centre mist #1545B8 / #1D5CFF
 *   BOOTING    cyan-cobalt surge #082544 + #4DEEEA
 *   ACTIVE     same family, calmer
 *   CORRUPTED  warm amber-red #24070A + glowing #FF3B30 / #D9480F (never black)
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
// Atmosphere palette per state
// ---------------------------------------------------------------------------

interface AtmospherePalette {
  /** Colour straight up. */
  top: THREE.Color
  /** Colour at the horizon (also what the distant floor fades into). */
  horizon: THREE.Color
  /** Additive centre glow at the horizon. */
  glow: THREE.Color
  glowStrength: number
  /** Fog colour, matched to the horizon so the floor melts into it. */
  fog: THREE.Color
}

const ATMOSPHERE: Record<BiosVisualState, AtmospherePalette> = {
  IDLE: {
    top: new THREE.Color('#03091A'),
    horizon: new THREE.Color('#0b2670'),
    glow: new THREE.Color('#1D5CFF'),
    glowStrength: 0.7,
    fog: new THREE.Color('#0b2670'),
  },
  BOOTING: {
    top: new THREE.Color('#082544'),
    horizon: new THREE.Color('#0d5379'),
    glow: new THREE.Color('#4DEEEA'),
    glowStrength: 0.7,
    fog: new THREE.Color('#0d5379'),
  },
  ACTIVE: {
    top: new THREE.Color('#082544'),
    horizon: new THREE.Color('#0b4a70'),
    glow: new THREE.Color('#4DEEEA'),
    glowStrength: 0.6,
    fog: new THREE.Color('#0b4a70'),
  },
  CORRUPTED: {
    top: new THREE.Color('#24070A'),
    horizon: new THREE.Color('#7a2812'),
    glow: new THREE.Color('#FF3B30'),
    glowStrength: 0.8,
    fog: new THREE.Color('#7a2812'),
  },
}

const BACKDROP_VERTEX = /* glsl */ `
varying vec3 vWorld;
void main() {
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vWorld = wp.xyz;
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`

// cameraPosition is provided by three for ShaderMaterial.
const BACKDROP_FRAGMENT = /* glsl */ `
uniform vec3 uTop;
uniform vec3 uHorizon;
uniform vec3 uGlow;
uniform float uGlowStrength;
varying vec3 vWorld;

void main() {
  vec3 dir = normalize(vWorld - cameraPosition);
  float h = dir.y;

  // vertical gradient: horizon colour near the horizon, deep top colour overhead
  float sky = smoothstep(-0.02, 0.6, h);
  vec3 col = mix(uHorizon, uTop, sky);

  // luminous band hugging the horizon, strongest straight ahead
  // zero at/below the horizon so the fogged floor and the sky meet with no seam
  float band = exp(-pow((h - 0.15) / 0.15, 2.0)) * smoothstep(0.0, 0.1, h);
  float ahead = smoothstep(0.1, -0.5, dir.z);
  float centre = exp(-pow(dir.x * 1.7, 2.0)) * ahead;
  col += uGlow * band * (0.3 + 0.7 * centre) * uGlowStrength;

  gl_FragColor = vec4(col, 1.0);
}
`

/** Fog + backdrop dome. Both lerp toward the current state's palette. */
function Atmosphere() {
  const visualState = useBiosStore((s) => s.visualState)
  const fogRef = useRef<THREE.FogExp2>(null)

  const uniforms = useMemo(
    () => ({
      uTop: { value: ATMOSPHERE.IDLE.top.clone() },
      uHorizon: { value: ATMOSPHERE.IDLE.horizon.clone() },
      uGlow: { value: ATMOSPHERE.IDLE.glow.clone() },
      uGlowStrength: { value: ATMOSPHERE.IDLE.glowStrength },
    }),
    [],
  )

  useFrame((_s, delta) => {
    const target = ATMOSPHERE[visualState] ?? ATMOSPHERE.IDLE
    const k = 1 - Math.pow(0.05, delta)

    uniforms.uTop.value.lerp(target.top, k)
    uniforms.uHorizon.value.lerp(target.horizon, k)
    uniforms.uGlow.value.lerp(target.glow, k)
    uniforms.uGlowStrength.value += (target.glowStrength - uniforms.uGlowStrength.value) * k

    fogRef.current?.color.lerp(target.fog, k)
  })

  return (
    <>
      <fogExp2 ref={fogRef} attach="fog" args={[ATMOSPHERE.IDLE.fog.getHex(), 0.03]} />
      <mesh renderOrder={-100} frustumCulled={false}>
        <sphereGeometry args={[120, 32, 16]} />
        <shaderMaterial
          uniforms={uniforms}
          vertexShader={BACKDROP_VERTEX}
          fragmentShader={BACKDROP_FRAGMENT}
          side={THREE.BackSide}
          depthWrite={false}
          depthTest={false}
          fog={false}
        />
      </mesh>
    </>
  )
}

// ---------------------------------------------------------------------------
// Lighting palette per state
// ---------------------------------------------------------------------------

interface LightTarget {
  ambientIntensity: number
  ambientColor: THREE.Color
  dirIntensity: number
  dirColor: THREE.Color
  floorColor: THREE.Color
}

const LIGHT_TARGETS: Record<BiosVisualState, LightTarget> = {
  IDLE: {
    ambientIntensity: 0.55,
    ambientColor: new THREE.Color('#2a56c8'),
    dirIntensity: 1.1,
    dirColor: new THREE.Color('#6ea0ff'),
    floorColor: new THREE.Color('#1D5CFF'),
  },
  BOOTING: {
    ambientIntensity: 0.8,
    ambientColor: new THREE.Color('#4DEEEA'),
    dirIntensity: 1.5,
    dirColor: new THREE.Color('#4DEEEA'),
    floorColor: new THREE.Color('#4DEEEA'),
  },
  ACTIVE: {
    ambientIntensity: 0.65,
    ambientColor: new THREE.Color('#34D399'),
    dirIntensity: 1.25,
    dirColor: new THREE.Color('#4DEEEA'),
    floorColor: new THREE.Color('#2fd0c8'),
  },
  CORRUPTED: {
    ambientIntensity: 0.85,
    ambientColor: new THREE.Color('#D9480F'),
    dirIntensity: 1.6,
    dirColor: new THREE.Color('#FF3B30'),
    floorColor: new THREE.Color('#FF3B30'),
  },
}

function SceneLights() {
  const visualState = useBiosStore((s) => s.visualState)

  const ambRef = useRef<THREE.AmbientLight>(null)
  const dirRef = useRef<THREE.DirectionalLight>(null)
  const floorRef = useRef<THREE.PointLight>(null)

  const ambColor = useRef(LIGHT_TARGETS.IDLE.ambientColor.clone())
  const dirColor = useRef(LIGHT_TARGETS.IDLE.dirColor.clone())
  const floorColor = useRef(LIGHT_TARGETS.IDLE.floorColor.clone())
  const ambInt = useRef(LIGHT_TARGETS.IDLE.ambientIntensity)
  const dirInt = useRef(LIGHT_TARGETS.IDLE.dirIntensity)

  useFrame((_s, delta) => {
    const tgt = LIGHT_TARGETS[visualState] ?? LIGHT_TARGETS.IDLE
    const k = 1 - Math.pow(0.03, delta)

    ambColor.current.lerp(tgt.ambientColor, k)
    dirColor.current.lerp(tgt.dirColor, k)
    floorColor.current.lerp(tgt.floorColor, k)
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
    if (floorRef.current) floorRef.current.color.copy(floorColor.current)
  })

  return (
    <>
      <ambientLight ref={ambRef} color="#2a56c8" intensity={0.55} />
      <directionalLight ref={dirRef} position={[7, 10, 7]} color="#6ea0ff" intensity={1.1} />
      {/* Low light in front of the towers: gives the floor and tower bases a glow */}
      <pointLight
        ref={floorRef}
        position={[0, -0.6, 3]}
        color="#1D5CFF"
        intensity={30}
        distance={26}
        decay={2}
      />
    </>
  )
}

// ---------------------------------------------------------------------------
// Camera rig: elevated, looking gently down; parallax + forward zoom
// ---------------------------------------------------------------------------

const CAMERA_BASE_Y = 2.6
const CAMERA_Z = { IDLE: 10, BOOTING: 6.8, ACTIVE: 8.4, CORRUPTED: 10 } as const
const LOOK_AT = new THREE.Vector3(0, 2.0, 0)

function CameraRig() {
  const { camera } = useThree()
  const visualState = useBiosStore((s) => s.visualState)

  // Mouse position, normalised to -1..1
  const mouse = useRef({ x: 0, y: 0 })

  useEffect(() => {
    const onMove = (e: MouseEvent) => {
      mouse.current.x = (e.clientX / window.innerWidth - 0.5) * 2
      mouse.current.y = -(e.clientY / window.innerHeight - 0.5) * 2
    }
    window.addEventListener('mousemove', onMove)
    return () => window.removeEventListener('mousemove', onMove)
  }, [])

  const currentZ = useRef<number>(CAMERA_Z.IDLE)

  useFrame((_s, delta) => {
    const targetZ = CAMERA_Z[visualState] ?? CAMERA_Z.IDLE
    currentZ.current += (targetZ - currentZ.current) * Math.min(1, delta * 2.2)

    const targetX = mouse.current.x * 0.4
    const targetY = CAMERA_BASE_Y + mouse.current.y * 0.22

    camera.position.x += (targetX - camera.position.x) * Math.min(1, delta * 3.5)
    camera.position.y += (targetY - camera.position.y) * Math.min(1, delta * 3.5)
    camera.position.z = currentZ.current
    camera.lookAt(LOOK_AT)
  })

  return null
}

// ---------------------------------------------------------------------------
// Postprocessing: Bloom + Vignette only
// ---------------------------------------------------------------------------

function PostFX() {
  return (
    <EffectComposer multisampling={0}>
      <Bloom
        luminanceThreshold={0.35}
        luminanceSmoothing={0.6}
        mipmapBlur
        radius={0.7}
        levels={5}
        intensity={0.9}
      />
      <Vignette offset={0.35} darkness={0.55} />
    </EffectComposer>
  )
}

// ---------------------------------------------------------------------------
// Scene root + exported canvas
// ---------------------------------------------------------------------------

function Scene() {
  return (
    <>
      <Atmosphere />
      <CameraRig />
      <SceneLights />
      <MistAndWaves />
      <TowerSkyline />
      <AgentOrbs />
      <PostFX />
    </>
  )
}

export function KiroBiosCanvas() {
  const dpr = useMemo<[number, number]>(() => [1, 1.5], [])

  return (
    <Canvas
      style={{ position: 'fixed', inset: 0, width: '100%', height: '100%', zIndex: 0 }}
      camera={{ position: [0, CAMERA_BASE_Y, CAMERA_Z.IDLE], fov: 50, near: 0.1, far: 220 }}
      dpr={dpr}
      shadows={false}
      gl={{
        antialias: false, // MSAA off; keeps integrated GPUs at 60fps
        powerPreference: 'high-performance',
        alpha: false,
      }}
      onCreated={({ gl }) => {
        gl.setClearColor(new THREE.Color('#03091A'), 1)
      }}
    >
      <Scene />
    </Canvas>
  )
}
