# AGENTS.md

OpenCode plugin (Bun + TypeScript, ESM) that adds a single `local` provider. It probes local OpenAI-compatible servers (Ollama, LM Studio, llama.cpp, vLLM, Exo, llama-swap, oMLX, MLX-VLM) at runtime and exposes only their currently loaded models as `local/<target>/<model>`.

## Commands

```bash
bun install                              # use bun, not npm (both lockfiles exist)
bun run build                            # bundle src/index.ts -> dist/ (esm, target bun)
bun run typecheck                        # runs `bun tsc --noEmit`
bun test ./tests/unit                    # fast unit tests, no Docker
PROVIDER_SUITE=ollama bun run test:providers   # single-backend Docker suite
bun run test:providers                   # all 8 backend suites (slow first run)
bun test ./tests/opencode.models.test.ts # opencode-in-Docker integration test
bun test ./tests                         # everything (requires Docker)
```

There is no lint or formatter config; `typecheck` + tests are the bar.

## Architecture

- Entry: `src/index.ts` exports a `PluginModule` `{ id, server: LocalProviderPlugin }`.
- `src/plugin.ts`: the `config` hook probes every target and injects discovered models into `cfg.provider.local`; the `auth` method "Add Custom Target" probes a URL, detects its kind, and saves the target into OpenCode global config.
- `src/config.ts`: merges configured targets with built-in `127.0.0.1` defaults unless `includeDefaults: false`. Contains the v1→v2 SDK shim: it creates the v2 client reusing the harness's v1 client fetch/headers (via `_client.getConfig()`).
- `src/providers/*.ts`: one file per backend implementing `ProviderImpl { detect, probe }` with zod schemas. `detect` runs sequentially in `supportedProviders` order; first match wins.
- `src/models.ts`: builds model entries; each model carries its own `api.url` so requests route to the right backend, and preserves prior user overrides from config (`prev`).
- `src/v2.ts`: V2 `setup` lifecycle (port of the global-config shim). Structural `PluginContextV2` types on purpose — published `@opencode-ai/plugin/v2/promise` types lag the host (no `provider`/`storage`/`event`). Default export is dual: `{ id, server, setup }`; V1 loaders read `server`, V2 loaders read `setup`.
- V2 target merge: `mergeV2Configured` (declared + auth-stored, stored wins) feeds `getProviderTargets` (built-in defaults) — V1 semantics over the V2 declaration site.
- Adding a backend: new file in `src/providers/`, then register in `KINDS` (`src/types.ts`), `supportedProviders` + `supportedProviderDefaultURLs` (`src/providers/index.ts`), and add a compose service + entrypoint in `tests/docker/`.

## Conventions and gotchas

- Every HTTP call uses `AbortSignal.timeout(1000)` — probes must stay ~1s fast.
- URL normalization lives in `src/url.ts`: `baseURL()` appends `/v1`, `rootURL()` strips it. Store/compare URLs through those.
- Model ids are `<target>/<model>`; only loaded models appear (runtime probe, not static catalog) — oMLX excepted: full llm/vlm inventory, since it loads on demand.
- API key auth: oMLX takes a Bearer key via `provider.local.options.apiKey` (threaded through `probe()` opts); other backends need none. Targets record the kind detected at save time.
- Plugin state goes to OpenCode **global** config, not project-local config (V1). On V2 there is no config write: declared options are read from `~/.config/opencode/opencode.json` directly (the registry can be cold during a reload), and auth-added targets persist in `ctx.storage` under key `targets`.
- V2 identity overrides (name, family, headers, body, enabled) survive rebuilds through the in-process `lastBuilt` cache — the transform editor sees source definitions only.
- V2 provider package name is `PACKAGE` (`@opencode/ai/providers/openai-compatible`), not the V1 `OPENAI_COMPATIBLE_NPM`.
- Host verification on OpenCode 2: symlink the repo into `~/.config/opencode/plugins/`, then `opencode api get /api/provider/local` and `opencode models`; grep the log for `failed to load plugin`.
- Docker tests talk to containers over the compose network via internal IPs (no published ports); `ComposeEnvironment` (`tests/docker/compose.ts`) uses a random `COMPOSE_PROJECT_NAME` per run.
- Provider model/startup changes belong in `tests/docker/compose.providers.yml` and `tests/docker/` helpers, not duplicated in the README.
- Commits: conventional prefixes (`fix:`, `refactor:`, `ci:`, `test:`, `perf:`). Version bump = edit `package.json` version, commit `bumped version X.Y.Z`, tag `vX.Y.Z`.
- Release: pushing a `v*` tag triggers `.github/workflows/publish.yml` (build + `npm publish --provenance`).
- Fork PRs skip the provider-tests job (unauthenticated GHCR cache push).
- Manual testing in OpenCode: build, then `opencode plugin $PWD` from the repo root.