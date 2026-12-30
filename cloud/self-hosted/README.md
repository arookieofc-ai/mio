# Self-hosted Mio mobile relay

This deployment serves desktop sign-in, optional public registration and the combined relay on one HTTPS origin. The desktop signs in via a loopback PKCE callback. An authorized phone scans the desktop's Mio Relay QR code once, then uses its own revocable device credential. Both ends initiate outbound connections. The desktop must stay running. LAN-only offers still work separately.

This service covers mobile relay access only. It does not provide organization management, account recovery, notifications or other cloud features.

## Build

Use Node 24 and install the root workspace dependencies for esbuild. From the repository root run

```sh
cd cloud
pnpm --filter @mio-cloud/relay... install --frozen-lockfile
pnpm --filter @mio-cloud/postgres-schema build
pnpm --filter @mio-cloud/relay-contract build
pnpm --filter @mio-cloud/relay build
node self-hosted/build.mjs
```

Copy `self-hosted/dist/relay.mjs`, the service unit and nginx template to a staging directory on a Linux host. The server only needs Node 24, nginx, systemd and a valid TLS certificate. Point a dedicated hostname at the server and allow HTTPS and WebSocket upgrades. If using a proxy, require authenticated TLS to the origin and bypass caches for this hostname.

## First installation

Run the commands from the staging directory, using the actual hostname and email. Install a verified Node 24 executable at `/opt/mio-relay/node` or link it there. Use a fresh state directory.

```sh
sudo useradd --system --home-dir /var/lib/mio-relay --shell /usr/sbin/nologin mio-relay
sudo install -d -m 755 /opt/mio-relay
sudo install -d -m 700 -o mio-relay -g mio-relay /var/lib/mio-relay
sudo install -m 644 relay.mjs /opt/mio-relay/
sudo -u mio-relay sh -c 'cd /var/lib/mio-relay && /opt/mio-relay/node /opt/mio-relay/relay.mjs init https://relay.example.com admin@example.com'
sudo install -m 644 mio-relay.service /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable --now mio-relay
```

Save the three lines in `/var/lib/mio-relay/initial-login.txt` (origin, email, password) in a password manager, then remove that file. The digest assumes a randomly generated 192-bit password. Never replace it with a human-chosen password. Protect the signing and assignment keys in `relay-account.json`. Preserve that file and `sessions.sqlite` on updates. To upgrade, replace only the bundle and restart the service.

Obtain a certificate, replace every `relay.example.com` in `nginx.conf` with the dedicated hostname and enable it as an nginx site inside the HTTP context. Verify the configuration with `sudo nginx -t` before reloading. Check `curl -fsS https://relay.example.com/ready`. Keep ports 18787 and 18788 loopback-only.

When HTTP validation is unavailable, use DNS validation. For manual Certbot deployments repeat this command before expiry and publish the **new** TXT value when prompted.

```sh
sudo certbot certonly --manual --preferred-challenges dns --cert-name relay.example.com -d relay.example.com --deploy-hook 'systemctl reload nginx'
```

The TXT record can be removed after validation. Manual deployments need a renewal reminder or a DNS plugin configured with scoped credentials.

## Cloudflare with a separate HTTPS origin port

Keep the public origin at `https://relay.example.com` for sign-in, downloads and WebSockets. Keep the DNS record proxied. The optional second port belongs only on the origin. Keep the existing listener until both HTTPS and WSS have been tested.

1. Add `listen 8443 ssl;` to the same nginx HTTPS server, retain certificate validation, and restrict inbound TCP 8443 to [Cloudflare proxy ranges](https://www.cloudflare.com/ips/) in the provider firewall. When nginx restores client addresses, apply the proxy allowlist to the original peer (`$realip_remote_addr`). Keep 18787 and 18788 private.
2. Verify locally using `curl --resolve relay.example.com:8443:127.0.0.1 https://relay.example.com:8443/ready`. From outside, check `https://relay.example.com:8443/ready` through Cloudflare before changing the default route.
3. In [Cloudflare Origin Rules](https://developers.cloudflare.com/rules/origin-rules/create-dashboard/) use the expression `(http.host eq "relay.example.com" and ssl)` and rewrite **Destination port** to **8443**. Keep the original hostname and use Full (strict) for this hostname. Leave other hostnames and HTTP validation routes untouched.
4. Check `/ready`, `/register`, the desktop login callback and phone pairing over the public HTTPS origin. If the new route fails, disable this specific origin rule to restore the original port. A port change does not change hosting or local registration requirements.

## Open registration

The installation owner keeps the original email login. New accounts use a unique case-insensitive username and a 12–128 character password. The desktop receives the username as a display name and a synthetic address under `users.invalid` for compatibility. No email ownership is asserted. Passwords are stored as per-user salted scrypt verifiers.

Registration defaults to closed. To enable it, install the updated nginx site, then use `sudo systemctl edit mio-relay` to add the following override and restart the unit.

```ini
[Service]
Environment=MIO_RELAY_OPEN_REGISTRATION=1
```

Set the value to `0` and restart to close registration while preserving existing logins. Share `https://relay.example.com/register` once you have verified public TLS and WebSocket access. The setup page at `/setup` offers a download containing just the HTTPS origin. A desktop sign-in also offers registration, then returns to the same PKCE request for explicit sign-in.

The nginx template limits registrations and login attempts by client address. Behind Cloudflare, use the real IP module in this HTTPS server block with `real_ip_header CF-Connecting-IP` and one `set_real_ip_from` per [published proxy network](https://www.cloudflare.com/ips/). Keep this list up to date. Never accept forwarded client addresses from arbitrary peers. Monitor host bandwidth and storage when allowing public registrations.

Each new user can bind five distinct desktop host keys. The first account to register a host retains that binding across logouts. Existing owner bindings are imported from the combined relay database. Back up the entire state directory while stopped before upgrading. The session database now stores accounts, host ownership and sessions. Never run an older single-user bundle against a migrated database.

## Connect

Set `MIO_SELF_HOSTED_URL=https://relay.example.com` on the desktop runtime or write the origin alone into `mobile-relay-origin` in its user data directory (on Windows, `%APPDATA%\mio`). An explicit `MIO_CLOUD_API_URL` disables file discovery. Restart the updated desktop, select **Mobile → Mio Relay**, check the displayed hostname, sign in on that computer and scan a new QR with Mio Mobile. Do not share sign-in URLs or QR codes. Verify cellular access with Wi-Fi disabled. Revoke lost phones in the paired device list.

Access tokens last 15 minutes. Refresh tokens rotate and the session requires login again after 90 days. Switching origins isolates saved credentials. Sign out before switching. To return to the default service, remove the file and environment override, then restart.
