import {
  botPreviewSignal,
  type BotPreviewFacts
} from '../../../src/shared/bots/bot-collapsed-preview'

/** A listed bot's Agent Activity rank: what it shows the owner, Needs you items counted, and nothing
 *  live for a down host. */
export function hostBotActivity(
  preview: BotPreviewFacts,
  line: { itemsNeedingYou: number },
  offline: string | undefined
): { needsYou: boolean } {
  const signal = offline
    ? null
    : botPreviewSignal(line.itemsNeedingYou > 0 ? { ...preview, attention: true } : preview)
  return { needsYou: signal === 'attention' }
}
