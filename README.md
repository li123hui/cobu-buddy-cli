# CodeBuddy CLI Desktop Manager

本地只读的 **腾讯云 CodeBuddy CLI** 桌面会话管理器与终端一键启动器（基于 Tauri v2 + Rust，支持 Windows 与 macOS）。

## 核心特性

- **项目目录与会话自动聚合**：自动扫描 `~/.codebuddy/projects/*/*.jsonl` 与 `~/.codebuddy/history.jsonl`，按真实工作目录（`cwd`）分组展示项目与历史会话，支持置顶、重命名、隐藏与全文检索（`Ctrl+K` / `Cmd+K`）。
- **只读会话浏览器**：完整渲染用户提问、CodeBuddy 回复、Thinking 思考过程、工具调用（`tool_use` / `tool_result`），内置右侧三标签检查器（**提问目录 / 涉及文件 / 检查点**）与 Markdown 导出。
- **一键终端续聊与新建**：
  - 继续当前会话：自动在对应项目目录打开终端并执行 `codebuddy --resume <sessionId>`
  - 新建会话：自动在对应项目目录打开终端并执行 `codebuddy`
  - 支持可选代理环境变量注入（`HTTP_PROXY` / `HTTPS_PROXY` / `ALL_PROXY`）
- **用量统计中心**：按项目 / 模型 / 日期统计 Token 消耗与缓存命中率，自动对流式分片去重，支持 CSV 导出。
- **CodeBuddy 配置中心**：统一查看与编辑 `~/.codebuddy/.mcp.json`（MCP）、`~/.codebuddy/skills/`（Skills）、`~/.codebuddy/settings.json`（Hooks & Settings）与全局/项目 `CODEBUDDY.md`。
- **双端共存**：使用独立单实例端口（`127.0.0.1:47892`）与独立应用标识（`com.codebuddy.cli.manager`），可与 Antigravity CLI Manager 同时运行互不冲突。
- **多套高质感主题**：内置「晴空晨曦 / 极简白 / 液态深蓝 / OLED 纯黑 / 北欧护眼」5 套主题与自定义开屏/动态背景。

## 一键拉取并编译

### Windows
双击根目录的 **`build-win.bat`**（或在 PowerShell 运行 `.\build-win.ps1`），自动完成：
1. 结束旧进程
2. `git pull` 拉取最新代码
3. `cargo build --release` 编译
4. 将 `codebuddy-desktop-manager.exe` 覆盖到项目根目录

### macOS
双击根目录的 **`build-mac.command`**（或在终端运行 `./build-mac.sh`），需要已安装 Xcode Command Line Tools 与 Rust（`rustup`），自动完成拉取、编译并将 `CodeBuddy CLI Manager.app` 输出到根目录。

## 数据目录说明

默认读取 `~/.codebuddy`（Windows 为 `%USERPROFILE%\.codebuddy`）；如设置了环境变量 `CODEBUDDY_CONFIG_DIR`，则优先使用该目录。
