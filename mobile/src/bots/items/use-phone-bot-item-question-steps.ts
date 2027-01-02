// The desktop's question steps on the phone (src/shared/bots/use-bot-item-question-steps): an ask's
// held answers stay for the app session, as the comment box's drafts do.
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore
} from 'react'
import type { BotItemStatus } from '../../../../src/shared/bots/bot-items'
import {
  botItemReplyTargetKey,
  sessionBotItemReplyTargets
} from '../../../../src/shared/bots/bot-item-reply-target'
import {
  botItemHeldAnswersScope,
  createBotItemQuestionStepsHooks
} from '../../../../src/shared/bots/use-bot-item-question-steps'
import {
  acceptBotItemListReadSeq,
  botItemListRetirer,
  bumpBotItemDraftClock,
  clearAbsentOnRead,
  confirmAbsentOnRead,
  isBotItemAskCardOnPage,
  type ListedBotItem
} from './bot-item-ask-card-drafts'

const SCOPE_PREFIX = botItemHeldAnswersScope('', '').slice(0, -1)

type OffPageHeldRow = { itemKey: string; uid: string; askId: string; at: number }

const held = new Map<string, string>()
const listeners = new Map<string, Set<() => void>>()
const offPageHeldRows = new Map<string, Map<string, OffPageHeldRow>>()
const absentHeldOnce = new Map<string, Set<string>>()
const latestHeldReadSeq = new Map<string, number>()

function dropOffPageHeldRow(bot: string, scopeKey: string): void {
  clearAbsentOnRead(absentHeldOnce, bot, scopeKey)
  const rows = offPageHeldRows.get(bot)
  if (rows?.delete(scopeKey) && rows.size === 0) {
    offPageHeldRows.delete(bot)
    latestHeldReadSeq.delete(bot)
  }
}

/** An ask's held answers on the item `itemScope` names, as stored. */
export function readPhoneBotItemHeldAnswers(itemScope: string, askId: string): string {
  return held.get(botItemHeldAnswersScope(itemScope, askId)) ?? ''
}

function useHeldDraft(scopeKey: string): { draft: string; setDraft: (next: string) => void } {
  const draft = useSyncExternalStore(
    useCallback(
      (listener: () => void) => {
        const set = listeners.get(scopeKey) ?? new Set()
        set.add(listener)
        listeners.set(scopeKey, set)
        return () => {
          set.delete(listener)
          if (set.size === 0) {
            listeners.delete(scopeKey)
          }
        }
      },
      [scopeKey]
    ),
    () => held.get(scopeKey) ?? ''
  )
  const setDraft = useCallback(
    (next: string) => {
      if (next) {
        held.set(scopeKey, next)
      } else {
        held.delete(scopeKey)
      }
      listeners.get(scopeKey)?.forEach((listener) => listener())
    },
    [scopeKey]
  )
  useEffect(() => {
    if (scopeKey.endsWith(':')) {
      return
    }
    const colon = scopeKey.lastIndexOf(':')
    const itemKey =
      scopeKey.startsWith(SCOPE_PREFIX) && colon > SCOPE_PREFIX.length
        ? scopeKey.slice(SCOPE_PREFIX.length, colon)
        : ''
    const askId = itemKey ? scopeKey.slice(colon + 1) : ''
    const nul = itemKey.lastIndexOf('\0')
    const bot = nul > 0 && nul < itemKey.length - 1 ? itemKey.slice(0, nul) : ''
    if (bot) {
      dropOffPageHeldRow(bot, scopeKey)
    }
    return () => {
      if (!bot) {
        return
      }
      if (askId && held.get(scopeKey)) {
        clearAbsentOnRead(absentHeldOnce, bot, scopeKey)
        const rows = offPageHeldRows.get(bot) ?? new Map<string, OffPageHeldRow>()
        rows.set(scopeKey, {
          itemKey,
          uid: itemKey.slice(nul + 1),
          askId,
          at: bumpBotItemDraftClock()
        })
        offPageHeldRows.set(bot, rows)
      } else {
        dropOffPageHeldRow(bot, scopeKey)
      }
    }
  }, [scopeKey])
  return { draft, setDraft }
}

/** Retires loaded off-page legacy `itemAnswers` rows closed or absent across two open reads. */
export function retireClosedPhoneBotItemHeldAnswers(
  hostKey: string,
  botId: string,
  items: readonly ListedBotItem[],
  askedAt: number,
  counts?: Partial<Record<BotItemStatus, number>>,
  readSeq?: number
): void {
  const bot = `${hostKey}\0${botId}`
  const rows = offPageHeldRows.get(bot)
  if (!rows) {
    clearAbsentOnRead(absentHeldOnce, bot)
    latestHeldReadSeq.delete(bot)
    return
  }
  if (!acceptBotItemListReadSeq(latestHeldReadSeq, bot, readSeq)) {
    return
  }
  const { openComplete, classify } = botItemListRetirer(items, counts)
  if (!openComplete) {
    clearAbsentOnRead(absentHeldOnce, bot)
  }
  for (const [scopeKey, entry] of rows) {
    if (entry.at > askedAt || isBotItemAskCardOnPage(entry.itemKey)) {
      clearAbsentOnRead(absentHeldOnce, bot, scopeKey)
      continue
    }
    const reason = classify(entry.uid, entry.askId)
    const shouldRetire =
      reason === 'closed' ||
      (reason === 'absent' && confirmAbsentOnRead(absentHeldOnce, bot, scopeKey))
    if (reason !== 'absent') {
      clearAbsentOnRead(absentHeldOnce, bot, scopeKey)
    }
    if (shouldRetire) {
      held.delete(scopeKey)
      listeners.get(scopeKey)?.forEach((listener) => listener())
      dropOffPageHeldRow(bot, scopeKey)
      sessionBotItemReplyTargets.write(botItemReplyTargetKey(entry.itemKey), '')
    }
  }
}

export const { useBotItemHeldAnswers, useBotItemQuestionSteps } = createBotItemQuestionStepsHooks(
  { useCallback, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore },
  useHeldDraft
)
