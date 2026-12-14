import type { CurrentActionSelection } from '../../../../../../shared/source-control/ai/recipes/source-control-action-selection'
import React from 'react'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle
} from '@/components/ui/dialog'
import type { SourceControlActionRecipe } from '../../../../../../shared/source-control/ai/recipes/source-control-ai-actions'
import type { TuiAgent } from '../../../../../../shared/agent-launch/catalog/tui-agent'
import type { SourceControlAgentLaunchOptions } from './runSourceControlAgentActionStart'
import { SourceControlAgentActionDialogForm } from './SourceControlAgentActionDialogForm'
import { useSourceControlAgentActionDialog } from './useSourceControlAgentActionDialog'
import { useTranslate } from '@/i18n/use-translate'

export type SourceControlAgentActionDialogProps = SourceControlAgentLaunchOptions & {
  open: boolean
  initialRecipe?: SourceControlActionRecipe
  initialSelection?: CurrentActionSelection
  onOpenChange: (open: boolean) => void
  title: string
  description: string
  baseCommandInput: string
  savedCommandInputTemplate?: string | null
  savedAgentArgs?: string | null
  connectionId?: string | null
  promptDelivery?: 'auto-submit' | 'draft' | 'submit-after-ready'
  savedAgentId?: TuiAgent | null
  onOpenSettings?: () => void
  startLabel?: string
}

export function SourceControlAgentActionDialog(
  props: SourceControlAgentActionDialogProps
): React.JSX.Element | null {
  return props.open ? <SourceControlAgentActionEditor {...props} /> : null
}

function SourceControlAgentActionEditor(
  props: SourceControlAgentActionDialogProps
): React.JSX.Element {
  const t = useTranslate()
  const {
    open,
    actionId,
    title,
    description,
    baseCommandInput,
    savedCommandInputTemplate,
    onOpenSettings,
    startLabel = t(
      'auto.components.right.sidebar.SourceControlAgentActionDialog.startAgent',
      'Start agent'
    ),
    onSaveAgentDefault
  } = props
  const {
    handleOpenChange,
    agentScopeNote,
    agentOptions,
    selectedAgent,
    hasEnabledAgents,
    detecting,
    surfaceRows,
    statusCopy,
    agentArgs,
    agentArgsApply,
    recipe,
    commandTemplate,
    saveLaunchRecipe,
    saveTargetValue,
    saveTargets,
    settings,
    repo,
    deliveryPlan,
    canStart,
    isStarting,
    isCreateAccepted,
    onAgentPick,
    onAgentArgsChange,
    onCommandTemplateChange,
    onSaveLaunchRecipeChange,
    onSaveAgentDefaultChange,
    handleStart
  } = useSourceControlAgentActionDialog(props)

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="flex max-h-[min(82vh,42rem)] min-w-0 flex-col overflow-hidden sm:max-w-2xl">
        <DialogHeader className="shrink-0">
          <DialogTitle className="text-sm">{title}</DialogTitle>
          <DialogDescription className="text-xs">{description}</DialogDescription>
        </DialogHeader>
        <SourceControlAgentActionDialogForm
          actionId={actionId}
          baseCommandInput={baseCommandInput}
          agentScopeNote={agentScopeNote}
          agentOptions={agentOptions}
          selectedAgent={selectedAgent}
          hasEnabledAgents={hasEnabledAgents}
          detecting={detecting}
          surfaceRows={surfaceRows}
          statusCopy={statusCopy}
          agentArgs={agentArgs}
          agentArgsApply={agentArgsApply}
          recipe={recipe}
          commandTemplate={commandTemplate}
          savedCommandInputTemplate={
            props.initialSelection?.current.commandInputTemplate ??
            props.initialRecipe?.commandInputTemplate ??
            savedCommandInputTemplate
          }
          saveLaunchRecipe={saveLaunchRecipe}
          saveTargetValue={saveTargetValue}
          saveTargets={saveTargets}
          settings={settings}
          repo={repo}
          canSaveAgentDefault={Boolean(onSaveAgentDefault)}
          deliveryPlan={deliveryPlan}
          canStart={canStart}
          isStarting={isStarting}
          isCreateAccepted={isCreateAccepted}
          startLabel={startLabel}
          onAgentPick={onAgentPick}
          onAgentArgsChange={onAgentArgsChange}
          onCommandTemplateChange={onCommandTemplateChange}
          onSaveLaunchRecipeChange={onSaveLaunchRecipeChange}
          onSaveAgentDefaultChange={onSaveAgentDefaultChange}
          onOpenSettings={onOpenSettings}
          onCancel={() => handleOpenChange(false)}
          onStart={() => void handleStart()}
        />
      </DialogContent>
    </Dialog>
  )
}
