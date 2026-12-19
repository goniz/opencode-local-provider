import type { LocalProviderKind } from "./types"

import { supportedProviders, supportedProviderKinds } from "./providers"
import { rootURL } from "./url"

export async function detect(url: string): Promise<LocalProviderKind | null> {
  const root = rootURL(url)

  for (const kind of supportedProviderKinds) {
    if (await supportedProviders[kind].detect(root)) return kind
  }

  return null
}

export async function probe(url: string, kind?: LocalProviderKind) {
  const root = rootURL(url)
  let detected: LocalProviderKind | null

  if (kind) {
    // An explicitly named backend gets first refusal, so an empty inventory
    // can be accepted for the configured kind without letting automatic
    // discovery claim every empty OpenAI-compatible catalog.
    detected = (await supportedProviders[kind].detect(root, { explicit: true })) ? kind : null
    if (!detected) {
      const found = await detect(root)
      if (found) throw new Error(`Expected ${kind} at ${url} but detected ${found}`)
    }
  } else {
    detected = await detect(root)
  }

  if (!detected) throw new Error(`No supported local provider detected at: ${url}`)

  if (kind && detected !== kind) {
    throw new Error(`Expected ${kind} at ${url} but detected ${detected}`)
  }

  return {
    kind: detected,
    models: await supportedProviders[detected].probe(root),
  }
}
