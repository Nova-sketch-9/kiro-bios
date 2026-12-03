---
inclusion: always
---

# Spec-Driven Development Workflow

- Treat `.kiro/specs/prd.md`, `.kiro/specs/architecture.md`, and `.kiro/specs/design.md` as the single source of truth.
- Before implementing any new feature, verify it is **In Scope** in `prd.md` (do not add Slack, Notion OAuth, cloud databases, or mobile layouts).
- Keep the Judge Sandbox (`src/lib/seedData.ts`) pre-populated with realistic data across all 5 cartridges (`coding`, `studying`, `youtube`, `gaming`, `work`) plus the 1-click Judge Sandbox buttons inside the Quick Menu (**Operation: Resurrection Demo**, **Simulate Tampered Card**, **Test Locked Card (AES-256-GCM)**) so judges can trigger the Clean Boot Protocol and State D effortlessly.
- Never add `/.kiro` to `.gitignore`.
