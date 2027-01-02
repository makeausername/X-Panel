# G 对照矩阵 / Acceptance map

只读基线为 UIM e239c5fd、XNode d1976bc 和 X-Panel f904eee。此表列出验证路径，不代表已验收。

| 阶段 | 参照 | X-Panel 验证 |
| --- | --- | --- |
| G1 | Subscribe、NodeProfileService、XNodeNodePolicy | 数字等级和显式跨组，旧快照零级 |
| G2 | SubController、ClientApi、Docs | 设备签发、重新下载、诊断、撤销、跨用户拒绝 |
| G3 | Subscribe/Clash、Json、V2Ray | 白标名称、动态组、静态文件、受保护的请求头 |
| G4 | runtime/xray/users、drain | 旧快照、变更时连接连续性、撤销、超限保护 |
| G5 | live_inbound、monitor、probeclient | 分内核同步、心跳、可达性、活跃连接 |
| G6 | VLESS REALITY Vision、历史订阅格式 | 参考 [实际入口](NATIVE.md)，旧协议导出与真实承载分别验收 |
| G7 | reporter/traffic、NodeRuntimeService | 重放、争用、迟报、冲突与人工复核 |
| G8 | MonthlyPlanService、PlanRenewalService | 日期、整期与流量包，旧权益不变 |
| G9 | PlanUpgradeService、InvoiceAccountingService、InvoiceRefundService | 报价抵扣、分笔、撤单、退款及反向流水 |
| G10 | HourlyUsage、OnlineLog | 实时和历史指标、倍率、设备与排行、成本 |
| G11 | InviteSubscriptionReward、ExpiredPlanCleanup、AuditIncident | 限额、过期、清理预览、人工处置与留痕 |
| G12 | 测试机与隔离回归 | 中英文、桌面手机、性能、备份还原、同提交 CI |

Do not infer runtime support from an exporter. Legacy public bearer URLs, production credentials, customer records and hardware fulfilment stay outside this project. Record actual client builds, unpaid or partial orders, live delivery and limitations separately. Payment and mail are interface-only.

## 本地回归与验收边界 / Local checks and limits

- `tests/business.mjs` 与 `tests/streams.mjs` 使用隔离账号验证设备下载、诊断、撤销、邀请限额、半年整期套餐、部分余额、退款、过期预留、零字节回执与冲突拒绝。启用已校验的本机内核后额外执行真实请求。单元测试覆盖旧版本和单核就绪、地区选择与本地未确认文件清理。
- `tests/pages.spec.mjs` 覆盖双语路由和窄屏，`tests/recovery.mjs` 核对备份另库还原与损坏拒绝。客户端和接口的本机抽样不等同客户机器与持续负载验收。一次本机 Mihomo WS 健康请求失败，后续两轮完整测试通过，持续观察。
- D/E/F 文档描述各阶段历史。G 支持同币种同组同周期升级，整分钟差价向上取整，订单锁价 30 分钟。与 UIM 的 15 分钟升级报价存在差异。保持订单整单退款，按原付款来源拆回。到期账号只预览。邀请人数按本次换码后统计。
- Native traffic uses per-engine snapshots with bounded process draining, not XNode live inbound mutation. TCP is restricted to configured services. UDP is echo only. No unrestricted gateway, legacy permanent secret links, customer hardware, partial invoice refund, live merchant settlement or delivery to real mailboxes is certified here.
- G 报表基于数据库原始流水实时聚合。小时按 UTC，日月按站点时区，节点容量和用户重置日按 UTC。展示连接数时使用最近心跳的占用量，历史活跃设备另计。地区模板首次导入时构建分组，后续新线路可在总组选择，更新地区分组需重新导入。
