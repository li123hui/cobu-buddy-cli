# 开发与交接笔记（DEV_NOTES）

> 本文档为普通开发笔记，不会被 AI CLI 自动加载到每次对话上下文。新会话需要接手开发时，让 AI 先读此文件即可。

## 1. 项目定位与技术栈
- **项目**：CodeBuddy CLI 桌面会话管理器与终端启动器（由 `agy-desktop-manager` 适配而来，支持 Windows 11 & macOS）。
- **架构**：Tauri v2（Rust 后端 `src-tauri/`，已移除 `rusqlite`，纯 JSONL 扫描）+ 原生 HTML/CSS/JS 前端（`public/`）+ Node 备用服务（`server.js`、`lib/cb-data.js`）。
- **单实例端口**：`127.0.0.1:47892`（与 Antigravity 管理器 `47891` 错开以便双开共存）。
- **应用标识**：`productName: "CodeBuddy CLI Manager"`，`identifier: "com.codebuddy.cli.manager"`。
- **终端命令**：继续会话 `codebuddy --resume <sessionId>`，新建会话 `codebuddy`。

## 2. CodeBuddy CLI 本地数据与解析要点
- **数据目录**：优先环境变量 `CODEBUDDY_CONFIG_DIR`，默认 `~/.codebuddy`；会话文件位于 `~/.codebuddy/projects/<压缩项目路径>/<sessionId>.jsonl`。
- **路径解码注意**：`src-tauri/src/cb_data.rs` 的 `decode_compressed_project_dir` 必须按字节检查 Windows 盘符前缀（`bytes[1] == b'-' && bytes[2] == b'-'`），禁止直接 `&dir_name[1..3]` 切片，避免中文目录名触发 UTF-8 字符边界 panic。
- **JSONL 消息格式**：CodeBuddy CLI 使用顶层 `"type": "message"` + `"role": "user" | "assistant" | "tool"`，并混合 OpenAI Responses 块结构（`input_text`、`output_text`、`reasoning`、`reasoning_text`、`function_call`、`function_call_output`）及独立 `function_call` / `function_call_output` 记录；同时保留对 Claude Code 风格嵌套 `message.role` 的兼容。
- **Tauri 错误兼容**：`public/markdown.js` 中包含 Tauri `invoke` 字符串错误包装，防止前端出现 `加载失败: undefined`。

## 3. 跨平台开发红线（切勿破坏）
- **macOS `rfd` 文件/目录弹窗**：必须在 `app.run_on_main_thread` 中调用（`pick_folder` / `pick_video_file`）。
- **macOS Dock 恢复窗口**：保留 `tauri::RunEvent::Reopen` 恢复主窗口。
- **双端本地构建脚本**：保留 `build-win.bat` / `build-win.ps1` 与 `build-mac.command` / `build-mac.sh` 可用。

## 4. CI、Git 与协作约定
- **Git 提交信息**：统一使用**简体中文**（例如 `fix: 修复 xxx`、`feat: 新增 xxx`）。
- **GitHub Actions**：`.github/workflows/build.yml` 仅保留 Windows 构建（`windows-latest`）；如不希望每次 push 自动触发，将 `on:` 精简为 `workflow_dispatch:` 即可。
- **GitHub MCP 限制**：无法修改 `.github/workflows/*.yml`（缺 `workflow` 权限会报 `403`）及二进制图标文件，仅用于纯文本源码增量提交。
- **关联仓库**：GitHub 仓库 `li123hui/cobu-buddy-cli`（默认分支 `master`），Gitee 仓库 `hui1245/cobu-buddy-cli`。
