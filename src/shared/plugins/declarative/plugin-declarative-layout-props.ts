import { z } from 'zod'
import {
  callback,
  editAck,
  flag,
  gap,
  icon,
  label,
  requiredLabel,
  componentWithStrictProps
} from './plugin-declarative-prop-schemas'

/** Layout components added in catalog 2 (Mio 1.4.247). */

export const PLUGIN_DECLARATIVE_LAYOUT_CATALOG = {
  Tabs: componentWithStrictProps('tabs', () => ({
    label: requiredLabel,
    value: label.optional(),
    defaultValue: label.optional(),
    onChange: callback,
    ...editAck
  })),
  Tab: componentWithStrictProps('any', () => ({
    value: requiredLabel,
    label: requiredLabel,
    icon: icon.optional(),
    disabled: flag
  })),
  Collapsible: componentWithStrictProps('any', () => ({
    title: requiredLabel,
    description: label.optional(),
    open: flag,
    defaultOpen: flag,
    disabled: flag,
    onChange: callback,
    ...editAck
  })),
  Toolbar: componentWithStrictProps('any', () => ({ label: requiredLabel, gap })),
  Grid: componentWithStrictProps('any', () => ({
    /** Fixed column count; ignored when `minItemWidth` is set. */
    columns: z.number().int().min(1).max(6).optional(),
    /** As many columns as fit, each at least this wide. */
    minItemWidth: z.enum(['xs', 'sm', 'md', 'lg']).optional(),
    gap
  }))
} as const
