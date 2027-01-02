import { createElement, useEffect } from 'react'
import { act, create } from 'react-test-renderer'
import { expect, it } from 'vitest'
import type { BotItemQuestionShape } from '../../../../src/shared/bots/bot-item-ask'
import {
  botItemHeldAnswer,
  type BotItemHeldAnswers
} from '../../../../src/shared/bots/bot-item-held-answers'
import {
  botItemReplyTargetKey,
  sessionBotItemReplyTargets
} from '../../../../src/shared/bots/bot-item-reply-target'
import { botItemHeldAnswersScope } from '../../../../src/shared/bots/use-bot-item-question-steps'
import { makeTestBotItem } from '../../../../src/shared/bots/bot-item.test-fixture'
import type { BotItem } from '../../../../src/shared/bots/bot-items'
import {
  botItemAskCardDraftsClock,
  botItemAskCardKey,
  nextBotItemListReadSeq,
  readBotItemAskCardDraft,
  retireBotItemAskCardDraft,
  retireClosedBotItemAskCardDrafts,
  saveBotItemAskCardDraft,
  useBotItemAskCardOnPage,
  type ListedBotItem
} from './bot-item-ask-card-drafts'
import {
  readPhoneBotItemHeldAnswers,
  retireClosedPhoneBotItemHeldAnswers,
  useBotItemHeldAnswers
} from './use-phone-bot-item-question-steps'

const REPLY_TARGET = '{"bound":{"id":"e10:0","explicit":false},"wasEmpty":false,"hidden":null}'
const ZERO_OPEN_COUNTS = { planned: 0, working: 0, waiting: 0, needs_you: 0 }
const ASK_OTHER_PICK = -1

const typed = (other: string) => ({ '0': { picks: [], other } })
const save = (key: string, other = `words for ${key}`) =>
  saveBotItemAskCardDraft(key, 'e1', typed(other))

it('keeps every open item’s card however many were typed since, until the host says it’s over', () => {
  const keys = Array.from({ length: 40 }, (_, at) => botItemAskCardKey('host', 'bot', `a-${at}`))
  saveBotItemAskCardDraft(keys[0]!, 'e1', { '0': { picks: [1], other: 'first words' } })
  keys.slice(1).forEach((key) => save(key))

  expect(readBotItemAskCardDraft(keys[0]!, 'e1')).toEqual({
    '0': { picks: [1], other: 'first words' }
  })
  keys
    .slice(1)
    .forEach((key) => expect(readBotItemAskCardDraft(key, 'e1')).toEqual(typed(`words for ${key}`)))
})

it('drops the cards of items a list read shows closed, and keeps open items’ and other hosts’', () => {
  const card = (host: string, bot: string, uid: string) => botItemAskCardKey(host, bot, uid)
  const done = card('host', 'bot', 'b-done')
  const canceled = card('host', 'bot', 'b-canceled')
  const open = card('host', 'bot', 'b-open')
  const unlisted = card('host', 'bot', 'b-unlisted')
  const otherHost = card('other', 'bot', 'b-done')
  const otherBot = card('host', 'other', 'b-done')
  ;[done, canceled, open, unlisted, otherHost, otherBot].forEach((key) => save(key))

  retireClosedBotItemAskCardDrafts(
    'host',
    'bot',
    [
      { uid: 'b-done', status: 'done' },
      { uid: 'b-canceled', status: 'canceled' },
      { uid: 'b-open', status: 'needs_you' }
    ],
    botItemAskCardDraftsClock()
  )

  expect(readBotItemAskCardDraft(done, 'e1')).toBeUndefined()
  expect(readBotItemAskCardDraft(canceled, 'e1')).toBeUndefined()
  ;[open, unlisted, otherHost, otherBot].forEach((key) =>
    expect(readBotItemAskCardDraft(key, 'e1')).toEqual(typed(`words for ${key}`))
  )
})

it('keeps a card typed or shown waiting after the list read was asked, as its item may have reopened', () => {
  const typedAfter = botItemAskCardKey('host', 'bot', 'c-typed')
  const shownAfter = botItemAskCardKey('host', 'bot', 'c-shown')
  const before = botItemAskCardKey('host', 'bot', 'c-before')
  save(shownAfter)
  save(before)
  const askedAt = botItemAskCardDraftsClock()
  save(typedAfter)
  retireBotItemAskCardDraft(
    shownAfter,
    makeTestBotItem(1, { status: 'needs_you', waitingAsk: 'e1' }),
    []
  )

  retireClosedBotItemAskCardDrafts(
    'host',
    'bot',
    ['c-typed', 'c-shown', 'c-before'].map((uid) => ({ uid, status: 'done' as const })),
    askedAt
  )

  expect(readBotItemAskCardDraft(typedAfter, 'e1')).toEqual(typed(`words for ${typedAfter}`))
  expect(readBotItemAskCardDraft(shownAfter, 'e1')).toEqual(typed(`words for ${shownAfter}`))
  expect(readBotItemAskCardDraft(before, 'e1')).toBeUndefined()
})

it('looks at none of a list read’s rows while only other bots hold cards', () => {
  save(botItemAskCardKey('scan-host', 'other', 'd-1'))
  save(botItemAskCardKey('other-host', 'scan-bot', 'd-2'))
  let visits = 0
  const row = (uid: string): Pick<BotItem, 'uid' | 'status'> => ({
    get uid() {
      visits++
      return uid
    },
    get status(): BotItem['status'] {
      visits++
      return 'done'
    }
  })

  retireClosedBotItemAskCardDrafts(
    'scan-host',
    'scan-bot',
    ['d-1', 'd-2', 'd-3'].map(row),
    botItemAskCardDraftsClock()
  )

  expect(visits).toBe(0)
  expect(
    readBotItemAskCardDraft(botItemAskCardKey('scan-host', 'other', 'd-1'), 'e1')
  ).toBeDefined()
  expect(
    readBotItemAskCardDraft(botItemAskCardKey('other-host', 'scan-bot', 'd-2'), 'e1')
  ).toBeDefined()
})

it('drops a bot’s last card and keeps taking new ones for it', () => {
  const key = botItemAskCardKey('refill-host', 'bot', 'e-1')
  save(key)
  retireClosedBotItemAskCardDrafts(
    'refill-host',
    'bot',
    [{ uid: 'e-1', status: 'canceled' }],
    botItemAskCardDraftsClock()
  )
  expect(readBotItemAskCardDraft(key, 'e1')).toBeUndefined()

  save(key, 'typed again')
  expect(readBotItemAskCardDraft(key, 'e1')).toEqual(typed('typed again'))
})

function OnPageCard({ itemKey }: { itemKey: string }) {
  useBotItemAskCardOnPage(itemKey)
  return null
}

function HeldHarness({
  scopeKey,
  shape,
  holdRef
}: {
  scopeKey: string
  shape: BotItemQuestionShape
  holdRef: { current: ((answers: BotItemHeldAnswers) => void) | null }
}) {
  const { hold } = useBotItemHeldAnswers(scopeKey, shape)
  useEffect(() => {
    holdRef.current = hold
  }, [hold, holdRef])
  return null
}

async function holdOffPageAnswers(
  itemKey: string,
  askId: string,
  decisions: BotItemQuestionShape['decisions']
): Promise<void> {
  const holdRef: { current: ((answers: BotItemHeldAnswers) => void) | null } = { current: null }
  let renderer!: ReturnType<typeof create>
  let mounted = false
  try {
    await act(async () => {
      renderer = create(
        createElement(HeldHarness, {
          scopeKey: botItemHeldAnswersScope(itemKey, askId),
          shape: { body: '', decisions },
          holdRef
        })
      )
      mounted = true
    })
    expect(holdRef.current).not.toBeNull()
    await act(async () => {
      holdRef.current?.([botItemHeldAnswer('Custom'), null])
    })
    await act(async () => renderer.unmount())
    mounted = false
  } finally {
    if (mounted) {
      await act(async () => renderer.unmount())
    }
  }
}

it('retires absent drafts on 2nd open-complete read; explicit done retires on 1st', async () => {
  const hostKey = 'host-1\nlocal'
  const botId = 'bot-1'
  const key = (uid: string) => botItemAskCardKey(hostKey, botId, uid)
  const target = (uid: string) => botItemReplyTargetKey(key(uid))

  saveBotItemAskCardDraft(key('gone'), 'e10', { '0': { picks: [0], other: '' } })
  sessionBotItemReplyTargets.write(target('gone'), REPLY_TARGET)
  saveBotItemAskCardDraft(key('closedNow'), 'e10', { '0': { picks: [0], other: '' } })
  sessionBotItemReplyTargets.write(target('closedNow'), REPLY_TARGET)
  saveBotItemAskCardDraft(key('openPage'), 'e10', { '0': { picks: [0], other: '' } })

  let renderer!: ReturnType<typeof create>
  try {
    await act(async () => {
      renderer = create(createElement(OnPageCard, { itemKey: key('openPage') }))
    })
    const askedAt = botItemAskCardDraftsClock()
    saveBotItemAskCardDraft(key('newer'), 'e10', { '0': { picks: [0], other: '' } })

    retireClosedBotItemAskCardDrafts(hostKey, botId, [], askedAt, { needs_you: 1 })
    retireClosedBotItemAskCardDrafts(hostKey, botId, [], askedAt, {})
    retireClosedBotItemAskCardDrafts(hostKey, botId, [], askedAt)
    expect(readBotItemAskCardDraft(key('gone'), 'e10')).toBeDefined()
    expect(sessionBotItemReplyTargets.read(target('gone'))).toBe(REPLY_TARGET)

    const doneRow: ListedBotItem[] = [{ uid: 'closedNow', status: 'done' }]
    retireClosedBotItemAskCardDrafts(hostKey, botId, doneRow, askedAt, { done: 1 })
    expect(readBotItemAskCardDraft(key('closedNow'), 'e10')).toBeUndefined()
    expect(sessionBotItemReplyTargets.read(target('closedNow'))).toBe('')
    expect(readBotItemAskCardDraft(key('gone'), 'e10')).toBeDefined()
    expect(sessionBotItemReplyTargets.read(target('gone'))).toBe(REPLY_TARGET)

    retireClosedBotItemAskCardDrafts(hostKey, botId, [], askedAt, {})
    retireClosedBotItemAskCardDrafts(hostKey, botId, [], askedAt, ZERO_OPEN_COUNTS)
    expect(readBotItemAskCardDraft(key('gone'), 'e10')).toBeDefined()

    retireClosedBotItemAskCardDrafts(hostKey, botId, [], askedAt, ZERO_OPEN_COUNTS)
    expect(readBotItemAskCardDraft(key('gone'), 'e10')).toBeUndefined()
    expect(sessionBotItemReplyTargets.read(target('gone'))).toBe('')
    expect(readBotItemAskCardDraft(key('openPage'), 'e10')).toBeDefined()
    expect(readBotItemAskCardDraft(key('newer'), 'e10')).toBeDefined()
  } finally {
    await act(async () => renderer.unmount())
  }
})

it('retires replaced needs_you drafts only without words and preserves reply targets', () => {
  const hostKey = 'host-2\nlocal'
  const botId = 'bot-2'
  const key = (uid: string) => botItemAskCardKey(hostKey, botId, uid)
  const target = (uid: string) => botItemReplyTargetKey(key(uid))
  const decisions = [{ question: 'Ship?', replies: [{ label: 'Yes', recommended: false }] }]

  saveBotItemAskCardDraft(key('pickOnly'), 'e10', { '0': { picks: [0], other: '' } })
  sessionBotItemReplyTargets.write(target('pickOnly'), REPLY_TARGET)
  saveBotItemAskCardDraft(key('withWords'), 'e10', {
    '0': { picks: [ASK_OTHER_PICK], other: 'Wait for QA' }
  })
  sessionBotItemReplyTargets.write(target('withWords'), REPLY_TARGET)
  saveBotItemAskCardDraft(key('working'), 'e10', { '1': { picks: [0], other: '' } })
  saveBotItemAskCardDraft(key('prose'), 'e10', { '0': { picks: [0], other: '' } })

  const askedAt = botItemAskCardDraftsClock()
  retireClosedBotItemAskCardDrafts(
    hostKey,
    botId,
    [
      { uid: 'pickOnly', status: 'needs_you', question: { eventId: 'e12', text: 'Q', decisions } },
      { uid: 'withWords', status: 'needs_you', question: { eventId: 'e12', text: 'Q', decisions } },
      { uid: 'working', status: 'working', question: null },
      { uid: 'prose', status: 'needs_you', question: { eventId: 'e12', text: 'Status?' } }
    ],
    askedAt,
    { needs_you: 3, working: 1 }
  )

  expect(readBotItemAskCardDraft(key('pickOnly'), 'e10')).toBeUndefined()
  expect(sessionBotItemReplyTargets.read(target('pickOnly'))).toBe(REPLY_TARGET)
  expect(readBotItemAskCardDraft(key('withWords'), 'e10')).toBeDefined()
  expect(sessionBotItemReplyTargets.read(target('withWords'))).toBe(REPLY_TARGET)
  expect(readBotItemAskCardDraft(key('working'), 'e10')).toBeDefined()
  expect(readBotItemAskCardDraft(key('prose'), 'e10')).toBeDefined()
})

it('retires loaded off-page held answers only when closed, not when replaced', async () => {
  const hostKey = 'host-3\nlocal'
  const botId = 'bot-3'
  const itemKey = botItemAskCardKey(hostKey, botId, 'legacy')
  const target = botItemReplyTargetKey(itemKey)
  const decisions = [
    { question: 'Env?', replies: [{ label: 'Prod', recommended: false }] },
    { question: 'Tag?', replies: [{ label: 'v1', recommended: false }] }
  ]
  await holdOffPageAnswers(itemKey, 'e10', decisions)
  sessionBotItemReplyTargets.write(target, REPLY_TARGET)
  expect(readPhoneBotItemHeldAnswers(itemKey, 'e10')).not.toBe('')

  const askedAt = botItemAskCardDraftsClock()
  const nextAsk = { eventId: 'e12', text: 'Q', decisions }
  const replaced: ListedBotItem[] = [{ uid: 'legacy', status: 'needs_you', question: nextAsk }]
  retireClosedPhoneBotItemHeldAnswers(hostKey, botId, replaced, askedAt, { needs_you: 1 })
  expect(readPhoneBotItemHeldAnswers(itemKey, 'e10')).not.toBe('')
  expect(sessionBotItemReplyTargets.read(target)).toBe(REPLY_TARGET)

  const closed: ListedBotItem[] = [{ uid: 'legacy', status: 'done' }]
  retireClosedPhoneBotItemHeldAnswers(hostKey, botId, closed, askedAt, { done: 1 })
  expect(readPhoneBotItemHeldAnswers(itemKey, 'e10')).toBe('')
  expect(sessionBotItemReplyTargets.read(target)).toBe('')
})

it('ignores stale list replies older than a newer applied read', async () => {
  const hostKey = 'host-4\nlocal'
  const botId = 'bot-4'
  const cardKey = botItemAskCardKey(hostKey, botId, 'reopenedCard')
  const cardTarget = botItemReplyTargetKey(cardKey)
  const heldKey = botItemAskCardKey(hostKey, botId, 'reopenedHeld')
  const heldTarget = botItemReplyTargetKey(heldKey)
  const decisions = [
    { question: 'Env?', replies: [{ label: 'Prod', recommended: false }] },
    { question: 'Tag?', replies: [{ label: 'v1', recommended: false }] }
  ]

  saveBotItemAskCardDraft(cardKey, 'e10', { '0': { picks: [ASK_OTHER_PICK], other: 'Keep me' } })
  sessionBotItemReplyTargets.write(cardTarget, REPLY_TARGET)
  await holdOffPageAnswers(heldKey, 'e10', decisions)
  sessionBotItemReplyTargets.write(heldTarget, REPLY_TARGET)

  const askedAt = botItemAskCardDraftsClock()
  const stale1 = nextBotItemListReadSeq()
  const stale2 = nextBotItemListReadSeq()
  const fresh = nextBotItemListReadSeq()
  const openRows: ListedBotItem[] = [
    { uid: 'reopenedCard', status: 'needs_you' },
    { uid: 'reopenedHeld', status: 'needs_you' }
  ]

  retireClosedBotItemAskCardDrafts(hostKey, botId, openRows, askedAt, { needs_you: 2 }, fresh)
  retireClosedPhoneBotItemHeldAnswers(hostKey, botId, openRows, askedAt, { needs_you: 2 }, fresh)
  retireClosedBotItemAskCardDrafts(hostKey, botId, [], askedAt, ZERO_OPEN_COUNTS, stale1)
  retireClosedBotItemAskCardDrafts(hostKey, botId, [], askedAt, ZERO_OPEN_COUNTS, stale2)
  retireClosedPhoneBotItemHeldAnswers(hostKey, botId, [], askedAt, ZERO_OPEN_COUNTS, stale1)
  retireClosedPhoneBotItemHeldAnswers(hostKey, botId, [], askedAt, ZERO_OPEN_COUNTS, stale2)

  expect(readBotItemAskCardDraft(cardKey, 'e10')).toBeDefined()
  expect(sessionBotItemReplyTargets.read(cardTarget)).toBe(REPLY_TARGET)
  expect(readPhoneBotItemHeldAnswers(heldKey, 'e10')).not.toBe('')
  expect(sessionBotItemReplyTargets.read(heldTarget)).toBe(REPLY_TARGET)

  const next1 = nextBotItemListReadSeq()
  const next2 = nextBotItemListReadSeq()
  retireClosedBotItemAskCardDrafts(hostKey, botId, [], askedAt, ZERO_OPEN_COUNTS, next1)
  retireClosedPhoneBotItemHeldAnswers(hostKey, botId, [], askedAt, ZERO_OPEN_COUNTS, next1)
  expect(readBotItemAskCardDraft(cardKey, 'e10')).toBeDefined()
  expect(readPhoneBotItemHeldAnswers(heldKey, 'e10')).not.toBe('')

  retireClosedBotItemAskCardDrafts(hostKey, botId, [], askedAt, ZERO_OPEN_COUNTS, next2)
  retireClosedPhoneBotItemHeldAnswers(hostKey, botId, [], askedAt, ZERO_OPEN_COUNTS, next2)
  expect(readBotItemAskCardDraft(cardKey, 'e10')).toBeUndefined()
  expect(sessionBotItemReplyTargets.read(cardTarget)).toBe('')
  expect(readPhoneBotItemHeldAnswers(heldKey, 'e10')).toBe('')
  expect(sessionBotItemReplyTargets.read(heldTarget)).toBe('')
})
