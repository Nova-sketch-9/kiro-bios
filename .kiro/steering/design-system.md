---
inclusion: always
---

# KIRO-BIOS Spatial Console Design System

## Core Visual Philosophy
- Build a **PC-native spatial console OS** blending early-2000s 3D BIOS depth with 2010s horizontal tile ergonomics.
- **60%+ Negative Space Rule:** Never crowd the lower half of the Home screen. Let the luminous 3D monolith skyline, cobalt mist, and flowing light waves breathe.
- **Anti-SaaS Guardrail:** NEVER add rounded SaaS dashboard cards, bento grids, tables, sidebar navs, analytics charts, or dense monospace hacker jargon.

## Exact Styling Tokens
- **Corners:** Main cartridge tiles MUST use sharp `0px` corners (`rounded-none`), glossy translucent cobalt fills (`bg-[#0d2d73]/75`), and a crisp `2px` pure-white glow border (`border-2 border-white shadow-[0_0_24px_rgba(77,238,234,0.45)]`) on the active tile.
- **Typography:** Airy, light-weight geometric sans-serif (`Inter` / `Plus Jakarta Sans`) with soft drop shadows for UI labels; reserve `JetBrains Mono` strictly for KB sizes, timestamps, and live agent terminal logs.
- **State Colors:**
  - `IDLE`: Deep void `#02040A` + luminous cobalt mist `#1545B8`
  - `BOOTING` / `ACTIVE`: Cyan/teal ribbon surge `#4DEEEA` + emerald orbs `#34D399`
  - `CORRUPTED`: Entire 3D lighting and mist smoothly lerp to warning amber-red `#FF3B30` / `#D9480F`

## PC-Native Controls & Audio
- Every interactive element must work seamlessly with **both Mouse (hover/click) and Keyboard (`←/→`, `Enter`, `Tab`, `Esc`, `Y/N`)**.
- Show PC-native hints only: `[Enter] Start`, `[↓ / Click] Details`, `[Tab] Quick Menu`, `[Y] Overwrite`, `[N] Merge`.
- All sound effects MUST be synthesized procedurally via `src/lib/audioSynth.ts` (Web Audio API) with a persistent mute toggle in the top bar.

## Strict Trademark Compliance (Hackathon Rule)
- **ZERO third-party trademarks or copyrighted assets.**
- Never render third-party console brand names, logos, model names, or the classic console face-button shape glyphs anywhere in code, SVGs, or UI copy. Use the original `KIRO` geometric mark and clean Lucide icons.
