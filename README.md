# KIRO-BIOS — Save your progress. Leave your credentials behind.

A portable working-context recovery environment inspired by forgotten console memory cards.

KIRO-BIOS is a spatial console UI for switching between five single-purpose modes (Coding, Studying, YouTube, Gaming, Work). Each mode is a cartridge. When you suspend one, its state is saved to a portable `.kiromc` memory card containing your scratchpad, tasks, saved links, and a short "Previously On..." brief. The card holds no cookies, tokens, or sessions. You can export it, import it elsewhere, merge it with a diverged copy, or roll back to an earlier snapshot.

A 3D skyline in the background grows taller as you log time in each mode.

> **Security reviewers:** start with the [Security Threat Model](./.kiro/specs/security-threat-model.md). It lists every implemented control with the module and constant behind it, and the limitations this project does not solve.

## Operation: Resurrection

The signature workflow is **SAVE → DISCONNECT → RESURRECT → RECOVER → RESUME**.

1. **SAVE.** Suspend a cartridge with `Esc` or **Suspend & Save State**. Local Smart Extract writes a three-line brief, the workspace is exported as a sanitized `.kiromc` download, and a lossless snapshot goes into rollback history. The Quick Menu can also export a passphrase-locked card.
2. **DISCONNECT.** Close the tab or switch machines. The card carries working context only. Your logins stay in the browser that owns them.
3. **RESURRECT.** Drop the card into the Quick Menu on any machine. The Clean Boot Protocol checks size, strict schema, and the original SHA-256, sanitizes the content, and shows you every change before anything is applied. Locked cards ask for the passphrase first.
4. **RECOVER.** If the card has diverged from your current workspace, choose `[Y]` Overwrite, `[N]` Smart Merge, or `[Esc]` Cancel. Every restore and merge pushes a snapshot, so you can roll back.
5. **RESUME.** Select the cartridge on Home, read its "Previously On..." brief under the tile, and boot it to pick up where you stopped. Sign back in to sites yourself.

The web build does not persist the workspace to browser storage: a reload returns to the seeded demo data, and the `.kiromc` card is the save.

## Status

Hackathon build. What exists today:

- **Memory card engine** in `src/engine/`: canonical serialization, SHA-256 content hashing, strict Zod validation, conflict detection, Smart Merge, and rollback.
- **Tests:** 119 Vitest + `fast-check` tests across `memoryCard.pbt.test.ts` (11), `security.pbt.test.ts` (50), and `cryptoCard.pbt.test.ts` (58), in `src/engine/__tests__/`.
- **Clean Boot Protocol:** every imported `.kiromc` is size-checked (2 MB cap before `JSON.parse`), strictly validated, hash-verified against its original content, and sanitized. You review the result before it is applied. Exports are sanitized before they are hashed. Untrusted launch commands are stripped on import and links are never opened automatically.
- **Optional encrypted cards:** a card can be locked with a passphrase (AES-256-GCM, key from PBKDF2-SHA256 with 600,000 iterations, Web Crypto only). The card is sanitized before it is encrypted, and a decrypted card still goes through the full Clean Boot Protocol. This protects the file at rest or in transit. It does not protect the running app, browser memory, or a compromised device, and a lost passphrase cannot be recovered.
- **Local Smart Extract** (`src/lib/localAgent.ts`): rule-based task extraction and "Previously On..." briefs that run in the browser with no network calls. It is deterministic heuristics, not a language model, and it is the default everywhere. KIRO-BIOS is not an offline LLM and not an offline-installable PWA.
- **Optional Cloud AI** endpoints in `api/agent/` (`extract`, `brief`). They are off unless the deployment sets `CLOUD_AI_ENABLED=true`, and the user must also opt in. They are rate limited (10 requests per minute per IP, per function instance) with a 16 KB body cap, and notes are secret-scrubbed before any outbound request.
- Zustand state machine with four visual states (IDLE, BOOTING, ACTIVE, CORRUPTED).
- React Three Fiber scene (instanced tower skyline, mist, light ribbons, orbs) with Bloom and Vignette.
- HUD: top bar, cartridge ribbon, boot modal, active workspace, Clean Boot modal, conflict modal, Quick Menu.
- Procedural Web Audio synthesizer (no audio files).
- **Tauri v2 desktop shell** in `src-tauri/`: a scaffolded dual-target Rust shell with allowlisted commands (telemetry, an app launcher limited to `vscode`, `terminal`, `steam`, `browser`, and writing and listing `.kiromc` files in the app-data folder). **It has not been compiled into a release binary or tested.** Rust was not available when it was written, so `cargo check` has never run.

Desktop-only features go through `src/lib/runtime.ts` and fall back to browser behavior on the web.

## Local setup

Requires Node.js 20 or newer.

```bash
npm install
npm run dev        # start the Vite dev server
npx vitest run     # run the test suite
npm run build      # type-check and build for production
```

The `/api/agent/*` endpoints are Vercel functions and are not served by `npm run dev`. The app does not need them: extraction and briefs use Local Smart Extract by default.

To allow the optional Cloud AI path on a Vercel deployment, set both `CLOUD_AI_ENABLED=true` and `OPENAI_API_KEY` in the project environment. Users must also switch "Cloud AI" on in the workspace. Notes are secret-scrubbed before they are sent, and any failure falls back to Local Smart Extract. The rate limiter keeps its counters in each function instance's memory, so treat it as a brake against bursts, not a hard quota.

### Desktop shell (optional, unverified)

Install Rust and the Tauri v2 prerequisites for your OS, then run from the repository root:

```bash
npx tauri dev
```

Expect to fix build errors on the first run: this shell is a scaffold that has never been compiled.

## Controls

| Key | Action |
| :--- | :--- |
| `←` / `→` | Select cartridge |
| `Enter` | Boot, or confirm in the Clean Boot modal |
| `Tab` | Quick Menu |
| `Esc` | Suspend and save (sanitized, unencrypted card), close, or cancel |
| `Y` / `N` | Overwrite / Smart Merge on a conflict |

## Judge Sandbox

Open the Quick Menu (`Tab`). The Judge Sandbox section has three one-click demos:

- **Operation: Resurrection Demo.** A dirty card from "another machine" (mock `sk-` key, `?token=` link, launch command) with a valid hash. The Clean Boot Protocol redacts and strips it, then the conflict resolver offers Overwrite or Smart Merge.
- **Simulate Tampered Card.** A card edited after hashing. It is rejected as `INTEGRITY_FAILED` and your workspace is not touched.
- **Test Locked Card (AES-256-GCM).** Builds a diverged card with the real `exportEncryptedMemoryCard()` at 600,000 PBKDF2 iterations and passphrase `kiro-demo-2026`, then imports it. Try a wrong passphrase first (inline `DECRYPTION_FAILED`, workspace unchanged), then `kiro-demo-2026` (authenticated unlock, Clean Boot checklist, conflict merge).

## Built with Kiro: spec, hook, and bug-discovery log

- **Specs** in `.kiro/specs/`: `prd.md`, `architecture.md`, `design.md`, and `security-threat-model.md`.
- **Steering** in `.kiro/steering/` (`tech.md`, `design-system.md`, `kiro-workflow.md`, all `inclusion: always`): engine code stays pure in `src/engine/`, native calls go through `src/lib/runtime.ts`, the Rust launcher uses a hardcoded allowlist, imports are Zod-validated before they reach the store, and the trademark and visual rules apply.
- **Hook** `.kiro/hooks/memory-card-pbt.kiro.hook`: when a file under `src/engine/` or `src/types/bios.ts` is edited, Kiro runs `npx vitest run src/engine/__tests__/` and checks the round-trip, merge, skyline, security, and crypto properties.
- **Bugs found and fixed during the build** (visible in the git history):
  - *Canonical hashing.* The first hasher sorted only the cartridge ids and the tasks (with locale-dependent `localeCompare`). Nested object keys kept insertion order, so the same logical state could produce different hashes. `canonicalStringify()` now sorts every key by code unit and breaks task-id ties by canonical content.
  - *Merge idempotence.* Smart Merge appended the incoming scratchpad whenever it differed, so merging the same card twice duplicated text, and a task's `done` flag came from the newer side, so a merge could un-complete a finished task. The scratchpad merge now appends only missing segments, and `done` is OR-ed. Property tests assert that merging twice equals merging once.
  - *Double-key handling.* `App.tsx` and the conflict modal both listened for `Y` / `N` / `Esc`, so one key press resolved a conflict twice. The global handler now ignores keys while State D or the Clean Boot modal is open, and the store has a re-entrancy guard.
  - *Esc suspend.* `Esc` called the store's `suspendCartridge()` directly and skipped the brief and the export that the Suspend button ran. `Esc` now dispatches the same suspend request as the button.
- **Mutation checks.** We applied eight single-line faults to `src/engine/` and `src/types/bios.ts`, one at a time, in a scratch copy of the repo, and the suite failed for every one: removing `.strict()` from the cartridge schema, hashing the unsanitized export payload, taking `done` from the incoming side only, re-appending scratchpad segments that were already present, dropping `slotName` from the AES-GCM additional data, keeping `localLaunchCmd` on import, not sorting keys in `canonicalStringify()`, and an off-by-one on the 2 MB cap.

Specs and steering live in `.kiro/` and are committed on purpose.

## License

MIT. See [LICENSE](./LICENSE).
