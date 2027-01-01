# X-Panel C1–C3 · 安装与域名联调

[English](STAGING.en.md) · [阶段计划](ROADMAP.md#c123) · [专项验收](FEATURES.md#c123) · [接口](../contracts/openapi.yaml)

[双机联调与恢复](INTEGRATION.md) 需显式启用。以下为 C3 基线记录。本文是后续测试指南。本次只在本机和临时 CI 中验证，未连接用户服务器、修改公网解析或签发公网证书。日常体验请继续使用 [本机启动方式](../README.md)。

## 范围

- 以一台专用 Debian 13 或 12 amd64 主机为目标。建议 4 vCPU、8 GB 内存、80 GB SSD。预检下限为 2 vCPU、3000 MiB 可见内存和 6144 MiB 可用磁盘，仅供安装演练。实际构建、数据增长和备份需留出更多空间。
- 使用可审查的固定提交和完整源码，在仓库根目录运行。安装需要 root 权限、宿主机本地 Docker、正常时钟和网络。使用已安装的 Docker 时需 Engine 28+、Compose v2+ 和 Buildx。只访问本机 Docker 套接字。
- 独立的 staging 模式禁用本机模拟支付、验证码邮箱、节点同步、授权签发和后台任务。支持公开页面、已有身份登录退出、管理员首次初始化及网站装修。用户中心可达，新用户注册与真实业务留到后续联调。无需准备真实账号和支付密钥。
- 同一台主机同时只运行一套占用 TCP 80 和 443 的配置。单域名与多域名示例二选一。两种模式都不复用旧站数据。

## 安装入口

以下命令只适用于未来获准使用的隔离机器。默认模式使用 .test 域名、内部 CA 和回环地址。不会创建公共 DNS 记录。完整代码见 [系统准备](../deploy/stage/setup.sh)、[安装器](../deploy/stage/install.py) 和 [Compose](../deploy/stage/compose.yaml)。

单域名一键安装会先检查并补齐所需软件，再构建和启动服务。重复运行需使用相同参数。运行时核对凭证文件的所有者、权限及首次生成时的摘要。

```bash
sudo bash deploy/stage/setup.sh install --site shop.test
```

也可以分步执行。prepare 会安装基础软件和固定版本的 Docker 工具链。已安装 Docker 时不替换现有运行时。check 只做检查，不安装软件、创建业务库或写入凭证。

```bash
sudo bash deploy/stage/setup.sh prepare
sudo bash deploy/stage/setup.sh check --site shop.test
sudo bash deploy/stage/setup.sh install --site shop.test
sudo bash deploy/stage/setup.sh status --site shop.test
```

多域名在另一台干净环境执行。省略 portal 或 admin 时对应入口沿用官网域名。api 独立域名可不设置。

```bash
args=(--instance split --site shop.test --portal panel.shop.test --admin admin.shop.test --api api.shop.test)
sudo bash deploy/stage/setup.sh check "${args[@]}"
sudo bash deploy/stage/setup.sh install "${args[@]}"
sudo bash deploy/stage/setup.sh status "${args[@]}"
```

| 入口 | 单域名 | 分域 |
| --- | --- | --- |
| 官网 | https://shop.test/ | https://shop.test/ |
| 用户中心 | https://shop.test/dashboard | https://panel.shop.test/dashboard |
| 管理入口 | https://shop.test/admin | https://admin.shop.test/admin |
| 匿名数据 | https://shop.test/api/public/site | 官网原路径，另可访问 https://api.shop.test/api/public/site |

测试域名只在测试客户端解析到回环地址。查看证书时只在该测试进程信任对应根证书，不全局安装测试 CA，不跳过验证。以下示例对应默认实例。

```bash
sudo curl --fail --noproxy '*' --resolve shop.test:443:127.0.0.1 \
  --cacert /var/lib/xpstage-default/certs/caddy/pki/authorities/local/root.crt \
  https://shop.test/health
```

安装成功只打印安装码文件位置。首次进入管理页，在安全终端本机读取 runtime/setup.txt，填写安装码、管理员邮箱、密码并绑定验证器。妥善保管恢复码，不要粘贴到聊天、工单或日志。已有所有者时禁止再次初始化。

## 未来的公网验证

需单独授权后才可执行。准备独立域名、专用服务器、对外可达的 TCP 80/443 与系统时间同步。给每个入口配置直连 A 记录。当前只验一个固定公网 IPv4，暂不使用代理、多地址或 AAAA。测试时用实际域名替换 .test，并在每次命令中同时指定 `--public --public-ip <预期公网IPv4>`。check 解析每个域名并核对地址、NTP 和出站连接，不修改 DNS。只有 install 会启动公网监听并由 Caddy 自动管理证书。

Caddy 只将允许的域名转给面板的私有 Unix 套接字。数据库在内部网络运行，无宿主机端口。页面跳转保留查询参数，身份接口只接受所属站点的会话及同源写请求，独立 API 只提供匿名站点数据与健康检查。装修文案不会更改 TLS 路由或覆盖已配置的官网规范地址。

## 故障与恢复

| 现象 | 处理 |
| --- | --- |
| Docker 已存在、版本冲突或依赖缺失 | 核对本机守护进程、Buildx 和 Compose。安装器不会卸载原有容器软件。固定版本下架或签名密钥变化时复核并更新锁定值 |
| DNS、时间或端口检查失败 | 核对 A 记录和时间同步，确认端口归属。保留现有服务，优先换干净的测试机 |
| 构建、迁移、签发或启动中断 | 修复原因后用相同参数重试。检查 status、数据库及证书状态。首次建库本身损坏时先保留现场，不清空数据 |
| 域名、密钥或目录校验失败 | 不自动更换凭证。恢复已核对的原始文件及权限，换域名另行演练迁移。禁止直接修改域名后覆盖安装 |
| 需要停止测试 | 使用下方只停止容器的命令。实例目录、凭证、数据库及 CA 保留。回退前保留独立备份和版本记录，勿让旧程序写入新库 |

```bash
sudo docker --host unix:///var/run/docker.sock ps --filter label=com.docker.compose.project=xpstage-default
```

核对项目名及容器 ID 后，仅对目标实例执行 `sudo docker --host unix:///var/run/docker.sock stop <容器ID>`。分域示例的项目名为 xpstage-split。

数据保存在 /var/lib/xpstage-实例名，禁止上传该目录。postgres 为数据库，migration 与 runtime 分别挂载独立身份，socket 仅在网关与应用之间共享，certs 包含私钥。安装器不会自动删除实例。完整异机恢复与签名发布仍按后续阶段实施。

## 验证边界

[预检和生命周期测试](../tests/stage.py) 覆盖 DNS 模拟、真实私有 CA、单域名与分域、管理员 MFA、错误来源、配置丢失和重装。Debian 软件准备在 [两个临时基础镜像](../tests/debian.sh) 中测试，运行中的 Docker 服务在 GitHub Ubuntu 临时虚拟机上验证。真实 Debian 宿主机、防火墙、外部 DNS、公共 CA 签发和续期需要独立验收。
