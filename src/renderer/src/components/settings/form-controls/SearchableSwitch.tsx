import { SearchableSetting } from '../section-layout/SearchableSetting'
import { SettingsSwitchRow } from './SettingsFormControls'

type SearchableSwitchProps = Omit<React.ComponentProps<typeof SearchableSetting>, 'children'> &
  Pick<
    React.ComponentProps<typeof SettingsSwitchRow>,
    'checked' | 'onChange' | 'ariaLabel' | 'disabled'
  >

export function SearchableSwitch({
  checked,
  onChange,
  ariaLabel,
  disabled,
  ...search
}: SearchableSwitchProps): React.JSX.Element {
  return (
    <SearchableSetting {...search}>
      <SettingsSwitchRow
        label={search.title}
        description={search.description}
        checked={checked}
        onChange={onChange}
        ariaLabel={ariaLabel}
        disabled={disabled}
      />
    </SearchableSetting>
  )
}
