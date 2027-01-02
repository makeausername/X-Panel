# D1 / E1 业务对照与验收边界 / Feature map

## F 兼容范围 / Native transport

F 新增原生 VLESS TCP、REALITY、Vision 与数字等级。节点同时检查等级和分组，公共范围必须显式开启。UDP 仅用于受控回显。安装、入口和限制见[运行指南](NATIVE.md)。下方 E 和 D 为各自阶段的基线。

F adds native TCP, REALITY, Vision and numeric access levels. Public groups require explicit opt-in. UDP is restricted to the internal echo service. See the [runtime guide](NATIVE.md). E and D below describe the historical baselines.

## E 兼容范围 / Compatibility

| UIM 输出 | X-Panel 行为与验证范围 |
| --- | --- |
| json | v4 元数据、分向用量及可选节点。省略私人邮箱，分发地址需要认证请求头 |
| clash、singbox | 对应 Mihomo 和 sing-box。可按协议与节点筛选。仅 Mihomo 动态文件内置六小时刷新 |
| v2ray、v2rayjson | VLESS 链接集合及 JSON 出站配置。JSON 还支持 Trojan。结构检查不等于具体客户端导入 |
| trojan | WebSocket 传输的 Trojan 分享文件，公网强制 TLS |
| sip002、sip008、ss | SS 使用 AES-256-GCM 和 v2ray-plugin。依次为分享链接、带流量元数据的 JSON 和链接集合的 Base64。未带插件的旧客户端不兼容 |

本机 Windows 组合已验证 Mihomo 1.19.36 的 VLESS 与 SS、sing-box 1.14.13 的 VLESS 与 Trojan。SS 与 Trojan 公网只开放 TLS 网关，WebSocket 路径由系统生成。只支持指定 TCP 域名，拒绝 IP 和 UDP。与 XNode d1976bc 的 Reality、Vision、原生传输仍有差异。套餐组使用显式授权，未按旧系统的数字等级自动继承。撤销共享后下一次授权重新检查分组。

Each row describes an export path. Interoperability is limited to tested client and transport combinations. Do not distribute a private configuration or place its contents in logs. See [upgrade notes](INTEGRATION.md) and [contract](../contracts/e-v1.md).

## D 基线与持续跟踪

对照源为本机 UIM e239c5fd 的 Controllers、Services 和用户模板，XNode d1976bc 的 internal 目录。下表记录行为和差异。旧系统不参与构建或运行，专属硬件和客户数据不迁入。基线是 X-Panel 0cb5cfc。

| UIM / XNode 入口 | X-Panel 入口 | 需要验收或仍有差异 |
| --- | --- | --- |
| Home、Ann、Docs、Locale | landing、storefront、Studio、knowledge | 官网模板、草稿、回滚、公告、双语、帮助 |
| Auth、Password、MFA、LoginLog、Reg、OAuth、Captcha | auth、IdentityTools | 注册、邮箱、密码、MFA、会话撤销。外部 OAuth 和真人验证提供商未逐一接入 |
| User、Profile、Client、ClientApi、Info | 首页、账户、设备、guide | 设备权限、跨账号、下载。专属客户端登录协议不迁移 |
| Sub、SubLog、Setting/Sub、Subscribe | subscription、client、订阅、accesses | UIM 分发 9 种类型。逐个核对实际协议，不能给仅支持 VLESS 的节点杜撰 SS、Trojan 参数。动态刷新与静态文件分开 |
| Server、Rate、Node、OnlineLog、NodeApi、ProbeApi | edge、agents、overview、探针 | 套餐组、倍率、配额、维护、同步、在线与实际可达分开。等级继承、跨组和节点级策略仍需独立验证 |
| XNode bootstrap、installer、secrets、config | node.sh、node.yaml、enroll | 身份保留、注册、升级、回退；仅专用测试机 |
| XNode runtime、protocol、syncer、state | node、shared/agent | 增量同步、过期、限速、实际连接。多内核、UDP 及其它传输不在已测组合内 |
| XNode reporter、localstate、localmetrics、observability | stream、agents、measured_usage | 流量持久化、增量、断网补报、原始和计费用量、时间窗和倍率。模拟样本不充当真实流量 |
| Product、PlanUpgrade、Order、Billing、Invoice、Paylist、Callback | billing、commerce、orders、receipts、channels | 首购、续费、升级、流量包、余额抵扣、优惠、并发、退款。收据不等同税务发票 |
| Money、Coupon、GiftCard、MoneyLog | wallet、ledger、coupons、gift_cards | 按币种对账、兑换、签到和反向流水 |
| Invite、Ref、Payback、InviteSubscriptionRewardService | referrals、rewards | 注册归属、转化、首付、奖励、退款，现金提现渠道未联调 |
| AnnouncementReminder、RenewalReminder、Cron | notice、jobs、outbox | 到期、流量、未付订单和任务。旧系统自动删除账号不能隐式开启 |
| Ticket、SupportAssistant、IM、LLM | tickets、library、snippets | 内部备注、指派、工单；外部机器人及模型另验 |
| AuditIncident、AuditAppeal、DetectRule、DetectLog、BitTorrent、XNode audit | incidents、reviews、audit | 处理、申诉、恢复。原规则引擎与协议识别不视为已有 |
| Email、System、SysLog、AdminApi | channels、settings、admin、deploy | 邮件与支付适配、外发失败、权限、审计、备份恢复。真实渠道延后 |
| RouterShipping、XNode standalone | 独立产品 | 无现有商家订单导入，不对独立项目作变更。物理发货流程仍是产品差异 |

每轮针对同一账号与套餐，核对授权前后、账本与实际用量，手机和桌面分别验证。结果只对已测构建、语言、设备和渠道有效。

The table records coverage and gaps, not release certification. Recheck the exact build, permissions, accounting, rollback, client and target before delivery.
