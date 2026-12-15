import { useEffect, useMemo, useState } from 'react'
import { Workflow } from 'lucide-react'
import { useTranslate } from '@/i18n/use-translate'
import { createNonSecureContextUuid } from '../../../../../../shared/identifiers/non-secure-context-uuid'
import { resolvePresetLabel, type WorkflowPreset } from '../../../workbench/workflow-presets'
import {
  useWorkflowSelectionStore,
  workflowCatalogKey
} from '../../../workbench/workflow-selection-store'
import { chatWorkflowWorkspace, type WorkflowWorkspace } from './native-chat-workflow-workspace'
import type { NativeChatStructuredComposerTransport } from '../submit/native-chat-structured-composer-transport'
import type { WorkflowMention } from '../editor/native-chat-workflow-reference'

async function readWorkspaceWorkflowPresets(owner: WorkflowWorkspace) {
  const [{ loadRepoYamlWorkflows }, { chatWorkflowReader }] = await Promise.all([
    import('../../../workbench/workflow-yaml'),
    import('./native-chat-workflow-reader')
  ])
  return loadRepoYamlWorkflows(owner.path, undefined, chatWorkflowReader(owner))
}

export function useNativeChatWorkflowMentions(
  enabled: boolean,
  tabId: string,
  session?: NativeChatStructuredComposerTransport
) {
  const t = useTranslate()
  const owner = enabled ? chatWorkflowWorkspace(tabId, session) : null
  const path = owner?.path,
    host = owner?.host,
    workspaceId = owner?.workspaceId
  const pairingRevision = owner?.pairingRevision
  const scope = host && path ? workflowCatalogKey(host, path) : ''
  const revision = useWorkflowSelectionStore((s) => s.refreshToken)
  const [loaded, setLoaded] = useState<{ scope: string; presets: WorkflowPreset[] } | null>(null)
  useEffect(() => {
    if (!path || !host || !workspaceId) {
      return undefined
    }
    let current = true
    void readWorkspaceWorkflowPresets({ path, host, workspaceId, pairingRevision })
      .then((presets) => {
        if (current) {
          setLoaded({ scope, presets })
        }
      })
      .catch(() => {
        if (current) {
          setLoaded(null)
        }
      })
    return () => {
      current = false
    }
  }, [path, host, workspaceId, scope, revision, pairingRevision])
  return useMemo(() => {
    if (!host || !workspaceId) {
      return undefined
    }
    const presets = loaded?.scope === scope ? loaded.presets : []
    const rows = presets.map((p) => ({
      key: `\0workflow:${p.id}`,
      name: resolvePresetLabel(p, t),
      icon: <Workflow aria-hidden className="size-4 text-muted-foreground" />
    }))
    return {
      rows,
      pick(value: string): WorkflowMention | undefined {
        const row = rows.find((r) => r.key === value)
        if (row) {
          return {
            workflowId: value.slice('\0workflow:'.length),
            workspaceId,
            host,
            pairingRevision,
            token: `@${row.name}`,
            requestId: createNonSecureContextUuid()
          }
        }
        return undefined
      }
    }
  }, [loaded, scope, host, workspaceId, t, pairingRevision])
}
