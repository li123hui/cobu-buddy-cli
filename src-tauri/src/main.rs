#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod cb_data;

use cb_data::{
    compute_cb_fingerprint, get_project_git_status, get_projects_and_sessions,
    get_session_transcript, get_usage_analytics, is_valid_conversation_id, read_cb_config_hub,
    read_mcp_config, write_cb_config_file, write_mcp_config, AppSettings, CbConfigHubResponse,
    GitStatusInfo, McpConfigResponse, ProjectsResponse, SessionMetaEntry, SessionMetadataMap,
    TranscriptResponse, UsageAnalytics,
};
use serde_json::Value;
use std::fs;
use std::io::Write;
use std::net::{SocketAddr, TcpListener, TcpStream};
use std::path::{Path, PathBuf};
use std::process::Command;
use std::time::Duration;
use tauri::menu::{Menu, MenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{AppHandle, Emitter, Manager, WindowEvent};

fn app_config_dir(app: &AppHandle) -> PathBuf {
    let dir = app
        .path()
        .app_config_dir()
        .unwrap_or_else(|_| std::env::current_dir().unwrap_or_else(|_| PathBuf::from(".")));
    let _ = fs::create_dir_all(&dir);
    dir
}

fn settings_file_path(app: &AppHandle) -> PathBuf {
    app_config_dir(app).join("settings.json")
}

fn metadata_file_path(app: &AppHandle) -> PathBuf {
    app_config_dir(app).join("session_metadata.json")
}

fn sanitize_settings(parsed: AppSettings) -> AppSettings {
    let font_size = parsed.font_size.clamp(12, 18);
    AppSettings {
        close_action: if parsed.close_action == "exit" {
            "exit".to_string()
        } else {
            "tray".to_string()
        },
        terminal_mode: if parsed.terminal_mode == "new_window" {
            "new_window".to_string()
        } else {
            "new_tab".to_string()
        },
        shell: match parsed.shell.as_str() {
            "pwsh" | "powershell" | "cmd" => parsed.shell,
            _ => "auto".to_string(),
        },
        auto_refresh: parsed.auto_refresh,
        theme: match parsed.theme.as_str() {
            "sky" | "oled" | "frost" | "nord" | "liquid" => parsed.theme,
            _ => "sky".to_string(),
        },
        font_size,
        proxy_enabled: parsed.proxy_enabled,
        proxy_url: parsed.proxy_url.trim().to_string(),
        no_proxy: parsed.no_proxy.trim().to_string(),
        boot_anim_enabled: parsed.boot_anim_enabled,
        live_bg_enabled: parsed.live_bg_enabled,
        bg_opacity: parsed.bg_opacity.min(60),
        boot_duration_ms: parsed.boot_duration_ms.clamp(500, 10000),
        intro_video_path: parsed.intro_video_path.trim().to_string(),
        loop_video_path: parsed.loop_video_path.trim().to_string(),
    }
}

fn read_settings(app: &AppHandle) -> AppSettings {
    let path = settings_file_path(app);
    if let Ok(text) = fs::read_to_string(path) {
        if let Ok(parsed) = serde_json::from_str::<AppSettings>(&text) {
            return sanitize_settings(parsed);
        }
    }
    AppSettings::default()
}

fn write_settings(app: &AppHandle, next: AppSettings) -> Result<AppSettings, String> {
    let settings = sanitize_settings(next);
    let path = settings_file_path(app);
    let json = serde_json::to_string_pretty(&settings).map_err(|e| e.to_string())?;
    fs::write(path, json).map_err(|e| e.to_string())?;
    Ok(settings)
}

fn read_metadata(app: &AppHandle) -> SessionMetadataMap {
    let path = metadata_file_path(app);
    if let Ok(text) = fs::read_to_string(path) {
        if let Ok(parsed) = serde_json::from_str::<SessionMetadataMap>(&text) {
            return parsed;
        }
    }
    SessionMetadataMap::new()
}

fn write_metadata(app: &AppHandle, map: &SessionMetadataMap) -> Result<(), String> {
    let path = metadata_file_path(app);
    let json = serde_json::to_string_pretty(map).map_err(|e| e.to_string())?;
    fs::write(path, json).map_err(|e| e.to_string())
}

fn assert_valid_dir(project_path: &str) -> Result<(), String> {
    let p = Path::new(project_path);
    if project_path.trim().is_empty() {
        return Err("项目路径不能为空".to_string());
    }
    if !p.exists() {
        return Err(format!("目录不存在: {project_path}"));
    }
    if !p.is_dir() {
        return Err(format!("路径不是文件夹: {project_path}"));
    }
    Ok(())
}

#[cfg(windows)]
fn command_exists(bin: &str) -> bool {
    use std::os::windows::process::CommandExt;
    Command::new("where")
        .arg(bin)
        .creation_flags(0x08000000)
        .output()
        .map(|o| o.status.success())
        .unwrap_or(false)
}

#[cfg(not(windows))]
fn command_exists(bin: &str) -> bool {
    if Command::new("which")
        .arg(bin)
        .output()
        .map(|o| o.status.success())
        .unwrap_or(false)
    {
        return true;
    }
    for prefix in ["/opt/homebrew/bin", "/usr/local/bin", "/usr/bin"] {
        if Path::new(prefix).join(bin).exists() {
            return true;
        }
    }
    false
}

#[cfg(windows)]
fn resolve_shell(pref: &str) -> &'static str {
    match pref {
        "pwsh" => "pwsh",
        "powershell" => "powershell.exe",
        "cmd" => "cmd.exe",
        _ => {
            if command_exists("pwsh") {
                "pwsh"
            } else if command_exists("powershell.exe") {
                "powershell.exe"
            } else {
                "cmd.exe"
            }
        }
    }
}

#[cfg(windows)]
fn escape_ps_single(s: &str) -> String {
    s.replace('\'', "''")
}

#[cfg(windows)]
fn sanitize_cmd_val(s: &str) -> String {
    s.chars()
        .filter(|c| !matches!(c, '"' | '&' | '|' | '<' | '>' | '^' | ';' | '\r' | '\n'))
        .collect()
}

#[cfg(windows)]
fn encode_ps_utf16le_base64(script: &str) -> String {
    const TABLE: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    let mut bytes = Vec::with_capacity(script.len() * 2);
    for u in script.encode_utf16() {
        bytes.push((u & 0xff) as u8);
        bytes.push((u >> 8) as u8);
    }
    let mut out = String::with_capacity(((bytes.len() + 2) / 3) * 4);
    let mut i = 0;
    while i < bytes.len() {
        let b0 = bytes[i] as u32;
        let b1 = if i + 1 < bytes.len() { bytes[i + 1] as u32 } else { 0 };
        let b2 = if i + 2 < bytes.len() { bytes[i + 2] as u32 } else { 0 };
        let triple = (b0 << 16) | (b1 << 8) | b2;
        out.push(TABLE[((triple >> 18) & 0x3f) as usize] as char);
        out.push(TABLE[((triple >> 12) & 0x3f) as usize] as char);
        out.push(if i + 1 < bytes.len() {
            TABLE[((triple >> 6) & 0x3f) as usize] as char
        } else {
            '='
        });
        out.push(if i + 2 < bytes.len() {
            TABLE[(triple & 0x3f) as usize] as char
        } else {
            '='
        });
        i += 3;
    }
    out
}

#[cfg(windows)]
fn build_shell_command(cli_cmd: &str, shell: &str, settings: &AppSettings) -> String {
    let proxy = settings.proxy_url.trim();
    if !settings.proxy_enabled || proxy.is_empty() {
        return cli_cmd.to_string();
    }
    let no_proxy = settings.no_proxy.trim();
    if shell == "cmd.exe" {
        let p = sanitize_cmd_val(proxy);
        let mut parts = vec![
            format!("set \"HTTP_PROXY={p}\""),
            format!("set \"HTTPS_PROXY={p}\""),
            format!("set \"ALL_PROXY={p}\""),
            format!("set \"http_proxy={p}\""),
            format!("set \"https_proxy={p}\""),
            format!("set \"all_proxy={p}\""),
        ];
        if !no_proxy.is_empty() {
            let np = sanitize_cmd_val(no_proxy);
            parts.push(format!("set \"NO_PROXY={np}\""));
            parts.push(format!("set \"no_proxy={np}\""));
        }
        parts.push(cli_cmd.to_string());
        parts.join(" && ")
    } else {
        let p = escape_ps_single(proxy);
        let mut lines = vec![
            format!("$env:HTTP_PROXY='{p}'"),
            format!("$env:HTTPS_PROXY='{p}'"),
            format!("$env:ALL_PROXY='{p}'"),
            format!("$env:http_proxy='{p}'"),
            format!("$env:https_proxy='{p}'"),
            format!("$env:all_proxy='{p}'"),
        ];
        if !no_proxy.is_empty() {
            let np = escape_ps_single(no_proxy);
            lines.push(format!("$env:NO_PROXY='{np}'"));
            lines.push(format!("$env:no_proxy='{np}'"));
        }
        lines.push(cli_cmd.to_string());
        lines.join("\n")
    }
}

#[cfg(windows)]
fn spawn_terminal(project_path: &str, cli_cmd: &str, settings: &AppSettings) -> Result<(), String> {
    let shell = resolve_shell(&settings.shell);
    let full_cmd = build_shell_command(cli_cmd, shell, settings);
    let encoded_ps = if shell != "cmd.exe" {
        Some(encode_ps_utf16le_base64(&full_cmd))
    } else {
        None
    };

    let shell_args: Vec<&str> = if shell == "cmd.exe" {
        vec!["cmd.exe", "/K", &full_cmd]
    } else {
        vec![shell, "-NoExit", "-EncodedCommand", encoded_ps.as_deref().unwrap_or("")]
    };

    if command_exists("wt.exe") {
        let mut wt_args: Vec<&str> = Vec::new();
        if settings.terminal_mode == "new_tab" {
            wt_args.extend(["-w", "0", "new-tab", "-d", project_path, "--"]);
        } else {
            wt_args.extend(["-d", project_path, "--"]);
        }
        wt_args.extend(shell_args.iter().copied());
        if Command::new("wt.exe").args(&wt_args).spawn().is_ok() {
            return Ok(());
        }
    }

    let mut cmd = Command::new(shell_args[0]);
    cmd.args(&shell_args[1..]).current_dir(project_path);
    if settings.proxy_enabled && !settings.proxy_url.trim().is_empty() {
        let p = settings.proxy_url.trim();
        for k in ["HTTP_PROXY", "HTTPS_PROXY", "ALL_PROXY", "http_proxy", "https_proxy", "all_proxy"] {
            cmd.env(k, p);
        }
        if !settings.no_proxy.trim().is_empty() {
            let np = settings.no_proxy.trim();
            cmd.env("NO_PROXY", np);
            cmd.env("no_proxy", np);
        }
    }
    cmd.spawn()
        .map_err(|e| format!("无法启动终端 ({}): {e}", shell_args[0]))?;
    Ok(())
}

#[cfg(target_os = "macos")]
fn escape_posix_single(s: &str) -> String {
    s.replace('\'', "'\\''")
}

#[cfg(target_os = "macos")]
fn escape_applescript_double(s: &str) -> String {
    s.replace('\\', "\\\\").replace('"', "\\\"")
}

#[cfg(target_os = "macos")]
fn spawn_terminal(project_path: &str, cli_cmd: &str, settings: &AppSettings) -> Result<(), String> {
    let mut parts = vec![format!("cd '{}'", escape_posix_single(project_path))];
    let proxy = settings.proxy_url.trim();
    if settings.proxy_enabled && !proxy.is_empty() {
        let p = escape_posix_single(proxy);
        parts.push(format!(
            "export HTTP_PROXY='{p}' HTTPS_PROXY='{p}' ALL_PROXY='{p}' http_proxy='{p}' https_proxy='{p}' all_proxy='{p}'"
        ));
        let np = settings.no_proxy.trim();
        if !np.is_empty() {
            let np_esc = escape_posix_single(np);
            parts.push(format!("export NO_PROXY='{np_esc}' no_proxy='{np_esc}'"));
        }
    }
    parts.push(cli_cmd.to_string());
    let shell_line = parts.join(" && ");
    let as_cmd = escape_applescript_double(&shell_line);

    let script = format!(
        "tell application \"Terminal\"\nactivate\ndo script \"{as_cmd}\"\nend tell"
    );
    let out = Command::new("osascript")
        .args(["-e", &script])
        .output()
        .map_err(|e| format!("无法启动 macOS 终端: {e}"))?;
    if !out.status.success() {
        let err = String::from_utf8_lossy(&out.stderr).trim().to_string();
        return Err(format!("启动终端失败: {err}"));
    }
    Ok(())
}

#[cfg(all(unix, not(target_os = "macos")))]
fn spawn_terminal(project_path: &str, cli_cmd: &str, _settings: &AppSettings) -> Result<(), String> {
    Command::new("x-terminal-emulator")
        .args(["-e", "sh", "-c", &format!("{cli_cmd}; exec sh")])
        .current_dir(project_path)
        .spawn()
        .map_err(|e| format!("无法启动终端: {e}"))?;
    Ok(())
}

#[tauri::command]
async fn get_projects(
    app: AppHandle,
    query: String,
    include_hidden: Option<bool>,
) -> Result<ProjectsResponse, String> {
    let meta = read_metadata(&app);
    let show_hidden = include_hidden.unwrap_or(false);
    tauri::async_runtime::spawn_blocking(move || {
        get_projects_and_sessions(&query, &meta, show_hidden)
    })
    .await
    .map_err(|e| format!("后台扫描失败: {e}"))
}

#[tauri::command]
async fn get_transcript(id: String) -> Result<TranscriptResponse, String> {
    tauri::async_runtime::spawn_blocking(move || get_session_transcript(&id))
        .await
        .map_err(|e| format!("加载对话失败: {e}"))?
}

#[tauri::command]
async fn get_analytics(app: AppHandle) -> Result<UsageAnalytics, String> {
    let meta = read_metadata(&app);
    tauri::async_runtime::spawn_blocking(move || get_usage_analytics(&meta))
        .await
        .map_err(|e| format!("统计计算失败: {e}"))
}

#[tauri::command]
async fn get_git_status(project_path: String) -> Result<GitStatusInfo, String> {
    tauri::async_runtime::spawn_blocking(move || get_project_git_status(&project_path))
        .await
        .map_err(|e| format!("Git 状态查询失败: {e}"))
}

#[tauri::command]
fn get_mcp_config() -> McpConfigResponse {
    read_mcp_config()
}

#[tauri::command]
fn save_mcp_config(mcp_servers: Value) -> Result<McpConfigResponse, String> {
    write_mcp_config(mcp_servers)
}

#[tauri::command]
fn get_agy_config_hub(project_path: Option<String>) -> CbConfigHubResponse {
    read_cb_config_hub(project_path.as_deref())
}

#[tauri::command]
fn save_agy_config_file(target_path: String, content: String, is_json: bool) -> Result<(), String> {
    write_cb_config_file(&target_path, &content, is_json)
}

#[tauri::command]
fn get_settings(app: AppHandle) -> AppSettings {
    read_settings(&app)
}

#[tauri::command]
fn save_settings(app: AppHandle, settings: AppSettings) -> Result<AppSettings, String> {
    write_settings(&app, settings)
}

#[tauri::command]
fn update_session_metadata(
    app: AppHandle,
    id: String,
    alias: Option<String>,
    pinned: Option<bool>,
    hidden: Option<bool>,
) -> Result<SessionMetaEntry, String> {
    if !is_valid_conversation_id(&id) {
        return Err("无效的会话 ID".to_string());
    }
    let mut map = read_metadata(&app);
    let entry = map.entry(id.clone()).or_default();
    if let Some(a) = alias {
        entry.alias = a.trim().to_string();
    }
    if let Some(p) = pinned {
        entry.pinned = p;
    }
    if let Some(h) = hidden {
        entry.hidden = h;
    }
    let result = entry.clone();
    if result.alias.is_empty() && !result.pinned && !result.hidden {
        map.remove(&id);
    }
    write_metadata(&app, &map)?;
    Ok(result)
}

#[tauri::command]
fn launch_continue(
    app: AppHandle,
    project_path: String,
    conversation_id: String,
) -> Result<(), String> {
    assert_valid_dir(&project_path)?;
    if !is_valid_conversation_id(&conversation_id) {
        return Err("无效的会话 ID".to_string());
    }
    let settings = read_settings(&app);
    let cli_cmd = format!("codebuddy --resume {conversation_id}");
    spawn_terminal(&project_path, &cli_cmd, &settings)
}

#[tauri::command]
fn launch_new(app: AppHandle, project_path: String) -> Result<(), String> {
    assert_valid_dir(&project_path)?;
    let settings = read_settings(&app);
    spawn_terminal(&project_path, "codebuddy", &settings)
}

#[tauri::command]
fn open_explorer(project_path: String) -> Result<(), String> {
    assert_valid_dir(&project_path)?;
    #[cfg(windows)]
    {
        Command::new("explorer.exe")
            .arg(&project_path)
            .spawn()
            .map_err(|e| format!("无法打开资源管理器: {e}"))?;
        return Ok(());
    }
    #[cfg(target_os = "macos")]
    {
        Command::new("open")
            .arg(&project_path)
            .spawn()
            .map_err(|e| format!("无法打开 Finder: {e}"))?;
        return Ok(());
    }
    #[cfg(all(unix, not(target_os = "macos")))]
    {
        Command::new("xdg-open")
            .arg(&project_path)
            .spawn()
            .map_err(|e| format!("无法打开文件管理器: {e}"))?;
        Ok(())
    }
}

#[tauri::command]
async fn pick_folder(app: AppHandle) -> Result<Option<String>, String> {
    #[cfg(target_os = "macos")]
    {
        let (tx, rx) = std::sync::mpsc::channel();
        app.run_on_main_thread(move || {
            let picked = rfd::FileDialog::new()
                .set_title("选择项目目录（临时添加，未创建会话重启后自动消失）")
                .pick_folder();
            let _ = tx.send(picked.map(|p| p.to_string_lossy().into_owned()));
        })
        .map_err(|e| format!("目录选择失败: {e}"))?;
        tauri::async_runtime::spawn_blocking(move || rx.recv().map_err(|e| format!("目录选择失败: {e}")))
            .await
            .map_err(|e| format!("目录选择失败: {e}"))?
    }
    #[cfg(not(target_os = "macos"))]
    {
        let _ = app;
        tauri::async_runtime::spawn_blocking(|| {
            let picked = rfd::FileDialog::new()
                .set_title("选择项目目录（临时添加，未创建会话重启后自动消失）")
                .pick_folder();
            Ok(picked.map(|p| p.to_string_lossy().into_owned()))
        })
        .await
        .map_err(|e| format!("目录选择失败: {e}"))?
    }
}

#[tauri::command]
async fn pick_video_file(app: AppHandle) -> Result<Option<String>, String> {
    #[cfg(target_os = "macos")]
    {
        let (tx, rx) = std::sync::mpsc::channel();
        app.run_on_main_thread(move || {
            let picked = rfd::FileDialog::new()
                .set_title("选择开屏或循环背景视频文件")
                .add_filter("视频文件", &["mp4", "webm", "mkv"])
                .pick_file();
            let _ = tx.send(picked.map(|p| p.to_string_lossy().into_owned()));
        })
        .map_err(|e| format!("文件选择失败: {e}"))?;
        tauri::async_runtime::spawn_blocking(move || rx.recv().map_err(|e| format!("文件选择失败: {e}")))
            .await
            .map_err(|e| format!("文件选择失败: {e}"))?
    }
    #[cfg(not(target_os = "macos"))]
    {
        let _ = app;
        tauri::async_runtime::spawn_blocking(|| {
            let picked = rfd::FileDialog::new()
                .set_title("选择开屏或循环背景视频文件")
                .add_filter("视频文件", &["mp4", "webm", "mkv"])
                .pick_file();
            Ok(picked.map(|p| p.to_string_lossy().into_owned()))
        })
        .await
        .map_err(|e| format!("文件选择失败: {e}"))?
    }
}

#[tauri::command]
fn open_ide(project_path: String) -> Result<(), String> {
    assert_valid_dir(&project_path)?;
    #[cfg(windows)]
    {
        for candidate in ["codebuddy-ide", "codebuddy-ide.cmd", "code", "code.cmd", "cursor", "cursor.cmd"] {
            if command_exists(candidate) && Command::new(candidate).arg(&project_path).spawn().is_ok() {
                return Ok(());
            }
        }
        return Err("未在 PATH 中检测到 codebuddy-ide、code 或 cursor 命令".to_string());
    }
    #[cfg(target_os = "macos")]
    {
        for candidate in ["codebuddy-ide", "code", "cursor"] {
            if command_exists(candidate) && Command::new(candidate).arg(&project_path).spawn().is_ok() {
                return Ok(());
            }
        }
        for app_name in ["CodeBuddy", "CodeBuddy CN", "Visual Studio Code", "Cursor"] {
            if Command::new("open")
                .args(["-a", app_name, &project_path])
                .status()
                .map(|s| s.success())
                .unwrap_or(false)
            {
                return Ok(());
            }
        }
        return Err("未检测到 CodeBuddy 或 Visual Studio Code".to_string());
    }
    #[cfg(all(unix, not(target_os = "macos")))]
    {
        for candidate in ["codebuddy-ide", "code", "cursor"] {
            if command_exists(candidate) && Command::new(candidate).arg(&project_path).spawn().is_ok() {
                return Ok(());
            }
        }
        Err("未在 PATH 中检测到 codebuddy-ide 或 code 命令".to_string())
    }
}

#[tauri::command]
fn window_minimize(window: tauri::WebviewWindow) {
    let _ = window.minimize();
}

#[tauri::command]
fn window_toggle_maximize(window: tauri::WebviewWindow) {
    if window.is_maximized().unwrap_or(false) {
        let _ = window.unmaximize();
    } else {
        let _ = window.maximize();
    }
}

#[tauri::command]
fn window_close_action(app: AppHandle, window: tauri::WebviewWindow) {
    let settings = read_settings(&app);
    if settings.close_action == "exit" {
        app.exit(0);
    } else {
        let _ = window.hide();
    }
}

fn show_main_window(app: &AppHandle) {
    if let Some(win) = app.get_webview_window("main") {
        let _ = win.show();
        let _ = win.unminimize();
        let _ = win.set_focus();
    }
}

// Distinct port from agy-desktop-manager (47891) so both apps can run side-by-side.
const SINGLE_INSTANCE_ADDR: &str = "127.0.0.1:47892";

fn acquire_single_instance() -> Option<TcpListener> {
    match TcpListener::bind(SINGLE_INSTANCE_ADDR) {
        Ok(listener) => Some(listener),
        Err(_) => {
            if let Ok(addr) = SINGLE_INSTANCE_ADDR.parse::<SocketAddr>() {
                if let Ok(mut stream) = TcpStream::connect_timeout(&addr, Duration::from_millis(400)) {
                    let _ = stream.write_all(b"SHOW\n");
                    let _ = stream.flush();
                }
            }
            None
        }
    }
}

fn main() {
    let Some(instance_listener) = acquire_single_instance() else {
        return;
    };

    #[cfg(windows)]
    {
        std::env::set_var(
            "WEBVIEW2_ADDITIONAL_BROWSER_ARGS",
            "--disable-features=HardwareMediaKeyHandling,MediaSessionService",
        );
    }

    tauri::Builder::default()
        .invoke_handler(tauri::generate_handler![
            get_projects,
            get_transcript,
            get_analytics,
            get_git_status,
            get_mcp_config,
            save_mcp_config,
            get_agy_config_hub,
            save_agy_config_file,
            get_settings,
            save_settings,
            update_session_metadata,
            launch_continue,
            launch_new,
            open_explorer,
            open_ide,
            pick_folder,
            pick_video_file,
            window_minimize,
            window_toggle_maximize,
            window_close_action,
        ])
        .setup(|app| {
            let show_i = MenuItem::with_id(app, "show", "打开主界面", true, None::<&str>)?;
            let quit_i = MenuItem::with_id(app, "quit", "退出（彻底关闭）", true, None::<&str>)?;
            let menu = Menu::with_items(app, &[&show_i, &quit_i])?;

            let mut tray_builder = TrayIconBuilder::new()
                .menu(&menu)
                .tooltip("CodeBuddy CLI 会话管理器")
                .on_menu_event(|app, event| match event.id.as_ref() {
                    "show" => show_main_window(app),
                    "quit" => app.exit(0),
                    _ => {}
                })
                .on_tray_icon_event(|tray, event| {
                    if let TrayIconEvent::Click {
                        button: MouseButton::Left,
                        button_state: MouseButtonState::Up,
                        ..
                    } = event
                    {
                        show_main_window(tray.app_handle());
                    }
                });

            if let Some(icon) = app.default_window_icon() {
                tray_builder = tray_builder.icon(icon.clone());
            }
            tray_builder.build(app)?;

            let wake_handle = app.handle().clone();
            std::thread::spawn(move || {
                for stream in instance_listener.incoming().flatten() {
                    drop(stream);
                    let h = wake_handle.clone();
                    let _ = wake_handle.run_on_main_thread(move || {
                        show_main_window(&h);
                    });
                }
            });

            let watch_handle = app.handle().clone();
            std::thread::spawn(move || {
                let mut last_fp = compute_cb_fingerprint();
                loop {
                    std::thread::sleep(Duration::from_secs(3));
                    let settings = read_settings(&watch_handle);
                    if !settings.auto_refresh {
                        continue;
                    }
                    let fp = compute_cb_fingerprint();
                    if fp != last_fp {
                        last_fp = fp;
                        let _ = watch_handle.emit("agy-data-changed", ());
                    }
                }
            });

            Ok(())
        })
        .on_window_event(|window, event| {
            if let WindowEvent::CloseRequested { api, .. } = event {
                let settings = read_settings(window.app_handle());
                if settings.close_action == "tray" {
                    api.prevent_close();
                    let _ = window.hide();
                } else {
                    window.app_handle().exit(0);
                }
            }
        })
        .build(tauri::generate_context!())
        .expect("error while building tauri application")
        .run(|app_handle, event| {
            #[cfg(target_os = "macos")]
            if let tauri::RunEvent::Reopen { .. } = event {
                show_main_window(app_handle);
            }
            #[cfg(not(target_os = "macos"))]
            let _ = (app_handle, event);
        });
}
