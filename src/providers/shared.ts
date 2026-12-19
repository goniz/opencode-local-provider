import type { LocalModel, LocalProviderKind } from "../types"

export type DetectOptions = {
  // Set when the caller explicitly named this backend, so an empty but valid
  // inventory can be treated as authoritative for that backend.
  explicit?: boolean
}

export type ProviderImpl = {
  detect(url: string, options?: DetectOptions): Promise<boolean>
  probe(url: string): Promise<LocalModel[]>
}

export type ProviderMap = Record<LocalProviderKind, ProviderImpl>
