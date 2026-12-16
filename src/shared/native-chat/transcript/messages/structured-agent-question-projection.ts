import type {
  AgentJournalRenderItem,
  AgentJournalQuestionItem
} from '../../../agent-session/journal/agent-session-journal-types'
import { isAskUserQuestionTool } from '../../../agent-status/lifecycle/agent-question-answered-intent'
import { parseAskFromToolInput } from '../../input/native-chat-ask'
import { agentJournalItemRowOrigin } from '../../../agent-session/journal/agent-session-journal-position'
import { agentJournalLinkageFields } from '../../../agent-session/journal/agent-session-journal-producer'
import type { NativeChatMessage } from '../../native-chat-types'
import { projectStructuredItemToNativeChat } from '../../../agent-session/view/structured-agent-session-projection'
import { readAgentJournalTurnFields } from '../../../agent-session/lifecycle/records/agent-session-turn-record'
import type { NativeChatResolvedPrompt } from '../../input/questions/native-chat-resolution-receipt'
import { positionsToCheckBeforeAppend } from '../../../agent-session/view/revised-in-place-lists'

type Projection = { message: NativeChatMessage | null; questionKey: string | null }
type ItemProjector = (item: AgentJournalRenderItem) => NativeChatMessage | null
type PendingGroup = { bodies: readonly AgentJournalQuestionItem[]; body: AgentJournalQuestionItem }
const pendingGroups = new WeakMap<AgentJournalQuestionItem, PendingGroup>()

function pendingGroupBody(bodies: readonly AgentJournalQuestionItem[]): AgentJournalQuestionItem {
  const first = bodies[0]!
  if (bodies.length === 1) {
    return first
  }
  const cached = pendingGroups.get(first)
  if (
    cached?.bodies.length === bodies.length &&
    bodies.every((body, index) => body === cached.bodies[index])
  ) {
    return cached.body
  }
  const body: AgentJournalQuestionItem = {
    ...first,
    questions: bodies.flatMap((question, index) =>
      question.questions?.length
        ? question.questions
        : [
            {
              id: String(index),
              question: question.question,
              options: question.options,
              multiSelect: false
            }
          ]
    )
  }
  pendingGroups.set(first, { bodies, body })
  return body
}

function questionKey(questions: readonly { question: string }[]): string | null {
  const texts = questions.map(({ question }) => question.trim())
  return texts.length > 0 && texts.every(Boolean) ? JSON.stringify(texts.sort()) : null
}

function projectItem(
  item: AgentJournalRenderItem,
  projections: WeakMap<AgentJournalRenderItem, Projection>,
  projectMessage: ItemProjector
): Projection {
  const cached = projections.get(item)
  if (cached) {
    return cached
  }
  const { body } = item
  let message = projectMessage(item)
  let key: string | null = null
  if (body.kind === 'question') {
    const questions = body.questions?.length ? body.questions : [{ question: body.question }]
    key = questionKey(questions)
    if (body.resolution.state === 'pending') {
      // A system row preserves question identity through tool folding; the receipt renders its body.
      message = {
        ...agentJournalItemRowOrigin(item),
        ...agentJournalLinkageFields(item),
        role: 'system',
        blocks: [{ type: 'text', text: body.question }]
      }
    }
  } else if (
    body.kind === 'tool-call' &&
    isAskUserQuestionTool(body.name) &&
    body.state !== 'failed'
  ) {
    const prompt = parseAskFromToolInput(body.name, body.input)
    key = prompt ? questionKey(prompt.questions) : null
  }
  const projection = { message, questionKey: key }
  projections.set(item, projection)
  return projection
}

/** Question presentation is client-local; archives and older RPC consumers keep their projection. */
type QuestionTranscript = {
  messages: NativeChatMessage[]
  receipts: ReadonlyMap<string, NativeChatResolvedPrompt>
}

function projectQuestions(
  items: readonly AgentJournalRenderItem[],
  project: (item: AgentJournalRenderItem) => Projection
): QuestionTranscript {
  const messages: NativeChatMessage[] = []
  const receipts = new Map<string, NativeChatResolvedPrompt>()
  if (!items.some(({ body }) => body.kind === 'question' || body.kind === 'approval')) {
    for (const item of items) {
      const { message } = project(item)
      if (message) {
        messages.push(message)
      }
    }
    return { messages, receipts }
  }
  // Count matching question items; a Set would hide extra same-text tool calls that were never journalled as prompts.
  const questionsByTurn = new Map<string, Map<string, number>>()
  const rows: { item: AgentJournalRenderItem; projection: Projection; turn: string }[] = []
  let turn = ''
  for (const item of items) {
    if (item.body.kind === 'message' && item.body.role === 'user') {
      turn = item.itemId
    }
    const lifecycle = readAgentJournalTurnFields(item.body)
    if (lifecycle) {
      turn = lifecycle.turnId
    }
    const projection = project(item)
    rows.push({ item, projection, turn })
    if (turn && item.body.kind === 'question' && projection.questionKey) {
      let questions = questionsByTurn.get(turn)
      if (!questions) {
        questionsByTurn.set(turn, (questions = new Map()))
      }
      questions.set(projection.questionKey, (questions.get(projection.questionKey) ?? 0) + 1)
    }
  }
  let pendingGroup: { id: string; bodies: AgentJournalQuestionItem[] } | null = null
  const finishGroup = (): void => {
    if (!pendingGroup) {
      return
    }
    receipts.set(pendingGroup.id, pendingGroupBody(pendingGroup.bodies))
    pendingGroup = null
  }
  for (const { item, projection, turn: rowTurn } of rows) {
    if (
      item.body.kind === 'tool-call' &&
      projection.questionKey &&
      (questionsByTurn.get(rowTurn)?.get(projection.questionKey) ?? 0) > 0
    ) {
      const questions = questionsByTurn.get(rowTurn)!
      const remaining = questions.get(projection.questionKey)! - 1
      if (remaining === 0) {
        questions.delete(projection.questionKey)
      } else {
        questions.set(projection.questionKey, remaining)
      }
      continue
    }
    if (item.body.kind === 'question' && item.body.resolution.state === 'pending') {
      if (pendingGroup) {
        pendingGroup.bodies.push(item.body)
        continue
      }
      pendingGroup = { id: item.itemId, bodies: [item.body] }
    } else {
      finishGroup()
      if (
        (item.body.kind === 'question' || item.body.kind === 'approval') &&
        item.body.resolution.state !== 'pending'
      ) {
        receipts.set(item.itemId, item.body)
      }
    }
    if (projection.message) {
      messages.push(projection.message)
    }
  }
  finishGroup()
  return { messages, receipts }
}

/** Whether revising or appending this item leaves every other row's question grouping and receipts as they were. */
export function isQuestionNeutralAgentJournalItem(item: AgentJournalRenderItem): boolean {
  const { body } = item
  return (
    body.kind !== 'question' &&
    body.kind !== 'approval' &&
    !(body.kind === 'tool-call' && isAskUserQuestionTool(body.name))
  )
}

/** Both revisions delimit question turns alike: a user row by its id, a turn record by its turnId. */
export function sameQuestionTurnBoundary(
  before: AgentJournalRenderItem,
  after: AgentJournalRenderItem
): boolean {
  return (
    before.itemId === after.itemId &&
    before.body.kind === after.body.kind &&
    (before.body.kind !== 'message' ||
      (after.body.kind === 'message' && before.body.role === after.body.role)) &&
    readAgentJournalTurnFields(before.body)?.turnId ===
      readAgentJournalTurnFields(after.body)?.turnId
  )
}

function canReuseReceipts(
  previous: readonly AgentJournalRenderItem[],
  items: readonly AgentJournalRenderItem[]
): boolean {
  if (items.length < previous.length) {
    return false
  }
  for (const index of positionsToCheckBeforeAppend(items, previous)) {
    const before = previous[index]!
    const item = items[index]!
    if (before === item) {
      continue
    }
    if (
      !isQuestionNeutralAgentJournalItem(before) ||
      !isQuestionNeutralAgentJournalItem(item) ||
      !sameQuestionTurnBoundary(before, item)
    ) {
      return false
    }
  }
  for (let index = previous.length; index < items.length; index += 1) {
    if (!isQuestionNeutralAgentJournalItem(items[index]!)) {
      return false
    }
  }
  return true
}

/** Each surface owns caches for the item interpretation it renders. */
export function createStructuredQuestionProjection(
  projectMessage: ItemProjector = projectStructuredItemToNativeChat,
  { memoizedJournalRows = projectMessage === projectStructuredItemToNativeChat } = {}
) {
  const projections = new WeakMap<AgentJournalRenderItem, Projection>()
  const histories = new WeakMap<readonly AgentJournalRenderItem[], QuestionTranscript>()
  const project = (item: AgentJournalRenderItem): Projection =>
    memoizedJournalRows && (item.body.kind === 'message' || item.body.kind === 'turn')
      ? { message: projectMessage(item), questionKey: null }
      : projectItem(item, projections, projectMessage)
  const history = (items: readonly AgentJournalRenderItem[]) => {
    let state = histories.get(items)
    if (!state) {
      state = projectQuestions(items, project)
      histories.set(items, state)
    }
    return state
  }
  const receiptStream = () => {
    let previous:
      | { items: readonly AgentJournalRenderItem[]; receipts: QuestionTranscript['receipts'] }
      | undefined
    return (items: readonly AgentJournalRenderItem[]): QuestionTranscript['receipts'] => {
      if (previous?.items === items) {
        return previous.receipts
      }
      const receipts =
        previous && canReuseReceipts(previous.items, items)
          ? previous.receipts
          : history(items).receipts
      previous = { items, receipts }
      return receipts
    }
  }
  return {
    transcript: history,
    receiptStream,
    messages: (items: readonly AgentJournalRenderItem[]) => history(items).messages
  }
}
