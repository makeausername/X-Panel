# K1–K10 · 体验与性能验收 / Experience and performance

基线为 X-Panel 8393062，对照 SSP e239c5fd 的快速配置和 XNode d1976bc 的同步与回执行为。运行、构建和测试均不依赖对照仓库。沿用 [长期订阅](../contracts/i-v1.md) 和 [运营契约](../contracts/j-v1.md)，变更和回退见 [K 契约](../contracts/k-v1.md)。

## K1、K4–K6 · 本机数据库 / Local database

PostgreSQL 17.12，合成 1,000 个账号、100 台节点、100,000 张回执，热点账号另加 10,000 张。下表为预热后 5 次 SQL 执行时间中位数，单位毫秒。缓存、计划、分布与硬件会影响结果。整点之间的首尾部分仍查明细。

| 查询 / Query | 基线 / Before | K |
| --- | ---: | ---: |
| 准入，100 条 | 0.881 | 0.448 |
| 准入，10,100 条 | 30.573 | 1.842 |
| 当期计量，10,100 条 | 26.621 | 1.621 |
| 按日历史，10,100 条 | 13.451 | 0.556 |
| 同步清单，1,000 人 | 326.204 | 31.037 |

在隔离验证实例运行 `node tests/scale.mjs`。验证重复升级、原始与计费字节、跨小时和同小时边界、一字节 0.33 倍上传、上海、加德满都、纽约的逐日对账。节点同步保留周期全量校正。变更版本是保守的全局标记，活跃计费时仍可能刷新多台节点。达到原生档案上限时优先保留仍符合权限的已分配档案。后台分别显示已分配数量与超量提示。

## K2–K3、K9 · 操作路径 / Workflows

- 用户首页直接复制、唤起或扫码。高级设置保留系统、客户端、协议、节点、档案与下载。链接不因本次升级轮换。限时复验与长期刷新分别测试。
- 登录后按菜单读取，订阅页不加载工单、邀请、支付和逐笔流水。节点区可见时刷新状态，后台备份处理中和订单处理中临时加快刷新。管理端按角色保留入口。品牌和装修分别测试。官网缓存发布版本和页面壳，价格与服务状态仍实时读取。
- 覆盖前后台中英文、手机与桌面、三套官网、套餐多周期、注册与选购交接、邀请、续费、退款、账户隔离、停用、重置和恢复。支付与邮件仅接口和替身。

## K7–K8 · 传输 / Transfer

本机设置 `XP_LONG_STREAM=1` 后运行 `go test -tags=nomsgpack -count=1 -v ./node -run TestStreamRoundTrips`。每组传输 1 GiB，使用内存管道、真实节点缓冲和回执文件、回环 HTTP 模拟面板。逐块比较内容，核对已确认字节和零积压。

| 模式 / Mode | 面板请求 | 随下一笔确认 | 秒 |
| --- | ---: | ---: | ---: |
| 单笔确认 | 8,194 | 0 | 15.86 |
| 连续传输合并确认 | 4,098 | 4,096 | 10.87 |

空闲或短流仍立即确认。网络中断后仅凭原回执重放，未决写入保留标记。账号跨节点共享最多 32 批、8 MiB 原始在途上限，并受剩余计费额度及节点容量约束。另用双节点、实际数据库、受控 TCP 和 UDP 回环检查访问、限额、重启和计费。

## K10 · 验收边界 / Scope

本地备份格式 14 保留新增节点字段，独立恢复重建统计并核对当前账期。测试机升级顺序为核对同一提交 CI、验证加密备份还原、面板、节点、业务复查。部署结果按该次发布单独记录，禁止写入服务器和账号凭据。

Local SQL medians and synthetic loopback measurements do not establish public throughput, operating capacity, physical client compatibility or production readiness. Check sustained load, p95 latency, lock waits, disk and memory usage, real payment and mail providers and long-running stability separately before sale.
