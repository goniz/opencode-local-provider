import { LOCAL_PLUGIN_ID } from "./constants"
import { setupV2 } from "./v2"

export * from "./constants"
export * from "./probe"
export * from "./types"
export * from "./url"
export * from "./v2"
export { parseTargets } from "./config"
export { supportedProviderDefaultURLs, supportedProviderKinds, supportedProviders } from "./providers"

// V2-only export shape: the loader reads `setup`.
const plugin = {
  id: LOCAL_PLUGIN_ID,
  setup: setupV2,
}

export default plugin