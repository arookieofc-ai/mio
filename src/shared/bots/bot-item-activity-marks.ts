import * as z from 'zod'
import { lazyZodSchema } from '../schema/lazy-zod-schema'

// Activity's marks on one bot item in Needs you, in the bot's own event-id space so no device clock is involved.
export const BOT_ITEM_ACTIVITY_MARKS_PER_BOT = 500

export const botItemMarkUid = lazyZodSchema(() =>
  z
    .string()
    .min(1)
    .max(200)
    .refine(
      (uid) =>
        !uid.includes('\u0000') && !Object.hasOwn(Object.prototype, uid) && uid !== 'prototype'
    )
)

export type BotItemActivityMark = { seen?: number; cleared?: number; unread?: number }

export const botItemActivityMarksSchema = lazyZodSchema(() =>
  z.record(
    botItemMarkUid,
    z
      .object({
        seen: z.number().int().positive().optional(),
        cleared: z.number().int().positive().optional(),
        unread: z.number().int().positive().optional()
      })
      .strict()
  )
)

export function botItemActivityMarkKey(hostId: string, botId: string, uid: string): string {
  return `${hostId}\u0000${botId}\u0000${uid}`
}

export function botItemActivityMarkPrefix(hostId: string, botId: string): string {
  return `${hostId}\u0000${botId}\u0000`
}
