# Asset Catalog boundary

- `catalogKey` and source manifests are stable application inputs. Hashed logical paths and CAS digests belong to generated bundle output (`dist/cas-bundle/`).
- Runtime catalog reads go exclusively through `@arsvine/sdk/runtime` (`runtime.catalog.{pointer,entries,readPrivate}`) with zero `node:fs` imports, and map public keys to immutable `https://cdn.arsvine.com/cas/<sha256>.<ext>` URLs via `@arsvine/sdk/media` `casUrl()`.
- Never expose private CAS entries as public URLs; fail fast if a catalog section references a private or missing manifest entry.
- Catalog failure must remain distinguishable from an empty valid Catalog at `/api/assets/*` and `/api/health/ready`, while `getStaticCatalogAssets()` degrades cleanly to `{}` on `NotProvisionedError` during static build and unprovisioned local dev.
- Publication goes through Platform `webctl publish-manifest realm <env>`; Realm never writes directly to host media directories.
- Read `docs/human/ASSETS.md` for the CAS build and publication workflow.
