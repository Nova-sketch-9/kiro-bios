# Technical Architecture: KIRO-BIOS

## 1. System Topology (Dual-Target: Tauri v2 Desktop + Vercel Web)

```text
+-------------------------------------------------------------------------+
|                    SHARED FRONTEND (Vite + React + TS)                  |
|  +-------------------------------+   +-------------------------------+  |
|  | 3D Viewport (R3F / Three.js)  |   | Spatial Console HUD (Tailwind)|  |
|  | - InstancedMesh Skyline       |   | - 5-Cartridge Sharp Ribbon    |  |
|  | - Cobalt/Crimson Mist Shader  |   | - State Modals (A/B/C/D)      |  |
|  | - Streaking Agent Orbs        |   | - Mouse + Keyboard Nav        |  |
|  +---------------+---------------+   +---------------+---------------+  |
|                  +-----------------+-----------------+                  |
|                                    |                                    |
|  +---------------------------------v---------------------------------+  |
|  |  Core State Machine (Zustand) + Web Audio Synth + Memory Engine   |  |
|  |  - Cartridge State Machine (IDLE -> BOOTING -> ACTIVE -> CORRUPT) |  |
|  |  - .kiromc Serializer, SHA-256 Hasher, Diff & Rollback Engine     |  |
|  +---------------------------------+---------------------------------+  |
|                                    |                                    |
|  +---------------------------------v---------------------------------+  |
|  |             Runtime Adapter (src/lib/runtime.ts)                  |  |
|  +----------------+---------------------------------+----------------+  |
+-------------------|---------------------------------|-------------------+
                    | (if isTauri())                  | (if Web Browser)
                    v                                 v
+-------------------------------------+  +--------------------------------+
|     TAURI v2 RUST SHELL (src-tauri) |  |   BROWSER SANDBOX ADAPTER      |
|  - launch_app(app_id) [Allowlisted] |  |  - IndexedDB / localStorage    |
|  - read_memory_card / write_card    |  |  - File Drag-Drop / Download   |
|  - get_system_telemetry (sysinfo)   |  |  - window.open() Tab Launcher  |
+-------------------------------------+  +--------------------------------+
                    |                                 |
                    +----------------+----------------+
                                     | HTTPS (JSON / SSE)
                    +----------------v----------------+
                    |  AI AGENT API (Vercel /api/*)   |
                    |  - /api/agent/extract (YT->Slot)|
                    |  - /api/agent/brief (Suspend)   |
                    |  - Zod Schema Validation        |
                    +---------------------------------+