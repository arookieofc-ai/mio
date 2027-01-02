import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  createBotShareCandidateBuildHook,
  type BotShareCandidateBuildState,
  type BotShareCandidateSource,
  type PrepareBotShareCandidate
} from '../../../../src/shared/bots/use-bot-share-candidate-build'
import { randomV4Uuid } from '../../platform/random-v4-uuid'
import type { RpcClient } from '../../transport/rpc/rpc-client-contract'
import { botShareErrorMessage } from './bot-share-copy'
import { botSharePrepare, type PhoneShareCandidate } from './bot-share-operations'

export type PhoneShareCandidateState = BotShareCandidateBuildState<PhoneShareCandidate>
export type PhoneShareCandidateSource = BotShareCandidateSource

const useCandidateBuild = createBotShareCandidateBuildHook({
  useCallback,
  useEffect,
  useRef,
  useState
})

export function usePhoneBotShareCandidate(
  client: RpcClient | null,
  botId: string,
  startFrom: PhoneShareCandidateSource
): PhoneShareCandidateState {
  const prepare = useMemo<PrepareBotShareCandidate<PhoneShareCandidate> | null>(() => {
    if (!client) {
      return null
    }
    return async (selection, options) => {
      try {
        const value = botSharePrepare.interpret(
          await botSharePrepare.request(client, { botId, ...selection, ...options })
        )
        return { ok: true, value }
      } catch (cause) {
        return { ok: false, error: botShareErrorMessage(cause) }
      }
    }
  }, [client, botId])
  return useCandidateBuild(prepare, startFrom, randomV4Uuid, false)
}
