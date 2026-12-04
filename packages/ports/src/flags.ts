export interface FlagState {
  key: string
  enabled: boolean
  description?: string | null
}

export interface Flags {
  isEnabled(key: string): Promise<boolean>
  list(): Promise<FlagState[]>
  set(key: string, enabled: boolean): Promise<void>
}
