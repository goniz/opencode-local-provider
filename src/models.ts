import { DEFAULT_CONTEXT, DEFAULT_OUTPUT, OPENAI_COMPATIBLE_NPM } from "./constants"
import type { LocalModel } from "./types"
import { baseURL } from "./url"

type Modality = "text" | "audio" | "image" | "video" | "pdf"

export type ConfigModel = {
  name?: string
  family?: string
  release_date?: string
  attachment?: boolean
  reasoning?: boolean
  temperature?: boolean
  interleaved?: true | { field: "reasoning_content" | "reasoning_details" }
  options?: Record<string, unknown>
  headers?: Record<string, string>
  provider?: {
    npm?: string
  }
}

function limits(input: number) {
  const context = input > 0 ? input : DEFAULT_CONTEXT
  return {
    context,
    output: Math.min(context, DEFAULT_OUTPUT),
  }
}

function id(target: string, model: string) {
  return `${target}/${model}`
}

function name(target: string, model: string) {
  return `${model} (${target})`
}

function modalities(model: LocalModel): { input: Modality[]; output: Modality[] } {
  return {
    input: ["text", ...(model.vision ? (["image"] as const) : [])],
    output: ["text"],
  }
}

function configItem(target: string, url: string, model: LocalModel, prev?: ConfigModel) {
  const attach = model.vision || prev?.attachment || false
  return {
    id: model.id,
    name: prev?.name ?? name(target, model.id),
    family: prev?.family || undefined,
    release_date: prev?.release_date || undefined,
    attachment: attach,
    ...(prev?.reasoning ? { reasoning: true } : {}),
    temperature: prev?.temperature ?? true,
    ...(model.toolcall ? { tool_call: true } : {}),
    ...(prev?.interleaved ? { interleaved: prev.interleaved } : {}),
    cost: {
      input: 0,
      output: 0,
      cache_read: 0,
      cache_write: 0,
    },
    limit: limits(model.context),
    modalities: modalities(model),
    options: {
      ...prev?.options,
      target,
    },
    headers: prev?.headers ?? {},
    provider: {
      npm: prev?.provider?.npm ?? OPENAI_COMPATIBLE_NPM,
      api: baseURL(url),
    },
  }
}

export function buildConfig(target: string, url: string, list: LocalModel[], prev: Record<string, ConfigModel>) {
  return Object.fromEntries(
    list.map((model) => {
      const key = id(target, model.id)
      return [key, configItem(target, url, model, prev[key])]
    }),
  )
}