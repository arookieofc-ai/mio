# Core、Enterprise 功能矩阵与实施计划

状态为产品与架构草案。

## 决策摘要

Orca 保留一个代码仓和一个桌面客户端，按 Core、Enterprise 两层权益组织产品。Core 提供完整的本地开发闭环和个人高级能力。Enterprise 面向组织治理、托管、审计和规模化部署。

企业能力的收费边界放在云端控制面、组织策略和托管服务。客户端的界面隐藏和本地开关只承担体验职责。

## 分层原则

| 原则                    | 约束                                                          |
| ----------------------- | ------------------------------------------------------------- |
| 核心闭环完整            | Core 用户可以完成本地代码修改、运行、审查和提交               |
| 个人效率保持在 Core     | 远端运行、移动接入、浏览器和个人自动化随 Core 提供            |
| 组织价值进入 Enterprise | 权限、审计、统一策略、共享资源、设备和更新管理归入 Enterprise |
| 单一客户端              | 两层权益共享同一个桌面客户端和 CLI，避免分叉维护              |
| 服务端强制授权          | 云服务、Relay、Connector 和组织 API 必须在服务端验证能力      |
| 默认渐进暴露            | Core 默认只展示核心开发入口，其他模块按需启用                 |
| 开源边界清晰            | 本地开发能力保持可用，企业价值集中在托管能力和控制面          |

## 功能矩阵

符号含义为 `●` 包含，`○` 可作为受限能力，`—` 不在该层承诺。

| 功能域                               | Core | Enterprise | 当前仓库对应区域                                                                                    |
| ------------------------------------ | ---- | ---------- | --------------------------------------------------------------------------------------------------- |
| 本地工作区、文件树、编辑器、终端     | ●    | ●          | `src/renderer/src/components/editor`、`src/main/filesystem`、`src/main/pty`                         |
| Native Chat 和常用 CLI Agent         | ●    | ●          | `src/main/native-chat`、`src/shared/agent-session`、`src/cli`                                       |
| Git、Diff、提交和 Pull Request 审查  | ●    | ●          | `src/main/git`、`src/main/source-control`、`src/renderer/src/components/diff-comments`              |
| 基础 Worktree                        | ●    | ●          | `src/main/workspaces`、`src/shared/worktree`                                                        |
| 本地插件和主题                       | ●    | ●          | `src/main/plugins`、`src/renderer/src/components/plugins`                                           |
| 远端运行时和 SSH 主机                | ●    | ●          | `src/main/ssh`、`src/main/managed-server`、`src/shared/remote-runtime`                              |
| 多主机运行时管理                     | ●    | ●          | `runtimeEnvironments.*` RPC、主机目录和配对模块                                                     |
| Mobile Relay 和移动端接入            | ●    | ●          | `mobile`、`src/main/runtime/mobile-cloud-relay`、`cloud/apps/relay`                                 |
| Artifacts 发布和共享                 | ●    | ●          | `src/main/artifacts`、`src/renderer/src/components/artifacts`                                       |
| Browser Use                          | ●    | ●          | `src/main/browser`、`src/renderer/src/components/browser-pane`                                      |
| Computer Use                         | ●    | ●          | `src/main/computer`、`src/renderer/src/components/settings/computer-use`                            |
| 个人 Automations 和定时任务          | ●    | ●          | `src/main/automations`、`src/renderer/src/components/automations`                                   |
| Orchestration 和多 Agent 协作        | ●    | ●          | `src/main/runtime/orchestration`、`src/renderer/src/components/orchestration-crew`                  |
| 个人 Bot                             | ●    | ●          | `src/main/bots`、`src/renderer/src/components/bots`                                                 |
| 共享 Bot、审批和组织级访问           | —    | ●          | Bot RPC、Connector Cloud 和组织策略                                                                 |
| Slack、Linear、GitHub、Jira 连接器   | ●    | ●          | `src/main/connector-cloud`、`src/main/linear`、`src/main/jira`、`cloud/packages/connector-contract` |
| GitLab、Bitbucket 和其他代码托管集成 | ●    | ●          | `src/main/gitlab`、`src/main/bitbucket`、Hosted Review RPC                                          |
| 多 Provider 账号和用量查看           | ●    | ●          | `src/main/claude-accounts`、`src/main/codex-accounts`、`src/main/usage`                             |
| 组织成员、角色和组织切换             | —    | ●          | `src/main/mio-profiles/cloud-org`、云控制面                                                         |
| SSO、SCIM 和身份生命周期             | —    | ●          | 新增企业身份服务                                                                                    |
| 团队策略和能力开关                   | —    | ●          | `src/shared/mio-profiles/mio-cloud-team-policy.ts` 已有基础                                         |
| 设备报告、版本合规和强制更新         | —    | ●          | `src/main/mio-profiles/cloud-auth`、`src/main/managed-server` 已有部分基础                          |
| 内部插件目录、必装插件和禁用插件     | ●    | ●          | `src/main/plugins/catalog`、`src/main/plugins/installation` 已有基础                                |
| 审计事件、数据保留和导出             | —    | ●          | 新增审计服务与组织控制面                                                                            |
| 配额、并发和费用归属                 | —    | ●          | 新增组织用量服务                                                                                    |
| 自托管控制面和数据驻留               | —    | ●          | `cloud/self-hosted` 当前只覆盖移动 Relay，需要扩展                                                  |
| 企业支持、SLA 和部署协助             | —    | ●          | 产品与运营能力                                                                                      |

## 现有实现与目标层的映射

当前仓库已经有几个适合成为边界的模块。

### Core 边界

以下模块构成 Orca 的本地开发闭环，应该保持在核心发行版中。

- `src/main/native-chat`
- `src/main/filesystem`
- `src/main/pty`
- `src/main/git`
- `src/main/workspaces`
- `src/shared/agent-session`
- `src/renderer/src/components/editor`
- `src/renderer/src/components/terminal-pane`

### Core 高级能力边界

以下模块继续归入 Core，依赖远端主机、云 Relay 或持续运行能力。

- `src/main/ssh`
- `src/shared/remote-runtime`
- `src/main/runtime/mobile-cloud-relay`
- `src/main/artifacts`
- `src/main/browser`
- `src/main/computer`
- `src/main/automations`
- `src/main/runtime/orchestration`

### Enterprise 边界

以下模块承载组织规模、统一策略或企业运维价值。

- `src/main/mio-profiles/cloud-auth`
- `src/main/mio-profiles/cloud-org`
- `src/main/mio-profiles/cloud-console`
- `src/main/connector-cloud`
- `src/main/managed-server`
- `cloud/apps/relay`
- `cloud/packages/connector-contract`
- `src/main/plugins/catalog`
- `src/main/plugins/installation`

这里的边界表示产品责任和授权边界。首轮实施可以继续复用现有代码，不需要马上搬迁目录。

## 授权模型

### 能力文档

在现有 `MioCloudCapabilities` 上扩展一个明确的能力文档。建议包含以下字段。

```ts
type MioProductEdition = 'core' | 'enterprise'

type MioCapabilityDocument = {
  edition: MioProductEdition
  grants: Record<string, boolean>
  orgId?: string
  policyVersion?: string
  issuedAt: number
  expiresAt?: number
}
```

能力键使用稳定的域名，例如 `remote.runtime`、`mobile.relay`、`bots.personal`、`bots.shared`、`org.audit`、`org.sso` 和 `org.selfHosted`。缺失能力应当解释为未授权，避免继续使用“缺失即允许”的模糊语义。

### 首批契约落点

| 能力键                                            | 层级       | 当前 admission 入口                                      |
| ------------------------------------------------- | ---------- | -------------------------------------------------------- |
| `bots.shared`                                     | Enterprise | `src/main/bots/bot-team-policy.ts` 在 Bot 分享动作前校验 |
| `org.management`                                  | Enterprise | `MioAccountService.selectOrg` 和云控制台 ticket 入口     |
| `org.deviceReporting`                             | Enterprise | 设备报告入口要求组织管理与设备报告 grant                 |
| `org.pluginPolicy`                                | Enterprise | 内部插件目录、必装插件和组织禁用规则入口                 |
| `org.sso`、`org.scim`、`org.audit`                | Enterprise | 已纳入契约解析与稳定拒绝语义，等待对应服务接入           |
| `org.selfHosted`                                  | Enterprise | 已纳入契约解析，等待自托管控制面服务接入                 |
| `remote.runtime`、`mobile.relay`、`bots.personal` | Core       | 已纳入契约键目录，继续由现有运行状态和团队策略控制       |

Core 边界回归会遍历全部 Enterprise capability key，确保伪造的 Enterprise grant 仍被 `edition` admission 拒绝。

新契约会优先使用 `edition` 与 `grants`。没有契约字段的旧会话继续读取现有 flag，便于滚动升级。新契约一旦存在，Enterprise 能力不会因为旧 flag 而被放行。

Cloud 返回没有契约字段时会保留 legacy 形态。已安装的显式契约会在滚动发布期间保留，旧服务响应不能把 Enterprise contract 降级成 legacy 状态。

服务器端 `mioAccount.status` 和订阅事件会附带可选的 `capabilitySummary`。它只包含 edition、声明的 grant 名称、有效期和组织绑定信息，不会暴露访问令牌。过期或组织错配状态会单独标记，声明的 grant 不代表当前可用权限。旧客户端可以忽略这个字段，旧会话会标记为 `contract: 'legacy'`，不会凭摘要获得新的 Enterprise 权限。

服务器设置页会显示 Core 或 Enterprise edition，并在契约过期或组织错配时显示停用提示。

刷新会比较契约的 edition、grant、有效期、组织绑定和策略版本。只变化 `refreshedAt` 或旧版 flag 时不会重复触发策略变更通知。

### 三层校验

1. **界面层** 负责导航、设置项和入口展示。
2. **RPC 层** 负责在本机和远端调用进入业务模块前拒绝未授权请求。
3. **服务层** 负责 Cloud API、Relay、Connector、Artifacts 和组织接口的最终授权。

本地编辑器和终端属于 Core。企业能力涉及云端数据或组织资源时，服务端必须再次检查能力文档和组织成员资格。

### 与现有团队策略的关系

`MioCloudTeamPolicy` 继续负责组织管理员的禁用、必装和版本策略。Edition 决定用户拥有的能力，Team Policy 决定组织在这些能力上的允许范围。

最终判断可以理解为以下关系。

```text
最终可用 = Edition Grant 与 Team Policy Allow 的交集
```

## 实施计划

以下时间按 2 到 3 名工程师并行工作估算，实际排期需要结合云控制面和身份服务的现状调整。

### 阶段 0 产品定义和基线

预计 1 周。

交付内容如下。

- 确认 Core 和 Enterprise 的定价假设和功能矩阵。
- 为每个功能指定唯一能力键、数据归属和服务端负责人。
- 记录当前工作树基线，避免把产品分层和已有大规模改动混在同一个提交中。
- 建立关键入口清单，包含桌面导航、CLI、RPC、Cloud API 和移动端。

验收标准是每个功能都有唯一归属层级、能力键、入口和服务端校验位置。

### 阶段 1 统一能力契约

预计 1 到 2 周。

交付内容如下。

- 扩展 `MioCloudCapabilities`，加入 edition、grants、有效期和策略版本。
- 新增共享的 capability 类型、解析器和过期处理。
- 保留现有团队 flag 的兼容读取。
- 为 RPC admission 提供统一的 capability 检查函数。
- 为未登录和自托管场景定义默认能力集合。

验收标准如下。

- Core 本地功能不依赖云登录。
- 未授权的云调用在 RPC 层得到稳定错误码。
- 能力刷新和账号切换会同步刷新界面与服务端状态。
- 旧账号和旧会话可以平滑迁移。

### 阶段 2 Core 体验与 Enterprise 边界

预计 2 到 3 周。

交付内容如下。

- 默认导航收敛到工作区、Chat、Terminal、Git 和基础设置。
- 远端运行、Mobile、Artifacts、Browser、Computer、Automations 和 Orchestration 继续作为 Core 能力提供，并通过运行状态和云服务可用性控制。
- 在 CLI 命令入口增加一致的能力错误和升级提示。
- 对 `lazy-integration-rpc-method-groups.ts` 中的企业组增加 RPC admission。
- 为高级 Core 功能保留按需加载，减少默认启动和界面负担。

验收标准如下。

- Core 用户可以独立完成本地开发闭环。
- Core 用户的远端和移动流程完整可用。
- UI 隐藏、RPC 拒绝和云服务拒绝使用同一能力键。
- 断网时本地 Core 功能继续工作，云依赖功能有明确的离线状态。

### 阶段 3 Enterprise 控制面

预计 4 到 6 周。

交付内容如下。

- 组织成员、角色和组织切换。
- SSO 与 SCIM 的账号生命周期。
- 设备报告、版本合规、更新通道和强制更新。
- 组织级插件目录、必装插件和禁用插件。
- 共享 Bot、Connector、审批和审计事件。
- 组织配额、并发限制和费用归属。
- 审计查询、导出、保留策略和管理员操作记录。
- 自托管控制面和数据驻留配置。

验收标准如下。

- 管理员可以通过控制面修改策略，并在客户端刷新后生效。
- 被禁用的能力在 UI、RPC 和服务端均不可用。
- 成员离职后，令牌、主机、Connector 和共享 Bot 权限可以按策略回收。
- 组织管理员可以查询设备、版本、插件和关键操作审计记录。

### 阶段 4 灰度和收敛

预计 2 到 3 周。

交付内容如下。

- 先对内部账号和少量 Core 用户开启能力文档。
- 对 Enterprise 组织启用策略、设备报告和审计。
- 记录能力拒绝、刷新失败、过期和回退事件。
- 清理重复的团队 flag 判断，统一到 capability resolver。
- 根据启动时间、导航使用率和云请求错误率调整默认入口。

验收标准如下。

- Core 启动性能和内存占用没有明显回归。
- 旧用户升级后工作区、账号和插件状态保持可用。
- 能力服务不可用时，Core 功能不会被连带阻断。
- Enterprise 策略变更有可追溯的审计记录。

## 发布策略

### Core

继续提供本地优先的完整开发闭环。开源构建可以默认使用 Core 能力集合。

### Enterprise

通过组织成员资格和 Enterprise 能力文档激活。企业部署可以使用托管控制面，也可以使用扩展后的自托管控制面。

## 风险与控制

| 风险                        | 控制措施                                                   |
| --------------------------- | ---------------------------------------------------------- |
| 分层导致 Core 体验被削弱    | 先保证本地开发闭环完整，再限制云端和组织能力               |
| 只做 UI 隐藏导致授权绕过    | RPC 和服务端必须有同一能力键的校验                         |
| Enterprise 分支产生维护成本 | 使用同一客户端和共享协议，企业差异放进控制面和服务端       |
| 能力刷新失败导致用户被误锁  | 保留上次有效状态，并区分 Core 和 Enterprise 的离线行为     |
| 现有团队 flag 语义不一致    | 增加兼容层，逐步迁移到正向 grants 和明确的 deny reason     |
| 自托管承诺超出现有能力      | 先把组织、身份、审计和策略服务定义清楚，再扩展 self-hosted |
| 当前工作树改动干扰分层      | 在干净基线提交能力契约，之后按阶段拆分提交                 |

## 首轮实施顺序

建议按以下顺序进入开发。

1. 提交本矩阵和能力键清单。
2. 新增共享 capability contract 和 resolver，不改变默认行为。
3. 先接入 Artifacts、Mobile Relay、Browser Use 和 Computer Use 作为试点。
4. 将现有团队禁用逻辑迁移到 resolver。
5. 接入 CLI 和 RPC admission。
6. 再开始组织控制面、SSO、SCIM 和审计服务。

这条路径可以先降低产品复杂度，再逐步建立 Enterprise 的付费和治理边界。
