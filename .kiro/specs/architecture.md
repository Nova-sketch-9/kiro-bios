# Technical Architecture: KIRO-BIOS

**KIRO-BIOS — Save your progress. Leave your credentials behind.** The `.kiromc` memory card moves working context between sessions and machines; authentication state never enters it. Security controls and limitations are specified in `security-threat-model.md`.

## 1. System Topology (Dual-Target: Vercel Web + scaffolded Tauri v2 Desktop)

```text
+-------------------------------------------------------------------------+
|                    SHARED FRONTEND (Vite + React + TS)                  |
|  +-------------------------------+   +-------------------------------+  |
|  | 3D Viewport (R3F / Three.js)  |   | Spatial Console HUD (Tailwind)|  |
|  | - InstancedMesh Skyline       |   | - 5-Cartridge Sharp Ribbon    |  |
|  | - Cobalt/Crimson Mist         |   | - State Modals (A/B/C/D)      |  |
|  | - Agent Orbs                  |   | - Clean Boot + Quick Menu     |  |
|  +---------------+---------------+   +---------------+---------------+  |
|                  +-----------------+-----------------+                  |
|                                    |                                    |
|  +---------------------------------v---------------------------------+  |
|  |  Zustand State Machine + Web Audio Synth + Local Smart Extract    |  |
|  |  - IDLE -> BOOTING -> ACTIVE -> IDLE;  any -> CORRUPTED -> back   |  |
|  +---------------------------------+---------------------------------+  |
|                                    |                                    |
|  +---------------------------------v---------------------------------+  |
|  |  Pure Memory Card Engine (src/engine/)                            |  |
|  |  - memoryCard.ts   canonical JSON, SHA-256, safe export, import   |  |
|  |  - sanitizer.ts    allowlist projection, URL + secret cleaning    |  |
|  |  - cryptoCard.ts   optional AES-256-GCM / PBKDF2-SHA256 envelope  |  |
|  |  - conflictResolver.ts  diff, Smart Merge, rollback               |  |
|  +---------------------------------+---------------------------------+  |
|                                    |                                    |
|  +---------------------------------v---------------------------------+  |
|  |             Runtime Adapter (src/lib/runtime.ts)                  |  |
|  +----------------+---------------------------------+----------------+  |
+-------------------|---------------------------------|-------------------+
                    | (if isTauri())                  | (if Web Browser)
                    v                                 v
+-------------------------------------+  +--------------------------------+
| TAURI v2 RUST SHELL (src-tauri)     |  |   BROWSER FALLBACK             |
| SCAFFOLD: never compiled or tested  |  |  - In-memory state only        |
|  - launch_desktop_app [allowlisted] |  |    (no localStorage/IndexedDB) |
|  - write_memory_card / list_...     |  |  - .kiromc download / drop     |
|  - get_system_telemetry (sysinfo)   |  |  - window.open() on click only |
+-------------------------------------+  +--------------------------------+
                                     |
                                     | HTTPS JSON, OPTIONAL, default OFF
                    +----------------v----------------+
                    |  Cloud AI (Vercel /api/agent/*) |
                    |  - extract, brief               |
                    |  - CLOUD_AI_ENABLED === 'true'  |
                    |  - per-instance rate limit,     |
                    |    16 KB cap, secret scrubbing  |
                    +---------------------------------+
```

Local Smart Extract (`src/lib/localAgent.ts`) is rule-based heuristics in the browser, not a language model. It is the default for extraction and briefs. Cloud AI runs only when the deployment enables it, `OPENAI_API_KEY` is set, and the user opts in; any failure falls back to Local Smart Extract.

## 2. Memory Card Trust Pipeline

```text
EXPORT  cartridges -> projectCartridge (allowlist) -> sanitizeCartridges -> SHA-256 of
        sanitized canonical JSON -> MemoryCardFileSchema.parse -> [optional] PBKDF2 +
        AES-256-GCM envelope -> download / app-data file

IMPORT  raw text -> 2 MB cap -> JSON.parse -> encrypted? strict envelope check -> passphrase
        -> decrypt -> strict MemoryCardFileSchema -> SHA-256 of ORIGINAL -> sanitize
        (strip localLaunchCmd) -> new contentHash + parentHash = original hash
        -> Clean Boot preview (nothing applied) -> detectConflict -> apply, or State D
```

- `serialize()` is used only for lossless in-memory rollback snapshots. Anything that leaves the app goes through `exportSafeMemoryCard()` or `exportEncryptedMemoryCard()`.
- Quick-Suspend (`Esc` or Suspend & Export Standard .kiromc) downloads a sanitized, unencrypted card. Encrypted export is an explicit Quick Menu option.

## 3. Conflict Protection

The cartridge ribbon renders only in `IDLE`, and `confirmBoot()` only boots from `IDLE`. A second cartridge cannot be booted while one is `ACTIVE`, so the user always suspends first. The `ACTIVE_SESSION_GUARD` branch in `confirmBoot()` (Gaming while a timer runs) is therefore unreachable in the current UI and is not counted as a feature.

Conflict protection centers on the memory card itself:

1. **`.kiromc` integrity.** The original SHA-256 must match, or the import is rejected as `INTEGRITY_FAILED` (or `DECRYPTION_FAILED` for a modified locked card).
2. **Clean Boot inspection.** Every check and every sanitization change is shown before anything is applied.
3. **Hash divergence.** `detectConflict()` reports `HASH_MISMATCH` unless the incoming card equals the local state or descends from it (`parentHash === localHash`). State D then offers `[Y]` Overwrite, `[N]` Smart Merge, or `[Esc]` Cancel. Overwrite and merge both push a rollback snapshot first.
