import { ChevronDown, ChevronUp, X } from 'lucide-react'

const FIND_BUTTON = {
  type: 'button',
  variant: 'ghost',
  size: 'icon-xs',
  className: 'shrink-0'
} as const

export const FIND_BUTTONS = {
  previous: { ...FIND_BUTTON, children: <ChevronUp size={14} /> },
  next: { ...FIND_BUTTON, children: <ChevronDown size={14} /> },
  close: { ...FIND_BUTTON, children: <X size={14} /> }
} as const
