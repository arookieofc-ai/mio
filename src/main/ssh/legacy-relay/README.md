# Legacy relay bridge

`COMPAT(legacy-relay-bridge)` · revisit **2027-01-15**, decided by telemetry.

The runtime keeps the seven host-admin RPCs for relay-era clients. The registry has had
no host installer since `b8904baf5af`. It lists no panes, replies `not-bridged` to attach
and close requests, and supplies no exit proof. A client can still reach older servers
that serve bridged panes. Managed-server install checks still use `relay-install-artifacts.ts`.

**Historical bridge behavior for Mio 1.4.224 terminals**

- The host converts to miod even while relay terminals run. Converting stops nothing; the
  journal records those leases as `bridgedPtyIds`.
- The bridge runs each of this target's relays' own `relay.js --connect` (POSIX sockets and
  Windows pipes) and takes the terminal-owner role, never from a client still attached. It never
  deploys, starts, stops or deletes a relay.
- Leased panes the relay lists reattach in their old tabs through
  `renderer/.../legacy-relay-bridge-transport.ts`.
- A dropped connection, or a disconnect that hangs the bridge up, is `unverifiable` and reattaches
  later; removing the target is what empties its panes. A pane retires (lease `terminated`)
  only when its relay reports the exit, or every relay for the target answered without it.
- Closing a bridged tab, by any stop route, sends the relay's own `pty.shutdown`. A stop the relay
  can't take yet is kept on the lease as `pendingKill`, so it survives a restart; that lease is
  listed for the stop but never served as a pane again. A stop no later run could fence to the same
  process (a legacy `pty-N` id with no incarnation) gets one try, then the lease ends.
- Sleeping a bridged pane is refused (the pane stays live): its stop would be durable, so it would
  outlive the sleep. A stop-and-wait caller succeeds only on the relay's exit proof.

**Historical integration points** `ipc/ssh.ts`, `ipc/ssh-connect-flow.ts`, `ipc/ssh-host-server-on-connect-wiring.ts`,
`ipc/ssh-session-teardown.ts`, the conversion gate's `bridged` verdict
(`miod-migration-terminal-gate.ts`, `-source-fence.ts`, `-source-assertions.ts`,
`shared/miod-migration/miod-migration-source-cutover.ts`), the preload
`legacy-relay-bridge-api.ts`, and the renderer's `pty-input-recovery.ts` and
`deferred-session-attach.ts`.

**Original retirement plan** Watch `ssh_host_server_legacy_relay_bridge` (`connected` with a `terminals` bucket,
and `terminal_exited`). Once `connected` rows stop, delete this folder, every
`COMPAT(legacy-relay-bridge)` seam and the `bridged` verdict.
