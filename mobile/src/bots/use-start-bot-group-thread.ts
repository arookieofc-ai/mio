import { useState } from 'react'
import type { RpcClient } from '../transport/rpc/rpc-client-contract'
import { botFailureMessage } from './bot-failure-message'
import { groupNewThread } from './bot-group-operations'

// Keeping try/finally outside the room lets React Compiler reuse the posts while typing.
export function useStartBotGroupThread(
  client: RpcClient,
  groupId: string,
  openRoom: (threadId: string) => void,
  setError: (error: string) => void
) {
  const [startingThread, setStartingThread] = useState(false)
  const startThread = async () => {
    if (startingThread) {
      return
    }
    setStartingThread(true)
    try {
      const result = groupNewThread.interpret(await groupNewThread.request(client, { groupId }))
      openRoom(result.threadId)
    } catch (error) {
      setError(botFailureMessage(error) ?? String(error))
    } finally {
      setStartingThread(false)
    }
  }
  return { startThread, startingThread }
}
