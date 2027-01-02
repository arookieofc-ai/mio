import { runWithFinally } from '@/lib/run-with-finally'
import { useId, useRef, useState } from 'react'
import { Plus } from 'lucide-react'
import { translate } from '@/i18n/i18n'
import { EditorPostfixTemplatesSetting } from './EditorPostfixTemplatesSetting'
import { useTranslate, type Translate } from '@/i18n/use-translate'
import { useAppStore } from '@/store'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue
} from '@/components/ui/select'
import { GENERAL_SETTING_ANCHORS } from '../general/general-setting-anchors'
import { translateSearchKeyword } from '../search/settings-search-keywords'
import { SettingsGroup } from '../section-layout/SettingsGroup'
import { SearchableSetting } from '../section-layout/SearchableSetting'
import { SettingsSwitchRow } from '../form-controls/SettingsFormControls'
import {
  editorTemplateAbbreviation,
  editorTemplateKey,
  editorTemplateLanguages,
  isEditorTemplateLanguage,
  MAX_EDITOR_LIVE_TEMPLATES,
  MAX_EDITOR_TEMPLATE_ABBREVIATION,
  MAX_EDITOR_TEMPLATE_BODY,
  readEditorLiveTemplates,
  type EditorLiveTemplate
} from '../../../../../shared/editor/editor-live-templates'
import type { SettingsBinding } from '@/components/settings/form-controls/settings-binding'

export function getEditorLiveTemplatesEntry(t: Translate = translate) {
  return {
    title: t('ideLiveTemplates.title', 'Live templates'),
    description: t(
      'ideLiveTemplates.description',
      'Expand code abbreviations from editor suggestions. Add your own templates below.'
    ),
    keywords: translateSearchKeyword(
      'ideLiveTemplates.keywords',
      'live templates snippets abbreviations tab completion',
      undefined,
      t
    )
  }
}

type Draft = { original: EditorLiveTemplate | null; value: EditorLiveTemplate }

export function EditorLiveTemplatesSetting({ settings, updateSettings }: SettingsBinding) {
  const t = useTranslate()
  const entry = getEditorLiveTemplatesEntry(t)
  const id = useId()
  const addButton = useRef<HTMLButtonElement>(null)
  const [draft, setDraft] = useState<Draft | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(false)
  const templates = readEditorLiveTemplates(settings.editorLiveTemplates)
  const next = draft && { ...draft.value, abbreviation: draft.value.abbreviation.trim() }
  const existingKey = draft?.original && editorTemplateKey(draft.original)
  const invalidAbbreviation =
    !!next?.abbreviation && !editorTemplateAbbreviation.test(next.abbreviation)
  const duplicate =
    next &&
    templates.some((template) => {
      const key = editorTemplateKey(template)
      return key !== existingKey && key === editorTemplateKey(next)
    })

  function closeDraft() {
    setDraft(null)
    setError(false)
    addButton.current?.focus()
  }

  async function persist(template: EditorLiveTemplate | null) {
    const store = useAppStore.getState()
    const current = readEditorLiveTemplates(store.settings?.editorLiveTemplates)
    const hasOriginal =
      existingKey &&
      current.some(
        (item) => editorTemplateKey(item) === existingKey && item.body === draft?.original?.body
      )
    const remaining = current.filter((item) => editorTemplateKey(item) !== existingKey)
    if (
      (existingKey && !hasOriginal) ||
      (template &&
        (remaining.length >= MAX_EDITOR_LIVE_TEMPLATES ||
          remaining.some((item) => editorTemplateKey(item) === editorTemplateKey(template))))
    ) {
      setError(true)
      return
    }
    setBusy(true)
    setError(false)
    await runWithFinally(
      async () => {
        try {
          await store.updateSettingsOrThrow({
            editorLiveTemplates: template ? [...remaining, template] : remaining
          })
          closeDraft()
        } catch {
          setError(true)
        }
      },
      () => {
        setBusy(false)
      }
    )
  }

  return (
    <SettingsGroup title={t('ideLiveTemplates.editorGroup', 'Code completion')}>
      <EditorPostfixTemplatesSetting settings={settings} updateSettings={updateSettings} />
      <SearchableSetting id={GENERAL_SETTING_ANCHORS.editorLiveTemplates} {...entry}>
        <SettingsSwitchRow
          label={t('ideLiveTemplates.expandWithTab', 'Expand with Tab')}
          description={t(
            'ideLiveTemplates.expandWithTabDescription',
            'Press Tab after typing a complete abbreviation. Once expanded, Tab moves to the next field.'
          )}
          checked={settings.editorLiveTemplateTabExpansion !== false}
          onChange={() =>
            updateSettings({
              editorLiveTemplateTabExpansion: settings.editorLiveTemplateTabExpansion === false
            })
          }
        />
        <div className="space-y-3 border-t border-border py-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <p className="text-sm font-medium">{entry.title}</p>
              <p className="text-settings-detail text-muted-foreground">{entry.description}</p>
            </div>
            <Button
              ref={addButton}
              size="sm"
              variant="outline"
              disabled={busy || templates.length >= MAX_EDITOR_LIVE_TEMPLATES}
              onClick={() => {
                setError(false)
                setDraft({
                  original: null,
                  value: { language: 'typescript', abbreviation: '', body: '' }
                })
              }}
            >
              <Plus aria-hidden="true" />
              {t('ideLiveTemplates.add', 'Add template')}
            </Button>
          </div>
          {templates.length > 0 && (
            <ul className="divide-y divide-border">
              {templates.map((template) => (
                <li
                  key={editorTemplateKey(template)}
                  className="flex min-w-0 items-center justify-between gap-2 py-1.5"
                >
                  <div className="min-w-0">
                    <span className="block truncate font-mono text-sm">
                      {template.abbreviation}
                    </span>
                    <span className="block text-xs text-muted-foreground">
                      {editorTemplateLanguages[template.language]}
                    </span>
                  </div>
                  <Button
                    size="sm"
                    variant="ghost"
                    disabled={busy}
                    aria-label={t('ideLiveTemplates.editNamed', 'Edit {{abbreviation}}', {
                      abbreviation: template.abbreviation
                    })}
                    onClick={() => {
                      setError(false)
                      setDraft({ original: template, value: template })
                    }}
                  >
                    {t('ideLiveTemplates.edit', 'Edit')}
                  </Button>
                </li>
              ))}
            </ul>
          )}
          {draft && (
            <form
              className="space-y-3 rounded-md border border-border p-3"
              onSubmit={(event) => {
                event.preventDefault()
                if (
                  next?.abbreviation &&
                  next.body.trim() &&
                  !invalidAbbreviation &&
                  !duplicate &&
                  !busy
                ) {
                  void persist(next)
                }
              }}
            >
              <fieldset disabled={busy} className="grid gap-3">
                <div className="grid gap-3 sm:grid-cols-2">
                  <div className="space-y-1.5">
                    <Label htmlFor={`${id}-abbreviation`}>
                      {t('ideLiveTemplates.abbreviation', 'Abbreviation')}
                    </Label>
                    <Input
                      id={`${id}-abbreviation`}
                      autoFocus
                      required
                      maxLength={MAX_EDITOR_TEMPLATE_ABBREVIATION}
                      variant="code"
                      value={draft.value.abbreviation}
                      aria-invalid={invalidAbbreviation || !!duplicate}
                      aria-describedby={
                        invalidAbbreviation || duplicate ? `${id}-validation` : undefined
                      }
                      onChange={(event) =>
                        setDraft({
                          ...draft,
                          value: { ...draft.value, abbreviation: event.target.value }
                        })
                      }
                    />
                    {(invalidAbbreviation || duplicate) && (
                      <p id={`${id}-validation`} className="text-xs text-destructive">
                        {duplicate
                          ? t(
                              'ideLiveTemplates.duplicate',
                              'This language already has a custom template with that abbreviation.'
                            )
                          : t(
                              'ideLiveTemplates.invalidAbbreviation',
                              'Start with a letter or underscore. Use only letters, numbers, and underscores.'
                            )}
                      </p>
                    )}
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor={`${id}-language`}>
                      {t('ideLiveTemplates.language', 'Language')}
                    </Label>
                    <Select
                      value={draft.value.language}
                      onValueChange={(language) => {
                        if (isEditorTemplateLanguage(language)) {
                          setDraft({ ...draft, value: { ...draft.value, language } })
                        }
                      }}
                    >
                      <SelectTrigger id={`${id}-language`} className="w-full">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {Object.entries(editorTemplateLanguages).map(([value, label]) => (
                          <SelectItem key={value} value={value}>
                            {label}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor={`${id}-body`}>
                    {t('ideLiveTemplates.body', 'Template body')}
                  </Label>
                  <Textarea
                    id={`${id}-body`}
                    required
                    rows={5}
                    spellCheck={false}
                    maxLength={MAX_EDITOR_TEMPLATE_BODY}
                    variant="code"
                    value={draft.value.body}
                    aria-describedby={`${id}-syntax`}
                    onChange={(event) =>
                      setDraft({ ...draft, value: { ...draft.value, body: event.target.value } })
                    }
                  />
                  <p id={`${id}-syntax`} className="text-settings-detail text-muted-foreground">
                    {t(
                      'ideLiveTemplates.syntax',
                      'Use $1 and $2 for fields, {{placeholder}} for a field with default text, and $0 for the final cursor position.',
                      { placeholder: '${1:name}' }
                    )}
                  </p>
                </div>
              </fieldset>
              {error && (
                <p role="alert" className="text-xs text-destructive">
                  {t(
                    'ideLiveTemplates.saveFailed',
                    'Could not save the change. Reopen the template and try again.'
                  )}
                </p>
              )}
              <div className="flex flex-wrap justify-end gap-2">
                {draft.original && (
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost-destructive"
                    disabled={busy}
                    className="mr-auto"
                    onClick={() => void persist(null)}
                  >
                    {t('ideLiveTemplates.remove', 'Remove')}
                  </Button>
                )}
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  onClick={closeDraft}
                  disabled={busy}
                >
                  {t('ideLiveTemplates.cancel', 'Cancel')}
                </Button>
                <Button
                  type="submit"
                  size="sm"
                  disabled={
                    busy ||
                    !next?.body.trim() ||
                    !next.abbreviation ||
                    invalidAbbreviation ||
                    !!duplicate
                  }
                >
                  {t('ideLiveTemplates.save', 'Save template')}
                </Button>
              </div>
            </form>
          )}
        </div>
      </SearchableSetting>
    </SettingsGroup>
  )
}
