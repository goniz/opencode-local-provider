import { z } from "zod"
import type { LocalModel } from "../types"
import type { DetectOptions, ProviderImpl } from "./shared"

// vLLM's Python ModelCard defaults `owned_by` to "vllm". The official Rust
// frontend (`vllm-frontend-rs`, now under `rust/` in the vLLM repository) uses
// "vllm-frontend-rs" as its frontend marker. The generic HTTP `Server` header
// is not part of the model API and may be rewritten or removed by a proxy.
const VLLM_OWNERS = new Set(["vllm", "vllm-frontend-rs"])

const ModelsResponseSchema = z.object({
  data: z
    .array(
      z.object({
        id: z.string(),
        owned_by: z.string().nullable().optional(),
        // ModelCard declares this as `int | None`; the Rust frontend emits
        // null for LoRA adapter cards.
        max_model_len: z.number().nullable().optional(),
      }),
    )
    .optional(),
})

async function detect(url: string, options?: DetectOptions) {
  try {
    const res = await fetch(url + "/v1/models", {
      signal: AbortSignal.timeout(1000),
    })
    if (!res.ok) return false
    const parsed = ModelsResponseSchema.safeParse(await res.json())
    if (!parsed.success) return false
    const data = parsed.data.data
    if (!data) return false

    // An empty listing has no ownership evidence, so automatic discovery must
    // leave it to another backend. A caller that explicitly named vLLM can
    // still treat the empty inventory as valid.
    if (data.length === 0) return options?.explicit === true

    const owners = data
      .map((item) => item.owned_by)
      .filter((owner): owner is string => typeof owner === "string" && owner.length > 0)

    // Accept only catalogs whose entries all carry a vLLM ownership marker.
    // A missing marker on some entries does not invalidate the ones present,
    // but a foreign marker means this is a different OpenAI-compatible server.
    return owners.length > 0 && owners.every((owner) => VLLM_OWNERS.has(owner))
  } catch {
    return false
  }
}

async function probe(url: string): Promise<LocalModel[]> {
  const res = await fetch(url + "/v1/models", {
    signal: AbortSignal.timeout(1000),
  })
  if (!res.ok) throw new Error(`vLLM probe failed: ${res.status}`)
  let body: z.infer<typeof ModelsResponseSchema>
  try {
    body = ModelsResponseSchema.parse(await res.json())
  } catch {
    throw new Error("vLLM probe failed: invalid response")
  }
  if (!body.data) throw new Error("vLLM probe failed: no data field")

  return body.data.map((item) => {
    const context = typeof item.max_model_len === "number" && item.max_model_len > 0
      ? item.max_model_len
      : 0
    return {
      id: item.id,
      context,
      // Preserve the adapter's existing fallbacks for servers whose cards
      // omit capabilities.
      toolcall: true,
      vision: item.id.toLowerCase().includes("vl"),
    }
  })
}

const vllm: ProviderImpl = {
  detect,
  probe,
}

export default vllm
