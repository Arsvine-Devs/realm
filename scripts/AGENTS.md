# scripts/

Scripts are local maintenance or asset-bundle tools, not application runtime modules.

- Use `scripts/assets/build.mjs` (`pnpm assets:build`) to build a zero-version CAS upload bundle (`dist/cas-bundle/{objects/,manifest.json}`) ready for Platform `webctl publish-manifest realm <env>`.
- Never write directly to host media directories from Realm scripts.
- Keep one-shot image/font/favicon tools independent when they have one clear responsibility.
- Read `docs/ai/API-REF.md` for current command names and `docs/human/OPERATIONS.md` for human procedures.
- A script that changes generated or external state must document its input, output, failure boundary, and safe verification path.
