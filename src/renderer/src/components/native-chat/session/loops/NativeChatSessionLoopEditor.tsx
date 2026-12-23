import { LoaderCircle, Pencil } from 'lucide-react'
import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { Textarea } from '@/components/ui/textarea'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { useTranslate } from '@/i18n/use-translate'
import type { AgentSessionLoopDescriptor } from '../../../../../../shared/agent-session/session-loops/agent-session-loop-types'
import type { NativeChatSessionLoopsState } from './use-structured-agent-session-loops'

export function NativeChatSessionLoopEditor(props: {
  loop: AgentSessionLoopDescriptor
  onAction: NativeChatSessionLoopsState['execute']
}): React.JSX.Element {
  const t = useTranslate()
  const label = t('components.native-chat.loop.edit', 'Edit loop prompt')
  const [draft, setDraft] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const [failed, setFailed] = useState(false)
  const prompt = draft?.trim()

  async function save(): Promise<void> {
    if (saving || !prompt || prompt === props.loop.prompt) {
      return
    }
    setSaving(true)
    setFailed(false)
    try {
      const result = await props.onAction({ action: 'edit', loopId: props.loop.id, prompt })
      if (result.ok) {
        setDraft(null)
      } else {
        setFailed(true)
      }
    } catch {
      setFailed(true)
    } finally {
      setSaving(false)
    }
  }

  return (
    <Popover
      open={draft !== null}
      onOpenChange={(open) => {
        if (!saving) {
          setDraft(open ? props.loop.prompt : null)
          setFailed(false)
        }
      }}
    >
      <Tooltip>
        <TooltipTrigger asChild>
          <PopoverTrigger asChild>
            <Button type="button" variant="ghost" size="icon-xs" aria-label={label}>
              <Pencil aria-hidden className="size-3.5" />
            </Button>
          </PopoverTrigger>
        </TooltipTrigger>
        <TooltipContent side="top">{label}</TooltipContent>
      </Tooltip>
      <PopoverContent
        side="top"
        align="end"
        aria-label={label}
        className="w-80 max-w-[var(--radix-popover-content-available-width)]"
      >
        <div className="flex flex-col gap-3 p-3">
          <label className="flex flex-col gap-2">
            <span className="text-sm font-medium">{label}</span>
            <Textarea
              rows={4}
              className="resize-none"
              value={draft ?? ''}
              disabled={saving}
              onChange={(event) => setDraft(event.target.value)}
            />
          </label>
          {failed ? (
            <p role="alert" className="text-xs text-destructive">
              {t('components.native-chat.loop.failed', 'Could not update session loop.')}
            </p>
          ) : null}
          <div className="flex justify-end gap-2">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              disabled={saving}
              onClick={() => setDraft(null)}
            >
              {t('common.cancel', 'Cancel')}
            </Button>
            <Button
              type="button"
              size="sm"
              disabled={saving || !prompt || prompt === props.loop.prompt}
              onClick={() => void save()}
            >
              {saving ? <LoaderCircle aria-hidden className="size-3.5 animate-spin" /> : null}
              {t('common.save', 'Save')}
            </Button>
          </div>
        </div>
      </PopoverContent>
    </Popover>
  )
}
