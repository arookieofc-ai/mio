import type { BotItemActivityEntry } from '../../../../shared/bots/bot-item-activity'
import { botItemCommentFiles } from '../../../../shared/bots/bot-item-comment-files'
import { botItemCommentImages } from '../../../../shared/bots/bot-items'

export const BOT_COLLABORATION_FILTERS = [
  'all',
  'handoffs',
  'questions',
  'results',
  'files'
] as const
export type BotCollaborationFilter = (typeof BOT_COLLABORATION_FILTERS)[number]

function categories(entry: BotItemActivityEntry): Exclude<BotCollaborationFilter, 'all'>[] {
  if (entry.kind === 'worker') {
    return [entry.phase === 'started' ? 'handoffs' : 'results']
  }
  const { data } = entry.event
  if (entry.kind === 'event') {
    return entry.event.kind === 'linked' &&
      Array.isArray(data.links) &&
      data.links.some((link: unknown) => typeof link === 'string' && link.startsWith('file:'))
      ? ['files']
      : []
  }
  const result: Exclude<BotCollaborationFilter, 'all'>[] = []
  if (entry.waiting || entry.answers) {
    result.push('questions')
  }
  if (
    botItemCommentImages(data).length > 0 ||
    (typeof data.text === 'string' && botItemCommentFiles(data.text).files.length > 0)
  ) {
    result.push('files')
  }
  return result
}

export function filterBotCollaboration(
  entries: readonly BotItemActivityEntry[],
  filter: BotCollaborationFilter,
  waitKey: string | null
): { rows: BotItemActivityEntry[]; counts: Record<BotCollaborationFilter, number> } {
  const counts = { all: 0, handoffs: 0, questions: 0, results: 0, files: 0 }
  const rows = entries.filter((entry) => {
    if (entry.key === waitKey) {
      return false
    }
    counts.all++
    const matches = categories(entry)
    for (const category of matches) {
      counts[category]++
    }
    return filter === 'all' || matches.includes(filter)
  })
  if (filter === 'all') {
    return { rows, counts }
  }
  const visible = new Set(rows.map((entry) => entry.key))
  return {
    counts,
    rows: rows.map((entry) => {
      if (entry.kind !== 'comment' || !entry.answerOnOwnCard) {
        return entry
      }
      const answer = entry.answers?.[0]
      return answer && visible.has(answer.id) ? entry : { ...entry, answerOnOwnCard: false }
    })
  }
}
