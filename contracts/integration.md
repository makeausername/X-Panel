# Integration v1 / 隔离联调

## C9 additive fields / 增量兼容

State may include siteURL (configured HTTPS site root), integration, node observation freshness and sync state. User profile issuance and wallet settlement return 409 offline if the selected edge cannot deliver. Retry the same pending order after recovery. The node user delta adds optional deviceKeys mapping registered device IDs to credential digests. The legacy account credential remains readable during upgrade. New profiles replace only the selected device key and retire the legacy shared profile. Explicit global reset clears device keys. Never include keys in UI snapshots. Upgrade the node before issuing device profiles. A downgrade requires reissuing affected profiles or restoring the matching application versions.

技术管理员重验密码后通过 renewNode 为固定节点换发一次性登记码，已撤销记录可复用原 ID，不能沿用旧运行身份。接入码仅返回一次，十分钟内有效。存在在途传输时返回 409，等待确认后再试。

The C3 API remains closed until the operator sets an edge host. The UI state includes optional integration (boolean). The admin snapshot exposes edgeHost only for technical and audit roles or the owner. In this mode /health returns version integration-0.4. All UI writes require JSON, exact Origin and X-Panel. Admin testCode requires an authenticated owner, password, synthetic email ending in @example.invalid and purpose register or reset. The private inbox returns secret once, valid for ten minutes. Registration and balance payments must be enabled by the owner. No virtual top-up, simulated checkout or sample creation. A repeated balance payment returns the existing order state. A repeat redemption conflicts (409).

独立域名启用后，节点名必须精确匹配配置域名。所有同步均 POST /sync/v1/{kind} 到独立 API 域名，使用 HTTPS 和 Bearer。enroll 在十分钟内仅一次返回 token。node 带端口 443、版本、心跳和已知用户摘要，返回本组授权增删。probe 使用独立凭据，提交 443、可达性与毫秒延迟，不能读取用户。节点 GET /health 仅报告状态。POST /content 由用户凭证和 X-Device 指定设备，传输固定 1 MiB 对象。claim 按设备、权益、节点和容量预留。complete 确认原批次，确认丢失重试同一批次。403 拒绝身份或范围，409 拒绝状态冲突，断网期间禁止新增传输。凭证禁止进入 URL 和日志。
