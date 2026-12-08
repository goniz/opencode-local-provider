import { describe, expect, mock, test } from "bun:test"

import { PACKAGE, setupV2, type PluginContextV2, type ProviderEditorV2, type V2Model } from "../../src/v2"

type FakeEvent = { type: string; data?: { integrationID?: string } }

function createEvents() {
  const queue: FakeEvent[] = []
  const waiters: Array<() => void> = []
  let signal: AbortSignal | undefined

  const push = (event: FakeEvent) => {
    queue.push(event)
    waiters.splice(0).forEach((resolve) => resolve())
  }

  const subscribe = (input: { types: string[]; signal: AbortSignal }) => {
    signal = input.signal
    input.signal.addEventListener("abort", () => waiters.splice(0).forEach((resolve) => resolve()))
    return {
      async *[Symbol.asyncIterator]() {
        for (;;) {
          while (queue.length) yield queue.shift() as FakeEvent
          if (signal.aborted) return
          await new Promise<void>((resolve) => waiters.push(resolve))
          if (signal.aborted) return
        }
      },
    }
  }

  return { push, subscribe, getSignal: () => signal }
}

function createFakeCtx(options: { providerGet?: () => Promise<unknown> } = {}) {
  const storage = new Map<string, unknown>()
  const added: Array<{ info: { id: string; package: string; integrationID: string; settings: Record<string, unknown> }; models: V2Model[] }> = []
  const methods: unknown[] = []
  const state = { reloads: 0 }
  const events = createEvents()

  const editor: ProviderEditorV2 = {
    get: () => undefined,
    add: (provider) => added.push(provider),
    update: () => {},
    models: { set: () => {} },
  }

  const ctx: PluginContextV2 = {
    options: {},
    provider: {
      get: (options.providerGet as PluginContextV2["provider"]["get"]) ?? (async () => undefined),
      transform: async (callback) => callback(editor),
      reload: async () => {
        state.reloads++
      },
    },
    storage: {
      get: async (key) => storage.get(key),
      set: async (key, value) => {
        storage.set(key, value)
      },
    },
    integration: {
      transform: async (callback) => callback({ method: { update: (method) => methods.push(method) } }),
      connection: {
        active: async () => ({ id: "conn" }),
        resolve: async () => ({ metadata: { target: "studio", baseURL: "http://x.test" } }),
        status: async () => {},
      },
    },
    event: { subscribe: events.subscribe },
  }

  return { ctx, storage, added, methods, state, events }
}

// Every URL behaves like Ollama, so each default target probes successfully.
function mockAllOllama() {
  const originalFetch = globalThis.fetch

  globalThis.fetch = mock(async (input: string | URL | Request) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url

    if (url.endsWith("/api/ps")) {
      return new Response(JSON.stringify({ models: [{ name: "m1", model: "m1", context_length: 4096 }] }), {
        status: 200,
        headers: { "content-type": "application/json" },
      })
    }

    if (url.endsWith("/api/show")) {
      return new Response(JSON.stringify({}), { status: 200, headers: { "content-type": "application/json" } })
    }

    return new Response("Ollama is running", { status: 200 })
  }) as typeof fetch

  return () => (globalThis.fetch = originalFetch)
}

async function waitFor(condition: () => boolean, timeoutMs = 2000) {
  const start = Date.now()
  while (!condition()) {
    if (Date.now() - start > timeoutMs) throw new Error("waitFor timed out")
    await new Promise((resolve) => setTimeout(resolve, 10))
  }
}

describe("v2 setup", () => {
  test("setup registers the provider with probed models", async () => {
    const restore = mockAllOllama()
    const fake = createFakeCtx()

    try {
      const dispose = await setupV2(fake.ctx)

      expect(fake.added).toHaveLength(1)
      expect(fake.added[0].info.id).toBe("local")
      expect(fake.added[0].info.package).toBe(PACKAGE)
      expect(fake.added[0].info.integrationID).toBe("local")
      expect(typeof fake.added[0].info.settings.targets).toBe("object")
      expect(fake.added[0].models.some((model) => model.id.endsWith("/m1"))).toBe(true)
      expect(fake.methods).toHaveLength(1)

      dispose()
    } finally {
      restore()
    }
  })

  test("cold registry still yields declared targets", async () => {
    const restore = mockAllOllama()
    const fake = createFakeCtx({ providerGet: async () => Promise.reject(new Error("Provider not found")) })

    try {
      await setupV2(fake.ctx)

      expect(fake.added).toHaveLength(1)
      expect(fake.added[0].models.length).toBeGreaterThan(0)
    } finally {
      restore()
    }
  })

  test("credential.updated adopts the target and refreshes", async () => {
    const restore = mockAllOllama()
    const fake = createFakeCtx()

    try {
      await setupV2(fake.ctx)
      const reloadsBefore = fake.state.reloads

      fake.events.push({ type: "credential.updated", data: { integrationID: "local" } })
      await waitFor(() => fake.state.reloads > reloadsBefore)

      const stored = fake.storage.get("targets") as Record<string, { url: string; kind: string }>
      expect(stored.studio).toEqual({ url: "http://x.test/v1", kind: "ollama" })
      expect(fake.state.reloads).toBeGreaterThan(reloadsBefore)
    } finally {
      restore()
    }
  })

  test("config.updated triggers a re-probe", async () => {
    const restore = mockAllOllama()
    const fake = createFakeCtx()

    try {
      await setupV2(fake.ctx)
      const reloadsBefore = fake.state.reloads

      fake.events.push({ type: "config.updated" })
      await waitFor(() => fake.state.reloads > reloadsBefore)
    } finally {
      restore()
    }
  })

  test("dispose aborts the event loop", async () => {
    const restore = mockAllOllama()
    const fake = createFakeCtx()

    try {
      const dispose = await setupV2(fake.ctx)
      dispose()

      expect(fake.events.getSignal()?.aborted).toBe(true)
    } finally {
      restore()
    }
  })
})