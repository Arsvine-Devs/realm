---
name: realm-assets-catalog
description: Build and verify ARSVINE REALM's zero-version CAS media and catalog upload bundle for Platform webctl publish-manifest. Use for explicit asset maintenance.
---

# Realm Assets Catalog

[AI workflow index](../../../docs/ai/INDEX.md)

Follow [Media and Catalog](../../../docs/human/ASSETS.md) for workspace layout, CAS bundle build (`pnpm assets:build`), and Platform publication (`webctl publish-manifest realm <env>`). Run the asset build and runtime Catalog provider tests for release changes.

Production publication requires explicit authorization. Verify `/api/health/ready`, the active manifest revision pointer, and immutable `https://cdn.arsvine.com/cas/<sha256>.<ext>` URLs after publication. The shared music catalog is a Platform release input resolved via `@arsvine/sdk/media`.
