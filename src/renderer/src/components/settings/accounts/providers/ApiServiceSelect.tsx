import { useId } from 'react'
import { Label } from '../../../ui/label'
import type { ApiProtocol } from '../../../../../../shared/rpc-contract/accounts/api-service'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../../../ui/select'

export const protocolNames: Record<ApiProtocol, string> = {
  chat: 'OpenAI Chat Completions',
  responses: 'OpenAI Responses',
  anthropic: 'Anthropic Messages',
  gemini: 'Gemini'
}

export function ApiServiceSelect<T extends string>({
  label,
  value,
  options,
  onChange,
  disabled,
  compact
}: {
  label: string
  value: T
  options: { value: T; label: string }[]
  onChange: (value: T) => void
  disabled?: boolean
  compact?: boolean
}): React.JSX.Element {
  const id = useId()
  return (
    <div className="grid min-w-0 gap-1.5">
      <Label variant="dialog-field" htmlFor={id} className={compact ? 'sr-only' : undefined}>
        {label}
      </Label>
      <Select
        value={value}
        disabled={disabled}
        onValueChange={(next) => {
          const option = options.find((item) => item.value === next)
          if (option) {
            onChange(option.value)
          }
        }}
      >
        <SelectTrigger
          id={id}
          className="w-full min-w-0"
          title={options.find((item) => item.value === value)?.label}
        >
          <SelectValue placeholder={label} />
        </SelectTrigger>
        <SelectContent>
          {options.map((item) => (
            <SelectItem key={item.value} value={item.value}>
              {item.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  )
}
