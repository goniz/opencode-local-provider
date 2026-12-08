import { readFileSync } from "node:fs"
import { homedir } from "node:os"

import { getProviderTargets, parseTargets } from "./config"
import {
  DEFAULT_CONTEXT,
  DEFAULT_OUTPUT,
  LEGACY_TARGET_ID,
  LOCAL_PROVIDER_ID,
  LOCAL_PROVIDER_NAME,
} from "./constants"
import { probe } from "./probe"
import type { LocalModel, LocalTarget } from "./types"
import { baseURL, trimURL } from "./url"

// V2 core names the provider package itself.
export const PACKAGE = "@opencode/ai/providers/openai-compatible"
export const STORAGE_KEY = "targets"
export const PROBE_TIMEOUT_MS = 5000

// Target IDs from the "Add Custom Target" form.
export function validID(value: string) {
  return /^[a-z0-9][a-z0-9-_]*$/.test(value)
}

// Structural V2 context: the published @opencode-ai/plugin v2 types lag the
// host runtime (no provider/storage/event domains), so this mirrors what
// opencode v2.4.5 actually provides. Revisit when published types catch up.
export type V2Model = {
  id: string
  modelID: string
  providerID: string
  name: string
  family?: string
  capabilities: {
    tools: boolean
    input: string[]
    output: string[]
    temperature: boolean
  }
  variants: unknown[]
  time: { released: number }
  cost: Array<{ input: number; output: number; cache: { read: number; write: number } }>
  status: string
  enabled: boolean
  limit: { context: number; output: number }
  settings: Record<string, unknown> & { baseURL: string; target: string }
  headers?: Record<string, string>
  body?: unknown
}

type ProviderRecordV2 = {
  data?: { settings?: Record<string, unknown> }
  settings?: Record<string, unknown>
}

export type ProviderEditorV2 = {
  get(providerID: string): ProviderRecordV2 | undefined
  add(provider: {
    info: {
      id: string
      name: string
      activation: string
      package: string
      integrationID: string
      settings: Record<string, unknown>
    }
    models: V2Model[]
  }): void
  update(providerID: string, mutate: (provider: Record<string, unknown>) => void): void
  models: { set(providerID: string, models: V2Model[]): void }
}

type ConnectionV2 = Record<string, unknown>
type CredentialV2 = { metadata?: Record<string, unknown> }

type IntegrationEditorV2 = {
  method: {
    update(method: {
      integrationID: string
      method: {
        type: "key"
        label: string
        form: Array<{ type: "string"; key: string; title: string; description: string; required: boolean }>
      }
    }): void
  }
}

export type PluginContextV2 = {
  options: Record<string, unknown>
  provider: {
    get(input: { providerID: string }): Promise<ProviderRecordV2 | undefined>
    transform(callback: (editor: ProviderEditorV2) => void | Promise<void>): Promise<unknown>
    reload(): Promise<void>
  }
  storage: {
    get<T = unknown>(key: string): Promise<T | undefined>
    set(key: string, value: unknown): Promise<void>
  }
  integration: {
    transform(callback: (editor: IntegrationEditorV2) => void | Promise<void>): Promise<unknown>
    connection: {
      active(integrationID: string): Promise<ConnectionV2 | undefined>
      resolve(connection: ConnectionV2): Promise<CredentialV2 | undefined>
      status(input: {
        integrationID: string
        connection: ConnectionV2
        status?: { status: string; message: string }
      }): Promise<void>
    }
  }
  event: {
    subscribe(input: {
      types: string[]
      signal: AbortSignal
    }): AsyncIterable<{ type: string; data?: { integrationID?: string } }>
  }
}

export function buildModel(target: string, url: string, item: LocalModel, prev?: V2Model): V2Model {
  const context = item.context > 0 ? item.context : DEFAULT_CONTEXT
  const vision = item.vision === true || prev?.capabilities?.input?.includes("image") === true
  return {
    id: `${target}/${item.id}`,
    modelID: item.id,
    providerID: LOCAL_PROVIDER_ID,
    name: prev?.name ?? `${item.id} (${target})`,
    ...(prev?.family ? { family: prev.family } : {}),
    capabilities: {
      tools: item.toolcall === true,
      input: vision ? ["text", "image"] : ["text"],
      output: ["text"],
      temperature: prev?.capabilities?.temperature ?? true,
    },
    variants: [],
    time: { released: prev?.time?.released ?? 0 },
    cost: [{ input: 0, output: 0, cache: { read: 0, write: 0 } }],
    status: "active",
    enabled: prev?.enabled ?? true,
    limit: { context, output: Math.min(context, DEFAULT_OUTPUT) },
    settings: { ...(prev?.settings ?? {}), baseURL: url, target },
    ...(prev?.headers ? { headers: prev.headers } : {}),
    ...(prev?.body ? { body: prev.body } : {}),
  }
}

// getConfiguredTargets semantics over the V2 declaration site: declared
// targets, then auth-stored ones (stored wins), legacy baseURL only when
// nothing else is configured. Built-in defaults are layered on later by
// getProviderTargets.
export function mergeV2Configured(
  declared: Record<string, unknown>,
  stored: Record<string, unknown>,
): Record<string, LocalTarget> {
  const configured = { ...parseTargets(declared?.targets), ...parseTargets(stored) }
  if (!("targets" in (declared ?? {})) && !Object.keys(configured).length && typeof declared?.baseURL === "string" && declared.baseURL) {
    configured[LEGACY_TARGET_ID] = { url: baseURL(declared.baseURL) }
  }
  return configured
}

// The declaration site: the global config file. A plugin-directory reload runs
// setup while the provider registry is still cold, so the registry cannot be
// the sole source; the file is always readable. The watcher can fire mid-write,
// so settle briefly and retry past partial content.
async function configLocalOptions(): Promise<Record<string, unknown>> {
  const path = `${homedir()}/.config/opencode/opencode.json`
  for (let attempt = 0; attempt < 5; attempt++) {
    if (attempt === 0) await new Promise((resolve) => setTimeout(resolve, 50))
    try {
      const options = JSON.parse(readFileSync(path, "utf8"))?.provider?.local?.options
      return options && typeof options === "object" ? (options as Record<string, unknown>) : {}
    } catch {
      await new Promise((resolve) => setTimeout(resolve, 25 * (attempt + 1)))
    }
  }
  return {}
}

function withTimeout<T>(promise: Promise<T>): Promise<T | null> {
  return Promise.race([
    promise.catch(() => null),
    new Promise<null>((resolve) => setTimeout(() => resolve(null), PROBE_TIMEOUT_MS)),
  ])
}

type CapturedTarget = { id: string; url: string; models: LocalModel[] }

export async function setupV2(ctx: PluginContextV2): Promise<() => void> {
  // Probe results captured at setup/refresh time; the transform callback is
  // synchronous and replays them (the documented V2 pattern for async data).
  let captured: { entries: CapturedTarget[]; configured: Record<string, LocalTarget>; apiKey?: string } = {
    entries: [],
    configured: {},
  }

  async function collect() {
    let settings: Record<string, unknown> = {}
    try {
      const record = await ctx.provider.get({ providerID: LOCAL_PROVIDER_ID })
      const info = record?.data ?? record
      settings = info?.settings ?? {}
    } catch {
      // Cold registry during a plugin-directory reload; the declared config
      // below still applies.
    }
    const declared = await configLocalOptions()
    const stored = ((await ctx.storage.get(STORAGE_KEY)) ?? {}) as Record<string, unknown>
    const configured = mergeV2Configured(declared, stored)
    const targets = getProviderTargets({ options: { ...declared, targets: configured } })
    // The declaration wins; the registry record only fills in a key set
    // elsewhere (e.g. the provider editor) when the declaration has none.
    const apiKey =
      (typeof declared.apiKey === "string" && declared.apiKey) ||
      (typeof settings.apiKey === "string" ? settings.apiKey : undefined)
    // Promise.all keeps input order.
    const results = await Promise.all(
      Object.entries(targets).map(async ([id, item]) => {
        const found = await withTimeout(probe(item.url, item.kind, { apiKey }))
        return found ? { id, url: item.url, models: found.models } : null
      }),
    )
    captured = { entries: results.filter((item): item is CapturedTarget => Boolean(item)), configured, apiKey }
  }

  // The "Add Custom Target" form handler: probe the entered URL and remember
  // the target.
  async function adoptTarget(): Promise<boolean> {
    const connection = await ctx.integration.connection.active(LOCAL_PROVIDER_ID)
    if (!connection) return false
    const credential = await ctx.integration.connection.resolve(connection)
    const metadata = credential?.metadata ?? {}
    const target = String(metadata.target ?? "").trim()
    const url = trimURL(String(metadata.baseURL ?? ""))
    const report = (message?: string) =>
      ctx.integration.connection.status({
        integrationID: LOCAL_PROVIDER_ID,
        connection,
        status: message ? { status: "needs_auth", message } : undefined,
      })
    if (!validID(target) || !url) {
      await report("Target ID or URL is invalid")
      return false
    }
    const found = await withTimeout(probe(url, undefined, { apiKey: captured.apiKey }))
    if (!found) {
      await report(`No supported local provider detected at: ${url}`)
      return false
    }
    const stored = ((await ctx.storage.get(STORAGE_KEY)) ?? {}) as Record<string, unknown>
    stored[target] = { url: baseURL(url), kind: found.kind }
    await ctx.storage.set(STORAGE_KEY, stored)
    await report(undefined)
    return true
  }

  await collect()

  // The transform editor only sees source definitions — a plugin-added
  // provider is never "existing" on a later rebuild — so identity overrides
  // (name, family, headers, body, enabled) survive rebuilds through this
  // in-process cache of the last built models instead.
  let lastBuilt = new Map<string, V2Model>()

  await ctx.provider.transform((editor) => {
    const existing = editor.get(LOCAL_PROVIDER_ID)
    const prior = (key: string) => lastBuilt.get(key)
    const models = captured.entries.flatMap(({ id, url, models: list }) =>
      list.map((item) => buildModel(id, url, item, prior(`${id}/${item.id}`))),
    )
    lastBuilt = new Map(models.map((model) => [model.id, model]))
    const firstURL = captured.entries[0]?.url
    // Like V1, the resolved configured-targets map (not the built-ins) rides
    // out in the provider settings, so the record shows what is configured.
    const settings: Record<string, unknown> = {
      ...(firstURL ? { baseURL: firstURL } : {}),
      ...(captured.apiKey ? { apiKey: captured.apiKey } : {}),
      targets: captured.configured,
    }
    if (!existing) {
      editor.add({
        info: {
          id: LOCAL_PROVIDER_ID,
          name: LOCAL_PROVIDER_NAME,
          activation: "enabled",
          package: PACKAGE,
          integrationID: LOCAL_PROVIDER_ID,
          settings,
        },
        models,
      })
      return
    }
    editor.update(LOCAL_PROVIDER_ID, (provider) => {
      provider.name ??= LOCAL_PROVIDER_NAME
      provider.activation ??= "enabled"
      provider.package ??= PACKAGE
      provider.integrationID ??= LOCAL_PROVIDER_ID
      provider.settings = { ...((provider.settings as Record<string, unknown>) ?? {}), ...settings }
    })
    editor.models.set(LOCAL_PROVIDER_ID, models)
  })

  await ctx.integration.transform((editor) => {
    editor.method.update({
      integrationID: LOCAL_PROVIDER_ID,
      method: {
        type: "key",
        label: "Add Custom Target",
        form: [
          { type: "string", key: "target", title: "Target ID", description: "Lowercase letters, numbers, - or _", required: true },
          { type: "string", key: "baseURL", title: "Local provider URL", description: "e.g. http://192.168.1.10:1234", required: true },
        ],
      },
    })
  })

  let inFlight = false
  let dirty = false
  const refresh = async () => {
    if (inFlight) {
      dirty = true
      return
    }
    inFlight = true
    try {
      do {
        dirty = false
        await collect()
      } while (dirty)
      await ctx.provider.reload()
    } catch (error) {
      console.error("[opencode-local-provider] refresh failed:", error)
    } finally {
      inFlight = false
    }
  }

  const controller = new AbortController()
  void (async () => {
    try {
      for await (const event of ctx.event.subscribe({
        types: ["credential.updated", "credential.switched", "config.updated"],
        signal: controller.signal,
      })) {
        if (event.type === "credential.updated" || event.type === "credential.switched") {
          if (event.data?.integrationID !== LOCAL_PROVIDER_ID) continue
          if (await adoptTarget()) await refresh()
          continue
        }
        await refresh()
      }
    } catch {
      // Aborted on unload.
    }
  })()

  console.log(`[opencode-local-provider] loaded; ${captured.entries.length} target(s) probed`)
  return () => controller.abort()
}