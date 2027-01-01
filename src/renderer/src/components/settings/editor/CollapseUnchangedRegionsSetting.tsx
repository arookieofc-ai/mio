import { GENERAL_SETTING_ANCHORS } from '../general/general-setting-anchors'
import type { SettingsBinding } from '@/components/settings/form-controls/settings-binding'
import { translate } from '@/i18n/i18n'
import { useTranslate, type Translate } from '@/i18n/use-translate'
import { EditorOnOffSetting } from './EditorSegmentedSetting'

const KEYWORDS = [
  'diff',
  'collapse',
  'hide unchanged',
  'unchanged lines',
  'fold',
  'context lines',
  'hunk'
]

function getTitle(t: Translate = translate): string {
  return t(
    'auto.components.settings.GeneralEditorSettingsSection.916c5582f2',
    'Collapse unchanged regions'
  )
}

function getDescription(t: Translate = translate): string {
  return t(
    'auto.components.settings.GeneralEditorSettingsSection.collapseUnchangedDescription',
    'Show only changed lines and a little surrounding context in a file diff, hiding the rest behind expandable bands. The View All Changes diff always collapses this way.'
  )
}

export function CollapseUnchangedRegionsSetting({
  settings,
  updateSettings
}: SettingsBinding<void | Promise<void>>): React.JSX.Element {
  const t = useTranslate()
  const title = getTitle(t)
  const description = getDescription(t)

  return (
    <EditorOnOffSetting
      id={GENERAL_SETTING_ANCHORS.collapseUnchanged}
      title={title}
      description={description}
      keywords={KEYWORDS}
      enabled={Boolean(settings.diffCollapseUnchangedRegions)}
      onChange={(enabled) => {
        void updateSettings({ diffCollapseUnchangedRegions: enabled })
      }}
    />
  )
}
