import * as z from 'zod'

// Activity's marks on one bot item in Needs you, in the bot's own event-id space so no device clock is involved.
export type BotItemActivityMark = { seen?: number; cleared?: number; unread?: number }

export const botItemActivityMarksSchema = z.record(
  z.string().min(1),
  z
    .object({
      seen: z.number().int().positive().optional(),
      cleared: z.number().int().positive().optional(),
      unread: z.number().int().positive().optional()
    })
    .strict()
)

export function botItemActivityMarkKey(hostId: string, botId: string, uid: string): string {
  return `${hostId}\u0000${botId}\u0000${uid}`
}

export function botItemActivityMarkPrefix(hostId: string, botId: string): string {
  return `${hostId}\u0000${botId}\u0000`
}
