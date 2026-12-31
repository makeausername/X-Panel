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

## English

Use develop for integration. Keep main stable. Push and pull request checks use temporary runners and synthetic data. No deployment, release, registry push or persistent credentials are part of this stage. The local sandbox must stay isolated. External integrations and server trials require a separate decision.
