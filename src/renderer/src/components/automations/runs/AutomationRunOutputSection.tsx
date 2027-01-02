import { useMemo, type CSSProperties } from 'react'
import { useShallow } from 'zustand/react/shallow'
import { useAppStore } from '@/store'
import { resolveNativeChatFontSizes } from '../../../../../shared/native-chat/settings/native-chat-appearance-settings'
import { Button } from '@/components/ui/button'
import CommentMarkdown from '@/components/comment-markdown/CommentMarkdown'
import { cn } from '@/lib/class-names'
import { useTranslate } from '@/i18n/use-translate'
import { AUTOMATION_EDITOR_SECTION_LABEL_CLASS } from '../automation-page-parts'

export function AutomationRunOutputSection({
  content,
  failed,
  onRetry
}: {
  content: string
  failed: boolean
  onRetry: () => void
}): React.JSX.Element {
  const t = useTranslate()
  const { nativeChatAppearance, terminalFontSize } = useAppStore(
    useShallow((state) => ({
      nativeChatAppearance: state.settings?.nativeChatAppearance,
      terminalFontSize: state.settings?.nativeChatAppearance?.matchTerminalInterface
        ? state.settings.terminalFontSize
        : undefined
    }))
  )
  const outputTextStyle = useMemo<CSSProperties & Record<`--${string}`, string>>(() => {
    const { fontSize, codeFontSize } = resolveNativeChatFontSizes({
      nativeChatAppearance,
      terminalFontSize
    })
    return {
      '--text-sm': `${fontSize}px`,
      '--text-chat-code': `${codeFontSize}px`,
      '--chat-inline-code-ratio': `${codeFontSize / fontSize}em`
    }
  }, [nativeChatAppearance, terminalFontSize])

  return (
    <section className="min-w-0 rounded-lg border border-border/60">
      <h3
        className={cn(
          'border-b border-border/60 px-4 py-2.5 text-muted-foreground',
          AUTOMATION_EDITOR_SECTION_LABEL_CLASS
        )}
      >
        {t('auto.components.automations.runIdentity.output', 'Output')}
      </h3>
      <div className="px-4 py-3">
        {failed ? (
          <div role="alert" className="mb-3 flex items-center gap-2 text-sm text-muted-foreground">
            {t(
              'auto.components.automations.AutomationsPage.fullOutputUnavailable',
              "Couldn't load the full output."
            )}
            <Button type="button" variant="outline" size="xs" onClick={onRetry}>
              {t('auto.components.automations.AutomationsPage.retryFullOutput', 'Retry')}
            </Button>
          </div>
        ) : null}
        <CommentMarkdown
          variant="document"
          content={content}
          singleTildeStrikethrough={false}
          style={outputTextStyle}
          className="text-sm leading-relaxed text-foreground [&_h1]:text-[1.2857em] [&_h2]:text-[1.1429em] [&_h3]:text-[1.0714em] [&_table]:text-[0.9286em] [&_:not(pre)>code]:text-[length:var(--chat-inline-code-ratio)] [&_pre]:text-[length:var(--text-chat-code)] [&_pre_code]:text-[length:inherit]"
        />
      </div>
    </section>
  )
}
