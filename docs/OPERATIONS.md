# C10 核心业务对照

C10 记录保留当时的范围。后续客户端和计量支持见 [C11 联调](INTEGRATION.md) 及[协议](../contracts/stream-v1.md)。

按本机 UIM 的公开订阅、节点权限、流量倍率、订单履约、续费、邀请归属及邮件支付驱动逐条对照。只借鉴业务规则，不复用旧项目源码、密钥、数据库或客户配置。现有测试站继续限制为受控网络联调。

| 范围 | 此前的缺口 | 验收依据 |
| --- | --- | --- |
| 订阅 | 一次下载单节点，刷新会换密钥 | 按设备刷新、筛选可用节点、撤销及到期、跨设备拒绝 |
| 节点 | 总量预留未统一、不能区分上下行 | 维护、超时、同步、容量、重启补报和重复回执 |
| 统计 | 最近 100 笔代替汇总、取整过早 | 日、节点、设备、原始和计费用量，按商家时区 |
| 计费 | 折扣、同键请求及奖励策略变化 | 锁价、周期、预留释放、首付、退款和反向流水 |
| 邀请 | 数字编号可猜，缺失首付奖励 | 随机码、轮换、跨页面、脱敏转化、返现或时长 |
| 渠道 | 只有基础接口 | 邮件投递和支付驱动契约、禁用、验签、复核与退款，真实渠道另验 |

## 当前交付边界 / Verification scope

- 订阅只发给有权限的设备。刷新不替换密钥，单设备重发、撤销或删除会使旧密钥失效。套餐组、实时探针、心跳、容量和已应用版本共同决定可用节点。当前交付 X-Panel HTTPS 配置和浏览器受控传输。未提供 Clash、sing-box 通用代理配置，不将专用测试入口冒充真实线路。
- 结算按预留时的倍率和字节数核算。上下行每次 1 到 1,048,576 字节，未指定时兼容 1 MiB。原始字节乘百分比倍率，合计后再换算显示。中断的测试对象不算完成。节点月容量按 UTC，商家日报按所选时区。邀请时长可以延长现有付费服务或留待下次付费使用，已使用奖励的来源单退款需人工复核。
- Device feeds list eligible nodes only. These HTTPS test objects are not generic proxy profiles. Raw bytes and the claim-time rate determine consumption. Capacity resets in UTC and reports follow the merchant timezone. Award days extend a paid term and do not reset current usage. Spent rewards require refund review.
- 仍须单列验收真实客户端与线路、外部支付邮件、独立商业授权、异机恢复、压力负载和连续稳定运行。These require separate live acceptance.

## 运行和恢复 / Operations and recovery

- 节点按原顺序追加，例如 `--edge-host a.example.org,b.example.org`。每台使用独立注册码和身份，旧版未指定名称的探针只报告首台。通过维护和撤销停止分发，不能通过覆盖原域名重用身份。先升级面板，再升级节点。所列主机需要独立解析和证书。
- Append up to 16 distinct hostnames in order. Upgrade the panel before agents. Enroll each host with its own key and verify DNS, TLS, applied revision, heartbeat and independent probe. Disable a host through maintenance or revocation.
- 迁移 008、009 前备份。格式 4 新增奖励表，格式 5 记录实际字节数，可读旧版本。还原到独立库后复核账户、设备、订单、流水、时段、用量和邀请天数。公网联调使用加密的完整 PostgreSQL 备份。回退时先停止新增交易，核对已确认和未确认批次及新增订单，不能直接以旧快照覆盖当前库。
- Before migrations 008 and 009, save and restore a copy in isolation. Snapshot v4 includes reward days, v5 adds exact byte counts. Preserve newer receipts and reconcile orders and pending batches before rollback. Never overwrite the active database during a restore exercise.

## 渠道接口 / Channel adapters

`server/channels` 提供按名称注入的支付及邮件驱动，默认关闭。HTTPS 中继是本项目约定，不能直接拿第三方地址代替。由后续服务商适配层完成字段映射。联调版不开放真实回调，上线前另验渠道幂等、异步通知、查单、退款和投递结果。

The relay uses HTTPS POST with a service-specific bearer key, 8 s timeout and 64 KiB JSON limit. Never follow redirects. Field names match the exported types in `ports.go`. For writes, reuse the same Idempotency-Key across retries. Require a separate callback secret.

| Path | Request | Success |
| --- | --- | --- |
| /v1/mail | Mail, key ID | DeliveryID, acceptance only |
| /v1/checkout | Payment, key RequestID | Checkout with allowlisted HTTPS origin and future expiry |
| /v1/query | Merchant, Reference | Event for the same merchant and reference |
| /v1/refund | Payment and Reference, new stable refund RequestID | Matching refunded Event |
| Incoming event | X-Timestamp (Unix seconds), X-Signature (hex HMAC-SHA256 over timestamp, period and raw body) | Verify within five minutes, then Confirm against the order |

An unknown outcome requires reconciliation before retrying. Provider confirmation alone must never directly grant service. Lock the original order and persist both event and transaction uniqueness in the settlement transaction. Local delivery and balance tests do not exercise real providers.
