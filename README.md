# *opencode-local-provider* OpenCode Plugin

OpenCode plugin that adds a single `local` provider with runtime model detection for local OpenAI-compatible servers.

It currently supports the following local backends:
- Ollama
- LM Studio
- llama.cpp server
- vLLM
- Exo
- llama-swap
- oMLX
- MLX-VLM

Instead of creating one provider per server, this plugin keeps one `local` provider and lets you register multiple named targets. Each target is probed at runtime, and its currently loaded models are exposed automatically.

## Features

- Adds a `local` provider to OpenCode
- Supports multiple local URLs under one provider
- Includes supported default `127.0.0.1` targets automatically
- Detects loaded models at runtime
- Routes each model to the correct target URL
- oMLX Bearer key supported via `provider.local.options.apiKey`
- Declared options come from `opencode.json`; auth-added targets persist in plugin storage

## Example

https://github.com/user-attachments/assets/8693fd22-c311-4cb4-913b-93d5a531b23c

## Install

```bash
opencode plugin --global opencode-local-provider
```

OpenCode will install the package and update the config for you.

## OpenCode V2

The plugin loads on OpenCode 1 and OpenCode 2 from the same install: the
default export carries the V2 `setup` function alongside the V1 `server` hook
bundle.

Behavior notes:

- Targets added through "Add Custom Target" persist in plugin storage on V2 and
  in the global config on V1; declared `provider.local.options` still comes
  from `opencode.json`.
- Models re-probe on config and credential changes; the registry may take
  ~30-45s to converge after a service start.
- oMLX accepts a Bearer key via `provider.local.options.apiKey`.
- Manual install from a checkout: symlink the built repo into
  `~/.config/opencode/plugins/<name>/` (auto-discovered). `opencode plugin add`
  takes npm or Git specifiers, not filesystem paths.

## Provider Setup

Default targets are enabled automatically for these backends and ports:

- Ollama: `http://127.0.0.1:11434`
- LM Studio: `http://127.0.0.1:1234`
- llama.cpp: `http://127.0.0.1:8080`
- vLLM: `http://127.0.0.1:8000`
- Exo: `http://127.0.0.1:52415`
- llama-swap: `http://127.0.0.1:8080`
- oMLX: `http://127.0.0.1:8000`
- MLX-VLM: `http://127.0.0.1:8000`

If your local providers do not need auth, you can start using the `local` provider immediately.

**Note: if oMLX has API authentication enabled in the web app settings, set a Bearer key via `provider.local.options.apiKey`; with auth disabled no key is needed.**

**Note: only oMLX uses an API key today; other backends need none.**

## Custom Targets

If you need non-default hosts or ports, add an explicit target through the
"Add Custom Target" form in the provider settings. It asks for:

- a target ID, like `studio` or `remote-ollama`
- the local provider URL

The plugin probes the URL, detects its kind, and stores the target in plugin
storage.

You can also add explicit targets manually in config if needed:

```json
{
  "provider": {
    "local": {
      "name": "Local Provider",
      "options": {
        "includeDefaults": true,
        "targets": {
          "studio": {
            "url": "http://192.168.1.10:1234/v1",
            "kind": "lmstudio"
          }
        }
      }
    }
  }
}
```

Explicit targets override the built-in defaults when they use the same ID.
The CLI custom-target method is the supported way to add explicit targets without editing config directly.

## Resulting Config

Explicit targets can also be declared directly in `opencode.json` under the `local` provider:

```json
{
  "provider": {
    "local": {
      "name": "Local Provider",
      "options": {
        "includeDefaults": true,
        "targets": {
          "studio": {
            "url": "http://127.0.0.1:1234/v1",
            "kind": "lmstudio"
          }
        }
      }
    }
  }
}
```

With `includeDefaults: true`, the built-in default `127.0.0.1` targets are also checked at runtime even though they are not written into config.

**Note: only oMLX uses an API key today; other backends need none.**

## How Models Appear

Models are discovered dynamically from each configured target. For most backends only **loaded** models appear; oMLX is the exception — it loads models on demand, so its full llm/vlm inventory is listed.

To avoid collisions, model IDs are prefixed with the target ID:

- `ollama/llama3.2`
- `studio/qwen2.5-coder`

Each generated model keeps its own target URL internally, so requests go to the correct backend.

## Notes

- Model detection is runtime-based, not static
- If loaded models change in your local server, OpenCode will see the updated list on the next provider refresh
- Built-in default `127.0.0.1` targets are enabled unless you set `includeDefaults` to `false`
- Only oMLX uses an API key (Bearer via `provider.local.options.apiKey`)

## Development

Build the plugin:

```bash
bun run build
```

Run the provider integration suite:

```bash
bun run test:providers
```

Run a single provider suite:

```bash
PROVIDER_SUITE=ollama bun run test:providers
```

Notes:

- The suite starts provider containers for `ollama`, `lmstudio`, `llamacpp`, `vllm`, `exo`, `llamaswap`, `omlx`, and `mlxvlm` from `tests/docker/compose.providers.yml`.
- The Bun test runner talks to each service over the Docker Compose network using each container's internal IP. It does not require publishing ports to the host.
- The first run can be slow because the containers may need to download model assets, LM Studio bootstraps its headless runtime at startup, and Exo warms models to a real ready state before the suite proceeds.
- CI runs the same suite per provider via `.github/workflows/provider-tests.yml`.
- If you change provider models or startup behavior, update `tests/docker/compose.providers.yml` and the Bun orchestration helpers in `tests/docker/` instead of duplicating those details here.

Install it locally in OpenCode from a checkout: build, then symlink the repo
into `~/.config/opencode/plugins/` (auto-discovered).

## License

MIT
