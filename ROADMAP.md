# Mio Roadmap

本文档记录 Mio（`main` 分支）在**彻底移除 Electron、全面切换至 Tauri 2 + `miod` 运行时**并完成编辑器优先架构瘦身后的当前状态、已完成里程碑与后续演进计划。更多背景参见 [README.md](README.md)、[中文说明](docs/readme/README.zh-CN.md) 与 [Tauri 2 桌面端实现说明](tauri/README.md)。

---

## 当前架构状态

- **桌面端唯一运行时**：Mio 桌面端完全运行在 **Tauri 2**（Rust 原生壳 + Windows WebView2 / macOS WKWebView / Linux WebKitGTK）与 **`miod`**（Node 24 运行时）之上。
- **零 Electron 依赖**：旧 Electron 主进程入口、Preload 桥接层、`electron-vite`、`electron-builder` 及旧 Electron E2E/CI 工作流已全部移除；`check:runtime-electron-ratchet` 保持 **0 `electron` 引用**，`package.json` 与 `pnpm-lock.yaml` 不再包含任何 `electron` 运行依赖。
- **编辑器优先瘦身**：已通过 Wave 1–7 清理移除非核心云端单仓、旧版任务看板 / Workbench / 自动化 UI、语音听写与移动端模拟器后端及残留打包依赖，聚焦本地与远端并行 Agent 编码工作台。
- **跨平台构建链路**：`pnpm dev` / `pnpm run dev:tauri` 启动 Tauri 2 开发壳，`pnpm run build:tauri` 生成桌面安装包（Windows `x64` MSI 与 NSIS `.exe` 已完整构建验证）。

---

## 已完成里程碑 (Completed)

### 1. Tauri 2 桌面端完全替代 Electron

- 迁移桌面契约至 `src/shared/desktop-api/`，渲染层统一通过 `window.api` 与 Tauri 原生桥及 `miod` RPC 通信。
- 完成 `miod` 独立打包、桌面端单实例接管、进程守护、平滑重启以及 Windows MSI / NSIS 安装包构建（`pnpm run build:tauri`）。
- 接入全仓格式化、Lint、类型检查、Ratchet（含 `runtime-electron`、`main-sync-fs`、`main-blocking-helper`、`legacy-relay-fence`、`path-literal` 等）、本地化校验、可靠性门禁与 Rust 单元测试。

### 2. Rust 原生能力与性能下沉

- **本地工作区能力下沉**：将本地文件 I/O、目录枚举与文件内容检索（`filesystem_io.rs`、`filesystem_search.rs`）、外部编辑器拉起（`external_editor.rs`）以及本地 Git 状态/Diff 检视（`git_inspection.rs`）下沉至 Rust 原生层。
- **原生桌面交互 Parity**：系统托盘（Tray）、File/Edit/View/Window/Help 本地化菜单与动态快捷键提示、窗口几何与最大化状态持久化、Keep-Awake 防休眠、Windows 提权重启（`mio-administrator-restart.exe`）、Crashpad Minidump + `ProcessFailed` 崩溃捕获报告。
- **嵌入式浏览器与安全文档预览**：基于 Tauri 子 WebView 实现导航/缩放/查找/下载兜底、本地证书异常放行、`grant-scoped` 本地文档预览（下载拦截 + 外链确认）以及快捷键跨 WebView 路由。

### 3. OpenIDEA 编辑器增强与本地终端扩展

- 重构为编辑器优先的 JetBrains 风格布局，集成 OpenIDEA DAP 调试器发现与协议适配（`debug_adapters.rs` / `debug_dap.rs`）、LSP 代码导航与降级索引（`code_lsp.rs` / `code_nav_fallback.rs`）以及 JetBrains 风格文件树图标与缩进线。
- 集成 Windows/POSIX 原生 **Niubash** Shell 支持（参见 [NIUBASH.md](NIUBASH.md)）。

---

## 近期计划 (Near-Term)

1. **macOS 与 Linux Tauri 2 实机验收与签名发布**
   - 补齐 macOS `NSPasteboard` 文件剪贴板读写、菜单修饰键（Shift/Option/Ctrl 点击检查更新）Cocoa 绑定、`caffeinate` 实机测试及缩放比例下交通灯位置自适应与视觉验收。
   - 补齐 Linux `systemd-inhibit`、系统托盘图标事件及包格式更新失败恢复流程的实机验证。
   - 完善生产环境签名证书与 `.github/workflows/tauri-release.yml` 自动更新发布链路。
2. **移动端伴侣（Mio Mobile）与配对体验完善**
   - 持续完善移动端伴侣在 Tauri 2 + `miod` 架构下的配对、远程终端与 Diff 浏览体验。
3. **浏览器子视图跨分区 Cookie 隔离增强**
   - 跟进上游 Tauri / WRY 在 Windows 平台对每子视图独立 `UserDataFolder` / Cookie Jar 的支持，消除当前 Windows 子 WebView 共享 Cookie Jar 的限制。
4. **远端工作区与 SSH 能力补全**
   - 为 Workspace Space 磁盘占用分析增加 SSH/远端运行时 RPC 支持（当前仅本地与缓存视图可用）。
   - 为系统 OpenSSH 降级通道补齐远端目录下载能力（目前目录递归下载依赖激活的 SSH2/SFTP 传输）。
5. **Tauri 隐藏窗口自动化 UI 回归纳入 CI**
   - 将 [tauri/scripts](tauri/scripts) 下的隐藏窗口 Playwright CDP 烟测体系逐步收敛为跨平台自动回归套件。

---

## 中长期方向 (Future)

- **Tauri 体系下的插件隔离深化**：增强声明式 UI 与第三方插件面板在 Tauri 运行时下的权限收敛与性能隔离。
- **跨节点算力调度与多模型路由**：结合各远端 SSH / WSL / 按需工作区环境节点的实时额度与在线状态，自动调度最合适的执行节点。
