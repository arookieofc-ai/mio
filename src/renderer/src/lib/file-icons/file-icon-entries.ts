import type { LucideIcon } from 'lucide-react'

type FileIconAliases = [names: readonly string[], icon: LucideIcon]

export function fileIconTable(
  ...groups: (Record<string, LucideIcon> | FileIconAliases)[]
): Record<string, LucideIcon> {
  // Populate only own data properties before attaching Object.prototype.
  const table: Record<string, LucideIcon> = Object.create(null)

  for (const group of groups) {
    if (Array.isArray(group)) {
      const [aliases, icon] = group
      for (const alias of aliases) {
        table[alias] = icon
      }
    } else {
      Object.assign(table, group)
    }
  }
  Object.setPrototypeOf(table, Object.prototype)
  return table
}
