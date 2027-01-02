import { useContext, useMemo, useState } from 'react'
import { Pressable, Text, View } from 'react-native'
import { MobileNativeChatOwnedScrollView } from '../viewport/MobileNativeChatOwnedScrollView'
import {
  diffFromText,
  diffFromToolCall
} from '../../../../../../src/shared/native-chat/tools/native-chat-diff'
import type { NativeChatDiffLine } from '../../../../../../src/shared/native-chat/tools/native-chat-diff'
import {
  mcpToolIdentity,
  type NativeChatWebSearchResult
} from '../../../../../../src/shared/native-chat/tools/native-chat-tool-identity'
import { nativeChatToolIconName } from '../../../../../../src/shared/native-chat/tools/native-chat-tool-icon'
import { nativeChatToolRowVerbCopy } from './native-chat-tool-row-verb-copy'
import { nativeChatToolLineView } from '../../../../../../src/shared/native-chat/tools/native-chat-tool-line-view'
import { nativeChatPlainCommandInput } from '../../../../../../src/shared/native-chat/tools/native-chat-tool-input-text'
import type {
  NativeChatToolCallBlock,
  NativeChatToolResultBlock
} from '../../../../../../src/shared/native-chat/native-chat-types'
import { MobileSyntaxSegments } from '../../../../components/code-presentation/MobileSyntaxSegments'
import { MarkdownLinkHandlerContext } from '../../../../components/markdown/links/markdown-link-handler'
import { INLINE_TEXT_SELECTION } from '../../../../platform/text-selection/inline-text-selection'
import { pressedStyle } from '../../../../theme/mobile-theme'
import { useMobileColors } from '../../../../theme/use-mobile-color-scheme'
import { highlightMobileCode } from '../../../../files/session-documents/mobile-file-syntax'
import { MobileNativeChatToolGlyph } from './MobileNativeChatToolIcon'
import { MobileNativeChatToolOutput } from '../message-content/MobileNativeChatFullContent'
import { useMobileNativeChatOpenedDetail } from '../../visual/mobile-native-chat-opened-detail'
import { MobileNativeChatToolLineSheet } from './MobileNativeChatToolLineSheet'
import { agentJournalToolCallLifecycle } from '../../../../../../src/shared/agent-session/journal/agent-journal-tool-call-lifecycle'
import { toolStylesSheet, toolType } from './mobile-native-chat-tool-styles'
import type { Translate } from '../../../../i18n/mobile-i18n'
import { useMobileTranslation } from '../../../../i18n/use-mobile-translation'
import { useMobileNativeChatOpenFile } from '../../links/mobile-native-chat-open-file-context'
import { useThemedStyles } from '../../../../theme/themed-styles'
import {
  mobileNativeChatLoadedSkill,
  mobileNativeChatStepCommandDetail,
  mobileNativeChatStepHasHiddenCommand
} from './mobile-native-chat-step-words'
import { truncateToolDetail } from '../../../../../../src/shared/native-chat/tools/native-chat-tool-summary'

function toolDuration(durationMs: unknown, t: Translate): string | null {
  if (typeof durationMs !== 'number' || !Number.isFinite(durationMs) || durationMs < 0) {
    return null
  }
  // Under a second is not worth a word on the row.
  if (durationMs < 1000) {
    return null
  }
  const totalSeconds = Math.floor(durationMs / 1000)
  const seconds = totalSeconds % 60
  const minutes = Math.floor(totalSeconds / 60)
  if (totalSeconds < 60) {
    return t('chat.nativeChatToolLine.durationSeconds', '{{seconds}}s', { seconds })
  }
  if (minutes < 60) {
    return t('chat.nativeChatToolLine.durationMinutes', '{{minutes}}m {{seconds}}s', {
      minutes,
      seconds
    })
  }
  return t('chat.nativeChatToolLine.durationHours', '{{hours}}h {{minutes}}m {{seconds}}s', {
    hours: Math.floor(minutes / 60),
    minutes: minutes % 60,
    seconds
  })
}

function SearchResults({
  results,
  fontScale
}: {
  results: NativeChatWebSearchResult[]
  fontScale: number
}): React.JSX.Element {
  const styles = useThemedStyles(toolStylesSheet)
  const type = toolType(fontScale).meta
  const openLink = useContext(MarkdownLinkHandlerContext)
  return (
    <View style={[styles.codeBox, styles.searchResults]}>
      {results.map((hit) => (
        <Text
          key={hit.url}
          style={[styles.codeText, styles.searchHit, type]}
          numberOfLines={1}
          onPress={() => openLink(hit.url)}
          accessibilityRole="link"
        >
          {hit.title}
          {hit.title !== hit.url ? <Text style={styles.searchUrl}>{`  ${hit.url}`}</Text> : null}
        </Text>
      ))}
    </View>
  )
}

function DiffView({ lines, fontScale }: { lines: NativeChatDiffLine[]; fontScale: number }) {
  const styles = useThemedStyles(toolStylesSheet)
  const type = toolType(fontScale).code
  const seen = new Map<string, number>()
  return (
    <View style={styles.codeBox}>
      {lines.map((line) => {
        const base = `${line.kind}:${line.text}`
        const count = seen.get(base) ?? 0
        seen.set(base, count + 1)
        return (
          <Text
            key={`${base}:${count}`}
            style={[
              styles.codeText,
              type,
              line.kind === 'add' && styles.diffAdd,
              line.kind === 'del' && styles.diffDel,
              line.kind === 'meta' && styles.diffMeta
            ]}
          >
            {line.kind === 'add' ? '+' : line.kind === 'del' ? '-' : ' '}
            {line.text}
          </Text>
        )
      })}
    </View>
  )
}

// Defer output diff/highlight work until its row opens.
function ToolLineDetail({
  call,
  body,
  fullCommand,
  commandLanguage,
  results,
  fontScale,
  disclosureKey,
  memberId,
  inSheet
}: {
  call: NativeChatToolCallBlock | undefined
  body: NativeChatToolResultBlock | undefined
  fullCommand: string | null
  commandLanguage: string | null
  results: NativeChatWebSearchResult[]
  fontScale: number
  disclosureKey?: string
  memberId?: string
  /** In a sheet the drawer already insets its content; inline the detail hangs off the words' column. */
  inSheet?: boolean
}): React.JSX.Element {
  const styles = useThemedStyles(toolStylesSheet)
  const diff = call
    ? diffFromToolCall(call.name, call.input)
    : body
      ? diffFromText(body.output)
      : null
  const command = useMemo(
    () =>
      !diff && fullCommand && commandLanguage
        ? highlightMobileCode(fullCommand, commandLanguage).segments
        : null,
    [diff, fullCommand, commandLanguage]
  )
  const type = toolType(fontScale).code
  const onLayout = useMobileNativeChatOpenedDetail()
  return (
    <View style={[styles.detail, inSheet && styles.detailInSheet]} onLayout={onLayout}>
      {results.length > 0 ? <SearchResults results={results} fontScale={fontScale} /> : null}
      {diff ? <DiffView lines={diff} fontScale={fontScale} /> : null}
      {!diff && fullCommand ? (
        <MobileNativeChatOwnedScrollView
          rootIdentity={`${memberId ?? call?.callId ?? 'detail'}:command`}
          positionKey={`${disclosureKey ?? call?.callId ?? 'detail'}:command`}
          style={[styles.codeBox, styles.codeScroll]}
          nestedScrollEnabled
          keyboardShouldPersistTaps="handled"
        >
          <Text selectable={INLINE_TEXT_SELECTION} style={[styles.codeText, type]}>
            {command ? <MobileSyntaxSegments segments={command} /> : fullCommand}
          </Text>
        </MobileNativeChatOwnedScrollView>
      ) : null}
      {body ? (
        <MobileNativeChatToolOutput
          body={body}
          type={type}
          rootIdentity={`${memberId ?? body.callId ?? 'detail'}:output`}
          positionKey={`${disclosureKey ?? body.callId ?? 'detail'}:output`}
        />
      ) : null}
    </View>
  )
}

/** Mounted only while open or animating closed so closed steps carry no sheet hooks or store listeners. */
function MobileNativeChatToolLineSheetHost({
  visible,
  onClose,
  onAfterClose,
  title,
  status,
  duration,
  call,
  body,
  commandDetail,
  commandLanguage,
  copyCommand,
  results,
  openFile,
  memberId,
  disclosureKey,
  fontScale
}: {
  visible: boolean
  onClose: () => void
  onAfterClose: () => void
  title: string
  status: 'running' | 'done' | 'failed' | 'stopped' | null
  duration: string | null
  call: NativeChatToolCallBlock | undefined
  body: NativeChatToolResultBlock | undefined
  commandDetail: string | null
  commandLanguage: string | null
  copyCommand: string | null
  results: NativeChatWebSearchResult[]
  openFile?: () => void
  memberId?: string
  disclosureKey?: string
  fontScale: number
}): React.JSX.Element {
  return (
    <MobileNativeChatToolLineSheet
      visible={visible}
      onClose={onClose}
      onAfterClose={onAfterClose}
      title={title}
      status={status}
      duration={duration}
      exitCode={call?.exitCode}
      command={copyCommand}
      output={body?.output ?? null}
      openFile={openFile}
    >
      <ToolLineDetail
        memberId={memberId}
        disclosureKey={disclosureKey}
        call={call}
        body={body}
        fullCommand={commandDetail}
        commandLanguage={commandLanguage}
        results={results}
        fontScale={fontScale}
        inSheet
      />
    </MobileNativeChatToolLineSheet>
  )
}

export function MobileNativeChatToolLine({
  memberId,
  block,
  result,
  disclosureKey,
  fontScale
}: {
  memberId?: string
  block: NativeChatToolCallBlock | NativeChatToolResultBlock
  result?: NativeChatToolResultBlock
  disclosureKey?: string
  fontScale: number
}): React.JSX.Element {
  const styles = useThemedStyles(toolStylesSheet)
  const colors = useMobileColors()
  const onOpenFile = useMobileNativeChatOpenFile()
  const t = useMobileTranslation()
  const [sheet, setSheet] = useState<'closed' | 'open' | 'closing'>('closed')
  const { call, label, body, resultPreview, failed, results, hasDetail } = useMemo(
    () => nativeChatToolLineView(block, result),
    [block, result]
  )
  // The row says what the step was for, so its sheet always carries the full command itself.
  const commandDetail = mobileNativeChatStepCommandDetail(label)
  // Only a command written as one string is copied: an argv joined for show would lose its boundaries.
  const plainCommand = call && label?.command ? nativeChatPlainCommandInput(call.input) : null
  // As written: a trailing escaped space is part of the command.
  const copyCommand = plainCommand?.trim() ? plainCommand : null
  const verb = label?.verb ? nativeChatToolRowVerbCopy(t)[label.verb] : null
  const mcp = call ? mcpToolIdentity(call.name, call.mcpIdentity) : null
  const name = call
    ? mcp
      ? `${mcp.server} / ${mcp.tool}`
      : call.name
    : t('chat.nativeChatToolLine.result', 'Result')
  // A skill's step says which one it loaded, never its raw input.
  const skill = call ? mobileNativeChatLoadedSkill(call.name, call.input) : null
  const description = label?.described
    ? label.target
    : skill
      ? t('chat.nativeChatToolLine.loadedSkill', 'Loaded {{value0}} skill', { value0: skill })
      : null
  const target = description ?? label?.target ?? resultPreview
  const commandAlone = label?.command === true && verb !== null && target.length > 0
  // Mobile swaps a shell command for its description or tidied line, so keep the sheet openable
  // whenever the collapsed row doesn't already show the whole command.
  const canOpenDetail =
    hasDetail || mobileNativeChatStepHasHiddenCommand({ commandDetail, description, target })
  const filePath = label?.filePath ?? null
  // One target per row: the file opens from the step's sheet, or from the row when it has nothing else.
  const openFile = filePath && onOpenFile ? () => onOpenFile(filePath) : undefined
  const type = toolType(fontScale)
  const iconSize = 15 * fontScale
  const duration = call ? toolDuration(call.durationMs, t) : null
  const lifecycle = call ? agentJournalToolCallLifecycle(call) : undefined
  const status = failed
    ? 'failed'
    : lifecycle === 'running'
      ? 'running'
      : lifecycle === 'interrupted'
        ? 'stopped'
        : body || lifecycle === 'completed'
          ? 'done'
          : null

  return (
    <View testID={memberId}>
      <View style={styles.line}>
        <Pressable
          style={({ pressed }) => [styles.line, styles.cardToggle, pressed && pressedStyle]}
          // A step's command and output open in a sheet: one scroll per gesture, none in the chat.
          onPress={() => (canOpenDetail ? setSheet('open') : openFile ? openFile() : undefined)}
          disabled={!canOpenDetail && !openFile}
          accessibilityRole="button"
          accessibilityValue={
            label?.fullCommand && label.fullCommand !== target
              ? { text: truncateToolDetail(label.fullCommand) }
              : undefined
          }
          accessibilityHint={
            canOpenDetail
              ? t('chat.nativeChatToolLine.opensDetails', 'Opens its details')
              : undefined
          }
        >
          <View style={[styles.iconSlot, { width: iconSize }]}>
            {call ? (
              <MobileNativeChatToolGlyph
                name={nativeChatToolIconName(call.name, call.mcpIdentity, call.input)}
                size={iconSize}
                color={failed ? colors.statusRed : colors.textMuted}
              />
            ) : null}
          </View>
          {/* One sentence, one colour: what the step did; its detail is in the sheet. */}
          <Text style={[styles.lineTarget, type.row]} numberOfLines={1}>
            {commandAlone || description
              ? target
              : [verb ?? name, target].filter(Boolean).join(' ')}
          </Text>
          {/* Only news takes the right column: a failure, a stop, a task still going. */}
          {failed || lifecycle === 'interrupted' ? (
            <View style={styles.lineTrailing}>
              <Text style={[styles.lineMeta, type.row, failed && styles.errorText]}>
                {failed
                  ? t('chat.toolSheet.failed', 'Failed')
                  : t('chat.toolSheet.stopped', 'Stopped')}
              </Text>
            </View>
          ) : null}
        </Pressable>
      </View>
      {canOpenDetail && sheet !== 'closed' ? (
        <MobileNativeChatToolLineSheetHost
          visible={sheet === 'open'}
          onClose={() => setSheet('closing')}
          onAfterClose={() => setSheet((current) => (current === 'closing' ? 'closed' : current))}
          title={description ?? [verb ?? name, target].filter(Boolean).join(' ')}
          status={status}
          duration={duration}
          call={call}
          body={body}
          commandDetail={commandDetail}
          commandLanguage={label?.commandLanguage ?? null}
          copyCommand={copyCommand}
          results={results}
          openFile={openFile}
          memberId={memberId}
          disclosureKey={disclosureKey}
          fontScale={fontScale}
        />
      ) : null}
    </View>
  )
}
