import { describe, expect, test } from "bun:test"

import { DEFAULT_CONTEXT, DEFAULT_OUTPUT } from "../../src/constants"
import { buildModel, mergeV2Configured } from "../../src/v2"

describe("v2 model builder", () => {
  test("buildModel maps fields and falls back to defaults", () => {
    const model = buildModel("studio", "http://x/v1", { id: "m", context: 0, toolcall: true, vision: false })

    expect(model.id).toBe("studio/m")
    expect(model.modelID).toBe("m")
    expect(model.providerID).toBe("local")
    expect(model.name).toBe("m (studio)")
    expect(model.limit).toEqual({ context: DEFAULT_CONTEXT, output: DEFAULT_OUTPUT })
    expect(model.capabilities).toEqual({ tools: true, input: ["text"], output: ["text"], temperature: true })
    expect(model.settings).toEqual({ baseURL: "http://x/v1", target: "studio" })
    expect(model.status).toBe("active")
    expect(model.enabled).toBe(true)
  })

  test("buildModel preserves overrides from prev", () => {
    const prev = buildModel("studio", "http://x/v1", { id: "m", context: 4096, toolcall: false, vision: true })
    const overridden = {
      ...prev,
      name: "Custom",
      family: "f",
      enabled: false,
      headers: { h: "1" },
      body: { b: 1 },
      time: { released: 7 },
      capabilities: { ...prev.capabilities, temperature: false },
    }

    const next = buildModel("studio", "http://y/v1", { id: "m", context: 0, toolcall: true, vision: true }, overridden)

    expect(next.name).toBe("Custom")
    expect(next.family).toBe("f")
    expect(next.enabled).toBe(false)
    expect(next.headers).toEqual({ h: "1" })
    expect(next.body).toEqual({ b: 1 })
    expect(next.time.released).toBe(7)
    expect(next.capabilities.temperature).toBe(false)
    expect(next.capabilities.input).toEqual(["text", "image"])
    expect(next.settings.baseURL).toBe("http://y/v1")
    expect(next.limit.context).toBe(DEFAULT_CONTEXT)
  })
})

describe("mergeV2Configured", () => {
  test("stored overrides declared", () => {
    const declared = { targets: { lmstudio: { url: "http://127.0.0.1:1234", kind: "lmstudio" } } }
    const stored = { lmstudio: { url: "http://stored.test:1234" } }

    expect(mergeV2Configured(declared, stored).lmstudio).toEqual({ url: "http://stored.test:1234/v1" })
  })

  test("legacy baseURL only when nothing else is configured", () => {
    expect(mergeV2Configured({ baseURL: "http://legacy.test" }, {})).toEqual({
      default: { url: "http://legacy.test/v1" },
    })
    expect(mergeV2Configured({ baseURL: "http://legacy.test", targets: { x: "http://x.test" } }, {})).toEqual({
      x: { url: "http://x.test/v1" },
    })
  })
})

test("entry re-exports the ported internals", async () => {
  const mod = await import("../../src/index")

  expect(typeof mod.parseTargets).toBe("function")
  expect(typeof mod.trimURL).toBe("function")
  expect(typeof mod.baseURL).toBe("function")
  expect(typeof mod.validID).toBe("function")
  expect(mod.supportedProviderDefaultURLs.omlx).toBe("http://127.0.0.1:8000")
  expect(mod.supportedProviderKinds).toContain("omlx")
})

test("default export carries both loader shapes", async () => {
  const mod = await import("../../src/index")

  expect(typeof mod.default.server).toBe("function")
  expect(typeof mod.default.setup).toBe("function")
})