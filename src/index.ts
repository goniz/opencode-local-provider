import type { PluginModule } from "@opencode-ai/plugin"

import { LOCAL_PLUGIN_ID } from "./constants"
import { LocalProviderPlugin } from "./plugin"
import { setupV2 } from "./v2"

export * from "./constants"
export * from "./plugin"
export * from "./probe"
export * from "./types"
export * from "./url"
export { parseTargets } from "./config"
export { supportedProviderDefaultURLs, supportedProviderKinds, supportedProviders } from "./providers"

// Dual-shape export: V1 loaders read `server`, V2 loaders read `setup`.
const plugin: PluginModule & { setup: typeof setupV2 } = {
  id: LOCAL_PLUGIN_ID,
  server: LocalProviderPlugin,
  setup: setupV2,
}

export default plugin
