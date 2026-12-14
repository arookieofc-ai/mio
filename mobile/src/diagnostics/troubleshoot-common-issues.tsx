import type { Translate } from '../i18n/mobile-i18n'
import { endpointPort } from '../transport/hosts/host-endpoint'

export type TroubleshootSection = {
  id: string
  title: string
  steps: string[]
}

function section(id: string, title: string, ...steps: string[]): TroubleshootSection {
  return { id, title, steps }
}

export function troubleshootCommonIssues(
  t: Translate,
  endpoints: readonly string[] = []
): TroubleshootSection[] {
  const ports = new Set(
    endpoints.map((endpoint) => {
      const port = endpointPort(endpoint)
      if (port) {
        return port
      }
      try {
        const url = new URL(endpoint)
        if (url.protocol === 'wss:') {
          return '443'
        }
        if (url.protocol === 'ws:') {
          return '80'
        }
      } catch {
        // Unreadable legacy endpoints keep the default firewall advice.
      }
      return '6768'
    })
  )
  if (ports.size === 0) {
    ports.add('6768')
  }
  return [
    section(
      'wifi',
      t('diagnostics.troubleshootCommonIssues.wifiIssue', 'Not on the same Wi-Fi'),
      t(
        'diagnostics.troubleshootCommonIssues.sameNetwork',
        'Both devices must be on the same LAN (unless connected through Tailscale).'
      ),
      t(
        'diagnostics.troubleshootCommonIssues.sameSubnet',
        'Ethernet and WiFi must share the same subnet.'
      ),
      t(
        'diagnostics.troubleshootCommonIssues.reconnectWifi',
        'Try reconnecting WiFi on both devices.'
      )
    ),
    ...Array.from(ports, (port) =>
      section(
        `firewall-${port}`,
        t('diagnostics.troubleshootCommonIssues.firewallIssue', 'Port {{port}} is blocked', {
          port
        }),
        t(
          'diagnostics.troubleshootCommonIssues.macosFirewall',
          'macOS: System Settings → Network → Firewall — allow Mio.'
        ),
        t(
          'diagnostics.troubleshootCommonIssues.windowsFirewall',
          'Windows: Defender Firewall → Allow app — enable Mio for Private networks.'
        ),
        t('diagnostics.troubleshootCommonIssues.linuxFirewall', 'Linux: sudo ufw allow {{port}}', {
          port
        }),
        t(
          'diagnostics.troubleshootCommonIssues.restrictedNetwork',
          'Corporate/school networks may block P2P — try a personal hotspot.'
        )
      )
    ),
    section(
      'desktop',
      t('diagnostics.troubleshootCommonIssues.desktopIssue', 'Mio isn’t running on the computer'),
      t(
        'diagnostics.troubleshootCommonIssues.openDesktop',
        'Mio must be open on your desktop to accept connections.'
      ),
      t(
        'diagnostics.troubleshootCommonIssues.restartDesktop',
        'Try restarting Mio — the companion server starts on launch.'
      ),
      t(
        'diagnostics.troubleshootCommonIssues.pairAfterUpdate',
        'After an update, you may need to re-pair via QR code.'
      )
    ),
    section(
      'timeout',
      t('diagnostics.troubleshootCommonIssues.timeoutIssue', 'The connection times out'),
      t(
        'diagnostics.troubleshootCommonIssues.wifiSignal',
        'Check WiFi signal strength on your phone.'
      ),
      t(
        'diagnostics.troubleshootCommonIssues.retryHost',
        'Go back to the host list and tap your host to retry.'
      ),
      t(
        'diagnostics.troubleshootCommonIssues.restartBothApps',
        'Restart both apps if timeouts persist.'
      )
    ),
    section(
      'tailscale',
      t('diagnostics.troubleshootCommonIssues.tailscaleIssue', 'Tailscale can’t reach it'),
      t(
        'diagnostics.troubleshootCommonIssues.keepTailscaleOn',
        'Host addresses like 100.x.x.x or *.ts.net connect through Tailscale — keep it ON.'
      ),
      t(
        'diagnostics.troubleshootCommonIssues.restartTailscale',
        'iOS/Android can silently wedge the tunnel: toggle Tailscale off and back on in the Tailscale app.'
      ),
      t(
        'diagnostics.troubleshootCommonIssues.checkTailnet',
        'Check the desktop is awake and shows as connected in your tailnet.'
      ),
      t(
        'diagnostics.troubleshootCommonIssues.updateTailscale',
        'Update the Tailscale app — recent releases fix reconnect bugs.'
      )
    ),
    section(
      'vpn',
      t('diagnostics.troubleshootCommonIssues.vpnIssue', 'Another VPN is on'),
      t(
        'diagnostics.troubleshootCommonIssues.vpnRouting',
        'Non-Tailscale VPNs can route local traffic through a remote server.'
      ),
      t(
        'diagnostics.troubleshootCommonIssues.disableVpn',
        'Disable that VPN or enable split tunneling / "Allow LAN".'
      )
    ),
    section(
      'notifications',
      t('diagnostics.troubleshootCommonIssues.notificationsIssue', 'Notifications don’t arrive'),
      t(
        'diagnostics.troubleshootCommonIssues.allowNotifications',
        'Check that system settings allow Mio notifications and that Focus or Do Not Disturb is off.'
      ),
      t(
        'diagnostics.troubleshootCommonIssues.notificationNetwork',
        'Try cellular or another Wi-Fi network. If alerts arrive after switching, your network may be delaying delivery.'
      )
    )
  ]
}
