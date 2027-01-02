import { useMemo, type ReactNode } from 'react'
import { BottomDrawerModalHost } from '../../../../components/bottom-drawer/bottom-drawer-modal-host'
import {
  MobileNativeChatOpenFileContext,
  useMobileNativeChatOpenFile
} from '../../links/mobile-native-chat-open-file-context'

/** A chat sheet with a modal host of its own, so its drawers nest over it. A file link closes the
 *  sheet first, so its preview shows; web links still route through the row overlay host. */
export function MobileNativeChatSheetLinks({
  onClose,
  children
}: {
  onClose: () => void
  children: ReactNode
}): React.JSX.Element {
  const outerOpenFile = useMobileNativeChatOpenFile()
  const openFile = useMemo(
    () =>
      outerOpenFile
        ? (path: string) => {
            onClose()
            outerOpenFile(path)
          }
        : undefined,
    [outerOpenFile, onClose]
  )
  return (
    <BottomDrawerModalHost>
      <MobileNativeChatOpenFileContext.Provider value={openFile}>
        {children}
      </MobileNativeChatOpenFileContext.Provider>
    </BottomDrawerModalHost>
  )
}
