# KIRO-BIOS

**Save your progress. Leave your credentials behind.** A portable working-context recovery environment inspired by forgotten console memory cards.

KIRO-BIOS is a spatial console UI for switching between five single-purpose modes (Coding, Studying, YouTube, Gaming, Work). Each mode is a cartridge. When you suspend one, its state is saved to a portable `.kiromc` memory card containing your scratchpad, tasks, saved links, and a short "Previously On..." brief. The card holds no credentials. You can export it, import it elsewhere, merge it with a diverged copy, or roll back to an earlier snapshot.

A 3D skyline in the background grows taller as you log time in each mode.

## Status

Hackathon baseline. What exists today:

- Memory card engine in `src/engine/`: canonical serialization, SHA-256 content hashing, Zod validation, conflict detection, Smart Merge, rollback. Covered by Vitest and fast-check property-based tests.
- Zustand state machine with four visual states (IDLE, BOOTING, ACTIVE, CORRUPTED) and the Gaming-while-focused guard.
- React Three Fiber scene (instanced tower skyline, mist, light ribbons, orbs) with Bloom and Vignette.
- HUD: top bar, cartridge ribbon, boot modal, active workspace, conflict modal, Quick Menu.
- Procedural Web Audio synthesizer (no audio files).
- **Local Smart Extract** (`src/lib/localAgent.ts`): rule-based task extraction and "Previously On..." briefs that run in the browser. It is heuristics, not a language model, and it is the default everywhere.
- Clean Boot Protocol: every imported `.kiromc` is size-checked, strictly validated, hash-verified and sanitized, and you review the result before anything is applied. Exports are sanitized the same way.
- Optional encrypted cards: a memory card can be locked with a passphrase (AES-256-GCM, key from PBKDF2-SHA256 with 600,000 iterations, Web Crypto only). The file is sanitized before it is encrypted, and a decrypted card still goes through the full Clean Boot Protocol. This protects the file at rest or in transit. It does not protect browser storage, process memory, or a compromised device, and a lost passphrase cannot be recovered.
- Optional Cloud AI endpoints in `api/agent/` (`extract`, `brief`). They are off unless the deployment sets `CLOUD_AI_ENABLED=true`, and they are rate limited (10 requests per minute per IP, best effort) with a 16 KB body cap.
- Tauri v2 shell in `src-tauri/`: **scaffolded for desktop builds, not yet compiled or tested.** Rust was not available when it was written, so `cargo check` has not been run.

The web build runs fully in the browser with seeded demo data. Desktop-only features (telemetry, launching local apps, writing cards to the app-data folder) go through `src/lib/runtime.ts` and fall back to browser behavior on the web.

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

### Desktop shell (optional)

Install Rust and the Tauri v2 prerequisites for your OS, then run from the repository root:

```bash
npx tauri dev
```

The Rust commands are limited to telemetry, an allowlisted app launcher (`vscode`, `terminal`, `steam`, `browser`), and reading and writing `.kiromc` files in the app-data directory.

## Controls

| Key | Action |
| :--- | :--- |
| `←` / `→` | Select cartridge |
| `Enter` | Boot |
| `Tab` | Quick Menu |
| `Esc` | Suspend, close, or cancel |
| `Y` / `N` | Overwrite / Smart Merge on a conflict |

The Quick Menu includes a **Simulate Corrupted Import** button that triggers the conflict screen.

## Project docs

Specs and steering rules live in `.kiro/` and are committed on purpose: `.kiro/specs/` (PRD, architecture, design), `.kiro/steering/`, and `.kiro/hooks/` (runs the property-based tests when the engine changes).

## License

MIT. See [LICENSE](./LICENSE).
