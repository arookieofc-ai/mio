import { z } from 'zod'
import { lazyZodObject } from '../../schema/lazy-zod-schema'
import { OptionalString, requiredString } from '../rpc-param-primitives'

export const ListNotifications = lazyZodObject(() => ({
  // Preserve Enterprise host through Zod parsing so gh requests target the correct host.
  host: OptionalString,
  all: z.boolean().optional(),
  participating: z.boolean().optional()
}))

export const NotificationThread = lazyZodObject(() => ({
  threadId: requiredString('Missing notification thread id'),
  host: OptionalString
}))

export const MarkAllNotificationsRead = lazyZodObject(() => ({
  host: OptionalString,
  lastReadAt: OptionalString
}))
