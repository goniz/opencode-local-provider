import { afterAll, afterEach, describe, expect, mock, test } from "bun:test"

import { probe } from "../../src/probe"

// Focused synthetic coverage for the vLLM adapter. Every host here is
// invented and every undeclared route returns a closed 404, so a URL that
// drifts out of a fixture cannot reach a real network.

const VLLM = "http://vllm.test"
const originalFetch = globalThis.fetch

afterEach(() => {
  globalThis.fetch = originalFetch
})

afterAll(() => {
  globalThis.fetch = originalFetch
})

type Call = { url: string; init?: RequestInit }
type Handler = (init?: RequestInit) => Response

function json(body: unknown, init?: ResponseInit) {
  return Response.json(body, init)
}

function mockServer(routes: Record<string, Handler>) {
  const calls: Call[] = []
  globalThis.fetch = mock(async (input: string | URL | Request, init?: RequestInit) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url
    calls.push({ url, init })
    const handler = routes[url]
    return handler ? handler(init) : new Response(null, { status: 404 })
  }) as unknown as typeof fetch
  return calls
}

describe("vLLM compatibility", () => {
  test("detects by ownership without the Server header and preserves capability fallbacks", async () => {
    const calls = mockServer({
      [`${VLLM}/v1/models`]: () =>
        json({
          object: "list",
          data: [
            { id: "example-org/text-chat", object: "model", owned_by: "vllm", max_model_len: 8192 },
            { id: "example-org/vision-vl-model", object: "model", owned_by: "vllm", max_model_len: 32768 },
            { id: "example-org/embedding-style-model", object: "model", owned_by: "vllm" },
          ],
        }),
    })

    const result = await probe(VLLM)

    expect(result).toEqual({
      kind: "vllm",
      models: [
        { id: "example-org/text-chat", context: 8192, toolcall: true, vision: false },
        { id: "example-org/vision-vl-model", context: 32768, toolcall: true, vision: true },
        // No max_model_len: the adapter reports 0 and does not guess
        // capabilities from the model name beyond the existing "vl" fallback.
        { id: "example-org/embedding-style-model", context: 0, toolcall: true, vision: false },
      ],
    })
    // One listing for detection, one for inventory.
    expect(calls.filter((call) => call.url === `${VLLM}/v1/models`)).toHaveLength(2)
  })

  test("accepts the Rust frontend marker and nullable context for LoRA cards", async () => {
    mockServer({
      [`${VLLM}/v1/models`]: () =>
        json({
          object: "list",
          data: [
            { id: "rust-base-model", owned_by: "vllm-frontend-rs", max_model_len: 4096 },
            { id: "rust-lora-adapter", owned_by: "vllm-frontend-rs", max_model_len: null },
          ],
        }),
    })

    await expect(probe(VLLM, "vllm")).resolves.toEqual({
      kind: "vllm",
      models: [
        { id: "rust-base-model", context: 4096, toolcall: true, vision: false },
        { id: "rust-lora-adapter", context: 0, toolcall: true, vision: false },
      ],
    })
  })

  test("falls back to context 0 when optional metadata is absent or null", async () => {
    mockServer({
      [`${VLLM}/v1/models`]: () =>
        json({
          data: [
            { id: "plain", owned_by: "vllm", max_model_len: null },
            { id: "also-plain", owned_by: null },
          ],
        }),
    })

    await expect(probe(VLLM, "vllm")).resolves.toEqual({
      kind: "vllm",
      models: [
        { id: "plain", context: 0, toolcall: true, vision: false },
        { id: "also-plain", context: 0, toolcall: true, vision: false },
      ],
    })
  })

  test("treats an empty listing as authoritative only for an explicitly named target", async () => {
    mockServer({
      [`${VLLM}/v1/models`]: () => json({ object: "list", data: [] }),
    })

    // No ownership marker: automatic discovery must not classify every empty
    // OpenAI-compatible catalog as vLLM.
    await expect(probe(VLLM)).rejects.toThrow(
      `No supported local provider detected at: ${VLLM}`,
    )
    // The configured kind makes the empty inventory authoritative.
    await expect(probe(VLLM, "vllm")).resolves.toEqual({ kind: "vllm", models: [] })
  })

  test("does not claim a catalog owned by another backend", async () => {
    mockServer({
      [`${VLLM}/v1/models`]: () =>
        json({ data: [{ id: "proxy-model", owned_by: "proxy" }] }),
    })

    await expect(probe(VLLM)).rejects.toThrow(
      `No supported local provider detected at: ${VLLM}`,
    )
    await expect(probe(VLLM, "vllm")).rejects.toThrow(
      `No supported local provider detected at: ${VLLM}`,
    )
  })

  test("reports a failed inventory request after detection succeeds", async () => {
    let listings = 0
    mockServer({
      [`${VLLM}/v1/models`]: () => {
        listings += 1
        return listings === 1
          ? json({ data: [{ id: "example-model", owned_by: "vllm" }] })
          : new Response(null, { status: 503 })
      },
    })

    await expect(probe(VLLM)).rejects.toThrow("vLLM probe failed: 503")
  })

  test("rejects a malformed inventory instead of treating it as empty", async () => {
    let listings = 0
    mockServer({
      [`${VLLM}/v1/models`]: () => {
        listings += 1
        return listings === 1
          ? json({ data: [{ id: "example-model", owned_by: "vllm" }] })
          : json({ data: "not-an-array" })
      },
    })

    await expect(probe(VLLM)).rejects.toThrow("vLLM probe failed: invalid response")
  })

  test("normalizes a target URL that includes /v1 or a trailing slash", async () => {
    const calls = mockServer({
      [`${VLLM}/v1/models`]: () =>
        json({ data: [{ id: "example-model", owned_by: "vllm", max_model_len: 2048 }] }),
    })

    const result = await probe(`${VLLM}/v1/`, "vllm")

    expect(result.kind).toBe("vllm")
    expect(result.models).toEqual([
      { id: "example-model", context: 2048, toolcall: true, vision: false },
    ])
    expect(calls.some((call) => call.url.includes("/v1/v1"))).toBe(false)
  })
})
