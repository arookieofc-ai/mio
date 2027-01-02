import type { ComposerTargetState } from '../composer-target-state-contract'
import type { ComposerModel } from '../composer-model'
import { useCallback } from 'react'

export function useMultipleCreateReset(
  targetState: ComposerTargetState,
  handleClearSmartNameSelection: ComposerModel['handleClearSmartNameSelection']
) {
  const { setAgentPrompt, setAttachmentPaths, setName, setNote } = targetState.sourceContextState
  const { lastAutoNameRef, nameInputRef, setCreateError } = targetState.asyncComposerState
  const resetForNextCreate = useCallback(() => {
    // Clear the checkout source too, so a PR's resolved SHA cannot become the next selection.
    handleClearSmartNameSelection()
    setName('')
    lastAutoNameRef.current = ''
    setAgentPrompt('')
    setNote('')
    setAttachmentPaths([])
    setCreateError(null)
    requestAnimationFrame(() => nameInputRef.current?.focus())
  }, [
    handleClearSmartNameSelection,
    lastAutoNameRef,
    nameInputRef,
    setAgentPrompt,
    setAttachmentPaths,
    setCreateError,
    setName,
    setNote
  ])

  return {
    resetForNextCreate
  }
}
