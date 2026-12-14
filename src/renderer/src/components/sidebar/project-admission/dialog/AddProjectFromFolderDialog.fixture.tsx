import { defineFixture } from '../../../../component-fixtures/component-fixture'
import AddProjectFromFolderDialog from './AddProjectFromFolderDialog'

const LONG_PATH =
  '/home/dev/workspaces/acme_platform/services/billing_reconciliation_worker/packages/ledger_snapshots/fixtures/2024_q3_exports'

// Git's ownership refusal quotes the folder twice; both copies wrap inside the dialog.
export const longPathOwnershipError = defineFixture({
  width: 560,
  store: {
    activeModal: 'confirm-add-project-from-folder',
    modalData: { folderPath: LONG_PATH },
    addRepoPath: async () => {
      throw new Error(
        `Git detected dubious ownership in repository at '${LONG_PATH}' To add an exception for this directory, call: git config --global --add safe.directory ${LONG_PATH}`
      )
    }
  },
  render: () => <AddProjectFromFolderDialog />,
  interact: async (frame) => {
    const doc = frame.ownerDocument
    const confirm = doc.querySelector<HTMLButtonElement>(
      '[role="dialog"] [data-slot="dialog-footer"] button:last-of-type'
    )
    if (!confirm) {
      throw new Error('Missing Add Project confirmation button')
    }
    confirm.click()
    for (let attempt = 0; attempt < 60; attempt += 1) {
      if (doc.querySelector('[role="dialog"] p.text-destructive')) {
        return
      }
      await new Promise((resolve) => setTimeout(resolve, 25))
    }
    throw new Error('Expected the directory ownership error')
  }
})
