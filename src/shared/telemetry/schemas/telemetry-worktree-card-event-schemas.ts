import { z } from 'zod'
import { lazyZodSchema } from '../../schema/lazy-zod-schema'
import { telemetryEventProperties } from './telemetry-event-properties'

const worktreeCardStyleSchema = lazyZodSchema(() => z.enum(['classic', 'new']))

export const worktreeCardsIntroActionSchema = telemetryEventProperties(() => ({
  action: z.enum(['shown', 'flipped', 'kept', 'dismissed']),
  switch_position: worktreeCardStyleSchema
}))

export const worktreeCardStyleChangedSchema = telemetryEventProperties(() => ({
  style: worktreeCardStyleSchema,
  source: z.enum(['intro_note', 'options_menu', 'settings'])
}))
