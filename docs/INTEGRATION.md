# C4–C8 · 隔离测试 / Integration lab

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

C9 升级先构建并启动新节点，验证旧面板同步后再切换面板。新增设备摘要列为空时可读旧凭据。首次签发设备配置会废止原共用配置。回退优先恢复匹配版本的程序，保留新增列和流水，旧面板不能使用设备独立配置，须重新签发。不要直接覆盖业务库。

仅在后台确认撤销或重置身份后，将新接入码从受保护的标准输入传给 `node.sh reenroll`，参数与 start 相同。保留节点 ID、历史和待确认批次。检查旧身份失效、探针与同步版本。接入失败重新申请，普通重启不得更换身份。

Upgrade the node first. Keep the additive device column, ledger and previous images. Legacy shared access ends on first device issue. An older panel needs replacement profiles. After an intentional identity reset only, supply a fresh enrollment code on protected stdin to `node.sh reenroll` with the same arguments as start. Verify synchronization, probe and pending receipts. Request a fresh code if interrupted.

若更新失败，停止新探针和节点，切回已保存的 C3 源码与镜像，使用原参数执行 C3 安装并核对身份。C3 会关闭注册与支付。原目录和数据库保留，禁止覆盖回退后新增的业务数据。下次重新启用前复核 integration 目录与运行凭据。

On failure stop the new probe and node, restore the pinned C3 source and image, rerun C3 with the original arguments and verify identities. C3 closes registration and payments. Preserve the database and the integration directory. Review credentials before reactivation. Never overwrite new business data.

## 体验 / Exercise

1. 所有者开启注册和支付，创建套餐。用户管理中为合成邮箱签发验证码，前台注册。Enable registration and payments. Create a plan. Issue a code for an @example.invalid address in Users. Register in the portal.
2. 后台发卡，用户兑换后以余额支付。添加设备，生成 HTTPS 配置，下载 1 MiB 后核对用量。Issue a gift card, redeem it and pay from the wallet. Register a device, generate a profile and verify a 1 MiB transfer against usage.
3. 续费后申请退续费单，再由财务审核。核对余额、到期日与原始用量。Renew, request a refund of the renewal and approve it. Check balance, expiry and usage.
4. 分别检查心跳、外部 HTTPS 探测、维护与恢复。Monitor heartbeat, external HTTPS reachability and maintenance separately. No third-party traffic is forwarded.

## 灾备与外部接口 / Recovery and providers

drill.sh 只创建加密数据库逻辑备份，并在无网络、临时内存卷里恢复验证。压缩备份上限 128 MiB。演练目录权限 0700，初始密钥与密文在同一目录，需另行分开托管。导入外部机器时通过受控通道传送，保留权限，运行 verify 代替 save。演练不覆盖原库，不含证书、实例密钥和应用程序。恢复上线前仍需按原角色重新授权并撤销旧会话。

The drill encrypts a bounded PostgreSQL dump (128 MiB compressed) and restores to an isolated temporary database without networking. Separate the key from the archive for retention. To repeat on another host, transfer both securely and use verify instead of save. A data drill does not recover TLS, application secrets or roles. Reapply grants and invalidate sessions before any live recovery.

[Provider ports](../server/channels/ports.go) 定义发信、支付意图、验签、查单、退款与授权获取接口。实际实现必须校验时间窗、签名和商户信息，按事件与交易去重。第三方凭证、外部回调、商用签发、手机实机、完整异机接管及长期稳定性须另验。External providers are unconfigured. Independent tests are required for provider signatures, replay handling, physical devices, commercial issuance, failover and long-term stability.
