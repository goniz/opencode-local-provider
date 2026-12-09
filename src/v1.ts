import type { Plugin } from "@opencode-ai/plugin"
import type { Provider } from "@opencode-ai/sdk/v2"

import { LOCAL_PROVIDER_ID, LOCAL_PROVIDER_NAME, OPENAI_COMPATIBLE_NPM } from "./constants"
import {
  getConfiguredTargets,
  getProviderApiKey,
  getProviderTargets,
  saveProviderTarget,
  type ProviderLike,
} from "./config"
import { buildConfig } from "./models"
import { probe } from "./probe"
import { trimURL } from "./url"
import { validID } from "./v2"

async function probeModels(provider?: Pick<Provider, "options" | "models">) {
  const list = getProviderTargets(provider)
  if (!Object.keys(list).length) return {}

  const all = await Promise.all(
    Object.entries(list).map(async ([id, item]) => {
      try {
        const found = await probe(item.url, item.kind, { apiKey: getProviderApiKey(provider) })
        return buildConfig(id, item.url, found.models, (provider?.models ?? {}) as Record<string, never>)
      } catch {
        return {}
      }
    }),
  )

  return Object.assign({}, ...all)
}

// V1 loader surface: the `config` hook injects probed models into the
// resolved config, the `auth` method adopts custom targets into global config.
export const LocalProviderPluginV1: Plugin = async (ctx) => {
  return {
    config: async (cfg) => {
      cfg.provider ??= {}
      const provider = cfg.provider[LOCAL_PROVIDER_ID] ?? {}
      const list = getConfiguredTargets(provider as ProviderLike)
      const options = {
        ...provider.options,
        includeDefaults: provider.options?.includeDefaults ?? true,
        targets: list,
      }
      delete options.baseURL
      cfg.provider[LOCAL_PROVIDER_ID] = {
        ...provider,
        name: provider.name ?? LOCAL_PROVIDER_NAME,
        npm: provider.npm ?? OPENAI_COMPATIBLE_NPM,
        options,
        models: await probeModels({
          options,
          models: (provider as Provider).models,
        }),
      }
    },
    auth: {
      provider: LOCAL_PROVIDER_ID,
      methods: [
        {
          type: "api",
          label: "Add Custom Target",
          prompts: [
            {
              type: "text",
              key: "target",
              message: "Enter a target ID",
              placeholder: "studio",
              validate(value) {
                if (!value) return "Target ID is required"
                if (!validID(value)) return "Use lowercase letters, numbers, - or _"
              },
            },
            {
              type: "text",
              key: "baseURL",
              message: "Enter your local provider URL",
              placeholder: "http://192.168.1.10:1234",
              validate(value) {
                if (!trimURL(value ?? "")) return "URL is required"
              },
            },
          ],
          async authorize(input = {}) {
            const id = input.target?.trim() ?? ""
            const raw = trimURL(input.baseURL ?? "")
            try {
              if (!id || !validID(id) || !raw) {
                throw new Error("Invalid target ID or URL")
              }

              const result = await probe(raw)
              const kind = result.kind
              await saveProviderTarget(ctx.serverUrl, ctx.client, id, raw, kind)

              return {
                type: "success" as const,
                provider: LOCAL_PROVIDER_ID,
                key: "",
              }
            } catch {
              return { type: "failed" as const }
            }
          },
        },
      ],
    },
  }
}