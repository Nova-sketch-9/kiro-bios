# Product Requirements Document: KIRO-BIOS

## 1. Executive Summary
- **Product Name:** KIRO-BIOS
- **Hackathon Category:** Resurrection (Kiroween 2026)
- **Target Platform:** Dual-Target PC Application (Native Desktop Executable via Tauri v2 + Hosted Web Demo URL via React/Vite)
- **One-Line Pitch:** KIRO-BIOS resurrects the dead 2000s spatial console BIOS and physical Memory Card paradigm—single-mode cartridges, explicit cognitive save-states, and a calm 3D momentum skyline—powered by modern AI agents to cure PC multitasking burnout.

## 2. Problem Statement
Modern desktop operating systems force every part of life—coding, studying, watching YouTube, gaming, and work—onto one noisy, infinite-tab screen. Users constantly lose focus, forget where they left off across 40 open tabs, and drown in sterile SaaS dashboards.

## 3. The Resurrection Thesis
Instead of merely applying a retro skin, KIRO-BIOS resurrects three obsolete console hardware paradigms to solve modern desktop overload:
1. **Single-Cartridge Booting:** Selecting one of 5 PC Modes intentionally isolates your workspace, locking out the other 4 until you cleanly suspend.
2. **Physical Memory Cards (`.kiromc`):** Replaces messy browser tabs with explicit, portable, versioned Save-State files you can suspend, resume, roll back, or drag-and-drop between slots.
3. **The Living 3D Startup Skyline:** Replaces stressful productivity charts with translucent 3D monoliths whose height and glow organically reflect your real hours logged in each mode.

## 4. The 5 Daily PC Cartridges (Core Modes)

| Cartridge | Boot Action (Desktop / Web) | Active Workspace Features | Suspend Action (Save-State) |
| :--- | :--- | :--- | :--- |
| **1. Coding** | Launches local IDE/terminal (Tauri) or repo/localhost tabs (Web) + focus synth | Active bug/task scratchpad, focus timer, saved dev URLs | AI compresses scratchpad into a 3-bullet *"Previously On..."* resume brief + snapshots links |
| **2. Studying** | Opens study docs/notes, mutes distractions | Focus timer, chapter/topic tracker, AI Quiz & Summary agent | Logs study minutes to 3D skyline + saves exact stopping point |
| **3. YouTube** | Opens distraction-free Watch Queue (no home feed or algorithmic sidebar) | Embedded player, timestamp note-taker, **Cross-Cartridge Extract** | Saves exact video timestamp + exports AI-extracted notes/TODOs into *Coding* or *Studying* |
| **4. Gaming** | Suspends work/study alerts; launches game/launcher (Tauri) or backlog tracker (Web) | Active game session timer, backlog queue, clean mental switch | Logs session duration + 1-click clean return to Work/Coding |
| **5. Work** | Opens daily work URLs/docs + runs AI Morning Briefing | Daily top-3 priorities, quick capture inbox, unfinished task rollover | Packs unfinished items into tomorrow's slot so user can cleanly clock out |

## 5. Core Functional Requirements

### FR-1: Dual-Target PC + Web Runtime Adapter
- **Runtime Abstraction (`src/lib/runtime.ts`):** Detects whether the app is running inside the **Tauri v2 Rust shell** or a **standard web browser**.
- **Native Mode (Tauri v2 / Rust):**
  - `launch_app(command)`: Spawns configured local apps (e.g., VS Code, Steam, terminal) using Tauri v2 capability-scoped shell commands.
  - `read_memory_card(path)` / `write_memory_card(path, payload)`: Persists `.kiromc` JSON/binary snapshots directly to disk.
  - `get_system_telemetry()`: Reads lightweight local CPU/RAM/battery status for the top BIOS bar.
- **Web Mode (Judge Sandbox):**
  - Pre-seeded with realistic demo data across all 5 cartridges so judges can test immediately with zero setup.
  - Uses IndexedDB/localStorage + browser file download/drag-and-drop for `.kiromc` Memory Card import/export, and opens configured web URLs in new tabs.

### FR-2: Spatial Console UI & Dual-Input Navigation (PC-Native)
- **State A — Home / Cartridge Ribbon:** Fullscreen Three.js 3D abyss (obsidian + cobalt glass towers rising from volumetric mist, flowing light waves, streaking agent orbs) with 60%+ open negative space. Sharp-cornered (`0px` radius) glossy cobalt tiles across the upper-middle.
- **State B — Booting Cartridge:** Background dims; cyan light ribbons surge; centered glass `BOOTING CARTRIDGE...` modal transitions into the active mode.
- **State C — Active Mode & Live Agent Terminal:** Clean translucent cobalt overlay showing the mode's tools (timer, scratchpad, YouTube queue, AI streaming terminal) without obscuring the ambient 3D space.
- **State D — Corrupted Data (Conflict & Safety Guard):** Entire 3D lighting shifts smoothly from cobalt blue to warning amber-red when a conflict or unsafe switch occurs.
- **Input:** Full mouse (hover, click, scroll) + keyboard (`←/→` browse, `Enter` boot, `Tab` Quick Menu, `Esc` suspend/back).

### FR-3: Memory Card Engine (`.kiromc`) & Deterministic Conflict Resolver
- Every cartridge state is serialized with a deterministic SHA-256 content hash, schema version, timestamp, and parent hash (supporting **1-Click Rollback** to prior snapshots).
- **Corrupted Data Trigger 1 (Import Conflict):** Dragging/importing a `.kiromc` file into a slot whose local state has diverged triggers a deterministic diff check (`[Y] Overwrite`, `[N] Smart Merge`, `[Esc] Cancel`).
- **Corrupted Data Trigger 2 (Active Session Guard):** Attempting to switch into *Gaming* while a *Coding* or *Studying* focus timer is actively running pauses the boot and prompts the user to cleanly save-state first.

### FR-4: Cross-Cartridge AI Agent Workflows
- **Workflow 1 — YouTube → Studying/Coding Extractor:** Takes a YouTube URL/transcript or user notes and generates structured flashcards (for *Studying*) or technical action items (for *Coding*) in strict Zod-validated JSON, writing them directly into the target cartridge's Memory Card.
- **Workflow 2 — Smart Suspend Briefing:** On cartridge suspend, compresses raw scratchpad notes and active links into a concise 3-bullet *"Previously On..."* summary displayed immediately upon next boot.

### FR-5: Procedural Web Audio Synthesizer
- Built 100% with the browser **Web Audio API** (zero copyrighted audio assets).
- Generates an airy, toggleable ambient pad, crisp glassy hover/navigation blips, crystalline boot chords, and a low muted pulse for Corrupted Data alerts.

## 6. Technical Quality & Kiro Integration Requirements
- **`.kiro/specs/`:** Contains `prd.md`, `architecture.md`, and `design.md` driving implementation.
- **`.kiro/steering/`:** Enforces strict TypeScript + Rust Tauri command safety, 60fps Three.js `InstancedMesh` rendering, zero third-party trademarks, and Sony-inspired minimal spatial UX (no SaaS bloat).
- **`.kiro/hooks/`:** Automated Kiro hook runs Vitest + `fast-check` property-based tests whenever the Memory Card serializer or conflict resolver is modified.
- **Property-Based Testing (`fast-check`):** Verifies core invariants:
  1. *Round-Trip Integrity:* `deserialize(serialize(state)) === state` for any arbitrary cartridge payload.
  2. *Deterministic Merge:* Merging two divergent `.kiromc` files never drops tasks, never produces duplicate IDs, and always preserves rollback history.
  3. *Skyline Bounds:* Tower height calculations remain finite and within viewport camera bounds regardless of extreme logged hours.

## 7. Compliance & Non-Functional Requirements
- **Zero Trademarks:** 100% original `KIRO-BIOS` wordmark, custom geometric icons, and procedural audio—strictly no Sony/PlayStation logos, shapes (△ ○ × □), or copyrighted audio.
- **Performance:** 60fps WebGL rendering on standard integrated laptop GPUs.
- **Open Source:** Public GitHub repository with visible **MIT License** and committed `/.kiro` directory at root.

## 8. Out of Scope (Cut for 6-Day Deadline)
- Cloud user accounts, OAuth logins, or multi-device cloud sync (replaced by portable `.kiromc` files).
- Mobile/tablet layouts (PC-first desktop & browser experience).
- Third-party SaaS integrations (Slack, Jira, Linear, Notion OAuth) to keep the demo 100% self-contained and reliable.