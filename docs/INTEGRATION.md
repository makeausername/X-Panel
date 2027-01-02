# C4–E6 · 隔离测试 / Integration lab

## E 升级 / E upgrade

保留原镜像和身份，先测试还原，再升级面板与探针，最后更新节点及其配套网关。迁移 012 增加共享组列，初始为空，升级需短暂表锁。本机备份格式 8，旧快照按原列恢复再迁移。更新主组会清除共享组，重新授权前逐一核对。回退前取消共享并确认同步、等待回执排空，保留新列及新增记录。降级节点前提醒受影响用户改下 VLESS 文件。

选择客户端，在“协议与节点”中按需选择，默认 VLESS 和全部可用节点。多协议需要 0.7.0 节点和可重下的设备配置。SS 客户端必须支持 v2ray-plugin 的 WebSocket 模式，关闭多路复用。旧设备需显式换发。使用 HTTPS 网关，保持目标清单。不要将下载的私有文件上传到在线转换器。

Keep the previous images and identity. Restore a copy before updating the panel, probe, then the node and its gateway together. Migration 012 adds an empty sharing list and briefly locks nodes. Local backup v8 restores earlier layouts before migrating. Clear grants, wait for synchronization and drain receipts before downgrade. Preserve all ledger entries and use VLESS on earlier nodes.

Choose an app, then optionally a protocol and server. Multi-protocol support requires node 0.7.0 and a reusable device profile. For SS use v2ray-plugin in WebSocket mode with multiplexing off. Keep the designated TLS targets. Never upload downloaded profiles to a public converter.

中文版与 English · [API](../contracts/integration.md) · [C3](STAGING.md)

## 升级与回退 / Upgrade and rollback

先按 C3 完成安装并创建所有者。仅在两台独立的测试机上使用。保留当前源码、镜像、实例目录和配置。使用固定提交的源码，准备四个面板域名和独立节点域名。节点只发布 TCP 80/443，已有 SSH 管理入口保持不变。

Start with an initialized C3 instance and a verified source revision. Use dedicated hosts. Preserve the previous image, instance directory and domain configuration. Set the following shell variables locally on each host. REV is a full commit ID. BASE_ARGS is an array of the original C3 installer arguments. Use the exact original instance name. BACKUP is a fresh path matching /var/lib/xp-drill-[a-z0-9-]+.

```bash
# Panel / 面板
docker build -f deploy/Dockerfile -t "xp-verify:$REV" .
bash deploy/stage/drill.sh save "$INSTANCE" "xp-verify:$REV" "$BACKUP"
bash deploy/stage/setup.sh install "${BASE_ARGS[@]}" --edge-host "$EDGE"
bash deploy/stage/setup.sh status "${BASE_ARGS[@]}"
# Node / 节点
bash deploy/stage/setup.sh prepare
bash deploy/stage/node.sh build "$EDGE" "$API" "$PORTAL" "$REV"
```

在后台节点管理添加与 EDGE 完全一致的名称，使用商品相同分组。将一次性注册码通过受保护的标准输入传给下列命令。重启后复用节点身份，禁止覆盖原身份。域名与实例绑定，重复安装自动保留联调模式。首版联调仅支持一个固定节点入口。

Create one node named exactly EDGE in the admin UI. Match the plan group. Supply its one-time enrollment through protected stdin on first start. Never put it in command arguments, logs, or Git. The identity persists across restarts. This test profile binds one endpoint. A later panel install retains integration mode.

```bash
bash deploy/stage/node.sh start "$EDGE" "$API" "$PORTAL" "$REV"
bash deploy/stage/node.sh status "$EDGE" "$API" "$PORTAL" "$REV"
```

C11 升级请先保存备份并验证还原，再更新面板与探针，最后构建并启动节点和网关。新增设备摘要列为空时可读旧凭据。首次签发设备配置会废止原共用配置。回退优先恢复匹配版本的程序，保留新增列和流水，旧面板不能使用设备独立配置，须重新签发。不要直接覆盖业务库。

仅在后台确认撤销或重置身份后，将新接入码从受保护的标准输入传给 `node.sh reenroll`，参数与 start 相同。保留节点 ID、历史和待确认批次。检查旧身份失效、探针与同步版本。接入失败重新申请，普通重启不得更换身份。

For C11 upgrade the panel and probe before the node and gateway. Keep the additive device column, ledger and previous images. Legacy shared access ends on first device issue. An older panel needs replacement profiles. After an intentional identity reset only, supply a fresh enrollment code on protected stdin to `node.sh reenroll` with the same arguments as start. Verify synchronization, probe and pending receipts. Request a fresh code if interrupted.

若更新失败，停止新探针和节点，切回已保存的 C3 源码与镜像，使用原参数执行 C3 安装并核对身份。C3 会关闭注册与支付。原目录和数据库保留，禁止覆盖回退后新增的业务数据。下次重新启用前复核 integration 目录与运行凭据。

On failure stop the new probe and node, restore the pinned C3 source and image, rerun C3 with the original arguments and verify identities. C3 closes registration and payments. Preserve the database and the integration directory. Review credentials before reactivation. Never overwrite new business data.

## C11 客户端 / Client profiles

1. 确认后台节点版本为 0.5.0，期望版本与已应用版本一致且探针正常。旧节点仅保留 HTTPS 内容测试。旧订阅请重新签发一次，原设备文件会失效。
2. 在用户中心选择设备并签发订阅。按客户端选择 Mihomo YAML、sing-box JSON 或 VLESS 链接文件。文件包含设备凭据，请勿发给他人。支持自定义请求头的工具可按[设备订阅契约](../contracts/stream-v1.md)刷新，不要把密钥拼入网址。
3. 只在隔离客户端导入，使用回环代理端口 2080。默认仅允许部署设置中的 API 域名和 443 端口。经本机代理请求 `https://<API域名>/health`，核对响应和后台按设备统计的上下行字节。使用域名解析交给服务端的 SOCKS5 或 HTTP CONNECT，避免客户端把域名转换为 IP 后被拒。撤销设备后原配置应不能继续取用数据。
4. 如需限定其他自有测试服务，在节点的受控部署环境设置 `XP_STREAM_HOSTS`，用英文逗号分隔最多 16 个公网完整域名。该列表取代默认目标。端口仅 443，不接受通配符、私网和任意目标。测试环境不依赖外部客户端组件启动。
5. 每笔计量先预留，实际写入后按原倍率结算。重启前等待积压清零。异常断电留下的 .inflight 表示结果不确定，需按批次对账，不要当作已送达。切回旧节点前排空回执。保留迁移 010、原身份和账单。格式 6 备份兼容旧版导入。

Check node 0.5.0, probe status and applied revision. Reissue the device feed once after upgrading. Import a private Mihomo, sing-box or VLESS file. Only one local listener may use port 2080. Use HTTP CONNECT or remote DNS through SOCKS5 to request the configured API health URL. Compare both directions in the ledger, then verify revocation. No UDP or arbitrary forwarding. XP_STREAM_HOSTS optionally replaces the default with up to 16 comma-separated public DNS names on port 443. Drain receipts before rollback and reconcile interrupted writes. Protect all profile files.

The CI suite exercises VLESS over loopback and checks TLS profile output. To repeat native desktop checks locally, set XP_MIHOMO and XP_SINGBOX to verified executable paths before running `node tests/business.mjs` in the isolated test environment. The binaries are never shipped with X-Panel.

## 体验 / Exercise

1. 所有者开启注册和支付，创建套餐。用户管理中为合成邮箱签发验证码，前台注册。Enable registration and payments. Create a plan. Issue a code for an @example.invalid address in Users. Register in the portal.
2. 后台发卡，用户兑换后以余额支付。添加设备，生成 HTTPS 配置，下载 1 MiB 后核对用量。Issue a gift card, redeem it and pay from the wallet. Register a device, generate a profile and verify a 1 MiB transfer against usage.
3. 续费后申请退续费单，再由财务审核。核对余额、到期日与原始用量。Renew, request a refund of the renewal and approve it. Check balance, expiry and usage.
4. 分别检查心跳、外部 HTTPS 探测、维护与恢复。Monitor heartbeat, external HTTPS reachability and maintenance separately. No third-party traffic is forwarded.

## 灾备与外部接口 / Recovery and providers

drill.sh 只创建加密数据库逻辑备份，并在无网络、临时内存卷里恢复验证。压缩备份上限 128 MiB。演练目录权限 0700，初始密钥与密文在同一目录，需另行分开托管。导入外部机器时通过受控通道传送，保留权限，运行 verify 代替 save。演练不覆盖原库，不含证书、实例密钥和应用程序。恢复上线前仍需按原角色重新授权并撤销旧会话。

The drill encrypts a bounded PostgreSQL dump (128 MiB compressed) and restores to an isolated temporary database without networking. Separate the key from the archive for retention. To repeat on another host, transfer both securely and use verify instead of save. A data drill does not recover TLS, application secrets or roles. Reapply grants and invalidate sessions before any live recovery.

[Provider ports](../server/channels/ports.go) 定义发信、支付意图、验签、查单、退款与授权获取接口。实际实现必须校验时间窗、签名和商户信息，按事件与交易去重。第三方凭证、外部回调、商用签发、手机实机、完整异机接管及长期稳定性须另验。External providers are unconfigured. Independent tests are required for provider signatures, replay handling, physical devices, commercial issuance, failover and long-term stability.

## D 设备重用与升级 / Device downloads and upgrade

先验证备份。迁移 011 追加可空随机值和查询索引，建索引期间可能等待写锁，大库先在维护窗口演练。使用相同安装密钥可重新下载本阶段签发的设备配置，无需让已有连接失效。旧设备在明确选择替换前继续使用旧凭证。密钥更换或恢复到新安装后，必要时重新签发。回退时排空回执、保留新增列和账本。备份格式 7 能读取旧格式，恢复前核对快照之后的新订单与流量。

Validate a backup first. Migration 011 adds nullable issuance nonces and indexes. Rehearse index builds during a maintenance window. Preserve the installation secret to download an existing D profile again. Legacy profiles remain valid until explicitly replaced. Restore format 7 with current tools. Drain receipts before rollback and reconcile newer orders and usage. The QR opens sign-in and contains no secret. Import the live Mihomo file for six-hour provider refreshes. Static files require another download.
