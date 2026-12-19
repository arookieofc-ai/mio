const HEX_COLOR_RE = /^[0-9a-fA-F]{6}$/

export type GitHubLabelEntry = {
  name: string
  color?: string
}

export type GitHubLabelListItem = string | GitHubLabelEntry

export function normalizeGitHubLabelColor(color: unknown): string | undefined {
  if (typeof color !== 'string') {
    return undefined
  }
  const trimmed = color.trim()
  const hex = trimmed.startsWith('#') ? trimmed.slice(1) : trimmed
  return HEX_COLOR_RE.test(hex) ? hex : undefined
}

/** Assign a label color as an own data property so names like `__proto__` never mutate prototypes. */
export function setGitHubLabelColor(
  target: Record<string, string>,
  name: string,
  color: string
): void {
  Object.defineProperty(target, name, {
    value: color,
    enumerable: true,
    writable: true,
    configurable: true
  })
}

export function getGitHubLabelColor(
  labelColors: Readonly<Record<string, string>> | undefined,
  name: string
): string | undefined {
  if (!labelColors || !Object.hasOwn(labelColors, name)) {
    return undefined
  }
  return normalizeGitHubLabelColor(labelColors[name])
}

export function resolveGitHubLabelColor(
  name: string,
  ...sources: (Readonly<Record<string, string>> | undefined)[]
): string | undefined {
  for (const source of sources) {
    const color = getGitHubLabelColor(source, name)
    if (color !== undefined) {
      return color
    }
  }
  return undefined
}

export function mergeGitHubLabelColors(
  base: Readonly<Record<string, string>> | undefined,
  override: Readonly<Record<string, string>> | undefined
): Record<string, string> | undefined {
  if (!base && !override) {
    return undefined
  }
  let merged: Record<string, string> | undefined
  for (const source of [base, override]) {
    if (!source) {
      continue
    }
    for (const [name, value] of Object.entries(source)) {
      const color = normalizeGitHubLabelColor(value)
      if (color) {
        merged ??= {}
        setGitHubLabelColor(merged, name, color)
      }
    }
  }
  return merged
}

function readLabelFields(entry: unknown): { name?: unknown; color?: unknown } | null {
  if (typeof entry === 'string') {
    return { name: entry }
  }
  if (typeof entry !== 'object' || entry === null) {
    return null
  }
  const name = 'name' in entry ? entry.name : undefined
  const color = 'color' in entry ? entry.color : undefined
  return { name, color }
}

export function extractGitHubLabelData(rawLabels: unknown): {
  labels: string[]
  labelColors?: Record<string, string>
} {
  if (!Array.isArray(rawLabels)) {
    return { labels: [] }
  }
  const labels: string[] = []
  let labelColors: Record<string, string> | undefined
  for (const entry of rawLabels) {
    const raw = readLabelFields(entry)
    if (!raw) {
      continue
    }
    const name = typeof raw.name === 'string' ? raw.name : String(raw.name ?? '')
    if (!name) {
      continue
    }
    labels.push(name)
    const color = normalizeGitHubLabelColor(raw.color)
    if (color) {
      labelColors ??= {}
      setGitHubLabelColor(labelColors, name, color)
    }
  }
  return labelColors ? { labels, labelColors } : { labels }
}

export function normalizeGitHubLabelList(items: readonly GitHubLabelListItem[]): {
  labels: string[]
  labelColors: Record<string, string>
} {
  const { labels, labelColors = {} } = extractGitHubLabelData(items)
  return { labels, labelColors }
}
