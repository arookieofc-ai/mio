import { MobileMarkdownPreviewImage } from './MobileMarkdownPreviewImage'
import type { MobileFilePreviewLineColumn } from '../preview/mobile-file-preview-line-column'
import type { MobileFilePreviewRpcSender } from '../preview/mobile-file-preview-operations'
import { ScrollView } from 'react-native'
import { MobileMarkdown } from '../../components/markdown/MobileMarkdown'
import { MOBILE_MARKDOWN_DOCUMENT_SCALE } from '../../components/markdown/mobile-markdown-styles'
import {
  MobileFilePreviewSourceText,
  MobileFilePreviewTruncatedNote
} from '../preview/MobileFilePreviewSourceText'
import type { MarkdownPreviewDocumentProps } from './MobileMarkdownPreviewModeBar'
import { filePreviewStylesSheet } from '../preview/mobile-file-preview-styles'
import { useThemedStyles } from '../../theme/themed-styles'

type Props = MarkdownPreviewDocumentProps & {
  byteLength: number
  client?: MobileFilePreviewRpcSender | null
  connected: boolean
  worktreeId?: string
  lineColumn?: MobileFilePreviewLineColumn | null
  onOpenFile?: (pathText: string) => void
}

export function MobileFileMarkdownPreview({
  mode,
  relativePath,
  content,
  truncated,
  byteLength,
  lineColumn,
  client,
  connected,
  worktreeId,
  onOpenFile
}: Props) {
  const styles = useThemedStyles(filePreviewStylesSheet)
  return mode === 'preview' ? (
    <ScrollView style={styles.scroll} contentContainerStyle={styles.markdownContent}>
      {truncated ? <MobileFilePreviewTruncatedNote byteLength={byteLength} /> : null}
      <MobileMarkdown
        content={content}
        textScale={MOBILE_MARKDOWN_DOCUMENT_SCALE}
        onOpenFile={onOpenFile}
        renderImage={
          worktreeId
            ? (href, alt) => (
                <MobileMarkdownPreviewImage
                  key={`${worktreeId}:${relativePath}:${href}`}
                  client={client ?? null}
                  connected={connected}
                  worktreeId={worktreeId}
                  documentPath={relativePath}
                  href={href}
                  alt={alt}
                />
              )
            : undefined
        }
      />
    </ScrollView>
  ) : (
    <MobileFilePreviewSourceText
      relativePath={relativePath}
      content={content}
      truncated={truncated}
      byteLength={byteLength}
      lineColumn={lineColumn}
    />
  )
}
