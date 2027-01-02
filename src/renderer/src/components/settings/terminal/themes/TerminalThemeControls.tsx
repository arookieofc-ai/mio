import type { ComponentProps, ReactNode } from 'react'
import { useTranslate } from '@/i18n/use-translate'
import { cn } from '@/lib/class-names'
import type { GlobalSettings } from '../../../../../../shared/settings/global-settings-types'
import type { TerminalThemeSlot } from '../../../../../../shared/terminal-themes/terminal-color-overrides'
import {
  SettingsSegmentedControl,
  SettingsSwitchRow
} from '../../form-controls/SettingsFormControls'
import { SearchableSetting } from '../../section-layout/SearchableSetting'
import { TerminalSettingsPreview } from '../appearance/TerminalSettingsPreview'
import { ThemePicker } from './TerminalThemePicker'
import { TERMINAL_THEME_MODE_SETTING_ID } from './terminal-theme-search'

type TerminalThemeControlsProps = Omit<
  ComponentProps<typeof ThemePicker>,
  'label' | 'description'
> & {
  target: TerminalThemeSlot
  setTarget: (target: TerminalThemeSlot) => void
  matchDarkMode: boolean
  onToggleMatch: () => void
  previewSettings: GlobalSettings | null
  systemPrefersDark: boolean
  previewFontFamily: string | null
  children?: ReactNode
  advancedContent?: ReactNode
}

export function TerminalThemeControls({
  target,
  setTarget,
  matchDarkMode,
  onToggleMatch,
  previewSettings,
  systemPrefersDark,
  previewFontFamily,
  children,
  advancedContent,
  ...picker
}: TerminalThemeControlsProps): React.JSX.Element {
  const t = useTranslate()
  const isLightTarget = target === 'light'
  const showCustomControls = !isLightTarget || !matchDarkMode
  const pickerTitle = isLightTarget
    ? t('auto.components.settings.TerminalThemeSections.3d91303d0d', 'Light theme')
    : t('auto.components.settings.TerminalThemeSections.44a006ab99', 'Dark theme')
  const pickerDescription = isLightTarget
    ? t(
        'auto.components.settings.TerminalThemeSections.d56af60e6f',
        'Choose the theme used when Mio is in light mode.'
      )
    : t(
        'auto.components.settings.TerminalThemeSections.7add204bd5',
        'Choose the terminal theme used in dark mode.'
      )

  return (
    <>
      <SearchableSetting
        id={TERMINAL_THEME_MODE_SETTING_ID}
        title={t('auto.components.settings.TerminalThemeSections.2318e07c68', 'Theme mode')}
        keywords={['terminal', 'theme', 'dark', 'light']}
        forceVisible
      >
        <div className="space-y-2">
          <p className="text-xs font-medium text-muted-foreground">
            {t('auto.components.settings.TerminalThemeSections.2318e07c68', 'Theme mode')}
          </p>
          <SettingsSegmentedControl
            value={target}
            onChange={setTarget}
            ariaLabel={t(
              'auto.components.settings.TerminalThemeSections.target_aria',
              'Terminal theme mode'
            )}
            equalWidth
            options={[
              {
                value: 'dark',
                label: t('auto.components.settings.TerminalThemeSections.target_dark', 'Dark')
              },
              {
                value: 'light',
                label: t('auto.components.settings.TerminalThemeSections.target_light', 'Light')
              }
            ]}
          />
        </div>
      </SearchableSetting>

      {isLightTarget ? (
        <SearchableSetting
          title={t(
            'auto.components.settings.TerminalThemeSections.match_dark_mode',
            'Match dark mode'
          )}
          keywords={['terminal', 'light mode', 'theme', 'match dark']}
          forceVisible
        >
          <SettingsSwitchRow
            label={t(
              'auto.components.settings.TerminalThemeSections.match_dark_mode',
              'Match dark mode'
            )}
            description={t(
              'auto.components.settings.TerminalThemeSections.match_dark_mode_description',
              'Share the dark terminal theme and divider color in light mode.'
            )}
            checked={matchDarkMode}
            disabled={picker.disabled}
            onChange={onToggleMatch}
          />
        </SearchableSetting>
      ) : null}

      <div
        className={cn(
          'grid overflow-hidden transition-[grid-template-rows] duration-200 ease-out',
          showCustomControls ? 'grid-rows-[1fr]' : 'grid-rows-[0fr]'
        )}
        aria-hidden={!showCustomControls}
        inert={!showCustomControls}
      >
        <div
          className={cn(
            'min-h-0 transition-[opacity,transform] duration-150 ease-out',
            showCustomControls
              ? 'translate-y-0 opacity-100'
              : 'pointer-events-none -translate-y-1 opacity-0'
          )}
        >
          <SearchableSetting
            title={pickerTitle}
            description={pickerDescription}
            keywords={['terminal', 'theme', 'dark', 'light', 'preview']}
            forceVisible
          >
            <ThemePicker
              label={pickerTitle}
              description={pickerDescription}
              {...picker}
              importedHighlightSignal={
                showCustomControls ? picker.importedHighlightSignal : undefined
              }
            />
          </SearchableSetting>
          {children}
        </div>
      </div>
      {advancedContent}
      {previewSettings ? (
        <div className="border-t border-border py-4">
          <TerminalSettingsPreview
            title={
              isLightTarget
                ? t(
                    'auto.components.settings.TerminalThemeSections.2a11e028ff',
                    'Light mode preview'
                  )
                : t(
                    'auto.components.settings.TerminalThemeSections.3ebb499929',
                    'Dark mode preview'
                  )
            }
            description={
              isLightTarget
                ? t(
                    'auto.components.settings.TerminalThemeSections.light_preview_description',
                    'Shows the effective light terminal appearance.'
                  )
                : t(
                    'auto.components.settings.TerminalThemeSections.dark_preview_description',
                    'Shows the effective dark terminal appearance.'
                  )
            }
            settings={previewSettings}
            systemPrefersDark={systemPrefersDark}
            previewFontFamily={previewFontFamily}
            modeOverride={target}
          />
        </div>
      ) : null}
    </>
  )
}
