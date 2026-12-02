/**
 * audioSynth.ts
 * 100% procedural Web Audio API synthesizer — zero audio files.
 *
 * Rules:
 * - AudioContext is created lazily on first user interaction (browser policy).
 * - All sound is gated through a master GainNode that the mute toggle controls.
 * - Works identically in browsers and in Vitest (which won't call these; they're
 *   pure side-effect code, not imported by the test suite).
 */

// ---------------------------------------------------------------------------
// Internal state
// ---------------------------------------------------------------------------

let ctx: AudioContext | null = null
let masterGain: GainNode | null = null
let ambientOsc: OscillatorNode | null = null
let ambientGain: GainNode | null = null
let ambientFilter: BiquadFilterNode | null = null
let _muted = false

/** Lazy-create (or reuse) the AudioContext after a user gesture. */
function getCtx(): AudioContext {
  if (!ctx) {
    ctx = new AudioContext()
    masterGain = ctx.createGain()
    masterGain.gain.value = _muted ? 0 : 0.6
    masterGain.connect(ctx.destination)
  }
  if (ctx.state === 'suspended') {
    void ctx.resume()
  }
  return ctx
}

function getMaster(): GainNode {
  getCtx() // ensures masterGain is created
  return masterGain!
}

// ---------------------------------------------------------------------------
// Mute toggle
// ---------------------------------------------------------------------------

export function setMuted(muted: boolean): void {
  _muted = muted
  if (masterGain) {
    masterGain.gain.setTargetAtTime(muted ? 0 : 0.6, masterGain.context.currentTime, 0.05)
  }
  if (muted) {
    stopAmbientDrone()
  }
}

export function isMuted(): boolean {
  return _muted
}

// ---------------------------------------------------------------------------
// Ambient cobalt drone pad
// ---------------------------------------------------------------------------

/** Start the low-pass-filtered ambient drone. Call after first user interaction. */
export function startAmbientDrone(): void {
  if (_muted || ambientOsc) return
  const c = getCtx()

  ambientFilter = c.createBiquadFilter()
  ambientFilter.type = 'lowpass'
  ambientFilter.frequency.value = 320
  ambientFilter.Q.value = 1.4

  ambientGain = c.createGain()
  ambientGain.gain.value = 0

  // Two oscillators detuned slightly for a lush pad
  const osc1 = c.createOscillator()
  osc1.type = 'sawtooth'
  osc1.frequency.value = 55 // A1 — deep cobalt bass root
  osc1.detune.value = -4

  const osc2 = c.createOscillator()
  osc2.type = 'sawtooth'
  osc2.frequency.value = 110 // A2
  osc2.detune.value = 6

  osc1.connect(ambientFilter)
  osc2.connect(ambientFilter)
  ambientFilter.connect(ambientGain)
  ambientGain.connect(getMaster())

  osc1.start()
  osc2.start()
  ambientOsc = osc1 // keep ref for stop

  // Fade in gently
  ambientGain.gain.setTargetAtTime(0.18, c.currentTime, 1.5)
}

export function stopAmbientDrone(): void {
  if (!ambientGain || !ctx) return
  ambientGain.gain.setTargetAtTime(0, ctx.currentTime, 0.3)
  setTimeout(() => {
    try { ambientOsc?.stop() } catch { /* already stopped */ }
    ambientOsc = null
    ambientGain = null
    ambientFilter = null
  }, 1200)
}

/** Modulate drone character based on visual state. */
export function setDroneState(state: 'IDLE' | 'BOOTING' | 'ACTIVE' | 'CORRUPTED'): void {
  if (!ambientFilter || !ctx) return
  const now = ctx.currentTime
  switch (state) {
    case 'IDLE':
      ambientFilter.frequency.setTargetAtTime(320, now, 0.8)
      ambientFilter.Q.setTargetAtTime(1.4, now, 0.8)
      break
    case 'BOOTING':
    case 'ACTIVE':
      ambientFilter.frequency.setTargetAtTime(900, now, 0.6)
      ambientFilter.Q.setTargetAtTime(3, now, 0.6)
      break
    case 'CORRUPTED':
      ambientFilter.frequency.setTargetAtTime(180, now, 0.4)
      ambientFilter.Q.setTargetAtTime(8, now, 0.4)
      break
  }
}

// ---------------------------------------------------------------------------
// UI sound effects
// ---------------------------------------------------------------------------

/** Crisp glassy console navigation blip — 880 Hz → 1100 Hz over 45 ms. */
export function playHoverBlip(): void {
  if (_muted) return
  const c = getCtx()
  const now = c.currentTime

  const osc = c.createOscillator()
  osc.type = 'sine'
  osc.frequency.setValueAtTime(880, now)
  osc.frequency.linearRampToValueAtTime(1100, now + 0.045)

  const env = c.createGain()
  env.gain.setValueAtTime(0, now)
  env.gain.linearRampToValueAtTime(0.12, now + 0.005)
  env.gain.exponentialRampToValueAtTime(0.0001, now + 0.055)

  osc.connect(env)
  env.connect(getMaster())
  osc.start(now)
  osc.stop(now + 0.06)
}

/** Resonant synth swell when booting a cartridge. */
export function playBootChord(): void {
  if (_muted) return
  const c = getCtx()
  const now = c.currentTime

  // Chord: A2 + E3 + A3 + C#4 — a minor-major texture
  const freqs = [110, 165, 220, 277.18]
  const duration = 1.6

  freqs.forEach((freq, i) => {
    const osc = c.createOscillator()
    osc.type = i === 0 ? 'sawtooth' : 'triangle'
    osc.frequency.value = freq
    osc.detune.value = i * 3  // slight spread

    const filt = c.createBiquadFilter()
    filt.type = 'lowpass'
    filt.frequency.setValueAtTime(300, now)
    filt.frequency.linearRampToValueAtTime(3200, now + 0.4)
    filt.Q.value = 2

    const env = c.createGain()
    env.gain.setValueAtTime(0, now)
    env.gain.linearRampToValueAtTime(0.08, now + 0.06 + i * 0.03)
    env.gain.setTargetAtTime(0.0001, now + 0.8, 0.3)

    osc.connect(filt)
    filt.connect(env)
    env.connect(getMaster())
    osc.start(now)
    osc.stop(now + duration)
  })

  // High crystalline shimmer
  const shimmer = c.createOscillator()
  shimmer.type = 'sine'
  shimmer.frequency.setValueAtTime(2200, now)
  shimmer.frequency.exponentialRampToValueAtTime(880, now + 0.5)
  const shimEnv = c.createGain()
  shimEnv.gain.setValueAtTime(0, now)
  shimEnv.gain.linearRampToValueAtTime(0.06, now + 0.08)
  shimEnv.gain.exponentialRampToValueAtTime(0.0001, now + 0.6)
  shimmer.connect(shimEnv)
  shimEnv.connect(getMaster())
  shimmer.start(now)
  shimmer.stop(now + 0.7)
}

/** Muted low-frequency warning pulse for State D (CORRUPTED). */
export function playCorruptAlert(): void {
  if (_muted) return
  const c = getCtx()
  const now = c.currentTime

  // Three short 140 Hz pulses with a rough, square-ish character
  for (let i = 0; i < 3; i++) {
    const t = now + i * 0.22

    const osc = c.createOscillator()
    osc.type = 'square'
    osc.frequency.value = 140

    const dist = c.createWaveShaper()
    dist.curve = makeDistortionCurve(60)
    dist.oversample = '2x'

    const filt = c.createBiquadFilter()
    filt.type = 'lowpass'
    filt.frequency.value = 400
    filt.Q.value = 5

    const env = c.createGain()
    env.gain.setValueAtTime(0, t)
    env.gain.linearRampToValueAtTime(0.14, t + 0.015)
    env.gain.exponentialRampToValueAtTime(0.0001, t + 0.18)

    osc.connect(dist)
    dist.connect(filt)
    filt.connect(env)
    env.connect(getMaster())
    osc.start(t)
    osc.stop(t + 0.2)
  }
}

/** Soft click — used for menu selections and confirmation. */
export function playSelectClick(): void {
  if (_muted) return
  const c = getCtx()
  const now = c.currentTime

  const osc = c.createOscillator()
  osc.type = 'sine'
  osc.frequency.setValueAtTime(660, now)
  osc.frequency.linearRampToValueAtTime(440, now + 0.08)

  const env = c.createGain()
  env.gain.setValueAtTime(0, now)
  env.gain.linearRampToValueAtTime(0.1, now + 0.01)
  env.gain.exponentialRampToValueAtTime(0.0001, now + 0.1)

  osc.connect(env)
  env.connect(getMaster())
  osc.start(now)
  osc.stop(now + 0.12)
}

/** Played on clean cartridge suspend. */
export function playSuspendChime(): void {
  if (_muted) return
  const c = getCtx()
  const now = c.currentTime

  const freqs = [880, 1108.73, 1318.51]  // A5, C#6, E6
  freqs.forEach((f, i) => {
    const osc = c.createOscillator()
    osc.type = 'sine'
    osc.frequency.value = f
    const env = c.createGain()
    const t = now + i * 0.07
    env.gain.setValueAtTime(0, t)
    env.gain.linearRampToValueAtTime(0.07, t + 0.02)
    env.gain.exponentialRampToValueAtTime(0.0001, t + 0.5)
    osc.connect(env)
    env.connect(getMaster())
    osc.start(t)
    osc.stop(t + 0.55)
  })
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function makeDistortionCurve(amount: number): Float32Array<ArrayBuffer> {
  const n = 256
  const curve = new Float32Array(n) as Float32Array<ArrayBuffer>
  const k = amount
  for (let i = 0; i < n; i++) {
    const x = (i * 2) / n - 1
    curve[i] = ((Math.PI + k) * x) / (Math.PI + k * Math.abs(x))
  }
  return curve
}
