import { CircleHelp } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { useTranslate } from '@/i18n/use-translate'

export function SshFieldHelp({ label, children }: { label: string; children: string }) {
  const t = useTranslate()
  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button
          type="button"
          variant="ghost-muted"
          size="icon-xs"
          aria-label={t(
            'auto.components.settings.SshTargetForm.aboutSetting',
            'About {{setting}}',
            {
              setting: label
            }
          )}
        >
          <CircleHelp aria-hidden="true" className="size-4" />
        </Button>
      </PopoverTrigger>
      <PopoverContent
        aria-label={label}
        align="start"
        collisionPadding={12}
        wheelScroll
        className="w-80 max-w-(--radix-popover-content-available-width)"
      >
        <div className="max-h-(--radix-popover-content-available-height) space-y-1.5 overflow-y-auto overscroll-contain p-4 text-sm leading-relaxed scrollbar-sleek">
          <p className="font-semibold">{label}</p>
          <p>{children}</p>
        </div>
      </PopoverContent>
    </Popover>
  )
}
