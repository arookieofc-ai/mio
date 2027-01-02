import { ExternalLink } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useTranslate } from '@/i18n/use-translate'

type MobileAndroidInstallHelpProps = {
  onOpenGuide: () => void
}

export function MobileAndroidInstallHelp({
  onOpenGuide
}: MobileAndroidInstallHelpProps): React.JSX.Element {
  const t = useTranslate()
  return (
    <Button
      type="button"
      variant="link-muted"
      size="inlineText"
      className="mt-2 h-6"
      onClick={onOpenGuide}
    >
      {t('auto.components.mobile.MobileHero.androidHelp.guide', 'Install guide')}
      <ExternalLink className="size-3" />
    </Button>
  )
}
