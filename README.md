# KIRO-BIOS

### Save your progress. Leave your credentials behind.

A spatial, local-first working environment that resurrects the forgotten physical memory card for modern computing.

Save your tasks, notes, resources and progress into portable, recoverable `.kiromc` memory cards — without intentionally transferring browser authentication credentials.

![License](https://img.shields.io/badge/License-MIT-blue)
![Tests](https://img.shields.io/badge/Tests-119%2F119_Passing-success)
![Encryption](https://img.shields.io/badge/Encryption-AES--256--GCM-1744E8)
![Built with Kiro](https://img.shields.io/badge/Built_with-Kiro-7C3AED)
![Status](https://img.shields.io/badge/Status-Hackathon_Build-success)

**Kiroween 2026 | Resurrection | Individual Submission**

[![Live Demo](https://img.shields.io/badge/LAUNCH-KIRO--BIOS-1744E8?style=for-the-badge)](https://kiro-bios.vercel.app/)
[![Watch Demo](https://img.shields.io/badge/WATCH-DEMO_VIDEO-FF0000?style=for-the-badge&logo=youtube)](https://youtu.be/oE57rgNNq-E)

https://github.com/user-attachments/assets/c0bbc306-2e1f-496a-93e4-756841da2105

---

[Live Application](https://kiro-bios.vercel.app/) ·
[Demo Video](https://youtu.be/oE57rgNNq-E) ·
[Judge Sandbox](#try-it-in-60-seconds) ·
[Built with Kiro](#built-with-kiro) ·
[Security Threat Model](./.kiro/specs/security-threat-model.md)

---

## The story behind KIRO-BIOS

This project began after I rebuilt my computer following an infostealer malware incident.

Recovering my accounts had a path.

Recovering the context of my work did not.

My unfinished tasks, notes, intentions, resources and next actions were scattered across different applications.

**Recovering access is not the same as recovering progress.**

That made me reconsider a forgotten piece of technology: the physical console memory card.

It saved your progress without needing to remember your identity.

KIRO-BIOS resurrects that philosophy for modern computing. Instead of restoring an entire browser profile or transferring authentication sessions, it packages supported working context into a portable, structured and recoverable memory card.

The malware incident is the motivation behind separating context from credentials — not a claim that KIRO-BIOS prevents malware or endpoint compromise.

---

## Why not just use Chrome or Brave?

Modern browsers are excellent at remembering what you had open. But reopening tabs is not necessarily the same as reconstructing your working context.

KIRO-BIOS complements browsers rather than replacing them.

| Capability | Standard Browser Session Restoration | KIRO-BIOS |
|---|---|---|
| Restore resource links | Yes | Yes |
| Structured workspace tasks | Limited | Yes |
| Activity-specific working contexts | Limited | Five cartridges |
| Resume brief | Not standard | Previously On... |
| Portable working-context snapshot | Limited | `.kiromc` |
| Deterministic snapshot comparison | Not standard | SHA-256 |
| Merge divergent workspace snapshots | Not standard | Smart Merge |
| Rollback history | Limited | Yes |
| Optional encrypted context export | Varies | AES-256-GCM |
| Browser authentication data | May be retained separately | Excluded from the data model |

KIRO-BIOS is not the first workspace manager or session restoration tool. Its distinction is the combination of explicit save points, credential-excluding context portability, deterministic conflict resolution and a resurrected console-inspired experience.

---

## Try it in 60 seconds

### Interactive Judge Sandbox

No account or API key is required for the core experience.

1. Open [KIRO-BIOS](https://kiro-bios.vercel.app/).
2. Press `Tab` to open the Quick Menu.
3. Locate the **Judge Sandbox**.
4. Choose any of the three interactive demonstrations.

| Demonstration | What happens |
|---|---|
| **Operation: Resurrection Demo** | Imports a sample card containing fictional sensitive data and demonstrates sanitization, inspection and conflict resolution. |
| **Simulate Tampered Card** | Imports a modified memory card and demonstrates integrity-check failure without modifying the current workspace. |
| **Test Locked Card (AES-256-GCM)** | Demonstrates real encrypted memory-card creation, passphrase rejection and authenticated decryption. |

### Encrypted card demonstration

Try entering an incorrect passphrase first.

Then enter:

```text
kiro-demo-2026
```

The application performs genuine authenticated decryption, Clean Boot validation and workspace conflict handling.

This deliberately public passphrase is for demonstration purposes only.

For the complete experience, export your own encrypted memory card and restore it in a fresh browser profile.

---

## Five Cartridges. One Environment.

KIRO-BIOS divides your digital activities into five dedicated working contexts, called cartridges.

| Cartridge | Purpose |
|---|---|
| **Coding** | Development resources, tasks, scratchpads and coding-session progress. |
| **Studying** | Learning resources, study tasks and focused study sessions. |
| **YouTube** | Video resources, tutorial notes and cross-cartridge task extraction. |
| **Gaming** | A dedicated leisure context with active-session protection when switching activities. |
| **Work** | Everyday priorities, task capture and working-session organization. |

Each cartridge is part of a unified spatial console with keyboard and mouse navigation, procedural audio and a data-driven 3D environment.

### Living 3D Skyline

The skyline represents accumulated activity rather than simply providing a decorative background.

Tower heights respond to logged activity time. The environment changes its lighting according to the application's state.

| State | Visual Identity |
|---|---|
| IDLE | Deep cobalt |
| BOOTING | Cyan and teal |
| ACTIVE | Focused workspace atmosphere |
| CORRUPTED | Crimson and amber warning state |

The scene uses React Three Fiber, instanced geometry, procedural effects, mist, light ribbons, bloom and vignette processing.

All application sound effects are synthesized using the Web Audio API.

---

## Operation: Resurrection

The signature KIRO-BIOS experience:

**SAVE → DISCONNECT → RESURRECT → RECOVER → RESUME**

### 01 — SAVE

Suspend a cartridge to generate a Previously On brief, create a rollback snapshot and export a sanitized `.kiromc` memory card.

For passphrase protection, choose encrypted export from the Quick Menu.

### 02 — DISCONNECT

Close the application, switch browser profiles or move to another computer.

The memory card carries supported working context, not your browser's authentication state.

### 03 — RESURRECT

Import the memory card into KIRO-BIOS.

The Clean Boot Protocol verifies the card, checks its structure, inspects potentially unsafe content and previews modifications before applying it.

Encrypted cards require their passphrase first.

### 04 — RECOVER

When an imported snapshot conflicts with the current workspace, choose:

- `[Y]` Overwrite
- `[N]` Smart Merge
- `[Esc]` Cancel

Restore and merge operations preserve snapshots for rollback.

### 05 — RESUME

Boot your cartridge, read the Previously On brief and continue where you stopped.

External websites and services still require their own authentication.

---

## Memory Card Engine

The `.kiromc` memory card is the central engineering component of KIRO-BIOS.

Its purpose is to make working context portable, inspectable and recoverable.

### Standard vs. Encrypted Cards

| Capability | Standard Card | Encrypted Card |
|---|---|---|
| Portable working context | Yes | Yes |
| Schema validation | Yes | Yes |
| Secret and URL sanitization | Yes | Yes |
| SHA-256 integrity verification | Yes | Yes |
| Conflict detection | Yes | Yes |
| Smart Merge | Yes | Yes |
| Passphrase protection | No | Yes |
| Authenticated encryption | No | AES-256-GCM |
| Key derivation | N/A | PBKDF2-SHA256 |
| PBKDF2 iterations | N/A | 600,000 |

Both export paths sanitize the payload before canonical serialization and hashing.

Standard quick-suspend exports are unencrypted. Encryption is explicitly selected through the Quick Menu.

A lost encryption passphrase cannot be recovered.

### The explicit save-point model

Like the physical memory cards that inspired it, KIRO-BIOS uses explicit save points.

Workspace state currently lives in memory rather than being automatically persisted to localStorage, IndexedDB or a server.

The interface displays whether unsaved changes exist, and the browser requests confirmation before unloading a workspace with unsaved edits, subject to browser behavior.

Refreshing or closing the application without exporting may discard progress.

Save regularly and retain your memory cards separately.

---

## Clean Boot Protocol

Imported memory cards are treated as untrusted data.

The Clean Boot Protocol performs real validation checks before modifying workspace state.

| Control | Purpose |
|---|---|
| File size validation | Reject oversized imports before JSON parsing. |
| Strict schema validation | Reject unexpected or malformed fields. |
| SHA-256 verification | Detect mismatches between content and its recorded hash. |
| URL hygiene | Remove potentially sensitive URL components. |
| Secret scrubbing | Reduce leakage of common credential patterns. |
| Command stripping | Remove untrusted imported launch commands. |
| Authenticated decryption | Reject incorrect passphrases and invalid encrypted payloads. |
| Import preview | Let users review changes before applying them. |
| Failure atomicity | Failed imports must not modify existing workspace state. |

Links from imported cards are not opened automatically.

If sanitization changes imported content, the modified snapshot receives a new content hash and appropriate parentHash lineage.

---

## Architecture

```mermaid
flowchart TD
    A[Five Cartridge Workspaces] --> B[Allowlisted Context Export]
    B --> C[URL and Secret Sanitization]
    C --> D[Canonical Serialization]
    D --> E[SHA-256 Content Hash]

    E --> F[Standard Memory Card]
    E --> G[AES-256-GCM Encrypted Card]

    F --> I[Clean Boot Protocol]
    G --> H[Passphrase Verification]
    H --> I

    I --> J[Strict Schema Validation]
    J --> K[Original Content Verification]
    K --> L[Sanitization and Preview]
    L --> M[Conflict Detection]

    M --> N[Restore]
    M --> O[Smart Merge]
    M --> P[Cancel]

    N --> Q[Workspace and Rollback History]
    O --> Q
    Q --> R[Resume Working Context]
```

### Technology Stack

| Layer | Technology |
|---|---|
| Frontend | React 19, TypeScript, Vite |
| Styling | Tailwind CSS v4 |
| Spatial environment | Three.js, React Three Fiber |
| State management | Zustand |
| Schema validation | Zod v4 |
| Integrity checking | SHA-256 |
| Encryption | Native Web Crypto API |
| Key derivation | PBKDF2-SHA256 |
| Audio | Web Audio API |
| Testing | Vitest, fast-check |
| Deployment | Vercel |
| Development workflow | Kiro IDE |
| Experimental desktop scaffold | Tauri v2, Rust |

---

## Local-First Intelligence

KIRO-BIOS does not require a paid LLM API for its core functionality.

### Local Smart Extract

A deterministic client-side processing engine that converts notes into structured tasks and generates Previously On briefs.

Supported interactions include:

- Extracting actionable tasks from tutorial notes.
- Sending extracted items to Coding or Studying.
- Previewing and confirming tasks before cross-cartridge changes.
- Generating short working-context summaries.

Local Smart Extract uses rule-based heuristics, not a local language model.

### Previously On...

When a cartridge is suspended, KIRO-BIOS generates a short resume brief to help users identify their next actions.

The objective is to reduce the effort required to reconstruct the context of interrupted work.

### Optional Cloud AI

Cloud AI endpoints are available as an optional deployment feature.

They are disabled by default and require explicit user opt-in when enabled.

Implemented safeguards include:

- 16 KB request-body limits.
- Per-IP rate limiting.
- Heuristic secret scrubbing.
- Local fallback when the cloud request fails.

The per-instance rate limiter is a burst-control mechanism, not a distributed spending limit or hard quota.

---

## Built with Kiro

KIRO-BIOS was developed using Kiro as a specification-driven engineering environment rather than simply a code-generation assistant.

The development process connected requirements, architecture, implementation constraints and automated correctness verification.

### Kiro Development Artifacts

| Artifact | Purpose |
|---|---|
| [Product Requirements](./.kiro/specs/prd.md) | Product objectives, cartridge behavior and functional requirements. |
| [Architecture Specification](./.kiro/specs/architecture.md) | Engine architecture, state management and runtime boundaries. |
| [Design Specification](./.kiro/specs/design.md) | Spatial UI, visual identity and interaction patterns. |
| [Security Threat Model](./.kiro/specs/security-threat-model.md) | Security controls, trust boundaries and explicit non-goals. |
| [Technical Steering](./.kiro/steering/tech.md) | Technology decisions and implementation constraints. |
| [Design System Steering](./.kiro/steering/design-system.md) | Consistent visual and interaction standards. |
| [Kiro Workflow Steering](./.kiro/steering/kiro-workflow.md) | Development and verification practices. |
| [Property-Based Testing Hook](./.kiro/hooks/memory-card-pbt.kiro.hook) | Automated engine test execution when relevant files change. |

The steering documents use `inclusion: always` to maintain architectural consistency.

The root `.kiro/` directory is intentionally committed as part of the project's development evidence.

### Spec-Driven Engineering Workflow

```mermaid
flowchart LR
    A[Requirements] --> B[Kiro Specifications]
    B --> C[Correctness Properties]
    C --> D[Implementation]
    D --> E[Property-Based Tests]
    E --> F[Defect Discovery]
    F --> G[Fix and Regression Test]
    G --> E
    E --> H[Verified Build]
```

### Kiro Agent Hook

The memory-card testing hook automatically executes:

```bash
npx vitest run src/engine/__tests__/
```

It is triggered when relevant engine or schema files are edited.

This helps detect regressions in serialization, merge behavior, security validation and cryptographic processing.

---

## Real Defects Discovered During Development

The testing workflow exposed defects that would have directly affected working-context recovery.

| Defect | Resolution |
|---|---|
| Non-deterministic nested object ordering produced inconsistent hashes. | Recursive canonical serialization with deterministic key ordering. |
| Locale-dependent task sorting could cause cross-machine hash drift. | Code-unit sorting and deterministic tie-breaking. |
| Repeated Smart Merge duplicated scratchpad content. | Merge only missing scratchpad segments. |
| Smart Merge could revert completed tasks. | Preserve completion using logical OR. |
| Conflict resolution responded twice to a single keyboard event. | Modal-aware keyboard handling and a re-entrancy guard. |
| Escape-based suspension skipped brief generation and export. | Route keyboard and button actions through the same suspension workflow. |

These fixes demonstrate how correctness requirements influenced actual implementation decisions.

---

## Testing and Verification

### 119 Passing Automated Tests

| Test Suite | Tests |
|---|---:|
| `memoryCard.pbt.test.ts` | 11 |
| `security.pbt.test.ts` | 50 |
| `cryptoCard.pbt.test.ts` | 58 |
| **Total** | **119** |

The test suites use Vitest and fast-check to verify:

- Serialization round-trip consistency.
- Deterministic content hashing.
- Merge invariants.
- Merge idempotency.
- Preservation of completed tasks.
- Skyline height bounds.
- Strict schema validation.
- Secret and URL sanitization.
- File size boundaries.
- Failure atomicity.
- Cryptographic envelope validation.
- Incorrect-passphrase rejection.
- Ciphertext tamper detection.
- Authenticated header verification.
- Production-configured encryption round trips.

The cryptographic suite includes a round-trip test using the production PBKDF2 configuration of 600,000 iterations.

### Mutation Verification

In the final documented fault-injection pass, the automated suite detected all eight deliberately introduced faults.

These included:

- Removing strict schema validation.
- Hashing unsanitized content.
- Incorrect task completion merging.
- Duplicate scratchpad merging.
- Removing authenticated encryption header data.
- Retaining untrusted launch commands.
- Disabling canonical key sorting.
- An incorrect import size boundary.

**The 119 automated tests provide evidence of specific verified engine properties. They do not constitute a comprehensive security audit or full automated UI coverage.**

---

## Security Threat Model

KIRO-BIOS follows an explicit trust-boundary model.

### Data intentionally excluded

The memory-card data model does not intentionally ingest:

- Browser session cookies.
- Browser authentication profiles.
- Saved passwords.
- Access tokens.
- Refresh tokens.
- Arbitrary browser storage.
- Operating-system process memory.

Heuristic filtering additionally reduces the risk of accidentally exporting common secret patterns inside notes and URLs.

### Security limitations

KIRO-BIOS is not an antivirus, secure browser or endpoint protection system.

It does not:

- Prevent infostealer malware.
- Prevent external browser session hijacking.
- Protect against keyloggers.
- Protect an actively compromised operating system.
- Guarantee detection of every secret.
- Encrypt active application memory.
- Restore arbitrary operating-system or browser state.

SHA-256 detects content mismatches but does not independently authenticate a memory card's author.

AES-256-GCM protects locked exported files at rest or in transit, subject to passphrase strength and correct implementation. It does not protect an unlocked workspace on a compromised device.

Read the complete:

[Security Threat Model](./.kiro/specs/security-threat-model.md)

---

## Project Structure

```text
kiro-bios/
├── .kiro/
│   ├── specs/
│   │   ├── prd.md
│   │   ├── architecture.md
│   │   ├── design.md
│   │   └── security-threat-model.md
│   ├── steering/
│   │   ├── tech.md
│   │   ├── design-system.md
│   │   └── kiro-workflow.md
│   └── hooks/
│       └── memory-card-pbt.kiro.hook
├── src/
│   ├── components/
│   │   ├── hud/
│   │   └── scene/
│   ├── engine/
│   │   ├── memoryCard.ts
│   │   ├── cryptoCard.ts
│   │   ├── sanitizer.ts
│   │   ├── conflictResolver.ts
│   │   ├── skylineMath.ts
│   │   └── __tests__/
│   ├── lib/
│   │   ├── localAgent.ts
│   │   ├── runtime.ts
│   │   └── audioSynth.ts
│   ├── store/
│   │   └── useBiosStore.ts
│   └── types/
│       └── bios.ts
├── api/
│   └── agent/
├── src-tauri/
├── LICENSE
└── README.md
```

---

## Local Setup

### Requirements

- Node.js 20 or newer
- npm
- Modern browser with Web Crypto and WebGL support

### Installation

```bash
git clone https://github.com/Nova-sketch-9/kiro-bios.git
cd kiro-bios
npm install
```

### Start Development Server

```bash
npm run dev
```

Open the local URL printed by Vite.

### Run Tests

```bash
npx vitest run
```

### Production Build

```bash
npm run build
```

The core application does not require API credentials or an account.

### Optional Cloud AI Configuration

For a compatible Vercel deployment, configure:

```env
CLOUD_AI_ENABLED=true
OPENAI_API_KEY=your_api_key
```

Cloud AI must also be explicitly enabled by the user.

Never commit real API credentials to the repository.

The `/api/agent/*` endpoints are Vercel serverless functions and are not served by the standard Vite development server. Local Smart Extract remains available without them.

---

## Keyboard Controls

| Key | Action |
|---|---|
| `←` / `→` | Navigate between cartridges |
| `Enter` | Boot cartridge or confirm |
| `Tab` | Open Quick Menu |
| `Esc` | Suspend and export a standard card, close or cancel |
| `Y` | Overwrite conflicting snapshot |
| `N` | Smart Merge conflicting snapshot |

Mouse controls are also supported.

---

## Current Build Status

KIRO-BIOS is a functional hackathon web application.

### Implemented

- Five-cartridge spatial interface.
- Living 3D skyline.
- Procedural audio synthesis.
- Keyboard and mouse controls.
- Session tracking.
- Local Smart Extract.
- Previously On briefs.
- Portable standard memory cards.
- Optional encrypted memory cards.
- Clean Boot validation.
- Secret and URL sanitization.
- Integrity verification.
- Conflict resolution.
- Smart Merge.
- Rollback history.
- Interactive Judge Sandbox.
- 119 documented passing automated tests.

### Experimental

The `src-tauri/` directory contains an experimental Rust desktop scaffold.

It includes a runtime adapter and allowlisted native commands, but it has not been compiled or tested as a desktop release.

The submitted product is the working web application.

### Known Limitations

- Workspace state is currently in memory.
- Unsaved changes may be lost when closing or refreshing.
- Standard quick-suspend exports are not encrypted.
- Secret filtering is heuristic.
- The application is not an offline-installable PWA.
- Local Smart Extract is not an offline LLM.
- The native desktop shell remains unverified.
- Cloud API rate limiting is per-instance.
- Security testing is not a substitute for an independent security audit.

---

## Demonstration

**Live Application**

https://kiro-bios.vercel.app/

**Product Demo Video**

[![Watch KIRO-BIOS Demo](https://img.youtube.com/vi/oE57rgNNq-E/hqdefault.jpg)](https://youtu.be/oE57rgNNq-E)

[Watch the full demonstration on YouTube](https://youtu.be/oE57rgNNq-E)

---

## Hackathon Submission

| Field | Details |
|---|---|
| Event | Kiroween 2026 |
| Category | Resurrection |
| Entry | Individual |
| Project | KIRO-BIOS |
| Development Tool | Kiro |
| License | MIT |
| Deployment | Vercel |

KIRO-BIOS resurrects a forgotten hardware philosophy and applies it to a modern problem: preserving the context of our digital work without intentionally carrying over our authentication state.

---

## License

This project is released under the [MIT License](./LICENSE).

---

<div align="center">

# KIRO-BIOS

### SAVE YOUR PROGRESS.

### LEAVE YOUR CREDENTIALS BEHIND.

[Launch Application](https://kiro-bios.vercel.app/) ·
[Watch Demo](https://youtu.be/oE57rgNNq-E)

**Built with Kiro for Kiroween 2026.**

</div>
