import { ChevronDown, Settings2 } from 'lucide-react'
import type { ReactNode } from 'react'
import { Button } from '../../ui/button'
import { Popover, PopoverContent, PopoverTrigger } from '../../ui/popover'
import { useTranslate } from '@/i18n/use-translate'

export function DebugLaunchConfigPopover(props: {
  summary: string
  children: ReactNode
  requestMode: 'launch' | 'attach'
  argsText: string
  cwdOverride: string
  extraJson: string
  onChangeRequestMode: (mode: 'launch' | 'attach') => void
  onChangeArgsText: (val: string) => void
  onChangeCwdOverride: (val: string) => void
  onChangeExtraJson: (val: string) => void
}): React.JSX.Element {
  const { onChangeRequestMode, onChangeArgsText, onChangeCwdOverride, onChangeExtraJson } = props
  const t = useTranslate()
  const label = t('auto.components.editor.debug.launchConfigTitle', 'Debug Launch Config')
  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button type="button" size="xs" variant="outline" aria-label={label} title={props.summary}>
          <Settings2 aria-hidden="true" />
          <span className="max-w-40 truncate @max-[356px]/tab-strip:sr-only">{props.summary}</span>
          <ChevronDown aria-hidden="true" className="@max-[356px]/tab-strip:hidden" />
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-80 max-w-[calc(100vw-1rem)]">
        <div className="space-y-2 p-3 text-xs">
          <div className="font-medium text-foreground">
            {t('auto.components.editor.debug.launchConfigHeading', '启动配置')}
          </div>
          {props.children}
          <label className="flex items-center gap-2">
            <span className="w-14 shrink-0 text-[11px] text-muted-foreground">
              {t('auto.components.editor.debug.modeLabel', '模式')}
            </span>
            <select
              value={props.requestMode}
              onChange={(e) => {
                const next = e.target.value
                if (next === 'launch' || next === 'attach') {
                  onChangeRequestMode(next)
                }
              }}
              className="h-7 flex-1 rounded border border-border/70 bg-background px-2 text-xs text-foreground outline-none focus:border-primary"
            >
              <option value="launch">
                {t('auto.components.editor.debug.modeLaunch', 'Launch (启动当前文件)')}
              </option>
              <option value="attach">
                {t('auto.components.editor.debug.modeAttach', 'Attach (附加运行中进程)')}
              </option>
            </select>
          </label>
          <label className="flex items-center gap-2">
            <span className="w-14 shrink-0 text-[11px] text-muted-foreground">
              {t('auto.components.editor.debug.argsLabel', '参数')}
            </span>
            <input
              type="text"
              value={props.argsText}
              onChange={(e) => onChangeArgsText(e.target.value)}
              placeholder={t('auto.components.editor.debug.argsPlaceholder', '--port 3000')}
              className="h-7 flex-1 rounded border border-border/70 bg-background px-2 font-mono text-[11px] text-foreground outline-none focus:border-primary"
            />
          </label>
          <label className="flex items-center gap-2">
            <span className="w-14 shrink-0 text-[11px] text-muted-foreground">
              {t('auto.components.editor.debug.cwdLabel', '目录')}
            </span>
            <input
              type="text"
              value={props.cwdOverride}
              onChange={(e) => onChangeCwdOverride(e.target.value)}
              placeholder={t('auto.components.editor.debug.cwdPlaceholder', '默认当前文件所在目录')}
              className="h-7 flex-1 rounded border border-border/70 bg-background px-2 font-mono text-[11px] text-foreground outline-none focus:border-primary"
            />
          </label>
          <label className="block space-y-1">
            <span className="text-2xs text-muted-foreground">
              {t(
                'auto.components.editor.debug.extraJsonLabel',
                '额外 DAP JSON（可选，如 stopOnEntry / port）'
              )}
            </span>
            <input
              type="text"
              value={props.extraJson}
              onChange={(e) => onChangeExtraJson(e.target.value)}
              placeholder={t(
                'auto.components.editor.debug.extraJsonPlaceholder',
                '{"stopOnEntry": true}'
              )}
              className="h-7 w-full rounded border border-border/70 bg-background px-2 font-mono text-[11px] text-foreground outline-none focus:border-primary"
            />
          </label>
        </div>
      </PopoverContent>
    </Popover>
  )
}
