import { useContext, useMemo, useState } from 'react'
import { chatMetaType } from '../messages/mobile-native-chat-message-styles'
import { Pressable, StyleSheet, Text, View } from 'react-native'
import { MobileNativeChatOwnedScrollView } from '../viewport/MobileNativeChatOwnedScrollView'
import { MobileNativeChatChangedFilesCardContext } from './mobile-native-chat-changed-files-card-context'
import { MobileNativeChatToolLineSheet } from './MobileNativeChatToolLineSheet'
import { FileMinus2, FilePen, FilePlus2 } from 'lucide-react-native'
import { createNativeChatLocationHref } from '../../../../../../src/shared/native-chat/file-access/native-chat-href-routing'
import { nativeChatEditFilePatchText } from '../../../../../../src/shared/native-chat/tools/native-chat-edit-cards'
import {
  nativeChatEditFileBaseName,
  nativeChatEditGutterChars,
  nativeChatEditTargetLine,
  unifiedLineNumber,
  type NativeChatEditFile,
  type NativeChatEditLine
} from '../../../../../../src/shared/native-chat/tools/native-chat-edit-model'
import { nativeChatToolRowVerbCopy } from './native-chat-tool-row-verb-copy'
import { nativeChatDiffCardCopy } from '../../../../source-control/review/review-notes/native-chat-diff-card-copy'
import { useMobileTranslation } from '../../../../i18n/use-mobile-translation'
import { MobileSourceCopyButton } from '../../../../components/code-presentation/MobileSourceCopyButton'
import { pressedStyle, radii, spacing } from '../../../../theme/mobile-theme'
import { useMobileColors } from '../../../../theme/use-mobile-color-scheme'
import { useMobileNativeChatOpenedDetail } from '../../visual/mobile-native-chat-opened-detail'
import { diffGutterWidth, toolStylesSheet, toolType } from './mobile-native-chat-tool-styles'
import { useMobileNativeChatOpenFile } from '../../links/mobile-native-chat-open-file-context'
import { themedStyleSheet, useThemedStyles } from '../../../../theme/themed-styles'
import { MobileSyntaxSegments } from '../../../../components/code-presentation/MobileSyntaxSegments'
import {
  highlightMobileDiffLines,
  resolveMobileSyntaxLanguage,
  type MobileSyntaxSegment
} from '../../../../files/session-documents/mobile-file-syntax'
import {
  markChangedDiffWords,
  nativeChatDiffWordRanges
} from '../../../../../../src/shared/native-chat/tools/native-chat-diff-words'

type DiffSegment = MobileSyntaxSegment & { changed: boolean }
const MAX_DIFF_RUNS = 4_000

function diffRowSegments(file: NativeChatEditFile): DiffSegment[][] {
  const words = nativeChatDiffWordRanges(file.lines)
  const language = resolveMobileSyntaxLanguage(file.path)
  let remainingRuns = MAX_DIFF_RUNS
  return highlightMobileDiffLines(file.lines, language).map(({ text, segments }, index) => {
    const decorated = markChangedDiffWords(segments, words.get(index))
    const cost = decorated.length > 1 ? decorated.length : 0
    if (cost > remainingRuns) {
      return [{ text, kind: 'plain', changed: false }]
    }
    remainingRuns -= cost
    return decorated
  })
}

function VerbIcon({ kind, size }: { kind: NativeChatEditFile['changeKind']; size: number }) {
  const colors = useMobileColors()
  const Icon = kind === 'added' ? FilePlus2 : kind === 'deleted' ? FileMinus2 : FilePen
  return <Icon size={size} color={colors.textMuted} strokeWidth={2} />
}

function diffLocation(file: NativeChatEditFile, line: number | null) {
  return createNativeChatLocationHref({ pathKind: 'literal', pathText: file.path, line })
}

function DiffRow({
  onOpenLine,
  line,
  segments,
  gutterChars,
  type,
  clearsCopy
}: {
  onOpenLine?: () => void
  line: NativeChatEditLine
  segments: DiffSegment[]
  gutterChars: number
  type: ReturnType<typeof toolType>['code']
  /** A top row wraps short of the copy button in the card's corner. */
  clearsCopy: boolean
}): React.JSX.Element {
  const styles = useThemedStyles(toolStylesSheet)
  const t = useMobileTranslation()
  if (line.kind === 'gap') {
    return (
      <Text style={[styles.diffGap, type]} accessibilityLabel={nativeChatDiffCardCopy(t).diffGap}>
        ⋯
      </Text>
    )
  }
  return (
    <View
      style={[
        styles.diffRow,
        line.kind === 'add' && styles.diffAddGround,
        line.kind === 'del' && styles.diffDelGround
      ]}
    >
      {gutterChars > 0 ? (
        <Text
          onPress={onOpenLine}
          suppressHighlighting={!onOpenLine}
          accessibilityRole={onOpenLine ? 'link' : undefined}
          style={[
            styles.codeText,
            styles.diffGutter,
            type,
            { width: diffGutterWidth(gutterChars, type.fontSize) },
            line.kind === 'add' && styles.diffAddGutter,
            line.kind === 'del' && styles.diffDelGutter
          ]}
        >
          {unifiedLineNumber(line) ?? ''}
        </Text>
      ) : null}
      <Text
        style={[
          styles.codeText,
          styles.diffSign,
          type,
          line.kind === 'add' && styles.diffAddText,
          line.kind === 'del' && styles.diffDelText
        ]}
      >
        {line.kind === 'add' ? '+' : line.kind === 'del' ? '-' : ' '}
      </Text>
      <Text style={[styles.codeText, styles.diffText, type, clearsCopy && COPY_CLEARANCE]}>
        {segments.length === 1 && segments[0]!.kind === 'plain' && !segments[0]!.changed ? (
          line.text
        ) : (
          <MobileSyntaxSegments
            segments={segments}
            changedStyle={line.kind === 'add' ? styles.diffAddGutter : styles.diffDelGutter}
          />
        )}
      </Text>
    </View>
  )
}

// The copy button's 24 pt and its 4 pt inset, plus a gap: the top rows' text stops short of it.
const COPY_CLEARANCE = { paddingRight: 24 + spacing.xs * 2 }

// Mount rows only when expanded so collapsed cards avoid diff work.
function DiffCardRows({
  file,
  fontScale,
  disclosureKey,
  rootIdentity,
  variant
}: {
  file: NativeChatEditFile
  fontScale: number
  disclosureKey?: string
  rootIdentity?: string
  variant: 'flush' | 'sheet'
}) {
  const styles = useThemedStyles(toolStylesSheet)
  const frame = useThemedStyles(frameStylesSheet)
  // An inline diff grows the run around it; one in a sheet floats over it and reports nothing.
  const reportLayout = useMobileNativeChatOpenedDetail()
  const onLayout = variant === 'sheet' ? undefined : reportLayout
  const type = toolType(fontScale).code
  const openFile = useMobileNativeChatOpenFile()
  const gutterChars = nativeChatEditGutterChars(file)
  const rowSegments = useMemo(() => diffRowSegments(file), [file])
  const seen = new Map<string, number>()
  return (
    <MobileNativeChatOwnedScrollView
      rootIdentity={rootIdentity ?? `diff:${file.path}`}
      positionKey={disclosureKey ?? `diff:${file.path}`}
      style={[
        styles.codeBox,
        styles.diffBody,
        variant === 'flush' ? frame.diffBodyFlush : frame.diffBodySheet
      ]}
      nestedScrollEnabled
      keyboardShouldPersistTaps="handled"
      onLayout={onLayout}
    >
      {file.lines.map((line, index) => {
        const signature = `${line.kind}:${line.oldLineNumber}:${line.newLineNumber}:${line.text}`
        const occurrence = seen.get(signature) ?? 0
        const newLine = nativeChatEditTargetLine(file, line)
        seen.set(signature, occurrence + 1)
        return (
          <DiffRow
            key={`${signature}:${occurrence}`}
            line={line}
            onOpenLine={
              openFile && newLine ? () => openFile(diffLocation(file, newLine)) : undefined
            }
            segments={rowSegments[index]!}
            gutterChars={gutterChars}
            type={type}
            clearsCopy={index < 2}
          />
        )
      })}
    </MobileNativeChatOwnedScrollView>
  )
}

/** One edited file in a step list, as one sentence: "Edited spawn.ts". Its diff opens in a sheet
 *  with Copy diff and Open file, as every other step opens its detail. */
export function MobileNativeChatDiffCard({
  file,
  fontScale,
  disclosureKey,
  rootIdentity
}: {
  file: NativeChatEditFile
  fontScale: number
  disclosureKey?: string
  rootIdentity?: string
}): React.JSX.Element {
  const styles = useThemedStyles(toolStylesSheet)
  const t = useMobileTranslation()
  const copy = nativeChatDiffCardCopy(t)
  const verbs = nativeChatToolRowVerbCopy(t)
  const drawsChangedFilesCard = useContext(MobileNativeChatChangedFilesCardContext)
  const [sheet, setSheet] = useState<'closed' | 'open' | 'closing'>('closed')
  const hasBody = file.lines.length > 0
  const copyText = useMemo(() => nativeChatEditFilePatchText(file.lines), [file.lines])
  const chatOpenFile = useMobileNativeChatOpenFile()
  const openFile =
    file.changeKind === 'deleted' || !chatOpenFile
      ? undefined
      : () => chatOpenFile(diffLocation(file, null))
  const name = nativeChatEditFileBaseName(file.path)
  const sentence = [
    verbs[file.changeKind],
    file.oldPath ? `${nativeChatEditFileBaseName(file.oldPath)} →` : null,
    name
  ]
    .filter(Boolean)
    .join(' ')
  const counts = [
    file.added > 0 ? `+${file.added}` : null,
    file.removed > 0 ? `−${file.removed}` : null
  ]
    .filter(Boolean)
    .join(' ')
  const folder = file.path.slice(0, -name.length).replace(/\/$/, '')
  return (
    <View>
      <Pressable
        style={({ pressed }) => [styles.line, pressed && pressedStyle]}
        onPress={hasBody ? () => setSheet('open') : openFile}
        disabled={!hasBody && !openFile}
        accessibilityRole="button"
        accessibilityLabel={file.path}
      >
        <View style={styles.iconSlot}>
          <VerbIcon kind={file.changeKind} size={15 * fontScale} />
        </View>
        <Text style={[styles.lineTarget, toolType(fontScale).row]} numberOfLines={1}>
          {sentence}
        </Text>
        {/* Without a changed-files card, each edit keeps its own counts. */}
        {!drawsChangedFilesCard && counts ? (
          <View style={styles.lineTrailing}>
            <Text style={[styles.lineMeta, chatMetaType(fontScale)]}>
              {file.added > 0 ? <Text style={styles.countAdded}>{`+${file.added}`}</Text> : null}
              {file.added > 0 && file.removed > 0 ? ' ' : null}
              {file.removed > 0 ? (
                <Text style={styles.countRemoved}>{`−${file.removed}`}</Text>
              ) : null}
            </Text>
          </View>
        ) : null}
      </Pressable>
      {hasBody && sheet !== 'closed' ? (
        <MobileNativeChatToolLineSheet
          visible={sheet === 'open'}
          onClose={() => setSheet('closing')}
          onAfterClose={() => setSheet((current) => (current === 'closing' ? 'closed' : current))}
          title={sentence}
          // Counts first: a long absolute folder truncates without hiding them.
          subtitle={[counts, file.truncated ? copy.diffTruncated : null, folder]
            .filter(Boolean)
            .join(' · ')}
          status={null}
          duration={null}
          exitCode={undefined}
          command={null}
          output={copyText}
          openFile={openFile}
          copyOutputLabel={copy.copyDiff}
        >
          <MobileNativeChatDiffBody
            file={file}
            fontScale={fontScale}
            disclosureKey={disclosureKey}
            rootIdentity={rootIdentity}
            variant="sheet"
          />
        </MobileNativeChatToolLineSheet>
      ) : null}
    </View>
  )
}

/** A file's diff lines. `flush` sets them edge to edge in the changed-files card, with a copy button
 *  on them; `sheet` boxes them in a step's sheet, whose own Copy diff stands in for that button. */
export function MobileNativeChatDiffBody({
  file,
  fontScale,
  disclosureKey,
  rootIdentity,
  variant
}: {
  file: NativeChatEditFile
  fontScale: number
  disclosureKey?: string
  rootIdentity?: string
  variant: 'flush' | 'sheet'
}): React.JSX.Element {
  const frame = useThemedStyles(frameStylesSheet)
  const t = useMobileTranslation()
  const copyText = useMemo(() => nativeChatEditFilePatchText(file.lines), [file.lines])
  // Copy sits on the diff it copies, so opening the row never moves its counts or chevron.
  return (
    <View style={frame.diffFrame}>
      <DiffCardRows
        file={file}
        fontScale={fontScale}
        disclosureKey={disclosureKey}
        rootIdentity={rootIdentity}
        variant={variant}
      />
      {variant === 'flush' ? (
        <View style={frame.diffCopy}>
          <MobileSourceCopyButton
            text={copyText}
            accessibilityLabel={nativeChatDiffCardCopy(t).copyDiff}
          />
        </View>
      ) : null}
    </View>
  )
}

const frameStylesSheet = themedStyleSheet((colors) => ({
  diffFrame: { position: 'relative' },
  // Inside a card that names the file: edge to edge, a hairline over it, no box of its own.
  diffBodyFlush: {
    marginLeft: 0,
    marginTop: 0,
    marginBottom: 0,
    borderRadius: 0,
    borderWidth: 0,
    borderTopWidth: StyleSheet.hairlineWidth
  },
  // In a step's sheet: boxed on the drawer's edge, taller than the transcript would allow.
  diffBodySheet: {
    marginLeft: 0,
    marginTop: 0,
    marginBottom: 0,
    maxHeight: 420
  },
  // Over the card's top-right corner, on the card's own fill so it never sits on a line's colour.
  diffCopy: {
    position: 'absolute',
    top: spacing.sm + spacing.xs,
    right: spacing.xs,
    borderRadius: radii.control,
    backgroundColor: colors.chatPanel
  }
}))
