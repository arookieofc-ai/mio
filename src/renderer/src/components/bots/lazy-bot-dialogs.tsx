import React, { Suspense, type ComponentProps } from 'react'
import { lazyWithRetry as lazy } from '@/app-shell/startup/lazy-with-retry'
import type { NewBotDialog } from './NewBotDialog'
import type { ImportBotDialog } from './ImportBotDialog'
import type { BotGroupMembersDialog } from './BotGroupMembersDialog'
import type { BotFolderDialog } from './BotFolderDialog'
import type { AddConnectorDialog } from './AddConnectorDialog'

const NewBotDialogImpl = lazy(() =>
  import('./NewBotDialog').then((module) => ({ default: module.NewBotDialog }))
)
const ImportBotDialogImpl = lazy(() =>
  import('./ImportBotDialog').then((module) => ({ default: module.ImportBotDialog }))
)
const BotGroupMembersDialogImpl = lazy(() =>
  import('./BotGroupMembersDialog').then((module) => ({ default: module.BotGroupMembersDialog }))
)
const AddConnectorDialogImpl = lazy(() =>
  import('./AddConnectorDialog').then((module) => ({ default: module.AddConnectorDialog }))
)
const BotFolderDialogImpl = lazy(() =>
  import('./BotFolderDialog').then((module) => ({ default: module.BotFolderDialog }))
)

function suspendDialog(dialog: React.JSX.Element): React.JSX.Element {
  return <Suspense fallback={null}>{dialog}</Suspense>
}

export function LazyNewBotDialog(props: ComponentProps<typeof NewBotDialog>): React.JSX.Element {
  return suspendDialog(<NewBotDialogImpl {...props} />)
}

export function LazyImportBotDialog(
  props: ComponentProps<typeof ImportBotDialog>
): React.JSX.Element {
  return suspendDialog(<ImportBotDialogImpl {...props} />)
}

export function LazyBotGroupMembersDialog(
  props: ComponentProps<typeof BotGroupMembersDialog>
): React.JSX.Element {
  return suspendDialog(<BotGroupMembersDialogImpl {...props} />)
}

export function LazyBotFolderDialog(
  props: ComponentProps<typeof BotFolderDialog>
): React.JSX.Element {
  return suspendDialog(<BotFolderDialogImpl {...props} />)
}

export function LazyAddConnectorDialog(
  props: ComponentProps<typeof AddConnectorDialog>
): React.JSX.Element {
  return suspendDialog(<AddConnectorDialogImpl {...props} />)
}
