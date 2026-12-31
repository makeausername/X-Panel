# Local API 0.2 · A1–A7

Additions to [OpenAPI](openapi.yaml). Retain /api/{area}/state and /api/{area}/action/{action} with existing same-origin checks, separate user and admin cookies, X-Panel header, and 64 KiB body limit. All changes below are additive. Account, node, device, order and plan references are integer IDs. Times are UTC RFC3339, missing timestamps are null. Use integer cents in CNY/USD, storage in MiB, fixed-point node rate in hundredths, speed in Mbit/s. Configuration changes apply prospectively.

| Caller | Actions | Scope |
| --- | --- | --- |
| User | redeem, topup, checkin, requestRefund, appeal, profile, intent, confirm, readNotice, markRead, changePassword, changeEmail | Own rows only. Profile and sensitive changes require password. Redeem takes a one-use code. Top-up requires a stable key. |
| Finance | issue, voidCard, declineRefund, refund | Require fresh password and record actor. Only a successful refund changes balances. |
| Operations | catalog, batch, incident, decide, asset, assetState, campaign | Bulk updates take explicit IDs. Incident decisions require reasons. |
| Support | assign, snippet | Own queue and published knowledge. Internal notes never included in customer data. |
| Owner | policySettings, branding, rollbackBrand, job, schedule, testDelivery, retryMail | Owner can also perform scoped staff actions. |
| Technical | metadata, cloneNode, renewNode | Enrollment secrets returned once. Probe never receives credentials. |
| Owner, finance, support, operations, audit | GET /api/admin/state?q=...&page=1 | User directory paged by descending ID, 200 rows, minimum page 1. Other activity panels are recent history, not exhaustive exports. |

Only repeat reads, keyed transactions and acknowledged report retries automatically. 400 invalid, 401 session lost, 403 wrong permission, 404 missing, 409 incompatible state, 429 throttled. Errors carry stable reason codes. Never log credentials or raw payment messages.

Node sync v1 retains enrollment, sample and heartbeat compatibility. Optional metadata includes service port on loopback, component version, process counters, device IDs, region and rate. Probe targets are derived from the local launcher, never arbitrary addresses. Metered test content is available only on the loopback runtime and requires a valid current credential and registered device. Reports are scoped by node and batch, and replay must preserve subject, original time and amount. No public forwarding is enabled.

A node uses POST /sync/v1/claim to reserve one MiB with an authenticated device and sends /sync/v1/complete with a persistent batch ID. The panel checks the node and session again and records the original claim time and rate. Counters are aggregated in hundredths and rounded up once per billing cycle. Unfinished reservations expire after two minutes. The local node supports POST /content with Authorization and X-Device. The JSON and YAML exports describe this bounded test endpoint. New exports rotate the account credential for every device.

Nodes can include a known inventory of up to 1000 user fingerprints. A delta response provides changed users and removed IDs. Empty inventory returns a complete snapshot. The node periodically requests a full snapshot. A probe can report only for the two ports assigned by this launcher.

Migrations 004 and 005 add tables, columns with defaults and lookup indexes. Stop writes during deployment. Apply at startup in the schema transaction. Keep the prior build and encrypted pre-upgrade snapshot for rollback. Restore into a separate database and verify counts, orders, periods, ledger and usage before cutover. A 0.1 program must not write to an upgraded database.
