import type { ComposerAutocomplete } from '../../../../../../shared/native-chat/input/composer/native-chat-composer-autocomplete'
import type { NativeChatPickerItem } from '../../../../../../shared/native-chat/input/composer/native-chat-picker-items'
import { NativeChatMentionMenu, NativeChatPickerMenu } from './NativeChatAutocompleteMenus'
import type { NativeChatMentionFiles } from './use-native-chat-mention-files'

/** The open `/` or `@` list above a composer. */
export function NativeChatComposerMenus(props: {
  autocomplete: ComposerAutocomplete
  mention: NativeChatMentionFiles
  activeIndex: number
  listboxId: string
  onChooseItem: (item: NativeChatPickerItem) => void
  onRetrySkills: () => void
  onChooseMention: (path: string) => void
  onHoverMention?: (index: number) => void
}): React.JSX.Element | null {
  const { autocomplete } = props
  if (autocomplete.mode === 'slash') {
    return (
      <NativeChatPickerMenu
        autocomplete={autocomplete}
        activeIndex={props.activeIndex}
        listboxId={props.listboxId}
        onChoose={props.onChooseItem}
        onRetry={props.onRetrySkills}
      />
    )
  }
  if (autocomplete.mode === 'mention') {
    return (
      <NativeChatMentionMenu
        mention={props.mention}
        activeIndex={props.activeIndex}
        listboxId={props.listboxId}
        onChoose={props.onChooseMention}
        onHover={props.onHoverMention}
      />
    )
  }
  return null
}
