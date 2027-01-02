import type { CommandSpec } from '../discovery/command-spec'
import { commandSpec } from './command-options'

export const PAIR_COMMAND_SPECS: CommandSpec[] = [
  commandSpec('pair [--mobile [--relay]] [--address <host>] [--grant-desktop-control] [--rotate]', {
    summary: 'Pair a phone or another Mio with the Mio already running here, without restarting it',
    notes: [
      'Asks the Mio running for this profile (desktop app, `mio serve`, or its service) for a pairing offer. Nothing restarts and existing clients stay connected.',
      'Without --mobile it prints an access link for another Mio (Settings → Remote Mio Servers → Add Server). --mobile prints a QR code and link for Mio Mobile.',
      '--address is the host or IP the client should dial, such as a Tailscale address. Without it Mio picks this machine’s default LAN address.',
      'The first network pairing makes a loopback-only Mio listen on every interface, as pairing from the desktop app does. A Mio started on a fixed address (`mio serve --bind`, or an SSH-managed server) keeps it; on loopback, phones pair only through --relay or an --address that forwards to it.',
      'Mobile pairing is LAN-only (same network or tailnet) unless --relay is given; Relay needs this host’s Mio signed in (`mio auth login`).',
      'An unused offer is reused until --rotate replaces it. After Mio restarts it can’t be printed again, so a new one is made and the earlier link keeps working until --rotate. Clients that already paired keep their access.',
      "--grant-desktop-control lets Mio drive this machine's desktop (mio computer) for the paired Mio. Off, Mio won't do it for the client; anything with a terminal here can. It applies only to an access link, not to a phone.",
      'Paired clients and phones can’t create offers through Mio, but anything with a terminal here can. Revoking a paired client also revokes links made from terminals it opened.'
    ],
    examples: [
      'mio pair --mobile',
      'mio pair --mobile --address 100.64.1.20',
      'mio pair --address 100.64.1.20',
      'mio pair --mobile --rotate --json'
    ]
  })
]
