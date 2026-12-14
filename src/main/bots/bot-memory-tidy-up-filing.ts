// A tidy-up's topic lines, trimmed to the lines a night may file.
import { botMemoryLineKey } from '../../shared/bot-memory-lines'

const keysOf = (lines: readonly string[]): Set<string> =>
  new Set(lines.map((line) => botMemoryLineKey({ line, after: null }) ?? ''))

/** Past a night's limit, every topic files its first line, so every pointer to one has its file;
 *  the rest of the room goes to the first lines, and the others stay in MEMORY.md for the next.
 *  Returns the keys left unfiled, or null when there are more topics than a night may file. */
export function capTidyUpTopics(
  topics: Map<string, string[]>,
  replaced: readonly string[],
  maxFiled: number
): Set<string> | null {
  const replacing = keysOf(replaced)
  const filing = (lines: string[]): string[] => lines.filter((line) => !line.startsWith('# '))
  const unfiled = new Set<string>()
  let room = maxFiled - [...topics.values()].filter((lines) => filing(lines).length > 0).length
  if (room < 0) {
    return null
  }
  for (const [name, lines] of topics) {
    const body = filing(lines)
    const take = Math.min(body.length, room + 1)
    room -= Math.max(take - 1, 0)
    for (const key of keysOf(body.slice(take))) {
      // A line the draft replaces goes as asked, never kept beside its correction.
      if (!replacing.has(key)) {
        unfiled.add(key)
      }
    }
    topics.set(name, [...lines.slice(0, lines.length - body.length), ...body.slice(0, take)])
  }
  return unfiled
}
