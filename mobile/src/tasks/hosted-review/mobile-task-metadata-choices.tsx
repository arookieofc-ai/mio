import { ActivityIndicator, Pressable, Text, View } from 'react-native'
import { Check } from 'lucide-react-native'
import { pressedStyle } from '../../theme/mobile-theme'
import { TasksErrorText } from '../item-detail/mobile-tasks-error-text'
import type { ConnectionPresentationModel } from '../screen-state/use-mobile-tasks-connection-presentation'

type MetadataChoices = {
  scope: 'item' | 'project'
  loading: boolean
  error: string
  loadingText: () => string
  emptyText: () => string
  values: () => string[]
  selected: (value: string) => boolean
  disableSelected?: boolean
  onPress: (value: string, selected: boolean) => void
}

export function renderMetadataChoices(
  model: ConnectionPresentationModel,
  choices: MetadataChoices
) {
  const { colors, styles } = model
  if (choices.loading) {
    return (
      <View style={styles.detailLoadingInline}>
        <ActivityIndicator size="small" color={colors.textSecondary} />
        <Text style={styles.detailMuted}>{choices.loadingText()}</Text>
      </View>
    )
  }
  const { scope, error } = choices
  if (error) {
    return scope === 'item' ? (
      <TasksErrorText model={model} style={styles.detailError} message={error} />
    ) : (
      <Text style={styles.detailError}>{error}</Text>
    )
  }
  const values = choices.values()
  if (!values.length) {
    return <Text style={styles.detailMuted}>{choices.emptyText()}</Text>
  }
  const mutating = scope === 'item' ? model.mutatingStatus : model.projectMutating
  return (
    <View style={styles.chipRow}>
      {values.map((value) => {
        const selected = choices.selected(value)
        return (
          <Pressable
            key={value}
            style={({ pressed }) => [
              styles.detailChip,
              selected ? styles.detailChipSelected : undefined,
              pressed && pressedStyle
            ]}
            disabled={mutating || (choices.disableSelected === true && selected)}
            onPress={() => choices.onPress(value, selected)}
          >
            <View style={styles.issueTypeChipContent}>
              {selected ? <Check size={12} color={colors.accentBlue} /> : null}
              <Text style={styles.detailChipText}>{value}</Text>
            </View>
          </Pressable>
        )
      })}
    </View>
  )
}

// Only show extra selections once the repository supplies options.
export function metadataOptions(available: string[], ...extra: string[][]): string[] {
  return available.length ? [...new Set([...available, ...extra.flat()])] : []
}
