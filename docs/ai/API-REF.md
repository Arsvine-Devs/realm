# AI API and ownership reference

[AI workflow index](./INDEX.md) | [Human documentation catalog](../INDEX.md)

## Application boundaries

| Area                                          | Owner                     |
| --------------------------------------------- | ------------------------- |
| Pages, layouts, metadata, Route Handlers      | `src/app/`                |
| Proxy and locale redirect                     | `src/proxy.ts`            |
| Domain UI/state/server/data                   | `src/features/<feature>/` |
| Stable cross-feature utilities and primitives | `src/shared/`             |
| Local maintenance and release CLIs            | `scripts/`                |
| Automated tests and fixtures                  | `tests/`                  |

## Important routes

This table is the canonical maintained list of current route methods. Human architecture and operations documents may explain responsibility or procedure, but should link here instead of maintaining a second method registry.

| Route                            | Method | Responsibility                                                       |
| -------------------------------- | ------ | -------------------------------------------------------------------- |
| `/api/health/live`               | GET    | Report process liveness via `@arsvine/sdk/health`                    |
| `/api/health/ready`              | GET    | Verify active CAS logical catalog via `@arsvine/sdk/runtime`         |
| `/api/hitokoto`                  | GET    | Return rate-limited, timeout-safe third-party text                   |
| `/api/grant-check`               | GET    | Read signed protected-post grant cookie                              |
| `/api/protected-verify`          | POST   | Verify TOTP via `runtime.totp`, rate-limit, issue signed grant       |
| `/api/post-variant`              | GET    | Return an authorized Markdown variant via `runtime.content`          |
| `/api/post-asset/[slug]/[id]`    | GET    | Stream an attachment via `runtime.content` after checking post grant |
| `/api/tweet-months`              | GET    | Return paginated tweet month groups via `runtime.content`            |
| `/api/visitor-stats`             | GET    | Return read-only telemetry visitor counts via `runtime.telemetry`    |
| `/api/assets/{home,links,works}` | GET    | Read public CAS-resolved Catalog sections via `runtime.catalog`      |
| `/api/assets/collections/[slug]` | GET    | Read paginated CAS-resolved collection assets via `runtime.catalog`  |

Route files adapt `Request`/`Response`; feature server modules own validation and domain work.

## Quality commands

```bash
pnpm site:validate
pnpm archgate
pnpm format:check
pnpm docs:check
pnpm maintenance:check
pnpm env:check
pnpm lint
pnpm typecheck
pnpm quality
pnpm test
pnpm build
pnpm check
```

## Asset commands

See [Media and Catalog](../human/ASSETS.md) for the CAS bundle build and Platform `webctl publish-manifest` publication commands.

## Configuration sources

- Plugin manifest and Platform capability contract: `site.yaml`
- Local/dev environment examples and contract: `.env.example`, `config/env-contracts.json`
- Runtime site identity, service origins, and shared font URLs: `config/site-config.mjs` and `src/shared/config/site.ts`
- Runtime locale registry: `src/app/i18n/data.ts`
- Catalog source manifests: `src/features/*/contracts/source-manifest.json`
- Dependency overrides and patches: `pnpm-workspace.yaml`, `patches/`

## Platform runtime and topology configuration

- Fixed core origins (`cdn`, `auth`, `content`, `console`, `dl`, `status`, `api`) and CAS/surface constants come from `@arsvine/sdk/topology` and `@arsvine/sdk/media`; site origins resolve via `siteOrigin()` in `config/site-config.mjs`.
- Server-only capabilities (`rateLimit`, `catalog`, `content`, `telemetry`, `secrets`, `totp`) connect exclusively through `@arsvine/sdk/runtime` (`src/shared/server/runtime.ts`) over the Platform-injected UDS (`ARS_RUNTIME_SOCKET`) or loopback dev gateway (`ARS_RUNTIME_URL`).
- Brand footer surface (`/_a/mark.svg`, `/_a/theme.css`) mounts via `@arsvine/web-kit/surface`; visitor telemetry counting happens at the Platform `/_a/mark.svg` carrier rather than direct database writes from Realm.
