import { describe, expect, mock, test } from "bun:test"

import { probe } from "../../src/probe"

const statusBody = {
  models: [
    { id: "a", loaded: true, model_type: "llm", max_context_window: 32768 },
    { id: "b", loaded: false, model_type: "vlm", max_context_window: 8192 },
    { id: "c", loaded: false, model_type: "embedding" },
  ],
}

function mockOmlx() {
  const calls: { url: string; init?: RequestInit }[] = []
  const originalFetch = globalThis.fetch

  globalThis.fetch = mock(async (input: string | URL | Request, init?: RequestInit) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url
    calls.push({ url, init })

    if (url === "http://omlx.test/health") {
      return new Response(JSON.stringify({ status: "ok", engine_pool: { model_count: 3 } }), {
        status: 200,
        headers: { "content-type": "application/json" },
      })
    }

    if (url === "http://omlx.test/v1/models/status") {
      return new Response(JSON.stringify(statusBody), {
        status: 200,
        headers: { "content-type": "application/json" },
      })
    }

    throw new Error(`Unexpected fetch: ${url}`)
  }) as typeof fetch

  return { calls, restore: () => (globalThis.fetch = originalFetch) }
}

describe("oMLX provider", () => {
  test("lists full inventory regardless of loaded flag", async () => {
    const { restore } = mockOmlx()

    try {
      const result = await probe("http://omlx.test")

      expect(result.kind).toBe("omlx")
      expect(result.models).toEqual([
        { id: "a", context: 32768, toolcall: true, vision: false },
        { id: "b", context: 8192, toolcall: true, vision: true },
      ])
    } finally {
      restore()
    }
  })

  test("sends Bearer key only when opts.apiKey is set", async () => {
    const { calls, restore } = mockOmlx()

    try {
      await probe("http://omlx.test", "omlx", { apiKey: "k" })
      const withKey = calls.find((call) => call.url === "http://omlx.test/v1/models/status")
      expect((withKey?.init?.headers as Record<string, string> | undefined)?.Authorization).toBe("Bearer k")

      await probe("http://omlx.test", "omlx")
      const withoutKey = calls.findLast((call) => call.url === "http://omlx.test/v1/models/status")
      expect(withoutKey?.init?.headers ?? {}).not.toHaveProperty("Authorization")
    } finally {
      restore()
    }
  })
})