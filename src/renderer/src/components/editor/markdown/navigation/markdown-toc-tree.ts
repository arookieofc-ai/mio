export type MarkdownTocLevel = 1 | 2 | 3 | 4 | 5

export type MarkdownTocItem = {
  children: MarkdownTocItem[]
  id: string
  level: MarkdownTocLevel
  title: string
}

export function isMarkdownTocLevel(value: number): value is MarkdownTocLevel {
  return value >= 1 && value <= 5
}

export function createMarkdownTocTree() {
  const items: MarkdownTocItem[] = []
  const stack: MarkdownTocItem[] = []

  function append(item: MarkdownTocItem): void {
    while ((stack.at(-1)?.level ?? 0) >= item.level) {
      stack.pop()
    }
    const siblings = stack.at(-1)?.children ?? items
    siblings.push(item)
    stack.push(item)
  }

  return { items, append }
}
