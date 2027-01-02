import { useEffect, useState, type ReactNode } from 'react'
import { X } from 'lucide-react'
import { useTranslate } from '@/i18n/use-translate'
import { cn } from '@/lib/class-names'
import { BreadcrumbButton } from '../../ui/breadcrumb-button'
import { Button } from '../../ui/button'
import { TextTooltip } from '../../ui/tooltip'

type SettingsHeaderProps = {
  title: string
  subPageTitle?: string
  hostPicker?: ReactNode
  /** The pane scroller; the header's hairline shows only once it scrolls under the header. */
  scrollElement?: HTMLElement | null
  /** The middle crumb: back from a sub-page to its section. */
  onParent: () => void
  onClose: () => void
}

export function SettingsHeader({
  title,
  subPageTitle,
  hostPicker,
  scrollElement,
  onParent,
  onClose
}: SettingsHeaderProps): React.JSX.Element {
  const t = useTranslate()
  const scrolled = useIsScrolledPastTop(scrollElement)
  return (
    <header
      className={cn(
        'flex h-12 shrink-0 items-center gap-3 border-b px-5 text-sm transition-colors',
        scrolled ? 'border-border' : 'border-transparent'
      )}
    >
      <nav
        aria-label={t('settings.breadcrumb.label', 'Settings breadcrumb')}
        className="flex min-w-0 items-center gap-2"
      >
        <span className="text-muted-foreground">
          {t('settings.breadcrumb.settings', 'Settings')}
        </span>
        <span aria-hidden="true" className="text-muted-foreground">
          /
        </span>
        {subPageTitle ? (
          <>
            <BreadcrumbButton onClick={onParent}>{title}</BreadcrumbButton>
            <span aria-hidden="true" className="text-muted-foreground">
              /
            </span>
            <span aria-current="page" className="truncate">
              {subPageTitle}
            </span>
          </>
        ) : (
          <span aria-current="page" className="truncate">
            {title}
          </span>
        )}
      </nav>
      <div className="ml-auto min-w-0">{hostPicker}</div>
      <TextTooltip text={t('settings.breadcrumb.close', 'Close settings')} side="bottom">
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          onClick={onClose}
          aria-label={t('settings.breadcrumb.close', 'Close settings')}
        >
          <X className="size-4" />
        </Button>
      </TextTooltip>
    </header>
  )
}

function useIsScrolledPastTop(element: HTMLElement | null | undefined): boolean {
  const [scrolled, setScrolled] = useState(false)
  useEffect(() => {
    if (!element) {
      setScrolled(false)
      return
    }
    const update = (): void => setScrolled(element.scrollTop > 0)
    update()
    element.addEventListener('scroll', update, { passive: true })
    return () => element.removeEventListener('scroll', update)
  }, [element])
  return scrolled
}
