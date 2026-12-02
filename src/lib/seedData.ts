/**
 * seedData.ts
 * Pre-seeded Judge Sandbox data for all 5 KIRO-BIOS cartridges.
 *
 * Also exports `generateConflictingMemoryCard()` — used by the Quick Menu's
 * 1-click "Simulate Corrupted Import" button to demonstrate State D.
 */

import type { CartridgeId, CartridgeState, MemoryCardFile } from '../types/bios'

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function isoNow(offsetMinutes = 0): string {
  return new Date(Date.now() - offsetMinutes * 60_000).toISOString()
}

function task(
  id: string,
  text: string,
  done: boolean,
  source?: CartridgeId,
): import('../types/bios').TaskItem {
  return {
    id,
    text,
    done,
    ...(source ? { source } : {}),
    createdAt: isoNow(Math.floor(Math.random() * 2880)), // within last 2 days
  }
}

// ---------------------------------------------------------------------------
// Seed cartridges
// ---------------------------------------------------------------------------

export const seedCartridges: Record<CartridgeId, CartridgeState> = {
  coding: {
    id: 'coding',
    title: 'Coding',
    loggedMinutes: 347,
    scratchpad:
      'Working on KIRO-BIOS Phase 1 — engine + state machine.\n' +
      'Next: hook up conflictResolver to Zustand store.\n' +
      'BUG: tower height flickers on first render — check InstancedMesh matrix update.',
    resumeBrief: [
      'Completed Zod schema for MemoryCardFile and all 5 CartridgeState variants.',
      'SHA-256 hashing via crypto.subtle now works in both browser and Vitest Node.',
      'Smart Merge passes PBT round-trip + duplicate-free invariants.',
    ],
    savedLinks: [
      { label: 'R3F InstancedMesh docs', url: 'https://docs.pmnd.rs/react-three-fiber/getting-started/introduction' },
      { label: 'Zustand finite state machines', url: 'https://docs.pmnd.rs/zustand/guides/typescript' },
      { label: 'fast-check docs', url: 'https://fast-check.dev/' },
    ],
    localLaunchCmd: 'vscode',
    tasks: [
      task('c-1', 'Implement memoryCard.ts serialize + hash', true),
      task('c-2', 'Implement conflictResolver.ts smart merge', true),
      task('c-3', 'Write PBT suite with fast-check', true),
      task('c-4', 'Build Zustand state machine (IDLE → BOOTING → ACTIVE)', false),
      task('c-5', 'Wire up KiroBiosCanvas InstancedMesh skyline', false),
      task('c-6', 'Fix tower height flicker on first render', false),
      task('c-7', 'Add Bloom + Vignette postprocessing', false),
    ],
    lastUpdated: isoNow(45),
  },

  studying: {
    id: 'studying',
    title: 'Studying',
    loggedMinutes: 192,
    scratchpad:
      'Chapter 7: Three.js Rendering Pipeline\n' +
      '- Geometry Buffer → Vertex Shader → Fragment Shader → Post-processing\n' +
      '- Key insight: InstancedMesh saves 1 draw call for N objects of same geometry\n\n' +
      'Review: Web Crypto API\n' +
      '- crypto.subtle.digest("SHA-256", data) returns ArrayBuffer\n' +
      '- Need TextEncoder to go string → Uint8Array',
    resumeBrief: [
      'Covered Three.js rendering pipeline through instanced geometry.',
      'Practiced Web Crypto SHA-256 hashing in both browser and Node contexts.',
      'Next session: postprocessing passes (Bloom, Vignette, UnrealBloom).',
    ],
    savedLinks: [
      { label: 'Three.js InstancedMesh example', url: 'https://threejs.org/examples/#webgl_instancing_dynamic' },
      { label: 'MDN Web Crypto API', url: 'https://developer.mozilla.org/en-US/docs/Web/API/SubtleCrypto' },
    ],
    tasks: [
      task('s-1', 'Read Three.js docs: InstancedMesh + setMatrixAt', true),
      task('s-2', 'Practice Web Crypto SHA-256 in browser console', true),
      task('s-3', 'Review React Three Fiber postprocessing docs', false),
      task('s-4', 'Take notes on Zod discriminated unions', false),
      task('s-5', 'Flash-cards: Zustand slice patterns', false, 'youtube'),
    ],
    lastUpdated: isoNow(120),
  },

  youtube: {
    id: 'youtube',
    title: 'YouTube',
    loggedMinutes: 78,
    scratchpad:
      'Video: "Building a Procedural Synthesizer with the Web Audio API"\n' +
      'Timestamp paused: 24:17\n\n' +
      'Key notes:\n' +
      '- OscillatorNode → GainNode → DestinationNode for basic synth\n' +
      '- Use AudioContext.createBuffer() for one-shot percussive sounds\n' +
      '- Frequency ramp: linearRampToValueAtTime for smooth sweeps',
    resumeBrief: [
      'Watching Web Audio API procedural synth tutorial — paused at 24:17.',
      'Extracted: OscillatorNode → GainNode pattern for boot chord.',
      'TODO: implement boot chord + mute toggle in audioSynth.ts.',
    ],
    savedLinks: [
      { label: 'Web Audio API procedural synth (paused 24:17)', url: 'https://www.youtube.com/watch?v=dMuGrgbxlPM' },
      { label: 'MDN AudioContext reference', url: 'https://developer.mozilla.org/en-US/docs/Web/API/AudioContext' },
    ],
    tasks: [
      task('y-1', 'Finish Web Audio API synth tutorial (resume at 24:17)', false),
      task('y-2', 'Extract OscillatorNode pattern → audioSynth.ts', false, 'coding'),
      task('y-3', 'Save AudioContext mute pattern to Coding tasks', false, 'coding'),
    ],
    lastUpdated: isoNow(200),
  },

  gaming: {
    id: 'gaming',
    title: 'Gaming',
    loggedMinutes: 540,
    scratchpad:
      'Currently playing: Hades II — Early Access\n' +
      'Run #47 — reached final boss 2nd phase for the first time.\n\n' +
      'Backlog:\n' +
      '1. Hollow Knight: Silksong (day 1)\n' +
      '2. Disco Elysium director\'s cut (carry-over)\n' +
      '3. Baldur\'s Gate 3 — Act 3 unfinished',
    resumeBrief: [
      'Hades II run #47 — reached final boss 2nd phase.',
      'Session timer: 1h 22min.',
      'Backlog priority: Silksong → Disco Elysium → BG3 Act 3.',
    ],
    savedLinks: [
      { label: 'Hades II patchnotes', url: 'https://store.steampowered.com/news/app/1145350' },
    ],
    localLaunchCmd: 'steam',
    tasks: [
      task('g-1', 'Complete Hades II final boss', false),
      task('g-2', 'Resume Disco Elysium — Day 2 precinct', false),
      task('g-3', 'Finish BG3 Act 3 (Rivington)', false),
    ],
    lastUpdated: isoNow(300),
  },

  work: {
    id: 'work',
    title: 'Work',
    loggedMinutes: 423,
    scratchpad:
      'Week of Nov 25:\n' +
      'TOP 3 PRIORITIES:\n' +
      '1. Ship KIRO-BIOS Phase 1 (engine + state machine) ✓\n' +
      '2. Write Devpost submission draft\n' +
      '3. Record 3-min demo video\n\n' +
      'Quick capture:\n' +
      '- Ask team about demo judging criteria\n' +
      '- Check Vercel deployment environment variables',
    resumeBrief: [
      'Phase 1 engine complete — PBT suite passing.',
      'Devpost draft 40% written.',
      'Next: record demo video after Phase 2 UI complete.',
    ],
    savedLinks: [
      { label: 'Devpost submission', url: 'https://devpost.com/submit' },
      { label: 'Vercel dashboard', url: 'https://vercel.com/dashboard' },
      { label: 'Kiroween 2026 judging criteria', url: 'https://kiro.dev' },
    ],
    localLaunchCmd: 'browser',
    tasks: [
      task('w-1', 'Complete Phase 1: engine + state machine', true),
      task('w-2', 'Write Devpost submission', false),
      task('w-3', 'Record 3-min demo video', false),
      task('w-4', 'Deploy to Vercel for judge sandbox', false),
      task('w-5', 'Push public GitHub repo with MIT License', false),
    ],
    lastUpdated: isoNow(60),
  },
}

// ---------------------------------------------------------------------------
// Conflicting .kiromc fixture for 1-click "Simulate Corrupted Import"
// ---------------------------------------------------------------------------

/**
 * Returns a MemoryCardFile that will deterministically fail the hash check
 * when imported into the live session, triggering State D (CORRUPTED).
 *
 * The file is structurally valid Zod-wise but its contentHash has been
 * deliberately tampered with, simulating a corrupted or diverged save.
 */
export function generateConflictingMemoryCard(): MemoryCardFile {
  // Start from the seed data but modify the coding cartridge
  const diverged = {
    ...seedCartridges,
    coding: {
      ...seedCartridges.coding,
      loggedMinutes: seedCartridges.coding.loggedMinutes + 90,
      scratchpad:
        '*** DIVERGED SAVE-STATE ***\n' +
        seedCartridges.coding.scratchpad +
        '\n\nADDED on another machine: Rewrote skylineMath to use cubic bezier.',
      tasks: [
        ...seedCartridges.coding.tasks,
        task('c-diverge-1', 'Rewrite skylineMath with cubic bezier', true),
        task('c-diverge-2', 'Add debug overlay for tower heights', false),
      ],
      lastUpdated: new Date().toISOString(),
    },
  }

  // Intentionally stale/wrong hash to trigger the conflict detector
  const fakeStaleHash = 'a'.repeat(64)

  return {
    schemaVersion: 1,
    slotName: 'SLOT_B_DIVERGED',
    exportedAt: new Date().toISOString(),
    contentHash: fakeStaleHash, // triggers CORRUPTED state on import
    parentHash: null,
    cartridges: diverged,
  }
}
