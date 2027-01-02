import { z } from 'zod'
import { lazyZodSchema } from '../../../shared/schema/lazy-zod-schema'
import {
  readAgentSessionPromptAnswerProblem,
  withPromptAnswerProblem,
  type AgentSessionPromptAnswerProblem
} from '../../../shared/agent-session/failures/agent-session-prompt-answer-problem'
import { AcpRpcError } from '../transport/acp-errors'

export const choiceSchema = lazyZodSchema(() =>
  z.looseObject({
    const: z.string(),
    title: z.string().optional(),
    description: z.string().optional()
  })
)
export const propertySchema = lazyZodSchema(() =>
  z.looseObject({
    type: z.enum(['string', 'boolean', 'array', 'number', 'integer']),
    title: z.string().optional(),
    description: z.string().optional(),
    format: z.string().optional(),
    default: z.unknown().optional(),
    minLength: z.number().optional(),
    maxLength: z.number().optional(),
    minItems: z.number().optional(),
    maxItems: z.number().optional(),
    minimum: z.number().optional(),
    maximum: z.number().optional(),
    enum: z.array(z.string()).optional(),
    oneOf: z.array(choiceSchema).optional(),
    items: z
      .looseObject({
        enum: z.array(z.string()).optional(),
        anyOf: z.array(choiceSchema).optional()
      })
      .optional()
  })
)
export type Property = z.infer<typeof propertySchema>

export function isNumberField(property: Property): boolean {
  return property.type === 'number' || property.type === 'integer'
}

const isoDate = lazyZodSchema(() => z.iso.date())
const isoDateTime = lazyZodSchema(() => z.iso.datetime({ offset: true }))

export function dateFieldFormat({ type, format }: Property): 'date' | 'date-time' | undefined {
  if (type !== 'string') {
    return undefined
  }
  return format === 'date' || format === 'date-time' ? format : undefined
}

function dateFieldSchema(format: 'date' | 'date-time'): z.ZodType<string> {
  return format === 'date' ? isoDate : isoDateTime
}

export function fieldLabel(key: string, property: Property): string {
  return property.title?.trim() || key
}

function invalidFieldAnswer(
  property: Property,
  problem: AgentSessionPromptAnswerProblem
): AcpRpcError {
  const normalized = readAgentSessionPromptAnswerProblem(problem)
  const label = normalized ? ` for "${normalized.field}"` : ''
  const message =
    problem.kind === 'invalidDate'
      ? `Expected a valid date (YYYY-MM-DD)${label}`
      : problem.kind === 'invalidDateTime'
        ? `Expected a valid date-time with a time-zone offset (YYYY-MM-DDTHH:MM:SSZ)${label}`
        : `Expected a valid ${property.type} within the requested bounds${label}`
  const error = new AcpRpcError(-32602, message)
  return normalized ? withPromptAnswerProblem(error, normalized) : error
}

export function withinLimits<T extends string | string[]>(
  property: Property,
  answer: T,
  field: string
): T {
  const list = property.type === 'array'
  const min = (list ? property.minItems : property.minLength) ?? 0
  const max = (list ? property.maxItems : property.maxLength) ?? Infinity
  // Form schemas count characters rather than UTF-16 units.
  const count = Array.from<string>(answer).length
  if (count < min || count > max) {
    throw invalidFieldAnswer(property, { kind: 'invalidValue', field })
  }
  return answer
}

export function textFieldValue(property: Property, text: string, field: string): number | string {
  if (isNumberField(property)) {
    const value = Number(text)
    if (
      (typeof property.minimum === 'number' && value < property.minimum) ||
      (typeof property.maximum === 'number' && value > property.maximum)
    ) {
      throw invalidFieldAnswer(property, { kind: 'invalidValue', field })
    }
    return fitsNumberField(property, value) ? value : text
  }
  const format = dateFieldFormat(property)
  if (format && !dateFieldSchema(format).safeParse(text).success) {
    throw invalidFieldAnswer(property, {
      kind: format === 'date' ? 'invalidDate' : 'invalidDateTime',
      field
    })
  }
  return withinLimits(property, text, field)
}

export function fitsNumberField(property: Property, value: number): boolean {
  return property.type === 'integer' ? Number.isInteger(value) : Number.isFinite(value)
}
