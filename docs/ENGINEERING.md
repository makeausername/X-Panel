# B 阶段工程化验收 / Engineering checks

私有仓库 [makeausername/X-Panel](https://github.com/makeausername/X-Panel/tree/develop) 已接收本地 14 个提交，A8 基线为 `8538ea8`。本阶段只向 develop 推送并运行临时 CI。不合并 main，不发布安装包或镜像，不接入服务器。

| 编号 | 交付与判定 |
| --- | --- |
| B1 | 核对私有性、历史、敏感文件、分支、Actions 权限和保护能力。记录平台限制 |
| B2 | 推送及拉取请求自动检查 Go 格式、测试、竞态、前端类型、双语、构建与 Linux 二进制 |
| B3 | 用临时 PostgreSQL 运行接口、节点与探针、双语浏览器、装修、安装和加密备份恢复回归 |
| B4 | 审查锁文件、版本来源、依赖漏洞与许可证，记录再分发待办，跟踪升级 |
| B5 | 容器内构建全部组件，验证非特权用户、官网静态产物、健康、同步和持久化，清理临时资源 |
| B6 | 保护本地模式，增加隔离 HTTPS 测试配置、预检及失败用例，区分模拟能力与待联调功能 |

进入 C 前另行准备专用服务器、域名、节点和渠道沙箱。真实支付、授权、邮件、跨主机通信、外网证书和灾备留待 C。代码和日志不得携带测试凭证。

## B6 接口边界

`XP_MODE=rehearsal` 为独立 HTTPS 演练。使用回环监听、固定域名、证书和专用数据库。预检只读，迁移使用独立账号。仅允许所有者初始化、登录、退出和装修操作，写入要求原有 X-Panel 请求头及完全匹配的 Origin。禁用本地模拟支付、收件箱、授权、节点同步与后台任务。保留 `XP_LOCAL=1` 的本机接口，配置冲突拒绝启动。回退时停止演练进程，保留独立库调查，原体验库和服务无需切换。详见 [接口](../contracts/openapi.yaml)。

## 仓库与检查

- [自动检查](../.github/workflows/verify.yml) 在推送到 develop、main 或面向两者的拉取请求时运行。Actions 只读源码，官方步骤锁定提交，运行器为临时 Ubuntu 24.04。main 尚在规划基线，默认分支的手动触发入口要等工作流进入 main 后才能使用。查看 [develop 的运行结果](https://github.com/makeausername/X-Panel/actions?query=branch%3Adevelop)，核对 SHA，不以早期绿灯替代最新结果。
- 私有仓库查询分支保护、规则集均返回 403，平台提示升级套餐。没有改为公开或开通付费服务。[本地防误推钩子](../deploy/hooks/pre-push) 针对本项目常用 HTTPS 和 SSH 地址，拒绝推送 main、删除 develop 和非快进更新 develop。新克隆不会自动安装。若没有自定义 hooksPath 或已有同名钩子，可复制该文件到本仓库 .git/hooks 并赋予执行权限。它不能限制网页、其他克隆或绕过本地钩子的客户端。服务端保护待权限可用后单独启用。
- 提交历史检查覆盖首次接收的 14 个提交和 231 个文件对象。后续 CI 检查当前跟踪文件中的敏感路径与常见凭证格式，忽略目录不能替代人工复核。未提交环境文件、证书或测试快照。PR 评审时检查依赖差异、协议兼容、回退及迁移记录。
- 本轮兼容基线为面板 0.3.0、节点报告 0.2.0、同提交探针、同步接口 v1、数据库脚本 001 至 006。CI 重新编译全部组件并输出摘要，不上传二进制或镜像。测试时先准备数据库和面板，再启用节点与探针。真实升级顺序及异版本兼容仍需 C 阶段验证。

## 依赖与构建

| 检查 | 策略 |
| --- | --- |
| Go | 工具链 1.26.12。运行 go mod verify、格式、vet、竞态测试、Linux amd64 编译与 govulncheck v1.11.0。1.26.4 初扫报告 22 项可达标准库告警，升级后重新扫描 |
| 官网与前后台 | Node.js 24.15.0、npm ci 复现锁文件、类型检查、双语键核对和正式构建。npm audit 包含构建依赖，中等及以上阻断，服务报错也失败 |
| npm 许可 | [检查脚本](../tests/dependencies.mjs) 核对 405 条锁记录、官方源、完整性及精确版本。26 条 sharp 相关 LGPL 和 lightningcss 相关 MPL 例外仅限开发构建依赖。保留 svgo 范围内的 css-select、css-what 和 domutils 补丁覆盖，待上游更新后复测移除 |
| Go 许可 | [文件摘要清单](../contracts/go-licenses.json) 记录 Linux 运行构建中 25 个模块，初筛 MIT 类 17、BSD 类 6、Apache 类 2。新增模块、版本或许可文件变化需要核查原文后在本地用 `node tests/dependencies.mjs --record` 更新清单并审查差异 |
| 容器 | Node、Go、PostgreSQL 镜像均锁定多平台摘要。应用镜像使用 scratch、静态 Go 程序和已构建页面，不含 npm 构建目录。应用服务使用只读根目录、非 root、移除 capabilities，PostgreSQL 不发布端口。验证数据库写入、重启、再次心跳和探针，结束清理 CI 卷 |

依赖审查随代码推送运行，不依赖 GitHub 付费扫描。升级时同步更新版本、镜像摘要、锁文件和清单。此次是工程初筛，发售前仍需核查最终分发包的许可证全文、署名、嵌入资源和镜像组件，保留公告并完成独立审批。

## 复验与隔离

1. 使用 README 中的版本，在干净工作区执行 `npm ci`、`npm run build`、`node tests/locales.mjs`、`go mod download`、`go mod verify`、`node tests/dependencies.mjs`、`npm audit --audit-level=moderate` 和 `go run golang.org/x/vuln/cmd/govulncheck@v1.11.0 -tags=nomsgpack ./...`。
2. [集成用例](../tests/ci.sh) 按顺序运行交易和节点接口、浏览器、装修、加密恢复及空库初始化。首轮 CI 大量写请求命中 120 次每分钟限流。分组重启并复用测试库后保留原限制，验证跨进程持久化。CI 专用脚本仅在临时运行器执行。本机常规回归见 [0.3 记录](LOCAL-03.md#retest)。
3. Windows 上执行 `go build -tags=nomsgpack -o .local/rehearsal.exe ./server`，Linux 使用 `.local/rehearsal`。再运行 `node tests/rehearsal.mjs`。需要 OpenSSL，Windows 使用 Git for Windows 附带的程序。临时证书仅用于测试客户端进程，不导入系统。测试独占回环端口 18443、55839，使用不同于日常实例的临时目录。结束停止进程并删除测试密钥，本机遗留的合成数据库目录按需清理。
4. 演练只接受 `XP_MODE=rehearsal`、`XP_ORIGIN=https://panel.example.test:18443` 这类带显式高端口的域名、`XP_STAGE_PG_PORT` 和绝对路径 `XP_STAGE_DIR`。固定数据库 xpanel_rehearsal 仅通过回环 TCP 访问。迁移进程用 xp_migrate.txt 执行 `--migrate`。运行进程仅需 xp_runtime.txt、setup.txt、tls.crt、tls.key，先执行 `--preflight` 再无参数启动。两角色应分开注入。密码与安装码分别使用独立 32 字节随机值的小写十六进制文本，私密文件权限仅所有者可读写，Windows 用账户 ACL。证书需符合域名且在有效期内。错误配置或越权角色应使检查失败。
5. [Docker 验证](../tests/containers.sh) 依赖临时 Compose 项目。仅测试用镜像，无远端推送。原本机体验实例不会随构建自动升级。C 阶段前不使用此配置面向公网。

## English

Use develop for integration. Keep main stable. Push and pull request checks use temporary runners and synthetic data. No deployment, release, registry push or persistent credentials are part of this stage. The local sandbox must stay isolated. External integrations and server trials require a separate decision.

- GitHub denied server-side branch protection for this private repository under the current plan. The optional local pre-push hook blocks direct main updates and destructive develop pushes on this checkout only. Check the exact commit on the Actions page before merging.
- The workflow checks the npm lock, module integrity, license changes, npm audit, govulncheck, Go race tests, typed web builds, Chromium, PostgreSQL recovery and an isolated Docker restart. Build assets are temporary. Review license texts and notices separately before redistribution.
- To reproduce HTTPS validation after the web build, compile with `go build -tags=nomsgpack -o .local/rehearsal ./server` (append .exe to the output path on Windows), then run `node tests/rehearsal.mjs`. The fixture requires OpenSSL and unused loopback ports 18443 and 55839. It creates separate migration and runtime users, verifies certificate names and secure cookies, and shuts down the test processes.
- For the rehearsal profile use XP_MODE=rehearsal, an HTTPS domain with an explicit unprivileged port in XP_ORIGIN, an absolute XP_STAGE_DIR and a local XP_STAGE_PG_PORT. Use only the isolated xpanel_rehearsal database. Run --migrate with the xp_migrate identity, then --preflight and the server with xp_runtime. Keep migration credentials out of the runtime directory. No public listener, payments, simulated mailbox or remote agent enrollment are enabled in this profile.
