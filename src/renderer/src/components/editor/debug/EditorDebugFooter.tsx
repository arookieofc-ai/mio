import { ChevronDown, ChevronUp } from 'lucide-react'
import type { OpenIdeaEditorContext } from '@/lib/editor/file-operations/editor-language-host'
import { useTranslate } from '@/i18n/use-translate'
import { useDebugSessionStore } from '@/store/debug/use-debug-session-store'
import { Button } from '../../ui/button'
import { EditorLspStatusControls } from '../code-intelligence/EditorLspStatusControls'
import { DebugSessionPanel } from './DebugSessionPanel'
import { EditorChatChanges } from '../agent/EditorChatChanges'
import { EditorContextAccess } from '../agent/EditorContextAccess'
import { DebugActiveControls } from './DebugActiveControls'
import type { EditorNavigationActions } from '../codemirror/code-navigation-actions'

export function EditorDebugFooter({
  context,
  viewId,
  language,
  onOpenOutline,
  navigationActions,
  onSmartStepInto
}: {
  context: OpenIdeaEditorContext
  viewId: string
  language: string
  onOpenOutline: () => void
  navigationActions: EditorNavigationActions
  onSmartStepInto: () => void
}): React.JSX.Element {
  const t = useTranslate()
  const panelOpen = useDebugSessionStore((s) => s.panelOpen)
  const setPanelOpen = useDebugSessionStore((s) => s.setPanelOpen)
  return (
    <div className="@container/debug flex shrink-0 flex-col border-t border-border bg-card/80">
      <div className="flex flex-wrap items-center gap-2 px-3 py-1">
        <EditorLspStatusControls
          viewId={viewId}
          context={context}
          language={language}
          onOpenOutline={onOpenOutline}
          navigationActions={navigationActions}
        />
        <Button
          type="button"
          size="xs"
          variant="ghost"
          aria-expanded={panelOpen}
          onClick={() => setPanelOpen(!panelOpen)}
        >
          {panelOpen ? <ChevronDown className="size-3.5" /> : <ChevronUp className="size-3.5" />}
          {t('auto.components.editor.debug.panelToggle', 'Debug Panel')}
        </Button>
        <EditorChatChanges viewId={viewId} />
        <EditorContextAccess viewId={viewId} />
        {panelOpen ? <DebugActiveControls onSmartStepInto={onSmartStepInto} /> : null}
      </div>
      {panelOpen ? <DebugSessionPanel /> : null}
    </div>
  )
}
