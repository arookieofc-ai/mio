const epoch = 'transcript'
const baseTime = 1745550000000
export const sessionId = 'projection'
export const hostNow = baseTime + 80_000_000
const prose = (text) => [{ type: 'text', text }]

export function history(count, role) {
  const items = []
  for (let turn = 0; turn < count; turn++) {
    const userItemId = `user-${turn}`
    const turnId = `turn-${turn}`
    const startedAt = baseTime + turn * 10_000
    function add(itemId, body) {
      items.push({
        itemId,
        body,
        revision: 1,
        observedAt: startedAt,
        sequence: items.length + 1,
        turnScope: body.kind === 'turn' ? { kind: 'thread' } : { kind: 'turn', turnItemId: turnId }
      })
    }
    add(userItemId, { kind: 'message', role: 'user', blocks: prose(`Review change ${turn}`) })
    add(turnId, {
      kind: 'turn',
      turnId,
      userItemId,
      startedAt,
      ...(turn === count - 1
        ? { state: 'running' }
        : { state: 'completed', completedAt: startedAt + 3200 })
    })
    add(`reply-${turn}`, {
      kind: 'message',
      role: turn === count - 1 ? role : 'assistant',
      blocks: prose(`The change in file ${turn}`)
    })
  }
  const { itemId, observedAt, body } = items.at(-2)
  const { kind: _kind, ...turn } = body
  return {
    type: 'snapshot',
    sessionId,
    hostNow,
    page: {
      sessionId,
      epoch,
      items,
      working: true,
      latestTurn: { itemId, observedAt, turn },
      direction: 'before',
      removedItemIds: [],
      submissions: [],
      window: { oldest: null, newest: null, nextCursor: { epoch, sequence: items.length } },
      hasOlder: false,
      hasNewer: false
    }
  }
}

export function appendText(state, index) {
  const prior = state.items.at(-1)
  const text = `${prior.body.blocks[0].text} ${index}`
  return batch(state, {
    ...prior,
    revision: prior.revision + 1,
    body: { ...prior.body, blocks: prose(text) }
  })
}

export function batch(state, item) {
  return {
    type: 'batch',
    sessionId,
    working: true,
    latestTurn: structuredClone(state.latestTurn),
    batch: {
      cursor: { epoch, sequence: state.cursor.sequence + 1 },
      items: [item],
      removedItemIds: [],
      submissions: []
    }
  }
}
