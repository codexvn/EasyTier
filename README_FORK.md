# EasyTier fork 工作分支说明

这个 fork 用于承载 EasyTier 上游功能合入前的开发与验证分支。`main` 分支保持跟随上游，不直接承载自定义修改；每个功能或修复放在独立分支中，通过 Pull Request 或移植提交贡献给上游。

## 分支状态

| 分支 | 当前状态 | 说明 |
| --- | --- | --- |
| [`main`](https://github.com/codexvn/EasyTier/tree/main) | 跟随上游 | 未加入自定义修改。 |
| [`feat/member-suspend`](https://github.com/codexvn/EasyTier/tree/feat/member-suspend) | 功能完成，已提交上游 PR #2852 | 为集中式网络提供成员临时挂起与恢复能力。 |
| [`feat/network-advanced-defaults`](https://github.com/codexvn/EasyTier/tree/feat/network-advanced-defaults) | 功能开发完成，待整理 PR | 为集中式网络增加网络级高级配置默认值和成员继承模型。 |
| [`feat/member-peer-override`](https://github.com/codexvn/EasyTier/tree/feat/member-peer-override) | 功能开发完成，关联上游 Issue #3077 | 为集中式网络增加成员级初始节点（`peer_urls_override`）覆盖能力，支持按成员指定独立初始节点或 Standalone 模式。 |
| [`fix/smoltcp-tcp-buffer`](https://github.com/codexvn/EasyTier/tree/fix/smoltcp-tcp-buffer) | 修复完成 | 将 no-tun 代理栈 smoltcp 的 TCP socket 读写缓冲从 16 KB 提升到 128 KB，消除高 RTT 吞吐瓶颈。 |
| [`main-fix`](https://github.com/codexvn/EasyTier/tree/main-fix) | 个人集成分支（基于 `v2.7.2`） | 合入上述尚未合入上游的功能与修复，并配置完整非 macOS 自动构建矩阵与 `quick` 构建工作流。 |

### 已由上游合入并清理的历史分支

- `fix/quic-multi-interface`：上游 `v2.7.2` 已通过 PR #3039（`49db509a`）合入同类修复，分支已删除。
- `fix/peer-conn-queue-capacity`：上游 `v2.7.2` 已通过 PR #2868（`c22a83b9`）改为按网络共享发送队列（每连接 32 专属 + 480 全网共享，并带陈旧包过期丢弃），分支已删除。

## 分支修改内容

### `feat/member-suspend`

该分支为集中式网络增加成员临时挂起功能（对应上游 Issue #2836 / PR #2852）。挂起的成员不再进入编译输出，对应设备会停止网络实例；但成员记录、手工或已分配地址、主机名覆盖、配置覆盖、凭证和 ACL 引用都保留，恢复时重新发布原配置。

实现要点：

- `NetworkMemberIntent` 增加 `enabled` 字段，数据库迁移（`m20261115_000011_member_enabled`）向后兼容，已有成员默认为启用；
- 编译器仍对挂起成员执行地址分配和 ACL 校验，地址保持占用，不能被新成员取得；
- 挂起成员持久化时回退到已存储的分配结果，启用成员缺失于编译输出时显式报错；
- `PATCH /networks/{id}/members/{device}` 支持 `enabled`，Web 网络详情提供挂起和恢复操作；
- 挂起成员与启用成员走相同的配置校验，防止挂起期间写入非法覆盖阻塞恢复；网络列表和详情不再统计挂起成员。

### `feat/network-advanced-defaults`

该分支为集中式网络增加网络级高级配置默认值（数据库迁移 `m20261118_000012_network_config_defaults`）。网络可以维护一份稀疏配置补丁，所有成员继承这份默认值；补丁模型区分未设置、显式 false、显式空列表和恢复为核心默认值四种状态，避免把“显式关闭”误当作“未设置”。

实现要点：

- 新增 `NetworkConfigPatch` 与字段枚举，仅开放成员编辑器可配置的字段；VPN Portal 客户端和密钥仍归成员所有；
- 临时凭证与中央身份字段在合并后重新写回，防止成员覆盖网络身份或认证信息；
- 设置页新增 Advanced Defaults 区域，支持单独保存；
- 服务端 reset 会填充当前核心默认值，并把等于核心默认值的成员字段标记为继承；
- 旧成员快照原样保留，成员代理网段凭证读取合并后的有效值。

### `feat/member-peer-override`

该分支为集中式网络增加成员级初始节点覆盖功能（对应上游 Issue #3077，数据库迁移 `m20261226_000013_member_peer_urls_override`）。每个成员可独立选择继承网络级初始节点（`null`）、覆盖为独立初始节点列表（`Manual`），或留空以独立模式运行（`Standalone`），不改动 `easytier-core` 与下发协议。

实现要点：

- `NetworkMemberIntent` 增加 `peer_urls_override: Option<Vec<String>>`，已有成员迁移后默认 `NULL`（继承网络设置）；
- 编译器优先按成员覆盖改写 `networking_method`、`public_server_url`、`peer_urls`、`peers` 并复用 URL 校验与去重排序，覆盖在网络默认值与成员高级配置之前写入并受核心身份字段保护；
- 网络级与成员级统一执行 DERP + 临时凭证互斥约束；
- `PATCH /networks/{id}/members/{device}` 支持三态更新（缺省不变、`null` 恢复继承、数组覆盖），成员编辑「常规设置」提供开关与 `UrlListInput` 编辑器。

### `fix/smoltcp-tcp-buffer`

提交：`c3577daa fix(gateway): raise smoltcp TCP proxy buffers 16KB -> 128KB`

`SmolTcpStack` 原先为每条 TCP socket 仅分配 16 KB 读写缓冲，导致 no-tun 代理节点在高 RTT 链路（如 ~95 ms）下单流 TCP 吞吐受限于 ~1.3 Mbit/s。本修复将其调整为 128 KB，与数据面栈缓冲保持一致。

### `main-fix`

个人集成分支，不是上游贡献分支。当前基于上游 `v2.7.2`（`2d5d1c9e`），包含：

- `feat/member-suspend`、`feat/network-advanced-defaults` 与 `feat/member-peer-override`（已适配 `v2.7.2` 的 DERP 网络校验、UUID machine ID、异步 `authed_user_id`、SeaORM 2.0 及官方 UDP FEC 词条）；
- `fix/smoltcp-tcp-buffer`；
- `Cargo.toml` 中的 `[profile.quick]` 及 `.github/workflows/quick.yml`；
- 完整非 macOS 自动构建矩阵配置（`core.yml`、`gui.yml`、`mobile.yml`、`test.yml` 在 push `main-fix` 时全量触发并排除 macOS 签名步骤）。

## 维护策略

- `main` 仅跟随上游，不直接提交自定义功能；
- 每个功能或修复先在独立分支开发和验证；
- 优先向上游提交 PR，减少长期维护成本；
- `main-fix` 仅在个人环境需要提前组合多个未合入功能时更新；
- 上游合入后，对应功能分支停止维护并清理。
