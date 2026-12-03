# Product Requirements Document: KIRO-BIOS

## 1. Executive Summary
- **Product Name:** KIRO-BIOS
- **Hackathon Category:** Resurrection (Kiroween 2026)
- **Positioning:** *KIRO-BIOS — Save your progress. Leave your credentials behind.*
- **Target Platform:** Hosted Web Demo via React/Vite on Vercel (shipping). Dual-target design with a Tauri v2 desktop shell in `src-tauri/` that is scaffolded with allowlisted commands but has not been compiled into a release binary.
- **One-Line Pitch:** KIRO-BIOS resurrects the dead 2000s spatial console BIOS and physical Memory Card paradigm—single-mode cartridges, explicit save-states that carry working context but never credentials, and a calm 3D momentum skyline—to cut PC multitasking overload.
- **Signature Workflow — Operation: Resurrection:** SAVE (suspend to a sanitized `.kiromc`) → DISCONNECT (logins stay in the browser) → RESURRECT (import through the Clean Boot Protocol) → RECOVER (Overwrite / Smart Merge / rollback) → RESUME ("Previously On..." brief).
- **Security model:** see `security-threat-model.md`.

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

**Implementation status.** The table above is the target design. In the current build, all five cartridges share one workspace: focus timer, scratchpad, tasks, saved links, a quick-launch button (on the web it opens a mapped web page or the first saved link in a new tab), and a Smart Suspend that writes a three-line "Previously On..." brief. YouTube adds a privacy-enhanced embedded player (no autoplay) and Cross-Cartridge Extract into Coding or Studying with a preview before anything is written. Not yet built: the Studying quiz agent, the Work morning briefing and task rollover, saving video timestamps, distraction muting, and per-cartridge backlog or priority views. Briefs and extraction use Local Smart Extract unless Cloud AI is enabled and opted in.

## 5. Core Functional Requirements

### FR-1: Dual-Target PC + Web Runtime Adapter
- **Runtime Abstraction (`src/lib/runtime.ts`):** Detects whether the app is running inside the **Tauri v2 Rust shell** or a **standard web browser**.
- **Native Mode (Tauri v2 / Rust), scaffolded, never compiled or tested:**
  - `launch_desktop_app(app_id)`: Maps the allowlisted ids `vscode`, `terminal`, `steam`, `browser` to fixed executables. Any other id is an error; raw strings are never executed.
  - `write_memory_card(filename, json_payload)` / `list_memory_cards()`: Writes and lists `.kiromc` JSON files in the app-data `memory_cards/` folder (filename sanitized).
  - `get_system_telemetry()`: Reads CPU %, RAM % and OS name for the top BIOS bar.
- **Web Mode (Judge Sandbox):**
  - Pre-seeded with realistic demo data across all 5 cartridges so judges can test immediately with zero setup.
  - Keeps the workspace in memory only (no localStorage or IndexedDB). Uses browser file download and drag-and-drop for `.kiromc` import/export, and opens web URLs in new tabs only on an explicit click.
  - Quick Menu Judge Sandbox: **Operation: Resurrection Demo** (dirty card cleaned by Clean Boot, then conflict), **Simulate Tampered Card** (`INTEGRITY_FAILED`), and **Test Locked Card (AES-256-GCM)** (demo passphrase `kiro-demo-2026`; wrong passphrase fails inline with `DECRYPTION_FAILED`).

### FR-2: Spatial Console UI & Dual-Input Navigation (PC-Native)
- **State A — Home / Cartridge Ribbon:** Fullscreen Three.js 3D abyss (obsidian + cobalt glass towers rising from volumetric mist, flowing light waves, streaking agent orbs) with 60%+ open negative space. Sharp-cornered (`0px` radius) glossy cobalt tiles across the upper-middle.
- **State B — Booting Cartridge:** Background dims; cyan light ribbons surge; centered glass `BOOTING CARTRIDGE...` modal transitions into the active mode.
- **State C — Active Mode & Live Agent Terminal:** Clean translucent cobalt overlay showing the mode's tools (timer, scratchpad, YouTube queue, AI streaming terminal) without obscuring the ambient 3D space.
- **State D — Corrupted Data (Conflict & Safety Guard):** Entire 3D lighting shifts smoothly from cobalt blue to warning amber-red when an import is rejected or a diverged card needs a decision.
- **Input:** Full mouse (hover, click, scroll) + keyboard (`←/→` browse, `Enter` boot, `Tab` Quick Menu, `Esc` suspend/back).

### FR-3: Memory Card Engine (`.kiromc`) & Deterministic Conflict Resolver
- Every cartridge state is serialized with a deterministic SHA-256 content hash, schema version, timestamp, and parent hash (supporting **1-Click Rollback** to prior snapshots).
- **Corrupted Data Trigger 1 (Import Conflict):** Dragging/importing a `.kiromc` file into a slot whose local state has diverged triggers a deterministic diff check (`[Y] Overwrite`, `[N] Smart Merge`, `[Esc] Cancel`).
- **Corrupted Data Trigger 2 (Rejected Import):** A card that fails the size cap, strict schema, SHA-256 integrity check, or decryption is refused with its exact error code, and the workspace is not touched.
- **Clean Boot Protocol:** Every accepted import is sanitized (secret-like values redacted, link userinfo/query/fragment removed, launch commands stripped) and previewed before it is applied. Exports are sanitized before hashing, and can optionally be locked with AES-256-GCM (PBKDF2-SHA256, 600,000 iterations).
- **Session switching (design note):** The cartridge ribbon is hidden while a cartridge is `ACTIVE`, so the user must suspend before booting another mode. The planned "boot Gaming while a focus timer runs" guard is therefore unreachable in the current UI and is not a shipped feature. Conflict protection centers on `.kiromc` integrity, Clean Boot inspection, and hash divergence.

### FR-4: Cross-Cartridge Agent Workflows (Local Smart Extract by default)
- **Engine:** **Local Smart Extract** (`src/lib/localAgent.ts`) is deterministic, rule-based processing in the browser. It is not a language model and makes no network calls; the product is not an offline LLM or an offline-installable PWA. The optional Cloud AI endpoints (`/api/agent/extract`, `/api/agent/brief`) are off unless the deployment sets `CLOUD_AI_ENABLED=true` and the user opts in.
- **Workflow 1 — YouTube → Studying/Coding Extractor:** Takes the YouTube cartridge's notes and produces review tasks (for *Studying*) or action items (for *Coding*). Proposals are previewed and written to the target cartridge only after the user confirms.
- **Workflow 2 — Smart Suspend Briefing:** On cartridge suspend, compresses the scratchpad and tasks into a 3-bullet *"Previously On..."* summary shown under the selected cartridge tile on Home.

### FR-5: Procedural Web Audio Synthesizer
- Built 100% with the browser **Web Audio API** (zero copyrighted audio assets).
- Generates an airy, toggleable ambient pad, crisp glassy hover/navigation blips, crystalline boot chords, and a low muted pulse for Corrupted Data alerts.

## 6. Technical Quality & Kiro Integration Requirements
- **`.kiro/specs/`:** Contains `prd.md`, `architecture.md`, `design.md`, and `security-threat-model.md` driving implementation.
- **`.kiro/steering/`:** Enforces strict TypeScript + Rust Tauri command safety, 60fps Three.js `InstancedMesh` rendering, zero third-party trademarks, and a minimal console-inspired spatial UX (no SaaS bloat).
- **`.kiro/hooks/`:** Automated Kiro hook runs the Vitest + `fast-check` suites in `src/engine/__tests__/` whenever a file in `src/engine/` or `src/types/bios.ts` is edited.
- **Property-Based Testing (`fast-check`):** 119 Vitest tests across `memoryCard.pbt.test.ts`, `security.pbt.test.ts`, and `cryptoCard.pbt.test.ts`. Core invariants:
  1. *Round-Trip Integrity:* `deserialize(serialize(state)) === state` for any arbitrary cartridge payload.
  2. *Deterministic Merge:* Merging two divergent `.kiromc` files never drops tasks, never produces duplicate IDs, and always preserves rollback history.
  3. *Skyline Bounds:* Tower height calculations remain finite and within viewport camera bounds regardless of extreme logged hours.
  4. *Trust Boundary:* Strict schemas reject unknown fields, exports are sanitized before hashing, imports are integrity-checked before sanitizing, and encrypted cards fail closed with `DECRYPTION_FAILED` on a wrong passphrase or any modification.

## 7. Compliance & Non-Functional Requirements
- **Zero Trademarks:** 100% original `KIRO-BIOS` wordmark, custom geometric icons, and procedural audio—strictly no third-party console brand names or logos, no classic console face-button shape glyphs, and no copyrighted audio.
- **Performance:** 60fps WebGL rendering on standard integrated laptop GPUs.
- **Open Source:** Public GitHub repository with visible **MIT License** and committed `/.kiro` directory at root.

## 8. Out of Scope (Cut for 6-Day Deadline)
- Cloud user accounts, OAuth logins, or multi-device cloud sync (replaced by portable `.kiromc` files).
- Mobile/tablet layouts (PC-first desktop & browser experience).
- Third-party SaaS integrations (Slack, Jira, Linear, Notion OAuth) to keep the demo 100% self-contained and reliable.