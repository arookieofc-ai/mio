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
import type { EditorView } from '@codemirror/view'
import {
  openEditorFileHistory,
  openEditorOutline,
  openEditorRecentLocations,
  runEditorNavigationAction
} from '../codemirror/code-navigation-actions'

export function EditorDebugFooter({
  context,
  viewId,
  filePath,
  workspaceRoot,
  language,
  readOnly,
  viewRef,
  onSmartStepInto
}: {
  context: OpenIdeaEditorContext
  viewId: string
  filePath: string
  workspaceRoot: string | null
  language: string
  readOnly: boolean
  viewRef: { readonly current: EditorView | null }
  onSmartStepInto: () => void
}): React.JSX.Element {
  const t = useTranslate()
  const panelOpen = useDebugSessionStore((s) => s.panelOpen)
  const setPanelOpen = useDebugSessionStore((s) => s.setPanelOpen)
  const navigationContext = { filePath, workspaceRoot, language, readOnly }
  return (
    <div className="@container/debug flex shrink-0 flex-col border-t border-border bg-card/80">
      <div className="flex flex-wrap items-center gap-2 px-3 py-1">
        <EditorLspStatusControls
          viewId={viewId}
          context={context}
          language={language}
          onOpenOutline={() => openEditorOutline(viewRef.current, navigationContext)}
          onGoToDefinition={() =>
            runEditorNavigationAction(viewRef.current, navigationContext, 'definition')
          }
          onFindReferences={() =>
            runEditorNavigationAction(viewRef.current, navigationContext, 'references')
          }
          onOpenFileHistory={() => openEditorFileHistory(viewRef.current)}
          onOpenRecentLocations={() => openEditorRecentLocations(viewRef.current)}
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
