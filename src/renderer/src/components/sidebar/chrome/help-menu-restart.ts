import type {
  ConfirmationDialogContextValue,
  ConfirmationDialogOptions
} from '@/components/dismiss/confirmation/confirmation-dialog-context'

export async function restartMioWithAgentGuard({
  hasActiveAgents,
  confirm,
  confirmation,
  restart
}: {
  hasActiveAgents: boolean
  confirm: ConfirmationDialogContextValue | null
  confirmation: ConfirmationDialogOptions
  restart: () => void
}): Promise<'restarted' | 'cancelled' | 'confirmation-unavailable'> {
  if (!hasActiveAgents) {
    restart()
    return 'restarted'
  }
  if (!confirm) {
    return 'confirmation-unavailable'
  }
  if (await confirm(confirmation)) {
    restart()
    return 'restarted'
  }
  return 'cancelled'
}
