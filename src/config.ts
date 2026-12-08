import { LEGACY_TARGET_ID } from "./constants"
import { supportedProviderDefaultURLs } from "./providers"
import { KINDS, type LocalTarget } from "./types"
import { baseURL } from "./url"

// The provider record is only ever read through its declared options.
type ProviderLike = {
  options?: Record<string, unknown>
}

function parseTargetConfig(item: unknown) {
  if (typeof item === "string" && item) return { url: baseURL(item) }
  if (item && typeof item === "object") {
    const url = "url" in item ? item.url : undefined
    const kind = "kind" in item ? item.kind : undefined
    if (typeof url === "string" && url) {
      return {
        url: baseURL(url),
        ...(typeof kind === "string" && KINDS.includes(kind as (typeof KINDS)[number]) ? { kind } : {}),
      }
    }
  }
}

const defaults = Object.fromEntries(
  Object.entries(supportedProviderDefaultURLs).map(([id, url]) => [
    id,
    {
      url: baseURL(url),
      kind: id as LocalTarget["kind"],
    },
  ]),
) as Record<string, LocalTarget>

export function parseTargets(raw: unknown): Record<string, LocalTarget> {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {}
  return Object.fromEntries(
    Object.entries(raw)
      .map(([id, item]) => {
        const val = parseTargetConfig(item)
        if (!val) return
        return [id, val] as const
      })
      .filter((item): item is readonly [string, LocalTarget] => Boolean(item)),
  )
}

export function getConfiguredTargets(provider?: ProviderLike) {
  const next = parseTargets(provider?.options?.targets)
  if (Object.keys(next).length) return next

  const url = provider?.options?.baseURL
  if (typeof url === "string" && url) {
    return {
      [LEGACY_TARGET_ID]: {
        url: baseURL(url),
      },
    }
  }

  return {}
}

export function getProviderTargets(provider?: ProviderLike) {
  const configured = getConfiguredTargets(provider)
  if (provider?.options?.includeDefaults === false) return configured

  const urls = new Set(Object.values(configured).map((item) => item.url))
  const builtin = Object.fromEntries(
    Object.entries(defaults).filter(([id, item]) => !configured[id] && !urls.has(item.url)),
  ) as Record<string, LocalTarget>

  return {
    ...builtin,
    ...configured,
  }
}