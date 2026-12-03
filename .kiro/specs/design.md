# Design Spec: KIRO-BIOS Spatial Console

Source of truth for visual and interaction design. Companion to `prd.md`, `architecture.md`, and `.kiro/steering/design-system.md`.

## 1. Concept

A PC-native spatial console: early-2000s 3D BIOS depth combined with 2010s horizontal tile ergonomics. A fullscreen 3D skyline sits behind a minimal HUD. The user picks one of five cartridges (Coding, Studying, YouTube, Gaming, Work), boots it, works, and suspends to a `.kiromc` memory card.

## 2. Visual States

| State | Trigger | Lighting and mist | HUD |
| :--- | :--- | :--- | :--- |
| **A. IDLE** | App start, after suspend, after conflict resolution | Void `#02040A`, cobalt mist `#1545B8` / `#1D5CFF` | Top status bar, 5-tile cartridge ribbon, detail strip under the selected tile |
| **B. BOOTING** | Boot selected cartridge (900 ms) | Cyan/teal surge `#4DEEEA`, camera zooms forward, orbs speed up | Centered translucent cobalt glass modal: KIRO mark, `BOOTING CARTRIDGE...`, circular spinner |
| **C. ACTIVE** | Boot completes | Teal/emerald `#34D399` with cyan accents, towers stay visible | Translucent cobalt-glass workspace: focus timer, scratchpad, tasks, saved links, agent terminal, `Suspend & Export Standard .kiromc` |
| **D. CORRUPTED** | Import rejected (size, schema, integrity, decryption), or a diverged card needs Overwrite / Smart Merge | Lighting and mist lerp to amber-red `#FF3B30` / `#D9480F`, orbs slow down | Centered crimson-tinted glass alert with `[Y] Overwrite`, `[N] Smart Merge`, `[Esc] Cancel` |

Color transitions between states are smooth lerps, never hard cuts.

## 3. Layout Rules

- **60%+ negative space on Home.** The lower half of the IDLE screen stays empty so the skyline, mist, and light waves are visible.
- **One horizontal row of five tiles** in the upper-middle of the screen. Only the selected tile has a detail strip below it.
- **No SaaS patterns:** no rounded dashboard cards, bento grids, tables, sidebar navigation, analytics charts, or dense monospace jargon.

## 4. Component Tokens

- **Cartridge tiles:** `0px` corners (`rounded-none`), glossy translucent cobalt fill (`#0d2d73` at about 75% opacity). The selected tile is larger, has a 2px bright glow border, and a downward arrow tab.
- **Selected tile detail:** airy title, `Start • XX KB • Ready to Boot`, and up to three `Previously On...` bullets.
- **Typography:** Plus Jakarta Sans (300, 400, 500, 600) for UI labels. JetBrains Mono (400, 500) only for KB sizes, timestamps, key hints, and agent terminal logs.
- **Icons:** Lucide only, plus the original geometric KIRO mark.

## 5. 3D Scene

- Five primary glass towers whose heights come from `loggedMinutes` through `skylineMath.ts` (bounded and finite for any input). Background obsidian monoliths add depth.
- Towers render with `THREE.InstancedMesh`, never one `<mesh>` per tower.
- Mist plane and flowing translucent light ribbons across the lower half.
- Agent orbs (cyan, emerald, amber) drift between towers and speed up during BOOTING and ACTIVE.
- Subtle mouse-parallax camera, forward zoom while booting.
- Post-processing is limited to `Bloom` and `Vignette` to hold 60 fps on integrated GPUs.

## 6. Input

Every interactive element works with both mouse and keyboard.

| Key | Action |
| :--- | :--- |
| `←` / `→` | Move selection across tiles |
| `Enter` | Boot the selected cartridge |
| `Tab` | Open or close the Quick Menu |
| `Esc` | Suspend the active cartridge, close the menu, or cancel a conflict |
| `Y` / `N` | Overwrite or Smart Merge in State D |

On-screen hints use PC-native labels only, for example `[Enter] Start`, `[Tab] Quick Menu`, `[Y] Overwrite`, `[N] Merge`.

## 7. Audio

All audio is procedural Web Audio API in `src/lib/audioSynth.ts`. No audio files.

- Low-pass ambient drone pad, started after the first user interaction.
- Hover blip (880 Hz to 1100 Hz, about 45 ms), boot chord swell, and a muted 140 Hz pulse for State D.
- Persistent mute toggle in the top status bar.

## 8. Trademark Compliance

No third-party trademarks or copyrighted assets. No third-party console brand names, logos or model names, and no triangle, circle, cross, or square button glyphs in code, SVGs, or UI copy. The brand mark is the original KIRO geometric mark.

## 9. Judge Sandbox

The web build opens with realistic seed data in all five cartridges. The Quick Menu's Judge Sandbox has three one-click demos: **Operation: Resurrection Demo** (dirty card cleaned by the Clean Boot Protocol, then State D conflict), **Simulate Tampered Card** (State D rejection, `INTEGRITY_FAILED`), and **Test Locked Card (AES-256-GCM)** (passphrase step with demo passphrase `kiro-demo-2026`).
