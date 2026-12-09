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

- Entry: `src/index.ts` exports the dual-shape plugin `{ id, server, setup }` — V1 loaders read `server` (`src/v1.ts`: config-hook model injection + auth target adoption into global config), V2 loaders read `setup` (`src/v2.ts`) — and re-exports the package API (constants, probe, types, url, v2 internals incl. `validID`, target parsing, providers).
- `src/config.ts`: parses declared targets and merges configured targets with built-in `127.0.0.1` defaults unless `includeDefaults: false`.
- `src/providers/*.ts`: one file per backend implementing `ProviderImpl { detect, probe }` with zod schemas. `detect` runs sequentially in `supportedProviders` order; first match wins.
- `src/v2.ts`: the V2 `setup` lifecycle — target collection, provider/integration transforms, "Add Custom Target" adoption, and the debounced refresh loop. Structural `PluginContextV2` types on purpose — published `@opencode-ai/plugin/v2/promise` types lag the host (no `provider`/`storage`/`event`).
- Target merge: `mergeV2Configured` (declared + auth-stored, stored wins) feeds `getProviderTargets` (built-in defaults).
- Adding a backend: new file in `src/providers/`, then register in `KINDS` (`src/types.ts`), `supportedProviders` + `supportedProviderDefaultURLs` (`src/providers/index.ts`), and add a compose service + entrypoint in `tests/docker/`.

## Conventions and gotchas

- Every HTTP call uses `AbortSignal.timeout(1000)` — probes must stay ~1s fast.
- URL normalization lives in `src/url.ts`: `baseURL()` appends `/v1`, `rootURL()` strips it. Store/compare URLs through those.
- Model ids are `<target>/<model>`; only loaded models appear (runtime probe, not static catalog) — oMLX excepted: full llm/vlm inventory, since it loads on demand.
- API key auth: oMLX takes a Bearer key via `provider.local.options.apiKey` (threaded through `probe()` opts); other backends need none. Targets record the kind detected at save time.
- Plugin state: V1 writes adopted targets to global config; V2 has no config write — declared options are read from `~/.config/opencode/opencode.json` directly (the registry can be cold during a reload), and auth-added targets persist in `ctx.storage` under key `targets`.
- V2 identity overrides (name, family, headers, body, enabled) survive rebuilds through the in-process `lastBuilt` cache — the transform editor sees source definitions only.
- Provider package name: `PACKAGE` (`@opencode/ai/providers/openai-compatible`) on V2; `OPENAI_COMPATIBLE_NPM` (`@ai-sdk/openai-compatible`) on V1.
- Host verification on OpenCode 2: symlink the repo into `~/.config/opencode/plugins/`, then `opencode api get /api/provider/local` and `opencode models`; grep the log for `failed to load plugin`.
- Docker tests reach containers through published host ports (`serviceURL` inspects the random HostPort — VM-backed docker hosts do not route container subnet IPs); `ComposeEnvironment` (`tests/docker/compose.ts`) uses a random `COMPOSE_PROJECT_NAME` per run. The omlx service sets `OMLX_API_KEY` (oMLX requires a key when binding non-loopback), and the omlx suite threads it through `probe()` opts.
- Provider model/startup changes belong in `tests/docker/compose.providers.yml` and `tests/docker/` helpers, not duplicated in the README.
- Commits: conventional prefixes (`fix:`, `refactor:`, `ci:`, `test:`, `perf:`). Version bump = edit `package.json` version, commit `bumped version X.Y.Z`, tag `vX.Y.Z`.
- Release: pushing a `v*` tag triggers `.github/workflows/publish.yml` (build + `npm publish --provenance`).
- Fork PRs skip the provider-tests job (unauthenticated GHCR cache push).