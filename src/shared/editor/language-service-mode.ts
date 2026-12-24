export const languageServiceModes = ['light', 'smart', 'full'] as const

export type LanguageServiceMode = (typeof languageServiceModes)[number]

export function languageServiceMode(value: unknown): LanguageServiceMode {
  return value === 'light' || value === 'full' ? value : 'smart'
}

export const languageServiceLimits = {
  light: { idleMs: 15_000, budgetMiB: 512 },
  smart: { idleMs: 90_000, budgetMiB: 1536 },
  full: { idleMs: 600_000, budgetMiB: 4096 }
} satisfies Record<LanguageServiceMode, { idleMs: number; budgetMiB: number }>

export type LanguageServiceUsage = {
  name: string
  pid: number
  memoryBytes: number | null
  startupMs: number | null
}
