# X-Panel 0.3.0 · Local quick start

[中文](../README.md) · [Test evidence and gaps in Chinese](LOCAL-03.md)

Use fictitious accounts and local data only. This build stores business records in PostgreSQL. Payments, outbound delivery and license issuance are simulated. Usage includes test samples and bounded loopback transfers. Keep it on loopback. It cannot deliver real network service or accept real payments.

See [engineering checks and isolation](ENGINEERING.md) for the private develop branch. CI never deploys to a server.

For isolated Linux installation and single or split domains, see the [staging guide](STAGING.en.md).

## Start the workspace

Tested on Windows x64 with Node.js 24.15.0, npm 11.12.1 and Go 1.26.12. From the repository root, run the commands below once. Skip this section if the instance is already running.

```powershell
npm ci
npm run setup:local
```

The launcher builds the Go services and runs a private PostgreSQL instance on port 55830. Use the exact URLs below. Keep the launcher running. Run `node deploy/stop.mjs` from another terminal to stop the instance without losing data. Restart with `npm run local`. Rebuild after web changes.

## Customize your storefront

Visit the [storefront](http://127.0.0.1:4280/) or sign in as the owner and open [Website studio](http://127.0.0.1:4280/admin#studio). Choose Aurora, Minimal or Enterprise. Click a section inside the preview, switch the preview language to edit Chinese and English independently, then check desktop, tablet and phone layouts. Reorder sections by dragging or using the arrow controls. You can add up to eight custom text sections. Brand images accept PNG and JPEG.

Save a draft to keep the current public site intact. Publishing or restoring a version requires your password and affects the local site only. Versions also supports JSON export and import. An imported design stays in preview until saved or published. If the revision changes elsewhere, export your edits before reloading. Turning off the storefront redirects visitors to the dashboard. Domain fields do not provision DNS or certificates. Dashboard links stay on this machine.

Public plans exclude add-ons and private customer groups. Starting from [Pricing](http://127.0.0.1:4280/pricing?lang=en-US) carries the plan into registration or login. Review the current offer before submitting the order. Changes to a plan may require a new selection.

## Run your first sale

1. Open [Admin](http://127.0.0.1:4280/admin). Select English if needed. Enter a test email and the setup code from `.local/work/setup.txt`. Add the displayed key to a time-based authenticator. Set a unique password of at least ten characters and enter the current six-digit code. Save the recovery code separately. Setup closes after you create the owner.
2. Create a plan with both Chinese and English names. Keep the default group, monthly period and ordinary plan type. Prices use integer minor units, so 2500 means 25.00. Quotas use MiB. The included node is Local 01.
3. Open the [customer portal](http://127.0.0.1:4280/dashboard) and sign up with a different test email. Request a code and read the last field of `.local/work/inbox.txt`. Only the most recent local message is kept. Use the code within ten minutes.
4. Order the plan and simulate payment. Check the active period and remaining quota. For delayed activation, retry fulfillment in Admin without paying again.
5. In Admin, submit a usage sample for Local 01 with the customer's numeric ID. Refresh the portal after a few seconds. Renew and check that the expiry moves forward and used traffic stays unchanged.
6. Optionally test a support ticket, refund, brand change or signed test license import. The file `.local/work/license.txt` is bound to this instance for 30 days from initial creation.
7. Register a device and open Subscriptions. Choose the device, JSON or YAML and a node. Creating a profile rotates your account credential. Keep the file private. After about three seconds, test a 1 MiB transfer and check the metering history. Only the local test service accepts these profiles.
8. Try gift cards, stock limits, refunds, ticket assignments, manual reviews, automated tasks and the brand preview. Mail and bot delivery stay in the local outbox. Cleanup removes delivered messages older than 30 days. Review the count before running it.

## Troubleshooting and recovery

Run `node deploy/preflight.mjs --running` to check the running instance. Before upgrading, pause changes, save an encrypted backup, verify it and restore a copy. Keep the old build and a consistent offline copy of the old instance. Do not run an older binary on the upgraded database. If needed, stop the new build, preserve its data and check the pre-upgrade copy in isolation before switching back. Reconcile changes since the snapshot.

Check [panel health](http://127.0.0.1:4280/health) and the launcher if the page is unavailable. Check the clocks on both devices if a one-time code fails. Wait for the next code before trying again. Verify the plan is published, simulated payments are enabled and the node belongs to the correct group.

While the workspace runs, use `node deploy/backup.mjs save`. Then use `node deploy/backup.mjs verify FILE` and `node deploy/backup.mjs restore-copy FILE`, replacing FILE with the printed filename. The latter creates a separate database and leaves the original in use. The launcher also schedules a snapshot after 24 hours of continuous operation.

Keep the backup key in `.local/work/backup.key` safe and separate from the encrypted files in `.local/work/backups/`. The snapshot covers [selected application tables](../deploy/backup.mjs). It excludes sessions, temporary email codes, node queues and local secrets. Full disaster recovery, live integrations, upgrades and commercial acceptance are pending. Never publish the contents of `.local/`.
