---
name: bbm-project
description: Use when changing BBM studio site, admin, CRM, payments, Supabase, UI copy, or visual design, including Ukrainian copy, brand colors, analytics, feature flags, migrations, tests, or mobile screenshots.
---

# BBM project rules

These rules apply to every coding task in this repository. When a vendored design skill suggests a different palette, type, radius, shadow, or gradient, follow this skill.

## Copy and brand

- Write user-facing UI copy in Ukrainian.
- Use the brand palette: `#351D13`, `#70872C`, `#FFF1EA`, `#FFFFFF`, `#CDAA8E`.
- Use Fixel and Martian Mono.
- Use square corners. Do not add shadows or gradients.

## Product constraints

- Do not add Google Analytics, Meta Pixel, or similar third-party trackers.
- Payments are stubs for now. Keep checkout and bot payment flows as stubs unless the task explicitly replaces that stub.
- CRM v2 stays behind `crm_v2_enabled` and `crm_v2_testers`. Do not turn the global flag on for everyone as part of unrelated work.

## Database and git

- Never apply production Supabase migrations from an agent.
- Never merge to `master` from an agent.
- Schema changes belong in new files under `supabase/migrations/` only.

## Verification

- `npm test` must pass before the work is treated as done.
- After UI changes, take Playwright screenshots at 390px width and inspect them.
