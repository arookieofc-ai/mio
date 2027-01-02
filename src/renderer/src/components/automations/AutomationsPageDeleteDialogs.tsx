import React from 'react'
import {
  AutomationDeleteDialog,
  ExternalAutomationDeleteDialog
} from './authoring/AutomationDeleteDialogs'

type Props = {
  deleteTarget: React.ComponentProps<typeof AutomationDeleteDialog>['deleteTarget']
  dontAskDeleteAgain: boolean
  deleteConfirmButtonRef: React.ComponentProps<typeof AutomationDeleteDialog>['confirmButtonRef']
  setDeleteTarget: (target: null) => void
  setDontAskDeleteAgain: (value: boolean) => void
  confirmDeleteAutomation: () => void
  externalDeleteTarget: React.ComponentProps<
    typeof ExternalAutomationDeleteDialog
  >['externalDeleteTarget']
  externalDeleteConfirmButtonRef: React.ComponentProps<
    typeof ExternalAutomationDeleteDialog
  >['confirmButtonRef']
  setExternalDeleteTarget: (target: null) => void
  confirmDeleteExternalAutomation: () => void
}

export function AutomationsPageDeleteDialogs(props: Props): React.JSX.Element {
  const { dontAskDeleteAgain, setDeleteTarget, setDontAskDeleteAgain, setExternalDeleteTarget } =
    props
  return (
    <>
      <AutomationDeleteDialog
        deleteTarget={props.deleteTarget}
        dontAskDeleteAgain={dontAskDeleteAgain}
        confirmButtonRef={props.deleteConfirmButtonRef}
        onOpenChange={(open) => {
          if (!open) {
            setDeleteTarget(null)
            setDontAskDeleteAgain(false)
          }
        }}
        onDontAskAgainToggle={() => setDontAskDeleteAgain(!dontAskDeleteAgain)}
        onCancel={() => {
          setDeleteTarget(null)
          setDontAskDeleteAgain(false)
        }}
        onConfirm={props.confirmDeleteAutomation}
      />
      <ExternalAutomationDeleteDialog
        externalDeleteTarget={props.externalDeleteTarget}
        confirmButtonRef={props.externalDeleteConfirmButtonRef}
        onOpenChange={(open) => {
          if (!open) {
            setExternalDeleteTarget(null)
          }
        }}
        onCancel={() => setExternalDeleteTarget(null)}
        onConfirm={props.confirmDeleteExternalAutomation}
      />
    </>
  )
}
