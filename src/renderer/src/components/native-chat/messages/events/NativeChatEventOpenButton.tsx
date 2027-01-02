import { NativeChatIconAction } from '@/components/native-chat/NativeChatIconAction'
import { ArrowUpRight } from 'lucide-react'

/** A status row's open icon, named for what it opens ("Open Parser worker"). */
export function NativeChatEventOpenButton({
  name,
  onOpen
}: {
  name: string
  onOpen: () => void
}): React.JSX.Element {
  return (
    <NativeChatIconAction label={name} onClick={onOpen}>
      <ArrowUpRight className="size-3" aria-hidden />
    </NativeChatIconAction>
  )
}
