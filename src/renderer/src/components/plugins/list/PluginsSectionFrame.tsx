import { useCallback, useEffect } from 'react'
import { useTranslate } from '@/i18n/use-translate'
import { RailPage, RailPageScroll } from '@/components/rail-page/RailPage'
import { RailPageHeader } from '@/components/rail-page/RailPageHeader'
import { SettingsSection } from '../../settings/section-layout/SettingsSection'
import { getPluginsSectionPresentation } from '../../settings/plugins/plugins-search'
import { PluginsAlphaTag } from './PluginsAlphaTag'
import { PluginsSectionDescription } from './PluginsSectionDescription'
import type { PluginPageNavigation } from '../state/use-plugin-page-navigation'

/** Plugins' one body in either home: the Settings pane, or the app rail page's header and gutters. */
export function PluginsSectionFrame({
  railPage,
  localOnlyHostName,
  page,
  featureEnabled,
  count,
  headerAction,
  children
}: {
  railPage: { onClose: () => void } | undefined
  localOnlyHostName?: string | null
  page: Pick<PluginPageNavigation, 'openKey' | 'back'>
  featureEnabled: boolean
  count: number | null
  headerAction: React.ReactNode
  children: React.ReactNode
}): React.JSX.Element {
  const t = useTranslate()
  const presentation = getPluginsSectionPresentation(t)
  const onClose = railPage?.onClose
  // A plugin's own page is showing instead of the catalog.
  const pageOpen = featureEnabled && page.openKey !== null
  const onBack = page.back
  // Why: on the rail page Esc steps back from a plugin's page before it leaves Plugins.
  const escape = useCallback(() => (pageOpen ? onBack() : onClose?.()), [pageOpen, onBack, onClose])
  useEffect(() => {
    if (!onClose) {
      return
    }
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key !== 'Escape' || event.defaultPrevented) {
        return
      }
      const target = event.target
      if (!(target instanceof HTMLElement)) {
        return
      }
      if (
        target instanceof HTMLInputElement ||
        target instanceof HTMLTextAreaElement ||
        target instanceof HTMLSelectElement ||
        target.isContentEditable
      ) {
        event.preventDefault()
        target.blur()
        return
      }
      event.preventDefault()
      escape()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [onClose, escape])
  if (!onClose) {
    const localOnlyNotice =
      localOnlyHostName == null
        ? null
        : t(
            'components.settings.plugins.localOnlyNotice',
            'Plugins installed on this computer. {{host}} keeps its own plugins.',
            { host: localOnlyHostName }
          )
    return (
      <SettingsSection
        id="plugins"
        {...presentation}
        badge={undefined}
        badgeAccessory={pageOpen ? undefined : <PluginsAlphaTag />}
        description={
          <PluginsSectionDescription text={localOnlyNotice ?? presentation.description} />
        }
        hideHeader={pageOpen}
        fullWidthDescriptionOnNarrow
        bodyClassName="gap-6"
        headerAction={headerAction}
      >
        {pageOpen && localOnlyNotice ? (
          <p className="max-w-3xl text-sm leading-5 wrap-anywhere text-muted-foreground">
            {localOnlyNotice}
          </p>
        ) : null}
        {children}
      </SettingsSection>
    )
  }
  return (
    <RailPage as="main" aria-label={presentation.title} data-plugins-page="">
      {/* Like Settings, a plugin's own page brings its own header and actions. */}
      {pageOpen ? null : (
        <RailPageHeader
          title={presentation.title}
          count={count}
          badge={<PluginsAlphaTag />}
          close={{
            label: t('auto.components.plugins.PluginsPage.close', 'Close plugins'),
            tooltip: t('auto.components.skills.SkillsPage.closeTooltip', 'Close · Esc'),
            onClose
          }}
          actions={headerAction}
        />
      )}
      <RailPageScroll as="section" className="scrollbar-sleek min-h-0 flex-1 overflow-y-auto">
        <div className="rail-page-row-gutter flex flex-col gap-6 py-6">{children}</div>
      </RailPageScroll>
    </RailPage>
  )
}
