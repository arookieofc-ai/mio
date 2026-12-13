import { useEffect, useRef, useState } from 'react'
import { Image as ImageIcon } from 'lucide-react'
import { cn } from '../../../../lib/class-names'
import { useTranslate } from '../../../../i18n/use-translate'
import type { RuntimeFileOperationArgs } from '../../../../runtime/files/runtime-file-client-types'
import { copyableNativeChatImageSrc } from './native-chat-image-copy'
import { nativeChatImageLabel } from './native-chat-image-label'
import { observeTranscriptVisibility } from './native-chat-image-visibility'
import {
  classifyRemoteImageRefBlock,
  isApprovedRemoteChatImageUrl
} from '../../../../../../shared/native-chat/media/remote-chat-image-url'
import { NativeChatRemoteImageGate } from './NativeChatRemoteImageGate'
import { ImageLabelChip, useTranscriptImageSrc, type ImageRef } from './transcript-image-source'
import { TextTooltip } from '@/components/ui/tooltip'

/** A thumbnail that asks to open the viewer; it reads its image only near the viewport. `className`
 *  sizes the tile (80 px squares by default) and `imageClassName` fits the image in it. */
export function NativeChatImageTile({
  block,
  runtimeContext,
  onOpen,
  onRemoteImageLoaded,
  remoteLoaded = false,
  className = 'size-20',
  imageClassName = 'size-full object-cover'
}: {
  block: ImageRef
  runtimeContext: RuntimeFileOperationArgs | null | undefined
  onOpen: () => void
  onRemoteImageLoaded?: (url: string) => void
  remoteLoaded?: boolean
  className?: string
  imageClassName?: string
}): React.JSX.Element {
  const remote = classifyRemoteImageRefBlock(block)
  const [localApprovedUrl, setLocalApprovedUrl] = useState<string | null>(null)
  const needsRemoteGate =
    remote !== null &&
    (remote.kind === 'http' ||
      (!remoteLoaded &&
        localApprovedUrl !== remote.url &&
        !isApprovedRemoteChatImageUrl(remote.url)))
  if (needsRemoteGate) {
    return (
      <NativeChatRemoteImageGate
        key={remote.url}
        remote={remote}
        alt={block.alt}
        onLoad={() => {
          setLocalApprovedUrl(remote.url)
          onRemoteImageLoaded?.(remote.url)
        }}
        renderLoaded={() => (
          <NativeChatImageTileContent
            block={block}
            runtimeContext={runtimeContext}
            onOpen={onOpen}
            className={className}
            imageClassName={imageClassName}
          />
        )}
      />
    )
  }
  return (
    <NativeChatImageTileContent
      block={block}
      runtimeContext={runtimeContext}
      onOpen={onOpen}
      className={className}
      imageClassName={imageClassName}
    />
  )
}

function NativeChatImageTileContent({
  block,
  runtimeContext,
  onOpen,
  className = 'size-20',
  imageClassName = 'size-full object-cover'
}: {
  block: ImageRef
  runtimeContext: RuntimeFileOperationArgs | null | undefined
  onOpen: () => void
  className?: string
  imageClassName?: string
}): React.JSX.Element {
  const t = useTranslate()
  const [near, setNear] = useState(false)
  const [thumbnailErrorSrc, setThumbnailErrorSrc] = useState<string | null>(null)
  const ref = useRef<HTMLDivElement>(null)
  const { source, displaySrc, external } = useTranscriptImageSrc(block, runtimeContext, near)
  const label = nativeChatImageLabel(block)
  const viewImageLabel = t('components.native-chat.composer.viewAttachment', 'View image')

  useEffect(() => {
    const element = ref.current
    if (!element) {
      return
    }
    return observeTranscriptVisibility(element, setNear)
  }, [])

  const previewable = Boolean(source) && (external || runtimeContext !== null)
  const showPreview = previewable && near && Boolean(displaySrc) && displaySrc !== thumbnailErrorSrc

  // Keep the observed tile mounted when its placeholder gives way to the image.
  return (
    <div ref={ref} className={previewable ? cn('relative shrink-0', className) : 'min-w-0'}>
      {previewable ? (
        <TextTooltip text={label}>
          {showPreview ? (
            <button
              type="button"
              aria-label={`${viewImageLabel}: ${label}`}
              data-native-chat-copy-image-src={copyableNativeChatImageSrc(displaySrc)}
              onClick={onOpen}
              className="flex size-full cursor-zoom-in items-center justify-center overflow-hidden rounded-md border border-border bg-chat-canvas transition-colors hover:border-ring focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <img
                src={displaySrc}
                alt={label}
                loading="lazy"
                onError={() => setThumbnailErrorSrc(displaySrc ?? null)}
                className={imageClassName}
              />
            </button>
          ) : (
            <div className="flex size-full flex-col items-center justify-center gap-1 rounded-md border border-border bg-chat-canvas px-1.5 text-xs text-chat-foreground-faint">
              <ImageIcon className="size-4 shrink-0" />
              <span className="max-w-full truncate">{label}</span>
            </div>
          )}
        </TextTooltip>
      ) : (
        <ImageLabelChip label={label} />
      )}
    </div>
  )
}
