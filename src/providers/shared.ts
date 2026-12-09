import type { LocalModel, LocalProviderKind, ProbeOptions } from "../types"

export type ProviderImpl = {
  detect(url: string): Promise<boolean>
  probe(url: string, opts?: ProbeOptions): Promise<LocalModel[]>
}

export type ProviderMap = Record<LocalProviderKind, ProviderImpl>
