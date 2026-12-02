---
inclusion: always
---

# KIRO-BIOS Engineering Standards

## Stack & Dual-Target Rule
- Frontend: Vite + React 18+ + TypeScript (strict mode) + Tailwind CSS + Zustand + React Three Fiber (`@react-three/fiber`, `@react-three/drei`, `@react-three/postprocessing`).
- Native Shell: Tauri v2 (Rust) in `src-tauri/`.
- **NEVER** import `@tauri-apps/api` directly inside React components. All native calls MUST go through `src/lib/runtime.ts`, which checks `isTauri()` and provides a full working browser fallback so the Vercel web deployment works identically for judges.

## Rust & Security Constraints
- Keep `src-tauri/src/lib.rs` lean and idiomatic.
- `launch_desktop_app` MUST match against a hardcoded allowlist (`"vscode"`, `"terminal"`, `"steam"`, `"browser"`). Never pass raw user strings to a shell executor.
- Always return `Result<T, String>` from Tauri commands for clean frontend error handling.

## Memory Card Integrity & Property-Based Testing
- All `.kiromc` serialization, hashing, and conflict resolution MUST live in pure, side-effect-free TypeScript functions inside `src/engine/`.
- Validate all imported `.kiromc` files and AI API responses with **Zod** before updating Zustand state.
- Any change to `src/engine/` must pass `vitest` including `fast-check` Property-Based Tests verifying:
  1. Round-trip serialization fidelity.
  2. Lossless, duplicate-free Smart Merge.
  3. Bounded, finite 3D skyline heights.

## Three.js Performance
- Render the monolith skyline with a single `THREE.InstancedMesh` (never map 50+ individual `<mesh>` components with separate materials).
- Keep post-processing lightweight (`Bloom` + `Vignette` only) to maintain 60fps on integrated laptop GPUs.
