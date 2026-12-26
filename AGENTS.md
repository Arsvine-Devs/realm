# ARSVINE REALM — AI entrypoint

ARSVINE REALM is a Next.js 16 App Router portfolio and blog plugin mounted on Arsvine Platform via `site.yaml`, `@arsvine/sdk`, `@arsvine/config`, and `@arsvine/web-kit`.

## Branch and delivery

- Default branch is `master` (linear history). Develop on `dev/<topic>` and integrate via PR.
- The default branch is the deploy target. Production promotion and CAS manifest publication require explicit user authorization.
- Prefer squash merge. Do not rewrite shared default-branch history.

## Authority and scope

- Read the relevant installed Next.js guide in `node_modules/next/dist/docs/` before framework changes. Use the project Next DevTools MCP connection with `pnpm dev` to inspect routes, errors, and browser logs.
- Read `docs/ai/INDEX.md` for AI task routing and `docs/INDEX.md` for human documentation.
- Read the nearest scoped `AGENTS.md` before editing scripts, assets, protected blog code, or navigation.
- Preserve required semantics and optimize expected total cost. Do not expand scope because a future use is imaginable.
- Existing code, tests, migration notes, and generated output have no automatic preservation privilege. Keep them only when they protect a current contract or materially reduce recurring cost.
- Local checks are local evidence. Do not claim external publication, production availability, cross-platform verification, or independent review from them.

## Hard boundaries

1. Use App Router routes under `src/app/`. Develop with `next dev` and package standalone releases through `site.yaml` (`build.preset: next`) and `arsvine-site pack`.
2. Internal navigation uses `useTransition().navigateTo()` or `switchLocale()`; do not bypass transition choreography with direct `router.push()`.
3. Locale resolution is `NEXT_LOCALE` cookie, then `Accept-Language`, then `zh-CN`. Do not use IP geolocation for language or authorization.
4. Keep locale data in the static registry. Do not reintroduce dynamic locale loading or the `reading-time` dependency.
5. Protected post bodies must remain runtime-gated and absent from unauthorized static props/RSC payloads. Preserve the XState invoked-actor cancellation behavior.
6. Site source under `src/` must satisfy `arsvine-site archgate --mode plugin-boundary` with 0 violations: no direct imports of `pg`, `ioredis`, `dotenv`, `node:fs`, `node:fs/promises`, or raw `process.env` reads other than literal `process.env.NODE_ENV`. Use `@arsvine/sdk/runtime`, `@arsvine/sdk/media`, `@arsvine/sdk/topology`, `@arsvine/sdk/env`, `@arsvine/sdk/health`, and `@arsvine/web-kit/surface`.
7. Keep local media workspaces, generated `dist/cas-bundle/` output, and runtime credentials outside Git. Build CAS bundles with `pnpm assets:build` and publish through Platform `webctl publish-manifest realm <env>`.

## Pre-cutover plugin SOP

Before cutting production traffic to the Platform plugin build:

1. Query legacy visitor baseline from the standalone Realm PostgreSQL database: `SELECT total_visitors FROM arsvine_visitor_totals WHERE id = TRUE;`
2. Import the baseline into Platform telemetry: `webctl import-visitor-baseline realm production <count>`
3. Build the zero-version CAS upload bundle (`pnpm assets:build`) and publish it through Platform: `webctl publish-manifest realm production <bundle-manifest.json>`
4. Deploy the Realm plugin release and verify `/api/health/ready`, `/api/visitor-stats`, protected post unlock, and CAS media delivery.
5. Decommission the standalone Realm PostgreSQL database.

## Commands

```bash
pnpm dev
pnpm site:validate
pnpm archgate
pnpm lint
pnpm typecheck
pnpm test
pnpm build
pnpm docs:check
pnpm check
```

Use the narrowest check that can falsify the current change, then run the full relevant gate before handoff. For visual or interaction changes, manually verify desktop/mobile layout, transitions, protected blog gates, music behavior, hash navigation, and cursor cleanup.

Keep scope-specific hard constraints in scoped `AGENTS.md`, procedure and recovery workflows in Skills, current non-obvious traps in `docs/ai/GOTCHAS.md`, and human rationale in the relevant `docs/human/` document. Do not copy a complete procedure across these surfaces.

## High-risk routing

- General AI workflow: `docs/ai/PLAYBOOK.md` and `docs/ai/COOKBOOK.md`.
- Current invariants: `docs/ai/GOTCHAS.md`.
- Routes, environment variables, scripts, and ownership: `docs/ai/API-REF.md`.
- Media work: `scripts/AGENTS.md`, `src/features/assets/AGENTS.md`, and `docs/human/ASSETS.md`.
- Protected blog work: `src/features/blog/AGENTS.md` and `$realm-protected-content`.
- Navigation work: `src/features/navigation/AGENTS.md`.
- Whole-repository maintenance review: `$realm-maintenance-audit`.
