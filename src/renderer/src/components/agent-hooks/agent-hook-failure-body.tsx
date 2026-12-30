import { useState } from 'react'
import { Trans } from 'react-i18next'
import { i18n } from '@/i18n/i18n'
import { useTranslate, type Translate } from '@/i18n/use-translate'
import { Button } from '@/components/ui/button'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { useClipboardTextCopyFeedback } from '@/hooks/clipboard/use-clipboard-text-copy-feedback'
import type { AgentHookEdit } from '../../../../shared/agent-hook-listener/configuration/agent-hook-notice'
import type { AgentHookInstallStatus } from '../../../../shared/agent-hook-listener/configuration/agent-hook-types'
import type { TuiAgent } from '../../../../shared/agent-launch/catalog/tui-agent'

/** Main's result for an agent, or only the agent when the edit itself did not save. */
export type FailedAgentHook = { agent: TuiAgent } & Partial<Omit<AgentHookInstallStatus, 'agent'>>

/** Nothing failed by name when the main switch did not save before any agent was detected. */
export type AgentHookFailure = Omit<AgentHookEdit, 'agents'> & { failed: FailedAgentHook[] }

// DiffSectionHeader's copy target; Radix closes a tooltip on click, so Copied holds it open.
function CopySettingsPaths({
  paths,
  children
}: React.PropsWithChildren<{ paths: string[] }>): React.JSX.Element {
  const t = useTranslate()
  const [open, setOpen] = useState(false)
  const { copyText, status } = useClipboardTextCopyFeedback(paths.join('\n'))
  return (
    <Tooltip open={open || status === 'copied'} onOpenChange={setOpen}>
      <TooltipTrigger asChild>
        <Button
          type="button"
          variant="link-underlined"
          size="inlineInherit"
          className="cursor-copy"
          onClick={() => void copyText()}
        >
          {children}
        </Button>
      </TooltipTrigger>
      <TooltipContent side="top" sideOffset={4}>
        {status === 'copied'
          ? t('auto.components.editor.CheckRunCopyButton.copied', 'Copied')
          : paths.length > 1
            ? t('agentHooks.copyPaths', 'Copy paths')
            : t('agentHooks.copyPath', 'Copy path')}
      </TooltipContent>
    </Tooltip>
  )
}

type FailureCause = 'parse' | 'read' | 'version' | 'permission' | 'disk_full' | 'not_found' | 'save'

const ERROR_CODE_CAUSES = new Map<string | undefined, FailureCause>([
  ['EACCES', 'permission'],
  ['EPERM', 'permission'],
  ['EROFS', 'permission'],
  ['ENOSPC', 'disk_full'],
  ['EDQUOT', 'disk_full']
])

function failureCause(failed: FailedAgentHook): FailureCause | undefined {
  const { state, failureKind, skipReason, errorCode } = failed
  if (!state) {
    return 'save'
  }
  if (failureKind === 'parse' || failureKind === 'read' || failureKind === 'version') {
    return failureKind
  }
  return skipReason === 'cli_not_found' ? 'not_found' : ERROR_CODE_CAUSES.get(errorCode)
}

/** One sentence when every agent failed for the same known cause; otherwise the title stands alone. */
export function failureBody(failed: FailedAgentHook[], vars: { agent: string }, t: Translate) {
  const [cause, ...otherCauses] = new Set(failed.map(failureCause))
  const many = failed.length > 1
  const single = cause === 'not_found' || cause === 'version'
  if (!cause || otherCauses.length || (many && single)) {
    return null
  }
  let fileSentence: string
  switch (cause) {
    case 'save':
      return t('agentHooks.failedSave', 'Mio couldn’t save your settings.')
    case 'disk_full':
      return t('agentHooks.failedDiskFull', 'Your disk is full.')
    case 'not_found':
      return t('agentHooks.failedNotFound', 'Mio couldn’t find {{agent}} on this computer.', vars)
    case 'version':
      return t(
        'agentHooks.failedVersion',
        'This {{agent}} version doesn’t support live status.',
        vars
      )
    case 'parse':
      fileSentence = many
        ? t(
            'agentHooks.liveStatusFailedBodyMany',
            'Fix the syntax errors in their <file>settings files</file>, then try again.'
          )
        : t(
            'agentHooks.liveStatusFailedBody',
            'Fix the syntax error in the <file>{{agent}} settings file</file>, then try again.'
          )
      break
    case 'permission':
      fileSentence = many
        ? t(
            'agentHooks.failedPermissionMany',
            'Mio doesn’t have permission to change their <file>settings files</file>.'
          )
        : t(
            'agentHooks.failedPermission',
            'Mio doesn’t have permission to change the <file>{{agent}} settings file</file>.'
          )
      break
    case 'read':
      fileSentence = many
        ? t('agentHooks.failedReadMany', 'Mio couldn’t read their <file>settings files</file>.')
        : t('agentHooks.failedRead', 'Mio couldn’t read the <file>{{agent}} settings file</file>.')
      break
  }
  const paths = failed.flatMap(({ configPath }) => configPath || [])
  if (paths.length < failed.length) {
    return null
  }
  return (
    <Trans
      i18n={i18n}
      defaults={fileSentence}
      values={vars}
      components={{ file: <CopySettingsPaths paths={paths} /> }}
    />
  )
}
