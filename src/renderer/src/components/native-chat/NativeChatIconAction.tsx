import { Button } from '@/components/ui/button'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'

/** The accessible name and the tooltip describe the same action. */
export function NativeChatIconAction({
  label,
  className,
  children,
  ...button
}: {
  label: string
  children: React.ReactNode
  onClick: (() => void) | undefined
  disabled?: boolean
  className?: string
  'aria-expanded'?: boolean
  'aria-controls'?: string
}): React.JSX.Element {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button
          type="button"
          variant="ghost"
          size="icon-xs"
          className={className}
          aria-label={label}
          {...button}
        >
          {children}
        </Button>
      </TooltipTrigger>
      <TooltipContent side="top" sideOffset={4}>
        {label}
      </TooltipContent>
    </Tooltip>
  )
}
