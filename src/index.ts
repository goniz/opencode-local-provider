import { LOCAL_PLUGIN_ID } from "./constants"
import { LocalProviderPluginV1 } from "./v1"
import { setupV2 } from "./v2"

export * from "./constants"
export * from "./probe"
export * from "./types"
export * from "./url"
export * from "./v2"
export { parseTargets } from "./config"
export { supportedProviderDefaultURLs, supportedProviderKinds, supportedProviders } from "./providers"

// Dual-shape export: V1 loaders read `server`, V2 loaders read `setup`.
const plugin = {
  id: LOCAL_PLUGIN_ID,
  server: LocalProviderPluginV1,
  setup: setupV2,
}

export default plugin