# G / 原生入口 · Native listeners

仅用于已授权的独立测试节点。先升级面板并验证数据库还原，保留原节点镜像、身份和数据，确认没有未结算的传输。按已有测试安装说明执行 node.sh build 后，以 root 执行以下命令。保持其余域名和提交参数不变。

Use a dedicated test node only. Upgrade the panel after validating a restore. Preserve the previous image, identity and data. Check for pending transfers. After the existing node.sh build step run the following as root, keeping the same hosts and revision.

```sh
python3 -B deploy/stage/runtime.py install
export XP_NATIVE=1
```

- 继续执行原 node.sh start、status。每次升级都显式设置 XP_NATIVE。脚本复核两个压缩包与可执行文件的 SHA-256。只读挂载，缺件或文件被改写时停止。测试节点只增加 TCP 8443 和 8444。没有公开 UDP 端口。内置 WS 入口保留。
- Continue with node.sh start and status. Set XP_NATIVE explicitly on each upgrade. Verify both the archives and the installed binaries using the pinned SHA-256 values. The read-only mount requires both binaries. Keep the built-in WS entry. Only TCP 8443 and 8444 are added. There is no public UDP port.
- [Xray 26.12.31](https://github.com/XTLS/Xray-core/releases/tag/v26.12.31) 处理 TCP 8443。[sing-box 1.14.13](https://github.com/SagerNet/sing-box/releases/tag/v1.14.13) 处理 Mihomo 的 TCP 8444，参见 [兼容说明](https://github.com/MetaCubeX/Meta-Docs/blob/main/docs/config/proxies/tls.en.md)。安装器从上游单独取得二进制，商业交付前另行核对许可、署名和源码提供义务。
- Xray serves TCP 8443. Mihomo and provider profiles use sing-box on TCP 8444. Both are separate upstream downloads. Review redistribution terms, attribution and source obligations before packaging for sale.
- 后台显示同步状态。密钥由节点生成，保留数据目录内的 native.identity。每次变更先预检再启动，每个内核最多保留两个旧进程，最长排空 15 分钟，空闲连接超时 5 分钟。0.9.0 按各内核确认的设备集合分别下发，0.8.0 沿用双核确认。上限为每节点 2048 台有效设备，超限暂停新原生订阅。撤销后每笔授权重新检查，切勿导出日志中的请求体。
- Check synchronization in the admin UI. Preserve native.identity in the protected node data directory. New configurations must validate before activation. Each engine can drain two generations for up to 15 minutes with a five-minute idle timeout. Version 0.9.0 confirms each engine separately. Version 0.8.0 requires both engines. Above 2048 eligible devices per node native subscriptions are withheld. Revocation is checked at each grant. Keep request bodies out of logs.
- 仅测试已配置 HTTPS 服务。UDP 只接受 1 至 1200 字节的内部回显，udp.test 或文档保留地址 192.0.2.1 的 5300 端口均映射到进程内回环服务。恢复时先将 XP_NATIVE 设为 0 并重新执行 start，核查 WS、积压和账本。保留 F 面板的权限校验。禁用等级限制并核对新增交易前不得回退旧面板。
- Test configured HTTPS services only. UDP accepts 1–1200 bytes at udp.test or 192.0.2.1 port 5300, both handled by the local echo responder. For rollback set XP_NATIVE to 0 and run start again. Check WS, backlog and ledger. Retain the upgraded panel until access restrictions and intervening transactions have been reconciled.
