# Security Threat Model: KIRO-BIOS

Audience: security and cloud reviewers. Every control below names the module and constant that implements it. Every limitation is a real one in the current code, not a hedge.

Companion to `prd.md`, `architecture.md`, and `design.md`. The automated evidence for the controls is `src/engine/__tests__/security.pbt.test.ts` and `src/engine/__tests__/cryptoCard.pbt.test.ts`.

KIRO-BIOS is a working **web application**. `src-tauri/` is **experimental desktop scaffolding** that has never been compiled, so nothing in this document is claimed for a desktop build unless it says so.

> **Scope of the evidence.** The 119 automated tests provide evidence of specific verified properties, not a comprehensive security audit. They exercise the pure engine in `src/engine/` and its schemas; they do not cover the UI, the Vercel functions, or the Tauri shell.

> **Motivation, not a promise.** The project grew out of rebuilding a PC after an infostealer incident, where recovering accounts did not recover working context. That experience is the reason context and credentials are kept apart. It is not a claim that KIRO-BIOS prevents malware or endpoint compromise (see section 3).

## Explicit save-point model and export types

- **In memory by design.** The workspace is never auto-saved to `localStorage`, `sessionStorage`, IndexedDB, or a server. Refreshing or closing the tab resets edits that were not exported to a `.kiromc` file. This keeps the only durable copy in a file the user chose to write. The top bar shows `IN-MEMORY • UNSAVED` after an edit, and a `beforeunload` prompt is registered only while unsaved edits exist (`hasUnsavedChanges` in `src/store/useBiosStore.ts`).
- **Standard export.** `[Esc]` quick-suspend, the **Suspend & Export Standard .kiromc** button, and the Quick Menu's **Export Standard .kiromc** write a sanitized but **unencrypted** card.
- **Encrypted export.** Only the Quick Menu (`[Tab]`) with "Encrypt with passphrase" ticked writes an AES-256-GCM card (section 2.8).

## 1. Architecture boundary: "Save your progress. Leave your credentials behind."

KIRO-BIOS moves **working context** between sessions and machines in a portable `.kiromc` file: scratchpad text, tasks, saved links, logged minutes, and a three-line "Previously On..." brief.

It deliberately does **not** move **authentication state**. Browser cookies, session storage, OAuth tokens, and saved passwords stay in the browser that owns them. KIRO-BIOS has no accounts, no login, and no server-side storage. After resuming on another machine, the user signs in to the sites behind their saved links themselves.

The design consequence is that the `.kiromc` format is an allowlist. A card can only carry the fields defined in `src/types/bios.ts`, and every path that writes or reads a card enforces that.

### Assets

| Asset | Where it lives |
| :--- | :--- |
| Working context (notes, tasks, links) | Zustand store in the JS heap (`src/store/useBiosStore.ts`), rendered into the DOM |
| Rollback snapshots | Same store, in memory. Lossless and **not** sanitized, because they never leave the app |
| Exported `.kiromc` file | User's disk (browser download) or the Tauri app-data `memory_cards/` folder |
| Passphrase for a locked card | Typed into a password input, passed to one function call |
| `OPENAI_API_KEY` (optional) | Vercel project environment, read only by `api/agent/*` |

The web build does not persist the workspace to `localStorage`, `sessionStorage` or IndexedDB. Reloading the tab returns to the seeded demo data. The exported card is the save (see "Explicit save-point model" above).

### Trust boundaries

1. **File import.** Any `.kiromc` handed to the app (drag-and-drop, file picker, Judge Sandbox) is untrusted until it passes the Clean Boot Protocol.
2. **File export.** Anything written outside the app goes through the safe export path, never the lossless snapshot serializer.
3. **Outbound network.** Only the optional Cloud AI path sends user text off the device.
4. **Native shell.** The scaffolded Tauri commands are the only route to the OS.

## 2. Implemented controls

### 2.1 Size cap before parsing

- `MAX_MEMORY_CARD_BYTES = 2 * 1024 * 1024` in `src/engine/memoryCard.ts`.
- `exceedsByteLimit()` measures UTF-8 bytes, not UTF-16 characters, with cheap length shortcuts before it encodes anything.
- It runs **before** `JSON.parse` in `inspectAndValidateImport()`, `inspectRawCardInput()` and `deserialize()`, and on the output of `exportEncryptedMemoryCard()`.
- Tested at exactly 2 MB (accepted) and 2 MB + 1 byte (rejected as `PAYLOAD_TOO_LARGE`).

### 2.2 Strict allowlist schemas

- `TaskItemSchema`, `SavedLinkSchema`, `CartridgeStateSchema`, `MemoryCardFileSchema` and `EncryptedMemoryCardSchema` in `src/types/bios.ts` are all Zod `.strict()`. Unknown keys fail validation instead of being silently stripped.
- The adversarial suite injects `cookies`, `accessToken`, `sessionId`, `authHeader`, `password` and an own-property `__proto__` at every nesting level and asserts rejection on both `inspectAndValidateImport()` and `deserialize()`.
- `cartridges` is a record keyed by the five-value `CartridgeIdSchema` enum, so an extra slot is rejected. A `superRefine` rejects a cartridge stored under the wrong key (for example a `gaming` cartridge under `coding`).
- `contentHash` and `parentHash` must be 64 lowercase hex characters.
- `localLaunchCmd` is an enum of `vscode | terminal | steam | browser`, not a free string.

### 2.3 Sanitize before hash on export

`exportSafeMemoryCard()` in `src/engine/memoryCard.ts`:

1. `projectCartridge()` copies only allowlisted fields, so in-memory extras never reach the file.
2. `sanitizeCartridges()` cleans URLs and scrubs secrets.
3. The SHA-256 `contentHash` is computed over the **sanitized** canonical payload.
4. The result is parsed with `MemoryCardFileSchema` before it is returned.

An exported card therefore verifies as exported, and the hash never commits to content that was removed. Hashing uses `canonicalStringify()`: keys sorted by UTF-16 code unit, tasks sorted by id with canonical-content tie-breaks, so key order and task order never change the hash.

### 2.4 Validate the original before sanitizing on import

`inspectAndValidateImport()` in `src/engine/memoryCard.ts`, in this order:

1. size cap
2. `JSON.parse` and strict schema validation
3. SHA-256 integrity of the **original** card. A mismatch is `INTEGRITY_FAILED`
4. sanitization with `stripLaunchCmd: true`
5. if sanitization changed anything, a new `contentHash` is issued and `parentHash` is set to the original `contentHash`, so the lineage records that the card was cleaned on import

The function is pure and never throws. The store only applies a card after the user confirms the Clean Boot preview, so a rejected or cancelled import leaves cartridges and rollback history unchanged (failure atomicity).

Conflict detection (`detectConflict()` in `src/engine/conflictResolver.ts`) runs on the sanitized card. If its hash differs from the local workspace and it does not descend from it, the user chooses Overwrite, Smart Merge or Cancel in State D. Overwrite and merge both push a rollback snapshot first.

### 2.5 URL sanitization (`sanitizeUrl()` in `src/engine/sanitizer.ts`)

- Only `http:` and `https:` survive. `javascript:`, `data:`, `file:`, `blob:`, `vbscript:` and `ftp:` links remove the link. (`SavedLinkSchema` accepts any parsable URL, so this removal is the control for dangerous schemes. A string that is not a URL at all fails the schema first and the import is rejected as `INVALID_SCHEMA`.)
- `user:pass@` userinfo, the whole query string, and the fragment are removed.
- One exception: on `youtube.com`, `www.youtube.com` and `m.youtube.com` with path `/watch`, the single parameter `v=` is kept when it matches `^[A-Za-z0-9_-]{11}$`.
- Clean URLs are returned byte for byte. Every change is reported in the `SanitizationReport` without the removed value.

### 2.6 Heuristic secret scrubbing (`scrubSecrets()` in `src/engine/sanitizer.ts`)

Replaces matches with `[REDACTED]` in scratchpads, resume-brief lines, task text and link labels. Recognized formats (`SECRET_RULES`):

- `Bearer` tokens, JWTs, `sk-` API keys, GitHub `gh[pousr]_` and `github_pat_` tokens, AWS `AKIA`/`ASIA` key ids, Google `AIza` keys, Slack `xox[baprs]-` tokens
- `key=value` pairs for password, secret, client secret, private key, API key and token variants (`KEY_VALUE_PATTERN`). Only `=` counts as a separator, so prose such as "token: refresh the page" is left alone.

Scrubbing is idempotent and reported per field.

### 2.7 Launch commands and links

- `localLaunchCmd` is stripped from every cartridge of an imported card (`sanitizeCartridge()` with `stripLaunchCmd: true`). An imported file can never choose which local application KIRO-BIOS starts.
- Nothing opens a saved link automatically. `launchCartridgeApp()` in `src/lib/runtime.ts` runs only from an explicit button click and uses `window.open(url, '_blank', 'noopener,noreferrer')`.
- On the scaffolded desktop shell, `launch_desktop_app` in `src-tauri/src/lib.rs` maps the four ids to fixed executables and calls `std::process::Command::new` with no shell interpolation. Any other id returns an error.

### 2.8 Optional encrypted cards (`src/engine/cryptoCard.ts`)

Web Crypto only, no dependencies.

| Property | Value |
| :--- | :--- |
| Cipher | AES-256-GCM, 128-bit tag |
| KDF | PBKDF2-SHA256 |
| Iterations | `PROD_PBKDF2_ITERATIONS = 600_000` by default. Envelope must be within `MIN_PBKDF2_ITERATIONS = 100_000` and `MAX_PBKDF2_ITERATIONS = 1_000_000`, integer only |
| Salt | `SALT_BYTES = 16`, fresh `crypto.getRandomValues` per export |
| IV | `IV_BYTES = 12`, fresh per export |
| Passphrase | NFKC-normalized, at least `MIN_PASSPHRASE_LENGTH = 8` characters, not whitespace-only |
| AAD | canonical JSON of `schemaVersion`, `kdf`, `cipher`, `iterations`, `slotName`, `exportedAt` |

- **Order.** `exportEncryptedMemoryCard()` calls `exportSafeMemoryCard()` first, so a locked file never contains anything an unlocked export would have removed.
- **Bounded work.** `inspectRawCardInput()` applies the size cap, then validates the envelope with `EncryptedMemoryCardSchema` (strict, iteration bounds, exact salt and IV lengths) **before** any key derivation. A hostile file cannot request 10⁹ iterations or downgrade to 1.
- **Authentication.** Editing the ciphertext, IV or salt, or any header field bound as AAD, fails decryption.
- **Fail closed.** Wrong passphrase and any tampering return the same `DECRYPTION_FAILED` result and message, so the error does not distinguish them. The store keeps the card locked, shows the error inline, and does not touch the workspace.
- **Decrypted cards are still untrusted.** The plaintext goes through `inspectAndValidateImport()`: strict schema, original SHA-256, sanitization, launch-command stripping, `parentHash` lineage. An envelope nested inside an envelope is rejected as an invalid card.
- **Passphrase handling.** The passphrase is never written to the store or to any file. The UI clears its React state copies as soon as the call starts.

### 2.9 Local Smart Extract by default; Cloud AI gated

- **Default.** `src/lib/localAgent.ts` (Local Smart Extract) produces task proposals and "Previously On..." briefs with deterministic rules in the browser. It makes no network calls. Its output passes through `scrubSecrets()`.
- **Cloud AI** (`api/agent/extract.ts`, `api/agent/brief.ts`) requires all three of: the deployment sets `CLOUD_AI_ENABLED === 'true'`, the deployment sets `OPENAI_API_KEY`, and the user switches Cloud AI on in the workspace (`cloudAiOptIn`, default `false`).
- `guard()` in `api/_guard.ts` runs in this order: POST only (405), kill switch (403), rate limit (429 with `Retry-After`), body cap `MAX_BODY_BYTES = 16 * 1024` (413).
- Rate limit: sliding window of `RATE_MAX_REQUESTS = 10` per `RATE_WINDOW_MS = 60_000` per client IP, at most 5,000 tracked IPs.
- Secrets are scrubbed in `src/lib/cloudAgent.ts` before the request and again on the server before anything is sent to the model provider. Model output is validated with Zod; only its text is used, and ids, dates and flags are generated server-side.
- Any failure (403, 404 on `npm run dev`, 429, 413, network error) falls back to Local Smart Extract.

## 3. Non-goals and limitations

- **Compromised endpoints are out of scope.** KIRO-BIOS does not defend against malware, infostealers, keyloggers, malicious browser extensions, or theft of browser session cookies. Keeping credentials out of the card avoids adding to that exposure; it does not reduce what the browser already holds.
- **Encryption covers the file, not the running app.** A locked `.kiromc` is protected at rest and in transit. Encryption does not protect the unlocked workspace in the DOM or the JS heap, rollback snapshots, the passphrase while it is typed, or a compromised device. JavaScript cannot guarantee that strings are wiped from memory; clearing references is hygiene, not a guarantee.
- **Envelope metadata is readable.** `slotName`, `exportedAt` and `iterations` are stored in clear (authenticated, not encrypted), and the ciphertext length reveals the approximate card size.
- **Secret scrubbing is heuristic.** It reduces accidental leakage and cannot guarantee detection. It misses unrecognized token formats, secrets split across lines, `password: hunter2`-style pairs (only `=` is treated as a separator), and secrets inside URL paths or hostnames (only userinfo, query and fragment are removed from URLs). Cartridge titles, `slotName` and task ids are schema-validated but not scrubbed. Review a card before sharing it.
- **Passphrase strength is on the user.** Eight characters is a floor, not a recommendation; PBKDF2 slows guessing but cannot make a weak passphrase strong. There is no recovery: a lost passphrase means the card cannot be opened.
- **Quick-Suspend is unencrypted.** `[Esc]` and the Suspend & Export Standard .kiromc button download a sanitized but **unencrypted** `.kiromc`. Encrypted export only happens when the user ticks "Encrypt with passphrase" in the Quick Menu.
- **Rate limiting is per instance.** The sliding window lives in each Vercel function instance's memory and is lost when instances recycle. It is a brake against bursts and loops, not a global quota. The client IP comes from `x-forwarded-for` / `x-real-ip`, which is reliable only behind a proxy that sets them, such as Vercel's edge. A hard limit needs a shared store or platform firewall rules.
- **Cloud AI sends data to a third party.** When it is enabled and opted in, scrubbed notes and task text leave the device and go to the model provider.
- **Body cap is enforced after platform parsing.** `guard()` checks `content-length` and the serialized parsed body. The Vercel runtime has already parsed the body by then, under its own platform limit.
- **No CSP on the web deployment.** `vercel.json` sets no security headers. A Content-Security-Policy exists only in the scaffolded `src-tauri/tauri.conf.json`. XSS defense on the web build rests on React's default escaping; the app does not use `dangerouslySetInnerHTML`.
- **Conflict handling is hash-based.** `detectConflict()` reports `HASH_MISMATCH` for any divergence that is not a direct descendant. `PARENT_MISMATCH` is declared but never produced. Smart Merge is a deterministic union (tasks by id, links by URL, scratchpad segments appended); it does not perform semantic three-way merges.
- **The desktop shell is unverified.** `src-tauri/` is a scaffold that has never been compiled or run (no `cargo check`), so its controls are design intent, not tested behavior.

## 4. Abuse cases and responses

| Abuse case | Response | Code |
| :--- | :--- | :--- |
| Card with injected `cookies` / `accessToken` / `__proto__` | `INVALID_SCHEMA`, workspace untouched | `MemoryCardFileSchema` (`.strict()`) |
| Card edited after hashing | `INTEGRITY_FAILED` | `inspectAndValidateImport()` |
| Valid card with a `javascript:` link or `?token=` query | Link removed, or query stripped; shown in the Clean Boot preview | `sanitizeUrl()` |
| Valid card that sets `localLaunchCmd` | Stripped on import | `sanitizeCartridge()` |
| 50 MB card | `PAYLOAD_TOO_LARGE` before `JSON.parse` | `exceedsByteLimit()` |
| Locked card claiming 10⁹ PBKDF2 iterations | `INVALID_SCHEMA` before key derivation | `EncryptedMemoryCardSchema` |
| Locked card with a flipped ciphertext byte or edited `slotName` | `DECRYPTION_FAILED`, stays locked | AES-GCM tag + AAD |
| Correctly encrypted card whose inner card is tampered | `INTEGRITY_FAILED` after decryption | `decryptAndInspectImport()` |
| Script hammering `/api/agent/*` | 403 by default; 429 per instance when enabled | `api/_guard.ts` |

You can trigger the tampered-card, dirty-card and locked-card cases from the Quick Menu's Judge Sandbox.
