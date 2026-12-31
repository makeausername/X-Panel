# C1–C3 staging guide

[中文](STAGING.md) · [Local development](LOCAL.en.md) · [API](../contracts/openapi.yaml)

This is a test build for dedicated machines with synthetic data. No server deployment, public DNS changes or public certificate issuance were performed for this delivery. Keep the previous local sandbox separate. Do not attach an existing business database or live nodes.

## Requirements

Target Debian 12 or 13 on amd64. Allow 4 vCPUs, 8 GB RAM and 80 GB SSD for testing. The installer checks for 2 vCPUs, 3000 MiB of visible memory and 6144 MiB of free space. These thresholds are preliminary. Use a verified checkout and root access on a dedicated host. Keep TCP 80 and 443 available.

The bootstrap prepares Python 3, CA certificates, curl, Docker Engine, Buildx and the Compose plugin. If Docker is present, the installer checks the existing daemon and does not replace it. The installer uses the local Docker socket only.

## Isolated examples

Use these commands only on a separately approved test machine. The default uses .test names, loopback and an internal Caddy CA. From the repository root, choose one example per host. A single command prepares prerequisites, builds containers, initializes the database and starts HTTPS.

```bash
sudo bash deploy/stage/setup.sh install --site shop.test
sudo bash deploy/stage/setup.sh status --site shop.test
```

For separate origins, use a clean second machine or a separate test run. The following example also shows how to prepare packages and run the read-only preflight separately.

```bash
args=(--instance split --site shop.test --portal panel.shop.test --admin admin.shop.test --api api.shop.test)
sudo bash deploy/stage/setup.sh prepare
sudo bash deploy/stage/setup.sh check "${args[@]}"
sudo bash deploy/stage/setup.sh install "${args[@]}"
sudo bash deploy/stage/setup.sh status "${args[@]}"
```

The site serves /, the user area serves /dashboard and the admin area serves /admin. Both UI hosts default to the website. A separate API domain serves only /api/public/site and /health. Browser sessions stay on the matching UI host. The application uses a private Unix socket and PostgreSQL runs on an internal network. Payments, simulated mail, agent synchronization and license issuance are disabled. Registration and business workflows will be tested later.

For the default instance, point your test client at loopback. Trust only the test CA for that process. Do not disable verification or install the test root system-wide.

```bash
sudo curl --fail --noproxy '*' --resolve shop.test:443:127.0.0.1 \
  --cacert /var/lib/xpstage-default/certs/caddy/pki/authorities/local/root.crt \
  https://shop.test/health
```

Use the setup code file printed by the installer to initialize the first owner in /admin. Enter your email, choose a password, enroll an authenticator and store the recovery code privately. Never share these values or the instance directory.

## Public testing later

Public testing requires separate approval. Use direct A records with a single known public IPv4 for all hostnames, synchronized time, outbound HTTPS and reachable inbound TCP 80/443. Do not add proxies or AAAA records for the initial trial. Replace all .test names with the approved hostnames and supply both `--public --public-ip <expected IPv4>` on every command. The preflight checks resolution and connectivity without editing DNS. Only installation enables the public listener and Caddy certificate automation.

## Troubleshooting

- If ports are occupied or packages conflict, inspect the existing services. Do not uninstall them automatically. If a package or repository key changes, review the pinned version before retrying.
- For interrupted builds, migrations, certificate checks or starts, correct the cause and repeat the same command. Preserve /var/lib/xpstage-INSTANCE, including the database, separate credentials and certificate storage. Do not upload it. The installer compares file ownership, permissions and digests against the initial state. Restore missing files and permissions before continuing. Changing hostnames in place is intentionally rejected.
- To stop a test, inspect the IDs with `sudo docker --host unix:///var/run/docker.sock ps --filter label=com.docker.compose.project=xpstage-default`. Stop only the matching containers with `sudo docker --host unix:///var/run/docker.sock stop <IDs>`. Substitute xpstage-split for the split example. Keep data for recovery.
- Debian packages are checked in disposable containers. The full stack runs on temporary Ubuntu CI hosts. DNS error cases use simulated results. Real host installation, external DNS, public ACME and renewal need separate verification.
