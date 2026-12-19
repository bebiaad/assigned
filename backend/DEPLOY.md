# ASSIGNED — Backend deployment (Cloudflare Tunnel)

## Required assets and access

| Asset | Owner / provider |
| --- | --- |
| Git access to bebiaad/assigned, approved main revision | Bisma |
| Linux server, sudo access, Git, curl, systemd | Bisma |
| Node.js 24 and npm; native Argon2-compatible OS/CPU | Bisma |
| MongoDB Atlas URI for a replica set, dedicated database user | Database owner |
| Server outbound public IP for Atlas allowlisting | Bisma |
| cloudflared installed from official packages | Bisma |
| Dedicated remotely managed tunnel token | Domain owner (Bebi) |
| Final HTTPS frontend origin and API tunnel hostname | Bebi |
| Outbound internet, DNS, Cloudflare port 7844 TCP/UDP, Atlas connectivity | Bisma |

Never commit tokens, database credentials, or .env files. Share secrets privately. Bisma does not need Cloudflare account credentials, an account API token, or cert.pem. A tunnel token permits running connectors for that tunnel; treat it as a secret.

## Architecture and responsibilities

Browser → frontend Cloudflare Worker → /api/* proxy → dedicated API hostname → Cloudflare Tunnel → cloudflared on Bisma's server → Express :3000 → Atlas.

Bebi owns DNS, the tunnel, and the frontend Worker. Bisma owns the backend process and connector. Use a dedicated API hostname (example: api.example.com) and frontend origin (example: https://assigned.example.com); replace both with actual values. Browser requests must remain same-origin via /api; do not point browser fetches directly at the API hostname.

## 1. Bebi: create the tunnel

1. In Cloudflare Zero Trust, open Networks → Connectors → Cloudflare Tunnels (dashboard labels may vary).
2. Create a remotely managed Cloudflared tunnel named assigned-api.
3. Select Linux and the server architecture. Copy the connector installation command/token and share privately with Bisma.
4. Add a published application route for the chosen API hostname, service type HTTP, URL localhost:3000 (or 127.0.0.1:3000). Cloudflare creates the DNS route; resolve any conflicting record first.
5. Keep the frontend hostname attached to its Worker, not to the tunnel.

## 2. Bisma: prepare the backend

Use a dedicated non-root service account. The following commands assume a Linux system with systemd, Node 24 installed system-wide and the repository checked out at /opt/assigned (adjust paths and account to match the host). Do not overwrite an existing checkout or service.

```sh
node --version
npm --version
git clone https://github.com/bebiaad/assigned.git /opt/assigned
cd /opt/assigned
git checkout main
git pull --ff-only origin main
cd backend
npm ci --omit=dev
node -e "require('argon2').hash('deployment-check').then(()=>console.log('Argon2 OK')).catch(e=>{console.error(e);process.exit(1)})"
```

Run clone/install as the service account in a directory it owns; use authorized Git credentials if private. If Argon2 cannot load, verify architecture, libc and Node version; install the distro's compiler, make and Python 3 if a native build is required. Do not replace Argon2 or copy node_modules from another machine.

## 3. Configure MongoDB and environment

On the server run `curl -4 https://api.ipify.org; echo` and privately send the actual egress IP to the Atlas owner. Allowlist that IP (/32 for IPv4), not the Cloudflare tunnel IP. Tunnel traffic does not carry outbound MongoDB connections. If the IP changes, update the allowlist; do not open Atlas to 0.0.0.0/0 as a workaround. Use a dedicated database user with appropriate read/write permissions and a replica set (Atlas supports transactions).

```sh
cd /opt/assigned/backend
umask 077
cp -n .env.example .env
chmod 600 .env
```

Edit .env locally:

```dotenv
PORT=3000
NODE_ENV=production
APP_ORIGIN=https://assigned.example.com
MONGODB_URI=mongodb+srv://<user>:<encoded-password>@<cluster>/assigned?retryWrites=true&w=majority
```

Use the exact frontend HTTPS origin without a trailing slash, not the API hostname. Use the real Atlas URI and URL-encode credentials where required. Never paste it into logs or Git.

When Atlas is unavailable, run the API and MongoDB from the repository root instead of configuring `MONGODB_URI`:

```sh
cd /opt/assigned
APP_ORIGIN=https://assigned.example.com NODE_ENV=production docker compose up --build -d
```

Compose starts MongoDB 7 as a one-node replica set and sets the API container's `MONGODB_URI` to `mongodb://mongo:27017/assigned?replicaSet=rs0`. MongoDB is not published on the host. The API is published only on `127.0.0.1:3000`, which is the address the existing tunnel route already uses. Do not also start the systemd API service on port 3000. Data stays in the Compose volume `assigned_mongo`.

Run `npm start` temporarily and in another terminal run `curl -fsS http://127.0.0.1:3000/` (expected Hello, World!). This endpoint does not verify MongoDB; test authentication and workspace writes separately. Stop the temporary process before starting systemd.

## 4. Keep Express running

Create /etc/systemd/system/assigned-api.service as root, adapting User, Group and the absolute npm path (check command -v npm; ensure node is also on the service PATH).

```ini
[Unit]
Description=ASSIGNED Express API
After=network-online.target
Wants=network-online.target

[Service]
Type=simple
User=assigned
Group=assigned
WorkingDirectory=/opt/assigned/backend
ExecStart=/usr/bin/npm start
Restart=on-failure
RestartSec=5
NoNewPrivileges=true

[Install]
WantedBy=multi-user.target
```

Ensure the assigned account/group exists and owns the checkout and .env. Then:

```sh
sudo systemctl daemon-reload
sudo systemctl enable --now assigned-api
sudo systemctl status assigned-api
sudo journalctl -u assigned-api -n 50 --no-pager
```

The current Express entrypoint does not explicitly bind loopback. Block inbound TCP 3000 from external interfaces using the existing host firewall (preserve SSH and other services); do not port-forward it. Verify local access still works. Do not expose MongoDB ports either.

## 5. Install and connect cloudflared

Install the official package for the server OS/architecture: https://developers.cloudflare.com/cloudflare-one/networks/connectors/cloudflare-tunnel/downloads/

```sh
cloudflared --version
```

For a fresh host without an existing cloudflared service, run the token-based command supplied by Bebi's dashboard. Avoid placing the token in shell history; in Bash:

```sh
read -rsp 'Tunnel token: ' TUNNEL_TOKEN; echo
sudo cloudflared service install "$TUNNEL_TOKEN"
unset TUNNEL_TOKEN
sudo systemctl enable --now cloudflared
sudo systemctl status cloudflared
sudo journalctl -u cloudflared -n 50 --no-pager
```

The installed service may contain the token; restrict access to service configuration and avoid sharing unredacted status output. If cloudflared already runs another tunnel, do not overwrite/uninstall it; coordinate a separate connector service with the server owner. No cloudflared tunnel login is required. Allow outbound TCP/UDP 7844; no inbound tunnel port is needed. Bebi should confirm the connector is Healthy in the dashboard.

## 6. Bebi: connect the frontend

Configure the existing Worker API proxy upstream to https://api.example.com (actual tunnel hostname). Preserve /api/v1/... paths, query strings, methods, request bodies, Origin, Cookie and X-CSRF-Token, and response Set-Cookie headers. Do not redirect the browser to the API hostname. Do not cache authentication or private API responses. Redeploy the frontend Worker and attach the final frontend domain. Coordinate APP_ORIGIN with Bisma.

Production caveat: current auth rate limiting uses the connection address, and Express has no trusted-proxy configuration. Behind cloudflared, clients may share one limiter bucket. Before public production use, implement and test a narrowly scoped trusted-proxy/client-IP strategy with sanitized Cloudflare headers and no direct origin access. Do not blindly set trust proxy to true or trust arbitrary forwarded headers. For a limited course demo, coordinate this known limitation; do not disable rate limiting.

## 7. Verify and hand off

- Bisma: local root returns Hello, World!, services are active, Atlas connection works.
- Bebi: tunnel Healthy; curl -fsS https://api.example.com/ returns Hello, World!; frontend /api/v1/auth/me reaches Express (an unauthenticated response is expected without a session, not 503 or HTML).
- Together: register/login with a disposable account, reload to restore session, create/update/delete a workspace, and log out with CSRF protection. Check secure cookies and browser network requests on the final frontend origin.
- Confirm port 3000 is not externally reachable, and no secrets appear in Git or shared logs.

## 8. Updates, rollback and troubleshooting

Deploy approved main revisions only. Record the current commit with git rev-parse HEAD, pull with git pull --ff-only origin main, run npm ci --omit=dev in backend, restart assigned-api and repeat smoke tests. For rollback, check out the recorded known-good commit, reinstall locked dependencies and restart; coordinate database compatibility before rollback.

- Cloudflare 1033: connector unavailable; check service, token and outbound connectivity.
- Cloudflare 502: connector cannot reach Express; check local port and published route.
- Frontend 503: check Worker upstream configuration and tunnel availability.
- Atlas timeout: use `docker compose up --build -d` from the repository root, or check the server egress IP allowlist, DNS and outbound connectivity.
- Workspace transaction error: confirm replica set.
- Login/origin/CSRF failures: verify exact APP_ORIGIN, HTTPS, proxy headers and cookies.
- Repeated 429 across users: review the proxy/rate-limiter limitation above.

If a token leaks, Bebi must rotate it, remove unauthorized connectors, and coordinate reinstall/restart with Bisma. For shutdown, stop the dedicated connector and API and remove the published route when no longer needed; do not disrupt unrelated server services.

Official reference: https://developers.cloudflare.com/cloudflare-one/networks/connectors/cloudflare-tunnel/
