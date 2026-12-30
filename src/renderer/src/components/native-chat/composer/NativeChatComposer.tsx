import { NativeChatTextAttachmentScope } from '../media/text/NativeChatTextAttachments'
import { forwardRef } from 'react'
import { NativeChatComposerPane } from './NativeChatComposerPane'
import { NativeChatAccountPickerProvider } from '../session/options/controls/native-chat-account-picker-context'
import type {
  NativeChatComposerHandle,
  NativeChatComposerProps
} from './native-chat-composer-types'

export const NativeChatComposer = forwardRef<NativeChatComposerHandle, NativeChatComposerProps>(
  function NativeChatComposer(props, ref): React.JSX.Element {
    return (
      <NativeChatTextAttachmentScope
        key={props.paneKey}
        enabled={Boolean(props.structuredTransport)}
        draftScopeKey={props.draftScopeKey ?? props.paneKey}
      >
        <NativeChatAccountPickerProvider value={props.structuredTransport?.accountPicker}>
          <NativeChatComposerPane {...props} ref={ref} />
        </NativeChatAccountPickerProvider>
      </NativeChatTextAttachmentScope>
    )
  }
)
