import { useLayoutEffect, useMemo, useRef } from 'react'
import { positionsRevisedFrom } from '../../../../../../src/shared/agent-session/view/revised-in-place-lists'
import {
  buildMobileNativeChatTransientData,
  type MobileNativeChatPendingItem
} from './mobile-native-chat-render-data'
import type { NativeChatMessage } from '../../../../../../src/shared/native-chat/native-chat-types'
import { orderNativeChatDisplayMessages } from '../../../../../../src/shared/native-chat/transcript/messages/native-chat-message-order'

type Input = Parameters<typeof buildMobileNativeChatTransientData>[0]
type Preview = { urls: readonly string[]; row: NativeChatMessage }
type Pending = { input: MobileNativeChatPendingItem; row: NativeChatMessage }
export type MobileNativeChatTransientProjection = {
  input: Input
  previews: ReadonlyMap<NativeChatMessage, Preview>
  pending: ReadonlyMap<string, Pending>
  stream: NativeChatMessage | undefined
  data: NativeChatMessage[]
}

function sameUrls(
  left: readonly string[] | undefined,
  right: readonly string[] | undefined
): boolean {
  return (
    left === right ||
    (!!left &&
      !!right &&
      left.length === right.length &&
      left.every((url, index) => url === right[index]))
  )
}

const repeatedPreviewSources = new WeakSet<MobileNativeChatTransientProjection['previews']>()

function reusePreviewRows(
  input: Input,
  before: MobileNativeChatTransientProjection,
  ordered: NativeChatMessage[]
): NativeChatMessage[] | undefined {
  const { folded, imagePreviewsByMessageId } = input
  if (
    imagePreviewsByMessageId !== before.input.imagePreviewsByMessageId ||
    repeatedPreviewSources.has(before.previews)
  ) {
    return undefined
  }
  const revised =
    folded === before.input.folded ? [] : positionsRevisedFrom(folded, before.input.folded)
  if (!revised) {
    return undefined
  }
  for (const index of revised) {
    const message = folded[index]!
    if (
      before.previews.has(before.input.folded[index]!) ||
      (message.role === 'user' && imagePreviewsByMessageId?.[message.id]?.length)
    ) {
      return undefined
    }
  }
  if (
    before.data.length === folded.length + ordered.length &&
    revised.every((index) => folded[index] === before.data[index]) &&
    ordered.every((row, index) => row === before.data[folded.length + index])
  ) {
    return before.data
  }
  const data = before.data.slice(0, folded.length + ordered.length)
  for (const index of revised) {
    data[index] = folded[index]!
  }
  for (let index = 0; index < ordered.length; index += 1) {
    data[folded.length + index] = ordered[index]!
  }
  return data
}

export function projectMobileNativeChatTransientData(
  input: Input,
  before?: MobileNativeChatTransientProjection
): MobileNativeChatTransientProjection {
  const pending = new Map<string, Pending>()
  const previewTable = input.imagePreviewsByMessageId
  const hasPreviews = previewTable && Object.keys(previewTable).length > 0
  if (!input.streaming && !input.pending.length && !hasPreviews) {
    return {
      input,
      previews: new Map(),
      pending,
      stream: undefined,
      data: reuseData(input.folded, before)
    }
  }
  const transient = input.pending.map((item) => {
    const held = before?.pending.get(item.id)
    const old = held?.input
    const entry =
      held &&
      old &&
      old.text === item.text &&
      old.sentAt === item.sentAt &&
      old.pendingSend === item.pendingSend &&
      sameUrls(old.images, item.images)
        ? held
        : {
            input: item,
            row: buildMobileNativeChatTransientData({
              folded: [],
              streaming: null,
              pending: [item]
            }).data[0]!
          }
    pending.set(item.id, entry)
    return entry.row
  })
  const stream = input.streaming
    ? before?.input.streaming === input.streaming
      ? before.stream
      : buildMobileNativeChatTransientData({ folded: [], streaming: input.streaming, pending: [] })
          .data[0]
    : undefined
  const ordered = orderNativeChatDisplayMessages([...(stream ? [stream] : []), ...transient])
  if (before && (hasPreviews || input.folded === before.input.folded)) {
    const data = reusePreviewRows(input, before, ordered)
    if (data) {
      return { input, previews: before.previews, pending, stream, data }
    }
  }
  const previews = new Map<NativeChatMessage, Preview>()
  let folded = input.folded
  if (hasPreviews) {
    for (let index = 0; index < input.folded.length; index += 1) {
      const source = input.folded[index]!
      if (source.role !== 'user') {
        continue
      }
      const urls = previewTable[source.id]
      if (!urls?.length) {
        continue
      }
      if (folded === input.folded) {
        folded = input.folded.slice()
      }
      const held = before?.previews.get(source)
      const preview =
        held && sameUrls(held.urls, urls)
          ? held
          : {
              urls,
              row: buildMobileNativeChatTransientData({
                ...input,
                folded: [source],
                streaming: null,
                pending: []
              }).folded[0]!
            }
      if (previews.has(source)) {
        repeatedPreviewSources.add(previews)
      }
      previews.set(source, preview)
      folded[index] = preview.row
    }
  }
  const data = folded.concat(ordered)
  return { input, previews, pending, stream, data: reuseData(data, before) }
}

function reuseData(data: NativeChatMessage[], before?: MobileNativeChatTransientProjection) {
  return before &&
    data.length === before.data.length &&
    data.at(-1) === before.data.at(-1) &&
    data.every((row, index) => row === before.data[index])
    ? before.data
    : data
}

export function useMobileNativeChatTransientData(input: Input, scope: string): NativeChatMessage[] {
  const committed = useRef<{
    scope: string
    projection: MobileNativeChatTransientProjection
  } | null>(null)
  const { folded, streaming, pending, imagePreviewsByMessageId } = input
  const projection = useMemo(() => {
    const previous = committed.current
    return projectMobileNativeChatTransientData(
      { folded, streaming, pending, imagePreviewsByMessageId },
      previous?.scope === scope ? previous.projection : undefined
    )
  }, [folded, streaming, pending, imagePreviewsByMessageId, scope])
  useLayoutEffect(() => {
    committed.current = { scope, projection }
  }, [scope, projection])
  return projection.data
}
