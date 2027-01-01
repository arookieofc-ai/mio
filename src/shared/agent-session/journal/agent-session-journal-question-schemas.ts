import * as z from 'zod'
import { lazyZodObject } from '../../schema/lazy-zod-schema'
import { AGENT_JOURNAL_PROMPT_INTENTS } from './agent-session-journal-types'

export const AgentJournalPromptOptionSchema = lazyZodObject(() => ({
  id: z.string(),
  label: z.string(),
  description: z.string().optional(),
  preview: z.string().optional(),
  intent: z.enum(AGENT_JOURNAL_PROMPT_INTENTS).optional()
}))

export const AgentJournalFreeTextInputSchema = lazyZodObject(() => ({
  allowEmpty: z.boolean().optional(),
  multiline: z.boolean().optional(),
  initialValue: z.string().optional(),
  placeholder: z.string().optional()
}))

export const AgentJournalQuestionSchema = lazyZodObject(() => ({
  id: z.string(),
  question: z.string(),
  header: z.string().optional(),
  multiSelect: z.boolean(),
  options: z.array(AgentJournalPromptOptionSchema),
  freeTextQuestionId: z.string().optional(),
  freeTextInput: AgentJournalFreeTextInputSchema.optional(),
  skippable: z.literal(true).optional()
}))

export const AgentJournalResolutionSchema = lazyZodObject(() => ({
  state: z.string().min(1),
  selectedOptionId: z.string().nullable(),
  answers: z
    .array(
      z.object({
        questionId: z.string(),
        optionIds: z.array(z.string()),
        other: z.string().optional()
      })
    )
    .optional(),
  resolvedBy: z.string().nullable(),
  resolvedByDevice: z
    .discriminatedUnion('kind', [
      z.object({ kind: z.literal('current') }),
      z.object({ kind: z.literal('named'), name: z.string() })
    ])
    .optional(),
  resolvedAt: z.number().nullable()
}))

export const AgentJournalApprovalMatchedAskRuleSchema = lazyZodObject(() => ({
  source: z.string(),
  toolName: z.string(),
  ruleContent: z.string().optional()
}))
