// @protected-copy scope=file
import { ArrowUpToLine, X } from 'lucide-react'
import { useTranslate } from '@/i18n/use-translate'
import { Button } from '../../../ui/button'
import { Label } from '../../../ui/label'
import { Textarea } from '../../../ui/textarea'

export function ApiProviderModels({
  id,
  models,
  identifiers,
  available,
  testing,
  invalid,
  saveDisabled,
  setModels,
  testConnection,
  onTestModel
}: {
  id: string
  models: string
  identifiers: string[]
  available: string[] | null
  testing: boolean
  invalid: boolean
  saveDisabled: boolean
  setModels: (value: string) => void
  testConnection: (form: HTMLFormElement) => Promise<void>
  onTestModel?: (model: string) => void
}): React.JSX.Element {
  const t = useTranslate()
  return (
    <div className="grid gap-1.5">
      <div className="flex items-center justify-between gap-2">
        <Label variant="dialog-field" htmlFor={`${id}-models`}>
          {t('accounts.openCodeApi.models', 'Model IDs')}
        </Label>
        <Button
          type="button"
          size="xs"
          variant="outline"
          disabled={saveDisabled}
          onClick={(event) => {
            if (event.currentTarget.form) {
              void testConnection(event.currentTarget.form)
            }
          }}
        >
          {testing
            ? t('accounts.directory.testing', 'Loading models…')
            : t('accounts.directory.test', 'Test and list models')}
        </Button>
      </div>
      {available && (
        <div className="space-y-1.5">
          <p role="status" className="text-xs text-muted-foreground">
            {t('accounts.directory.connected', 'Connected · {{total}} models', {
              total: available.length
            })}
          </p>
          <div className="flex max-h-24 flex-wrap gap-1 scrollbar-sleek overflow-y-auto">
            {available.map((name) => (
              <Button
                key={name}
                type="button"
                size="xs"
                className="max-w-full"
                variant="outline"
                disabled={identifiers.includes(name) || identifiers.length >= 1024}
                onClick={() => setModels([...identifiers, name].join('\n'))}
              >
                <span className="truncate" title={name}>
                  {name}
                </span>
              </Button>
            ))}
          </div>
        </div>
      )}
      <Textarea
        id={`${id}-models`}
        variant="code"
        rows={3}
        spellCheck={false}
        value={models}
        onChange={(event) => setModels(event.target.value)}
        required
        aria-invalid={invalid}
        aria-describedby={`${id}-hint`}
      />
      {identifiers.length > 0 && (
        <div className="max-h-36 divide-y scrollbar-sleek overflow-y-auto rounded-md border px-2">
          {identifiers.map((name, index) => (
            <div key={name} className="flex items-center gap-2 py-1 text-xs">
              <span className="min-w-0 flex-1 truncate font-mono" title={name}>
                {name}
              </span>
              {onTestModel && (
                <Button
                  type="button"
                  size="xs"
                  variant="ghost"
                  disabled={saveDisabled}
                  onClick={() => onTestModel(name)}
                >
                  {t('accounts.apiServices.test', 'Test model')}
                </Button>
              )}
              {index === 0 ? (
                <span className="text-muted-foreground">
                  {t('accounts.directory.default', 'Default')}
                </span>
              ) : (
                <Button
                  type="button"
                  size="icon-xs"
                  variant="ghost"
                  aria-label={t('accounts.directory.setDefault', 'Set {{model}} as default', {
                    model: name
                  })}
                  title={t('accounts.directory.setDefault', 'Set {{model}} as default', {
                    model: name
                  })}
                  onClick={() =>
                    setModels([name, ...identifiers.filter((item) => item !== name)].join('\n'))
                  }
                >
                  <ArrowUpToLine />
                </Button>
              )}
              <Button
                type="button"
                size="icon-xs"
                variant="ghost"
                aria-label={t('accounts.directory.removeModel', 'Remove {{model}}', {
                  model: name
                })}
                onClick={() => setModels(identifiers.filter((item) => item !== name).join('\n'))}
              >
                <X />
              </Button>
            </div>
          ))}
        </div>
      )}
      <p id={`${id}-hint`} className="text-xs text-muted-foreground">
        {t(
          'accounts.openCodeApi.hint',
          'Separate IDs with commas or new lines. The first model is the default.'
        )}
      </p>
    </div>
  )
}
