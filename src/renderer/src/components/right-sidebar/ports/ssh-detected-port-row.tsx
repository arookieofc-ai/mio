import React from 'react'
import { ExternalLink } from 'lucide-react'
import { TextTooltip } from '@/components/ui/tooltip'
import { openSshLoopbackInSystemBrowser } from '@/lib/workspace-ports/server-port-forward-open'
import {
  advertisedBrowserUrlForDetectedPort,
  advertisedProtocolForPort
} from '@/lib/workspace-ports/workspace-port-urls'
import type { EnrichedDetectedPort } from '../../../../../shared/remote-runtime/ssh/ssh-types'
import { useTranslate } from '@/i18n/use-translate'

export function SshDetectedPortRow({
  port,
  onForward
}: {
  port: EnrichedDetectedPort & { targetId: string }
  onForward: () => void
}): React.JSX.Element {
  const t = useTranslate()
  const advertisedBrowserUrl = advertisedBrowserUrlForDetectedPort(port)
  const openLabel = t('auto.components.right.sidebar.PortsPanel.b22b128b2a', 'Open in Browser')
  const protocol = advertisedProtocolForPort({ ...port, remotePort: port.port })
  return (
    <div className="group flex items-center gap-2 py-1 px-1 -mx-1 rounded hover:bg-accent/50 transition-colors">
      <div className="flex-1 min-w-0">
        <div className="flex items-center gap-1.5">
          <span className="text-xs text-foreground">:{port.port}</span>
          {port.processName && (
            <span className="text-xs text-muted-foreground truncate">{port.processName}</span>
          )}
        </div>
        {advertisedBrowserUrl && (
          <div className="text-[11px] text-muted-foreground/70 truncate">
            {t('auto.components.right.sidebar.PortsPanel.c7e920aa7c', 'advertised as {{value0}}', {
              value0: advertisedBrowserUrl
            })}
          </div>
        )}
      </div>
      <TextTooltip text={openLabel}>
        <button
          type="button"
          className="p-1 rounded hover:bg-accent text-muted-foreground hover:text-foreground"
          aria-label={openLabel}
          onClick={() =>
            void openSshLoopbackInSystemBrowser(
              `${protocol}://localhost:${port.port}/`,
              port.targetId
            )
          }
        >
          <ExternalLink size={14} />
        </button>
      </TextTooltip>
      <button
        type="button"
        className="text-[11px] px-2 py-0.5 rounded can-hover:opacity-0 group-hover:opacity-100 focus-visible:opacity-100 transition-opacity bg-accent hover:bg-accent/80 text-foreground"
        onClick={onForward}
      >
        {t('auto.components.right.sidebar.PortsPanel.c9d106547a', 'Forward')}
      </button>
    </div>
  )
}
