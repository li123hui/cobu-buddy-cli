use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::collections::{HashMap, HashSet};
use std::fs::{self, File};
use std::io::{BufRead, BufReader};
use std::path::{Path, PathBuf};
use std::sync::{Mutex, OnceLock};
use std::time::UNIX_EPOCH;

pub fn get_cb_home() -> PathBuf {
    if let Ok(custom) = std::env::var("CODEBUDDY_CONFIG_DIR") {
        if !custom.trim().is_empty() {
            return PathBuf::from(custom.trim());
        }
    }
    let home = std::env::var("USERPROFILE")
        .or_else(|_| std::env::var("HOME"))
        .unwrap_or_else(|_| ".".to_string());
    PathBuf::from(home).join(".codebuddy")
}

pub fn is_valid_conversation_id(id: &str) -> bool {
    let len = id.len();
    (4..=128).contains(&len)
        && id.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_')
}

fn percent_decode(input: &str) -> String {
    let bytes = input.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'%' && i + 2 < bytes.len() {
            if let (Some(a), Some(b)) = ((bytes[i + 1] as char).to_digit(16), (bytes[i + 2] as char).to_digit(16)) {
                out.push(((a << 4) | b) as u8);
                i += 3;
                continue;
            }
        }
        out.push(bytes[i]);
        i += 1;
    }
    String::from_utf8_lossy(&out).into_owned()
}

pub fn normalize_workspace_path(raw: &str) -> String {
    let mut p = raw.trim().to_string();
    if p.is_empty() { return p; }
    #[cfg(windows)]
    {
        if let Some(rest) = p.strip_prefix("file:///") {
            p = percent_decode(rest);
            if p.starts_with('/') && p.len() >= 3 && p.as_bytes()[2] == b':' { p = p[1..].to_string(); }
            p = p.replace('/', "\\");
        } else if let Some(rest) = p.strip_prefix("file://") {
            p = percent_decode(rest).replace('/', "\\");
        } else {
            p = p.replace('/', "\\");
        }
        while p.len() > 3 && p.ends_with('\\') { p.pop(); }
        let bytes = p.as_bytes();
        if bytes.len() >= 3 && bytes[0].is_ascii_lowercase() && bytes[1] == b':' && bytes[2] == b'\\' {
            p = format!("{}{}", (bytes[0] as char).to_ascii_uppercase(), &p[1..]);
        }
        return p;
    }
    #[cfg(not(windows))]
    {
        if let Some(rest) = p.strip_prefix("file://") { p = percent_decode(rest); }
        p = p.replace('\\', "/");
        while p.len() > 1 && p.ends_with('/') { p.pop(); }
        p
    }
}

fn decode_compressed_project_dir(dir_name: &str) -> String {
    let bytes = dir_name.as_bytes();
    if bytes.len() >= 3 && bytes[0].is_ascii_alphabetic() && bytes[1] == b'-' && bytes[2] == b'-' {
        let drive = (bytes[0] as char).to_ascii_uppercase();
        let rest = &dir_name[3..];
        return normalize_workspace_path(&format!("{}:\\{}", drive, rest.replace('-', "\\")));
    }
    if let Some(rest) = dir_name.strip_prefix('-') {
        return normalize_workspace_path(&format!("/{}", rest.replace('-', "/")));
    }
    dir_name.to_string()
}

fn parse_iso_to_ms(s: &str) -> i64 {
    let s = s.trim();
    if s.len() < 19 { return 0; }
    let b = s.as_bytes();
    let p = |a: usize, e: usize| s.get(a..e)?.parse::<i64>().ok();
    let (Some(year), Some(month), Some(day)) = (p(0, 4), p(5, 7), p(8, 10)) else { return 0; };
    if b[10] != b'T' && b[10] != b' ' { return 0; }
    let (Some(hour), Some(min), Some(sec)) = (p(11, 13), p(14, 16), p(17, 19)) else { return 0; };
    let y = if month <= 2 { year - 1 } else { year };
    let era = if y >= 0 { y } else { y - 399 } / 400;
    let yoe = y - era * 400;
    let m_adj = if month > 2 { month - 3 } else { month + 9 };
    let doy = (153 * m_adj + 2) / 5 + day - 1;
    let doe = yoe * 365 + yoe / 4 - yoe / 100 + doy;
    let days = era * 146097 + doe - 719468;
    (days * 86400 + hour * 3600 + min * 60 + sec) * 1000
}

fn parse_timestamp_value(v: Option<&Value>) -> (i64, String) {
    let Some(val) = v else { return (0, String::new()); };
    if let Some(s) = val.as_str() { return (parse_iso_to_ms(s), s.to_string()); }
    if let Some(n) = val.as_i64() {
        let ms = if n > 1_000_000_000_000 { n } else { n * 1000 };
        return (ms, ms.to_string());
    }
    if let Some(f) = val.as_f64() {
        let n = f as i64;
        let ms = if n > 1_000_000_000_000 { n } else { n * 1000 };
        return (ms, ms.to_string());
    }
    (0, String::new())
}

fn strip_xml_tag_block(input: &str, tag: &str) -> String {
    let open = format!("<{tag}");
    let close = format!("</{tag}>");
    let mut s = input.to_string();
    while let Some(a) = s.find(&open) {
        if let Some(b) = s[a..].find(&close) {
            s.replace_range(a..a + b + close.len(), "");
        } else { break; }
    }
    s
}

fn clean_user_content(raw: &str) -> String {
    if let Some(start) = raw.find("<USER_REQUEST>") {
        let after = &raw[start + "<USER_REQUEST>".len()..];
        if let Some(end) = after.find("</USER_REQUEST>") {
            return after[..end].trim().to_string();
        }
    }
    let mut s = raw.to_string();
    for tag in ["system-reminder", "ide_opened_file", "ide_selection", "local-command-stdout", "local-command-caveat", "command-message", "command-name", "command-args", "ADDITIONAL_METADATA", "USER_SETTINGS_CHANGE"] {
        s = strip_xml_tag_block(&s, tag);
    }
    s.trim().to_string()
}

fn extract_record_role(v: &Value) -> &str {
    v.get("role")
        .or_else(|| v.get("message").and_then(|m| m.get("role")))
        .and_then(|x| x.as_str())
        .unwrap_or("")
}

fn extract_text_from_value(val: &Value) -> String {
    if let Some(s) = val.as_str() { return s.to_string(); }
    if let Some(arr) = val.as_array() {
        let mut parts = Vec::new();
        for item in arr {
            if let Some(s) = item.as_str() {
                if !s.trim().is_empty() { parts.push(s.to_string()); }
            } else if let Some(obj) = item.as_object() {
                let bt = obj.get("type").and_then(|x| x.as_str()).unwrap_or("");
                if matches!(bt, "text" | "input_text" | "output_text" | "") {
                    if let Some(t) = obj.get("text").or_else(|| obj.get("content")).and_then(|x| x.as_str()) {
                        if !t.trim().is_empty() { parts.push(t.to_string()); }
                    }
                }
            }
        }
        return parts.join("\n");
    }
    String::new()
}

fn extract_tool_result_text(block: &serde_json::Map<String, Value>) -> String {
    let Some(c) = block.get("content").or_else(|| block.get("output")).or_else(|| block.get("result")) else { return String::new(); };
    if let Some(s) = c.as_str() { return s.trim().to_string(); }
    if let Some(arr) = c.as_array() {
        let mut parts = Vec::new();
        for item in arr {
            if let Some(s) = item.as_str() { parts.push(s.to_string()); }
            else if let Some(t) = item.get("text").or_else(|| item.get("content")).and_then(|x| x.as_str()) { parts.push(t.to_string()); }
        }
        return parts.join("\n").trim().to_string();
    }
    c.to_string()
}

fn file_signature(path: &Path) -> Option<(u64, u128)> {
    let meta = fs::metadata(path).ok()?;
    let mtime = meta.modified().ok()?.duration_since(UNIX_EPOCH).ok()?.as_nanos();
    Some((meta.len(), mtime))
}

fn file_mtime_ms(path: &Path) -> i64 {
    fs::metadata(path).ok()
        .and_then(|m| m.modified().ok())
        .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
        .map(|d| d.as_millis() as i64)
        .unwrap_or(0)
}

struct HistoryRecord {
    workspace: String,
    first_prompt: String,
    fallback_prompt: String,
    last_timestamp: i64,
}

fn read_history_map(cb_home: &Path) -> HashMap<String, HistoryRecord> {
    let mut map: HashMap<String, HistoryRecord> = HashMap::new();
    let Ok(file) = File::open(cb_home.join("history.jsonl")) else { return map; };
    for line in BufReader::new(file).lines().flatten() {
        let trimmed = line.trim();
        if trimmed.is_empty() { continue; }
        let Ok(v) = serde_json::from_str::<Value>(trimmed) else { continue; };
        let Some(id) = v.get("sessionId").or_else(|| v.get("conversationId")).or_else(|| v.get("session_id")).and_then(|x| x.as_str()) else { continue; };
        if !is_valid_conversation_id(id) { continue; }
        let rec = map.entry(id.to_string()).or_insert_with(|| HistoryRecord {
            workspace: String::new(), first_prompt: String::new(), fallback_prompt: String::new(), last_timestamp: 0,
        });
        if rec.workspace.is_empty() {
            if let Some(ws) = v.get("project").or_else(|| v.get("cwd")).or_else(|| v.get("workspace")).or_else(|| v.get("projectPath")).and_then(|x| x.as_str()) {
                rec.workspace = normalize_workspace_path(ws);
            }
        }
        let (ts, _) = parse_timestamp_value(v.get("timestamp").or_else(|| v.get("created_at")));
        if ts > rec.last_timestamp { rec.last_timestamp = ts; }
        if let Some(disp) = v.get("display").or_else(|| v.get("prompt")).or_else(|| v.get("text")).and_then(|x| x.as_str()) {
            let d = clean_user_content(disp);
            if !d.is_empty() {
                let is_slash = d.starts_with('/') || v.get("type").and_then(|x| x.as_str()) == Some("slash_command");
                if !is_slash && rec.first_prompt.is_empty() { rec.first_prompt = d; }
                else if rec.fallback_prompt.is_empty() { rec.fallback_prompt = d; }
            }
        }
    }
    map
}

#[derive(Clone)]
struct CachedSessionMeta {
    size: u64,
    mtime_nanos: u128,
    is_sidechain: bool,
    cwd: String,
    summary_title: String,
    first_prompt: String,
    step_count: i64,
    last_active_ms: i64,
}

fn session_meta_cache() -> &'static Mutex<HashMap<PathBuf, CachedSessionMeta>> {
    static CACHE: OnceLock<Mutex<HashMap<PathBuf, CachedSessionMeta>>> = OnceLock::new();
    CACHE.get_or_init(|| Mutex::new(HashMap::new()))
}

fn scan_session_file_meta(path: &Path) -> Option<CachedSessionMeta> {
    let (size, mtime_nanos) = file_signature(path)?;
    if let Ok(guard) = session_meta_cache().lock() {
        if let Some(c) = guard.get(path) {
            if c.size == size && c.mtime_nanos == mtime_nanos { return Some(c.clone()); }
        }
    }
    let file = File::open(path).ok()?;
    let mut meta = CachedSessionMeta {
        size, mtime_nanos, is_sidechain: false, cwd: String::new(),
        summary_title: String::new(), first_prompt: String::new(),
        step_count: 0, last_active_ms: (mtime_nanos / 1_000_000) as i64,
    };
    let mut checked_sidechain = false;
    for line in BufReader::new(file).lines().flatten() {
        let trimmed = line.trim();
        if trimmed.is_empty() { continue; }
        let Ok(v) = serde_json::from_str::<Value>(trimmed) else { continue; };
        if !checked_sidechain {
            if let Some(sc) = v.get("isSidechain").and_then(|x| x.as_bool()) {
                meta.is_sidechain = sc;
                checked_sidechain = true;
            }
        }
        if meta.cwd.is_empty() {
            if let Some(c) = v.get("cwd").or_else(|| v.get("projectPath")).or_else(|| v.get("workspace")).and_then(|x| x.as_str()) {
                let norm = normalize_workspace_path(c);
                if !norm.is_empty() { meta.cwd = norm; }
            }
        }
        let (ts, _) = parse_timestamp_value(v.get("timestamp").or_else(|| v.get("created_at")));
        if ts > meta.last_active_ms { meta.last_active_ms = ts; }
        let rtype = v.get("type").and_then(|x| x.as_str()).unwrap_or("");
        if rtype == "custom-title" {
            if let Some(t) = v.get("customTitle").and_then(|x| x.as_str()) {
                if !t.trim().is_empty() { meta.summary_title = t.trim().to_string(); }
            }
        } else if rtype == "summary" && meta.summary_title.is_empty() {
            if let Some(t) = v.get("summary").or_else(|| v.get("content")).and_then(|x| x.as_str()) {
                if !t.trim().is_empty() { meta.summary_title = t.trim().to_string(); }
            }
        }
        let role = extract_record_role(&v);
        let is_user = rtype == "user" || role == "user" || rtype == "USER_INPUT";
        let is_assistant = rtype == "assistant" || role == "assistant" || role == "model" || rtype == "PLANNER_RESPONSE";
        if is_user || is_assistant { meta.step_count += 1; }
        if is_user && meta.first_prompt.is_empty() && !v.get("isMeta").and_then(|x| x.as_bool()).unwrap_or(false) {
            if let Some(rv) = v.get("message").and_then(|m| m.get("content")).or_else(|| v.get("content")) {
                let text = clean_user_content(&extract_text_from_value(rv));
                if !text.is_empty() { meta.first_prompt = text; }
            }
        }
    }
    if let Ok(mut guard) = session_meta_cache().lock() {
        if guard.len() > 1500 { guard.clear(); }
        guard.insert(path.to_path_buf(), meta.clone());
    }
    Some(meta)
}

fn read_project_dir_hint_cwd(proj_dir: &Path) -> String {
    for fname in ["sessions-index.json", "storage.json"] {
        if let Ok(text) = fs::read_to_string(proj_dir.join(fname)) {
            if let Ok(v) = serde_json::from_str::<Value>(&text) {
                for key in ["originalPath", "projectPath", "cwd", "workspace", "path"] {
                    if let Some(s) = v.get(key).and_then(|x| x.as_str()) {
                        let norm = normalize_workspace_path(s);
                        if !norm.is_empty() { return norm; }
                    }
                }
                if let Some(entries) = v.get("entries").and_then(|x| x.as_array()) {
                    for ent in entries {
                        if let Some(s) = ent.get("projectPath").or_else(|| ent.get("cwd")).and_then(|x| x.as_str()) {
                            let norm = normalize_workspace_path(s);
                            if !norm.is_empty() { return norm; }
                        }
                    }
                }
            }
        }
    }
    String::new()
}

fn find_transcript_path(cb_home: &Path, session_id: &str) -> Option<PathBuf> {
    if !is_valid_conversation_id(session_id) { return None; }
    let Ok(dirs) = fs::read_dir(cb_home.join("projects")) else { return None; };
    let target_name = format!("{session_id}.jsonl");
    for entry in dirs.flatten() {
        let p = entry.path();
        if !p.is_dir() { continue; }
        let direct = p.join(&target_name);
        if direct.is_file() { return Some(direct); }
        let nested = p.join("sessions").join(&target_name);
        if nested.is_file() { return Some(nested); }
    }
    None
}

struct CachedTranscriptText { size: u64, mtime_nanos: u128, lower_text: String, raw_text: String }
fn search_cache() -> &'static Mutex<HashMap<PathBuf, CachedTranscriptText>> {
    static CACHE: OnceLock<Mutex<HashMap<PathBuf, CachedTranscriptText>>> = OnceLock::new();
    CACHE.get_or_init(|| Mutex::new(HashMap::new()))
}

fn extract_snippet(text: &str, lower: &str, query_lower: &str) -> Option<String> {
    let idx = lower.find(query_lower)?;
    let start = text.char_indices().map(|(i, _)| i).take_while(|&i| i <= idx.saturating_sub(40)).last().unwrap_or(0);
    let end = text.char_indices().map(|(i, _)| i).find(|&i| i >= (idx + query_lower.len() + 60).min(text.len())).unwrap_or(text.len());
    Some(text[start..end].split_whitespace().collect::<Vec<_>>().join(" "))
}

fn search_transcript_file(path: &Path, query_lower: &str) -> Option<String> {
    let (size, mtime_nanos) = file_signature(path)?;
    if size > 16 * 1024 * 1024 {
        let file = File::open(path).ok()?;
        for line in BufReader::new(file).lines().flatten() {
            let lower = line.to_lowercase();
            if let Some(snippet) = extract_snippet(&line, &lower, query_lower) { return Some(snippet); }
        }
        return None;
    }
    if let Ok(guard) = search_cache().lock() {
        if let Some(entry) = guard.get(path) {
            if entry.size == size && entry.mtime_nanos == mtime_nanos {
                return extract_snippet(&entry.raw_text, &entry.lower_text, query_lower);
            }
        }
    }
    let raw_text = fs::read_to_string(path).ok()?;
    let lower_text = raw_text.to_lowercase();
    let hit = extract_snippet(&raw_text, &lower_text, query_lower);
    if let Ok(mut guard) = search_cache().lock() {
        if guard.len() > 200 { guard.clear(); }
        guard.insert(path.to_path_buf(), CachedTranscriptText { size, mtime_nanos, lower_text, raw_text });
    }
    hit
}

pub fn compute_cb_fingerprint() -> String {
    let cb_home = get_cb_home();
    let hist_sig = file_signature(&cb_home.join("history.jsonl")).unwrap_or((0, 0));
    let mut latest_mtime: u128 = 0;
    let mut file_count: usize = 0;
    if let Ok(proj_dirs) = fs::read_dir(cb_home.join("projects")) {
        for pdir in proj_dirs.flatten() {
            let pp = pdir.path();
            if !pp.is_dir() { continue; }
            if let Ok(files) = fs::read_dir(&pp) {
                for f in files.flatten() {
                    let fp = f.path();
                    if fp.extension().and_then(|e| e.to_str()) == Some("jsonl") {
                        file_count += 1;
                        if let Some((_, mt)) = file_signature(&fp) {
                            if mt > latest_mtime { latest_mtime = mt; }
                        }
                    }
                }
            }
        }
    }
    format!("{}:{}:{}:{}", hist_sig.0, hist_sig.1, file_count, latest_mtime)
}

#[derive(Serialize, Deserialize, Clone, Default)]
#[serde(rename_all = "camelCase")]
pub struct SessionMetaEntry {
    #[serde(default)] pub alias: String,
    #[serde(default)] pub pinned: bool,
    #[serde(default)] pub hidden: bool,
}
pub type SessionMetadataMap = HashMap<String, SessionMetaEntry>;

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct SessionSummary {
    pub id: String, pub title: String, pub first_prompt: String, pub step_count: i64,
    pub last_active_ms: i64, pub has_transcript: bool, pub match_snippet: String,
    pub alias: String, pub pinned: bool, pub hidden: bool,
}

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct ProjectGroup {
    pub key: String, pub name: String, pub path: String, pub exists: bool,
    pub last_active_ms: i64, pub has_pinned: bool, pub sessions: Vec<SessionSummary>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ProjectsStats { pub project_count: usize, pub session_count: usize, pub hidden_count: usize }

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ProjectsResponse { pub projects: Vec<ProjectGroup>, pub stats: ProjectsStats }

pub fn get_projects_and_sessions(search_query: &str, metadata: &SessionMetadataMap, include_hidden: bool) -> ProjectsResponse {
    let cb_home = get_cb_home();
    let history_map = read_history_map(&cb_home);
    struct RawSession {
        id: String, title: String, first_prompt: String, workspace: String,
        step_count: i64, last_active_ms: i64, transcript_path: Option<PathBuf>,
    }
    let mut session_map: HashMap<String, RawSession> = HashMap::new();
    if let Ok(proj_dirs) = fs::read_dir(cb_home.join("projects")) {
        for pdir in proj_dirs.flatten() {
            let pp = pdir.path();
            if !pp.is_dir() { continue; }
            let dir_name = pdir.file_name().to_str().unwrap_or("").to_string();
            if dir_name.is_empty() || dir_name.starts_with('.') { continue; }
            let mut dir_shared_cwd = read_project_dir_hint_cwd(&pp);
            let mut scan_dirs = vec![pp.clone()];
            let nested = pp.join("sessions");
            if nested.is_dir() { scan_dirs.push(nested); }
            let mut scanned_items: Vec<(String, PathBuf, CachedSessionMeta)> = Vec::new();
            for sd in scan_dirs {
                if let Ok(entries) = fs::read_dir(&sd) {
                    for ent in entries.flatten() {
                        let fp = ent.path();
                        if !fp.is_file() || fp.extension().and_then(|e| e.to_str()) != Some("jsonl") { continue; }
                        let stem = fp.file_stem().and_then(|s| s.to_str()).unwrap_or("").to_string();
                        if stem.is_empty() || stem.starts_with("agent-") || !is_valid_conversation_id(&stem) { continue; }
                        let Some(meta) = scan_session_file_meta(&fp) else { continue; };
                        if meta.is_sidechain || (meta.step_count == 0 && meta.first_prompt.is_empty() && meta.summary_title.is_empty() && meta.size < 64) { continue; }
                        if dir_shared_cwd.is_empty() && !meta.cwd.is_empty() { dir_shared_cwd = meta.cwd.clone(); }
                        scanned_items.push((stem, fp, meta));
                    }
                }
            }
            if dir_shared_cwd.is_empty() {
                for (id, _, _) in &scanned_items {
                    if let Some(h) = history_map.get(id) {
                        if !h.workspace.is_empty() { dir_shared_cwd = h.workspace.clone(); break; }
                    }
                }
            }
            if dir_shared_cwd.is_empty() { dir_shared_cwd = decode_compressed_project_dir(&dir_name); }
            for (id, fp, meta) in scanned_items {
                let hist = history_map.get(&id);
                let workspace = if !meta.cwd.is_empty() { meta.cwd.clone() }
                    else if let Some(h) = hist.filter(|h| !h.workspace.is_empty()) { h.workspace.clone() }
                    else { dir_shared_cwd.clone() };
                let first_prompt = if !meta.first_prompt.is_empty() { meta.first_prompt.clone() }
                    else if let Some(h) = hist.filter(|h| !h.first_prompt.is_empty()) { h.first_prompt.clone() }
                    else if !meta.summary_title.is_empty() { meta.summary_title.clone() }
                    else if let Some(h) = hist.filter(|h| !h.fallback_prompt.is_empty()) { h.fallback_prompt.clone() }
                    else { "(无标题会话)".to_string() };
                let title = if !meta.summary_title.is_empty() { meta.summary_title.clone() } else { first_prompt.clone() };
                let last_active_ms = meta.last_active_ms.max(hist.map(|h| h.last_timestamp).unwrap_or(0)).max(file_mtime_ms(&fp));
                session_map.insert(id.clone(), RawSession { id, title, first_prompt, workspace, step_count: meta.step_count, last_active_ms, transcript_path: Some(fp) });
            }
        }
    }
    for (id, hist) in &history_map {
        if session_map.contains_key(id) || hist.workspace.is_empty() { continue; }
        let fp_text = if !hist.first_prompt.is_empty() { hist.first_prompt.clone() }
            else if !hist.fallback_prompt.is_empty() { hist.fallback_prompt.clone() }
            else { "(无标题会话)".to_string() };
        session_map.insert(id.clone(), RawSession {
            id: id.clone(), title: fp_text.clone(), first_prompt: fp_text,
            workspace: hist.workspace.clone(), step_count: 0, last_active_ms: hist.last_timestamp, transcript_path: None,
        });
    }
    let query = search_query.trim().to_lowercase();
    let mut project_map: HashMap<String, ProjectGroup> = HashMap::new();
    let mut hidden_count: usize = 0;
    for sess in session_map.into_values() {
        let meta = metadata.get(&sess.id);
        let alias = meta.map(|m| m.alias.clone()).unwrap_or_default();
        let pinned = meta.map(|m| m.pinned).unwrap_or(false);
        let hidden = meta.map(|m| m.hidden).unwrap_or(false);
        if hidden { hidden_count += 1; if !include_hidden { continue; } }
        let project_path = if sess.workspace.is_empty() { "__NO_WORKSPACE__".to_string() } else { sess.workspace.clone() };
        let project_key = project_path.to_lowercase();
        let project_name = if project_path == "__NO_WORKSPACE__" { "未绑定目录的会话".to_string() } else {
            Path::new(&project_path).file_name().and_then(|s| s.to_str()).map(|s| s.to_string()).unwrap_or_else(|| project_path.clone())
        };
        let mut match_snippet = String::new();
        if !query.is_empty() {
            let meta_match = project_name.to_lowercase().contains(&query) || project_path.to_lowercase().contains(&query)
                || sess.title.to_lowercase().contains(&query) || sess.first_prompt.to_lowercase().contains(&query)
                || alias.to_lowercase().contains(&query) || sess.id.to_lowercase().contains(&query);
            if !meta_match {
                if let Some(ref tp) = sess.transcript_path {
                    if let Some(hit) = search_transcript_file(tp, &query) { match_snippet = hit; } else { continue; }
                } else { continue; }
            }
        }
        let proj = project_map.entry(project_key.clone()).or_insert_with(|| {
            let real_path = if project_path == "__NO_WORKSPACE__" { String::new() } else { project_path.clone() };
            let exists = !real_path.is_empty() && Path::new(&real_path).exists();
            ProjectGroup { key: project_key, name: project_name, path: real_path, exists, last_active_ms: 0, has_pinned: false, sessions: Vec::new() }
        });
        if sess.last_active_ms > proj.last_active_ms { proj.last_active_ms = sess.last_active_ms; }
        if pinned { proj.has_pinned = true; }
        proj.sessions.push(SessionSummary {
            id: sess.id, title: sess.title, first_prompt: sess.first_prompt, step_count: sess.step_count,
            last_active_ms: sess.last_active_ms, has_transcript: sess.transcript_path.is_some(),
            match_snippet, alias, pinned, hidden,
        });
    }
    let mut projects: Vec<ProjectGroup> = project_map.into_values().collect();
    for p in &mut projects { p.sessions.sort_by(|a, b| b.pinned.cmp(&a.pinned).then_with(|| b.last_active_ms.cmp(&a.last_active_ms))); }
    projects.sort_by(|a, b| b.has_pinned.cmp(&a.has_pinned).then_with(|| b.last_active_ms.cmp(&a.last_active_ms)));
    let session_count = projects.iter().map(|p| p.sessions.len()).sum();
    ProjectsResponse { stats: ProjectsStats { project_count: projects.len(), session_count, hidden_count }, projects }
}

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct ToolOutputItem { pub step_index: i64, #[serde(rename = "type")] pub kind: String, pub created_at: String, pub content: String }

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct TranscriptMessage {
    pub role: String, pub step_index: i64, pub created_at: String, pub model: String,
    pub content: String, pub thinking: String, pub tool_calls: Vec<Value>, pub tool_outputs: Vec<ToolOutputItem>,
}

#[derive(Serialize, Clone, Default)]
#[serde(rename_all = "camelCase")]
pub struct SessionTelemetry {
    pub turns: usize, pub steps: i64, pub total_tokens: i64, pub total_input_tokens: i64,
    pub total_cache_tokens: i64, pub total_output_tokens: i64, pub last_context_tokens: i64, pub cache_hit_pct: Option<f64>,
}

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct CheckpointItem { pub step_index: i64, pub created_at: String, pub kind: String, pub tokens: i64, pub preview: String }

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct TouchedFileItem { pub path: String, pub actions: Vec<String>, pub count: usize, pub last_step_index: i64, pub last_created_at: String }

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TranscriptResponse {
    pub messages: Vec<TranscriptMessage>, pub missing_transcript: bool, pub telemetry: SessionTelemetry,
    pub total_messages: usize, pub checkpoints: Vec<CheckpointItem>, pub touched_files: Vec<TouchedFileItem>,
}

fn extract_usage_tuple(step: &Value) -> (i64, i64, i64) {
    let Some(u) = step.get("message").and_then(|m| m.get("usage")).or_else(|| step.get("usage")).or_else(|| step.get("token_usage")) else { return (0, 0, 0); };
    let raw_in = u.get("input_tokens").or_else(|| u.get("prompt_tokens")).and_then(|x| x.as_i64()).unwrap_or(0);
    let cache_create = u.get("cache_creation_input_tokens").and_then(|x| x.as_i64()).unwrap_or(0);
    let cache_read = u.get("cache_read_input_tokens").or_else(|| u.get("cache_read_tokens")).and_then(|x| x.as_i64()).unwrap_or(0);
    let out = u.get("output_tokens").or_else(|| u.get("completion_tokens")).and_then(|x| x.as_i64()).unwrap_or(0);
    (raw_in + cache_create, cache_read, out)
}

fn extract_model_name(step: &Value) -> String {
    for src in [step.get("message"), Some(step)] {
        if let Some(m) = src {
            for k in ["model", "model_name", "modelName"] {
                if let Some(s) = m.get(k).and_then(|x| x.as_str()) {
                    let t = s.trim();
                    if !t.is_empty() && t != "<synthetic>" { return t.to_string(); }
                }
            }
        }
    }
    "未记录模型".to_string()
}

pub fn get_session_transcript(conversation_id: &str) -> Result<TranscriptResponse, String> {
    if !is_valid_conversation_id(conversation_id) { return Err("无效的会话 ID".to_string()); }
    let Some(transcript_path) = find_transcript_path(&get_cb_home(), conversation_id) else {
        return Ok(TranscriptResponse {
            messages: Vec::new(), missing_transcript: true, telemetry: SessionTelemetry::default(),
            total_messages: 0, checkpoints: Vec::new(), touched_files: Vec::new(),
        });
    };
    let file = File::open(&transcript_path).map_err(|e| e.to_string())?;
    let mut messages: Vec<TranscriptMessage> = Vec::new();
    let mut pending_outputs: Vec<ToolOutputItem> = Vec::new();
    let mut telemetry = SessionTelemetry::default();
    let mut checkpoints: Vec<CheckpointItem> = Vec::new();
    let mut file_map: HashMap<String, TouchedFileItem> = HashMap::new();
    let mut usage_by_msg_id: HashMap<String, (i64, i64, i64)> = HashMap::new();
    let mut anon_usage_idx: usize = 0;

    let flush_outputs = |msgs: &mut Vec<TranscriptMessage>, pending: &mut Vec<ToolOutputItem>| {
        if pending.is_empty() { return; }
        if let Some(last) = msgs.last_mut() {
            if last.role == "assistant" { last.tool_outputs.append(pending); return; }
        }
        let first = pending[0].clone();
        msgs.push(TranscriptMessage {
            role: "system".to_string(), step_index: first.step_index, created_at: first.created_at,
            model: String::new(), content: String::new(), thinking: String::new(),
            tool_calls: Vec::new(), tool_outputs: std::mem::take(pending),
        });
    };

    let mut step_counter: i64 = 0;
    for line in BufReader::new(file).lines().flatten() {
        let trimmed = line.trim();
        if trimmed.is_empty() { continue; }
        let Ok(step) = serde_json::from_str::<Value>(trimmed) else { continue; };
        let step_type = step.get("type").and_then(|x| x.as_str()).unwrap_or("");
        let eff_role = extract_record_role(&step);
        let (_, created_at) = parse_timestamp_value(step.get("timestamp").or_else(|| step.get("created_at")));
        let (inp, cread, out) = extract_usage_tuple(&step);
        if inp > 0 || cread > 0 || out > 0 {
            let key = step.get("message").and_then(|m| m.get("id"))
                .or_else(|| step.get("requestId"))
                .or_else(|| step.get("id"))
                .and_then(|x| x.as_str())
                .map(|s| s.to_string()).unwrap_or_else(|| { anon_usage_idx += 1; format!("_anon_{anon_usage_idx}") });
            usage_by_msg_id.insert(key, (inp, cread, out));
            if inp + cread > 0 { telemetry.last_context_tokens = inp + cread; }
        }
        if step_type == "summary" || step.get("subtype").and_then(|x| x.as_str()).is_some_and(|s| s.contains("compact")) {
            let preview: String = step.get("summary").or_else(|| step.get("content")).and_then(|x| x.as_str()).unwrap_or("").trim().chars().take(80).collect();
            checkpoints.push(CheckpointItem {
                step_index: step_counter, created_at: created_at.clone(),
                kind: if step_type == "summary" { "SUMMARY".to_string() } else { "COMPACT".to_string() },
                tokens: inp + cread + out, preview,
            });
            continue;
        }
        if step_type == "error" || step.get("isApiErrorMessage").and_then(|x| x.as_bool()).unwrap_or(false) {
            flush_outputs(&mut messages, &mut pending_outputs);
            let content = step.get("error").or_else(|| step.get("content")).or_else(|| step.get("message").and_then(|m| m.get("content")))
                .map(extract_text_from_value).unwrap_or_default().trim().to_string();
            if !content.is_empty() {
                messages.push(TranscriptMessage { role: "error".to_string(), step_index: step_counter, created_at, model: String::new(), content, thinking: String::new(), tool_calls: Vec::new(), tool_outputs: Vec::new() });
                step_counter += 1;
            }
            continue;
        }
        // Standalone tool result / function_call_output record
        if matches!(step_type, "function_call_output" | "tool_result") || eff_role == "tool" {
            let out_txt = step.as_object().map(extract_tool_result_text).unwrap_or_default();
            if !out_txt.is_empty() {
                pending_outputs.push(ToolOutputItem { step_index: step_counter, kind: "TOOL_RESULT".to_string(), created_at, content: out_txt });
            }
            continue;
        }
        // Standalone function_call / tool_use record
        if matches!(step_type, "function_call" | "tool_use" | "tool_call") {
            let name = step.get("name").and_then(|x| x.as_str()).unwrap_or("tool");
            let args = step.get("arguments").or_else(|| step.get("input")).cloned().unwrap_or(Value::Object(serde_json::Map::new()));
            let tc = json!({ "name": name, "arguments": args });
            collect_touched_files(std::slice::from_ref(&tc), step_counter, &created_at, &mut file_map);
            if let Some(last) = messages.last_mut().filter(|m| m.role == "assistant") {
                last.tool_calls.push(tc);
            } else {
                messages.push(TranscriptMessage { role: "assistant".to_string(), step_index: step_counter, created_at, model: String::new(), content: String::new(), thinking: String::new(), tool_calls: vec![tc], tool_outputs: Vec::new() });
                step_counter += 1;
            }
            continue;
        }
        // User message (Claude Code & CodeBuddy top-level role:"user" formats)
        if step_type == "user" || eff_role == "user" || step_type == "USER_INPUT" {
            let is_meta = step.get("isMeta").and_then(|x| x.as_bool()).unwrap_or(false);
            let mut user_text_parts: Vec<String> = Vec::new();
            if let Some(cv) = step.get("message").and_then(|m| m.get("content")).or_else(|| step.get("content")) {
                if let Some(s) = cv.as_str() {
                    let c = clean_user_content(s);
                    if !c.is_empty() { user_text_parts.push(c); }
                } else if let Some(arr) = cv.as_array() {
                    for item in arr {
                        if let Some(s) = item.as_str() {
                            let c = clean_user_content(s);
                            if !c.is_empty() { user_text_parts.push(c); }
                        } else if let Some(obj) = item.as_object() {
                            let bt = obj.get("type").and_then(|x| x.as_str()).unwrap_or("");
                            if matches!(bt, "tool_result" | "function_call_output") {
                                let out_txt = extract_tool_result_text(obj);
                                if !out_txt.is_empty() {
                                    pending_outputs.push(ToolOutputItem { step_index: step_counter, kind: "TOOL_RESULT".to_string(), created_at: created_at.clone(), content: out_txt });
                                }
                            } else if matches!(bt, "text" | "input_text" | "output_text" | "") {
                                if let Some(t) = obj.get("text").or_else(|| obj.get("content")).and_then(|x| x.as_str()) {
                                    let c = clean_user_content(t);
                                    if !c.is_empty() { user_text_parts.push(c); }
                                }
                            }
                        }
                    }
                }
            }
            if !is_meta && !user_text_parts.is_empty() {
                flush_outputs(&mut messages, &mut pending_outputs);
                telemetry.turns += 1;
                messages.push(TranscriptMessage { role: "user".to_string(), step_index: step_counter, created_at, model: String::new(), content: user_text_parts.join("\n"), thinking: String::new(), tool_calls: Vec::new(), tool_outputs: Vec::new() });
                step_counter += 1;
            }
            continue;
        }
        // Assistant message (Claude Code & CodeBuddy top-level role:"assistant" formats)
        if step_type == "assistant" || eff_role == "assistant" || eff_role == "model" || step_type == "PLANNER_RESPONSE" {
            flush_outputs(&mut messages, &mut pending_outputs);
            let model = extract_model_name(&step);
            let model_clean = if model == "未记录模型" { String::new() } else { model };
            let mut text_parts: Vec<String> = Vec::new();
            let mut thinking_parts: Vec<String> = Vec::new();
            let mut tool_calls: Vec<Value> = Vec::new();
            if let Some(tcs) = step.get("tool_calls").or_else(|| step.get("message").and_then(|m| m.get("tool_calls"))).and_then(|x| x.as_array()) {
                tool_calls.extend(tcs.iter().cloned());
            }
            if let Some(th) = step.get("thinking").or_else(|| step.get("reasoning_content")).and_then(|x| x.as_str()) {
                if !th.trim().is_empty() { thinking_parts.push(th.trim().to_string()); }
            }
            if let Some(cv) = step.get("message").and_then(|m| m.get("content")).or_else(|| step.get("content")) {
                if let Some(s) = cv.as_str() {
                    if !s.trim().is_empty() { text_parts.push(s.trim().to_string()); }
                } else if let Some(arr) = cv.as_array() {
                    for item in arr {
                        let Some(obj) = item.as_object() else { continue; };
                        match obj.get("type").and_then(|x| x.as_str()).unwrap_or("") {
                            "text" | "output_text" | "input_text" | "" => {
                                if let Some(t) = obj.get("text").or_else(|| obj.get("content")).and_then(|x| x.as_str()) {
                                    if !t.trim().is_empty() { text_parts.push(t.trim().to_string()); }
                                }
                            }
                            "thinking" | "reasoning" | "reasoning_text" => {
                                if let Some(t) = obj.get("thinking").or_else(|| obj.get("text")).or_else(|| obj.get("summary")).and_then(|x| x.as_str()) {
                                    if !t.trim().is_empty() { thinking_parts.push(t.trim().to_string()); }
                                }
                            }
                            "tool_use" | "tool_call" | "function_call" => {
                                let name = obj.get("name").and_then(|x| x.as_str()).unwrap_or("tool");
                                let input = obj.get("input").or_else(|| obj.get("arguments")).cloned().unwrap_or(Value::Object(serde_json::Map::new()));
                                tool_calls.push(json!({ "name": name, "arguments": input }));
                            }
                            _ => {}
                        }
                    }
                }
            }
            if !text_parts.is_empty() || !thinking_parts.is_empty() || !tool_calls.is_empty() {
                collect_touched_files(&tool_calls, step_counter, &created_at, &mut file_map);
                messages.push(TranscriptMessage { role: "assistant".to_string(), step_index: step_counter, created_at, model: model_clean, content: text_parts.join("\n\n"), thinking: thinking_parts.join("\n\n"), tool_calls, tool_outputs: Vec::new() });
                step_counter += 1;
            }
        }
    }
    flush_outputs(&mut messages, &mut pending_outputs);
    for (inp, cread, out) in usage_by_msg_id.values() {
        telemetry.total_input_tokens += inp;
        telemetry.total_cache_tokens += cread;
        telemetry.total_output_tokens += out;
    }
    telemetry.steps = step_counter;
    let cum_prompt = telemetry.total_input_tokens + telemetry.total_cache_tokens;
    telemetry.total_tokens = cum_prompt + telemetry.total_output_tokens;
    if cum_prompt > 0 { telemetry.cache_hit_pct = Some((telemetry.total_cache_tokens as f64 / cum_prompt as f64) * 100.0); }
    let mut touched_files: Vec<TouchedFileItem> = file_map.into_values().collect();
    touched_files.sort_by(|a, b| b.last_step_index.cmp(&a.last_step_index));
    let total_messages = messages.len();
    Ok(TranscriptResponse { messages, missing_transcript: false, telemetry, total_messages, checkpoints, touched_files })
}

fn classify_file_tool_action(name: &str) -> Option<&'static str> {
    let lower = name.to_ascii_lowercase();
    match lower.rsplit(':').next().unwrap_or(&lower) {
        "write" | "write_file" | "write_to_file" | "create_file" => Some("写入"),
        "edit" | "multiedit" | "notebookedit" | "edit_file" | "replace_file_content" | "multi_replace_file_content" | "patch_file" | "apply_patch" | "str_replace" => Some("修改"),
        "delete_file" | "remove_file" => Some("删除"),
        "move_file" | "rename_file" => Some("移动"),
        _ => None,
    }
}

fn extract_path_from_args(args: &Value) -> Option<String> {
    let parsed_storage;
    let obj = if let Some(o) = args.as_object() { o }
        else if let Some(s) = args.as_str() { parsed_storage = serde_json::from_str::<Value>(s).ok()?; parsed_storage.as_object()? }
        else { return None; };
    for key in ["file_path", "filePath", "notebook_path", "TargetFile", "target_file", "AbsolutePath", "absolute_path", "path", "file", "filename"] {
        if let Some(p) = obj.get(key).and_then(|v| v.as_str()) {
            if !p.trim().is_empty() { return Some(p.trim().to_string()); }
        }
    }
    None
}

fn collect_touched_files(tool_calls: &[Value], step_index: i64, created_at: &str, file_map: &mut HashMap<String, TouchedFileItem>) {
    for tc in tool_calls {
        let name = tc.get("name").or_else(|| tc.get("function").and_then(|f| f.get("name"))).and_then(|v| v.as_str()).unwrap_or("");
        let Some(action) = classify_file_tool_action(name) else { continue; };
        let args = tc.get("arguments").or_else(|| tc.get("args")).or_else(|| tc.get("input")).or_else(|| tc.get("function").and_then(|f| f.get("arguments")));
        let Some(raw_path) = args.and_then(extract_path_from_args) else { continue; };
        let entry = file_map.entry(raw_path.clone()).or_insert_with(|| TouchedFileItem { path: raw_path, actions: Vec::new(), count: 0, last_step_index: step_index, last_created_at: created_at.to_string() });
        entry.count += 1;
        if !entry.actions.iter().any(|a| a == action) { entry.actions.push(action.to_string()); }
        if step_index >= entry.last_step_index { entry.last_step_index = step_index; entry.last_created_at = created_at.to_string(); }
    }
}

fn default_close_action() -> String { "tray".to_string() }
fn default_terminal_mode() -> String { "new_tab".to_string() }
fn default_shell() -> String { "auto".to_string() }
fn default_auto_refresh() -> bool { true }
fn default_theme() -> String { "sky".to_string() }
fn default_font_size() -> u8 { 14 }
fn default_proxy_enabled() -> bool { false }
fn default_proxy_url() -> String { "http://127.0.0.1:7890".to_string() }
fn default_no_proxy() -> String { "localhost,127.0.0.1,::1".to_string() }
fn default_boot_anim_enabled() -> bool { true }
fn default_live_bg_enabled() -> bool { true }
fn default_bg_opacity() -> u8 { 28 }
fn default_boot_duration_ms() -> u32 { 2000 }

#[derive(Serialize, Deserialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct AppSettings {
    #[serde(default = "default_close_action")] pub close_action: String,
    #[serde(default = "default_terminal_mode")] pub terminal_mode: String,
    #[serde(default = "default_shell")] pub shell: String,
    #[serde(default = "default_auto_refresh")] pub auto_refresh: bool,
    #[serde(default = "default_theme")] pub theme: String,
    #[serde(default = "default_font_size")] pub font_size: u8,
    #[serde(default = "default_proxy_enabled")] pub proxy_enabled: bool,
    #[serde(default = "default_proxy_url")] pub proxy_url: String,
    #[serde(default = "default_no_proxy")] pub no_proxy: String,
    #[serde(default = "default_boot_anim_enabled")] pub boot_anim_enabled: bool,
    #[serde(default = "default_live_bg_enabled")] pub live_bg_enabled: bool,
    #[serde(default = "default_bg_opacity")] pub bg_opacity: u8,
    #[serde(default = "default_boot_duration_ms")] pub boot_duration_ms: u32,
    #[serde(default)] pub intro_video_path: String,
    #[serde(default)] pub loop_video_path: String,
}

impl Default for AppSettings {
    fn default() -> Self {
        Self {
            close_action: default_close_action(), terminal_mode: default_terminal_mode(), shell: default_shell(),
            auto_refresh: default_auto_refresh(), theme: default_theme(), font_size: default_font_size(),
            proxy_enabled: default_proxy_enabled(), proxy_url: default_proxy_url(), no_proxy: default_no_proxy(),
            boot_anim_enabled: default_boot_anim_enabled(), live_bg_enabled: default_live_bg_enabled(),
            bg_opacity: default_bg_opacity(), boot_duration_ms: default_boot_duration_ms(),
            intro_video_path: String::new(), loop_video_path: String::new(),
        }
    }
}

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct DaySplitUsage { pub day: String, pub input_tokens: i64, pub cache_tokens: i64, pub output_tokens: i64, pub tokens: i64, pub models: Vec<ModelUsage> }

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct ModelUsage { pub model: String, pub tokens: i64, pub calls: usize }

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct SessionAnalyticsItem {
    pub id: String, pub title: String, pub alias: String, pub project_key: String, pub project_name: String,
    pub project_path: String, pub last_active_ms: i64, pub day: String, pub turns: usize, pub steps: i64,
    pub input_tokens: i64, pub cache_tokens: i64, pub output_tokens: i64, pub total_tokens: i64,
    pub peak_context_tokens: i64, pub models: Vec<ModelUsage>, pub daily: Vec<DaySplitUsage>,
}

#[derive(Serialize, Clone, Default)]
#[serde(rename_all = "camelCase")]
pub struct UsageAnalytics {
    pub total_sessions: usize, pub total_turns: usize, pub total_steps: i64, pub total_tokens: i64,
    pub total_input_tokens: i64, pub total_cache_tokens: i64, pub total_output_tokens: i64,
    pub peak_context_tokens: i64, pub avg_cache_hit_pct: Option<f64>, pub sessions: Vec<SessionAnalyticsItem>,
}

#[derive(Clone, Default)]
struct DailyBucket { input_tokens: i64, cache_tokens: i64, output_tokens: i64, models: HashMap<String, (i64, usize)> }

#[derive(Clone)]
struct CachedFileStats {
    size: u64, mtime_nanos: u128, turns: usize, steps: i64, input_tokens: i64, cache_tokens: i64,
    output_tokens: i64, peak_context_tokens: i64, models: HashMap<String, (i64, usize)>, daily: HashMap<String, DailyBucket>,
}

fn analytics_cache() -> &'static Mutex<HashMap<PathBuf, CachedFileStats>> {
    static CACHE: OnceLock<Mutex<HashMap<PathBuf, CachedFileStats>>> = OnceLock::new();
    CACHE.get_or_init(|| Mutex::new(HashMap::new()))
}

fn scan_transcript_stats(path: &Path, fallback_day: &str) -> Option<CachedFileStats> {
    let (size, mtime_nanos) = file_signature(path)?;
    if let Ok(guard) = analytics_cache().lock() {
        if let Some(c) = guard.get(path) { if c.size == size && c.mtime_nanos == mtime_nanos { return Some(c.clone()); } }
    }
    let file = File::open(path).ok()?;
    let mut turns: usize = 0;
    let mut steps: i64 = 0;
    struct MsgUsageRec { inp: i64, cread: i64, out: i64, model: String, day: String }
    let mut usage_map: HashMap<String, MsgUsageRec> = HashMap::new();
    let mut anon_idx: usize = 0;
    for line in BufReader::new(file).lines().flatten() {
        let trimmed = line.trim();
        if trimmed.is_empty() { continue; }
        let Ok(step) = serde_json::from_str::<Value>(trimmed) else { continue; };
        let rtype = step.get("type").and_then(|x| x.as_str()).unwrap_or("");
        let role = extract_record_role(&step);
        if rtype == "user" || role == "user" || rtype == "USER_INPUT" {
            steps += 1;
            if !step.get("isMeta").and_then(|x| x.as_bool()).unwrap_or(false) {
                if step.get("message").and_then(|m| m.get("content")).or_else(|| step.get("content"))
                    .map(|rv| !clean_user_content(&extract_text_from_value(rv)).is_empty()).unwrap_or(false) { turns += 1; }
            }
        } else if rtype == "assistant" || role == "assistant" || role == "model" || rtype == "PLANNER_RESPONSE" { steps += 1; }
        let (inp, cread, out) = extract_usage_tuple(&step);
        if inp > 0 || cread > 0 || out > 0 {
            let key = step.get("message").and_then(|m| m.get("id")).or_else(|| step.get("requestId")).or_else(|| step.get("id")).and_then(|x| x.as_str())
                .map(|s| s.to_string()).unwrap_or_else(|| { anon_idx += 1; format!("_anon_{anon_idx}") });
            let (ms, _) = parse_timestamp_value(step.get("timestamp").or_else(|| step.get("created_at")));
            let day = if ms > 0 { ms_to_day_string(ms) } else { fallback_day.to_string() };
            usage_map.insert(key, MsgUsageRec { inp, cread, out, model: extract_model_name(&step), day });
        }
    }
    let mut stats = CachedFileStats { size, mtime_nanos, turns, steps, input_tokens: 0, cache_tokens: 0, output_tokens: 0, peak_context_tokens: 0, models: HashMap::new(), daily: HashMap::new() };
    for rec in usage_map.into_values() {
        stats.input_tokens += rec.inp; stats.cache_tokens += rec.cread; stats.output_tokens += rec.out;
        let ctx = rec.inp + rec.cread;
        if ctx > stats.peak_context_tokens { stats.peak_context_tokens = ctx; }
        let step_total = rec.inp + rec.cread + rec.out;
        let me = stats.models.entry(rec.model.clone()).or_insert((0, 0)); me.0 += step_total; me.1 += 1;
        if rec.day != "未知" {
            let de = stats.daily.entry(rec.day).or_default();
            de.input_tokens += rec.inp; de.cache_tokens += rec.cread; de.output_tokens += rec.out;
            let dme = de.models.entry(rec.model).or_insert((0, 0)); dme.0 += step_total; dme.1 += 1;
        }
    }
    if let Ok(mut guard) = analytics_cache().lock() {
        if guard.len() > 500 { guard.clear(); }
        guard.insert(path.to_path_buf(), stats.clone());
    }
    Some(stats)
}

fn ms_to_day_string(ms: i64) -> String {
    if ms <= 0 { return "未知".to_string(); }
    let secs = (ms / 1000) + 8 * 3600;
    let z = secs.div_euclid(86400) + 719468;
    let era = if z >= 0 { z } else { z - 146096 } / 146097;
    let doe = (z - era * 146097) as u64;
    let yoe = (doe - doe / 1460 + doe / 36524 - doe / 146096) / 365;
    let y = (yoe as i64) + era * 400;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let d = doy - (153 * mp + 2) / 5 + 1;
    let m = if mp < 10 { mp + 3 } else { mp - 9 };
    let year = if m <= 2 { y + 1 } else { y };
    format!("{:04}-{:02}-{:02}", year, m, d)
}

pub fn get_usage_analytics(metadata: &SessionMetadataMap) -> UsageAnalytics {
    let cb_home = get_cb_home();
    let res = get_projects_and_sessions("", metadata, true);
    let mut analytics = UsageAnalytics::default();
    for proj in res.projects {
        for sess in proj.sessions {
            analytics.total_sessions += 1;
            let day = ms_to_day_string(sess.last_active_ms);
            let mut item = SessionAnalyticsItem {
                id: sess.id.clone(), title: if !sess.first_prompt.is_empty() { sess.first_prompt.clone() } else { sess.title.clone() },
                alias: sess.alias.clone(), project_key: proj.key.clone(), project_name: proj.name.clone(),
                project_path: proj.path.clone(), last_active_ms: sess.last_active_ms, day: day.clone(),
                turns: 0, steps: sess.step_count, input_tokens: 0, cache_tokens: 0, output_tokens: 0,
                total_tokens: 0, peak_context_tokens: 0, models: Vec::new(), daily: Vec::new(),
            };
            if let Some(tp) = find_transcript_path(&cb_home, &sess.id) {
                if let Some(st) = scan_transcript_stats(&tp, &day) {
                    item.turns = st.turns; item.steps = item.steps.max(st.steps);
                    item.input_tokens = st.input_tokens; item.cache_tokens = st.cache_tokens; item.output_tokens = st.output_tokens;
                    item.total_tokens = st.input_tokens + st.cache_tokens + st.output_tokens; item.peak_context_tokens = st.peak_context_tokens;
                    let mut mlist: Vec<ModelUsage> = st.models.into_iter().map(|(model, (tokens, calls))| ModelUsage { model, tokens, calls }).collect();
                    mlist.sort_by(|a, b| b.tokens.cmp(&a.tokens));
                    item.models = mlist;
                    let mut dlist: Vec<DaySplitUsage> = st.daily.into_iter().map(|(d, b)| {
                        let mut dmodels: Vec<ModelUsage> = b.models.into_iter().map(|(model, (tokens, calls))| ModelUsage { model, tokens, calls }).collect();
                        dmodels.sort_by(|a, b| b.tokens.cmp(&a.tokens));
                        DaySplitUsage { day: d, input_tokens: b.input_tokens, cache_tokens: b.cache_tokens, output_tokens: b.output_tokens, tokens: b.input_tokens + b.cache_tokens + b.output_tokens, models: dmodels }
                    }).collect();
                    dlist.sort_by(|a, b| a.day.cmp(&b.day));
                    item.daily = dlist;
                    analytics.total_turns += item.turns; analytics.total_steps += item.steps;
                    analytics.total_input_tokens += item.input_tokens; analytics.total_cache_tokens += item.cache_tokens; analytics.total_output_tokens += item.output_tokens;
                    if item.peak_context_tokens > analytics.peak_context_tokens { analytics.peak_context_tokens = item.peak_context_tokens; }
                }
            }
            analytics.sessions.push(item);
        }
    }
    let cum_prompt = analytics.total_input_tokens + analytics.total_cache_tokens;
    analytics.total_tokens = cum_prompt + analytics.total_output_tokens;
    if cum_prompt > 0 { analytics.avg_cache_hit_pct = Some((analytics.total_cache_tokens as f64 / cum_prompt as f64) * 100.0); }
    analytics
}

#[derive(Serialize, Clone, Default)]
#[serde(rename_all = "camelCase")]
pub struct GitStatusInfo { pub is_git: bool, pub branch: String, pub dirty_count: usize, pub ahead: usize, pub behind: usize }

pub fn get_project_git_status(project_path: &str) -> GitStatusInfo {
    let p = Path::new(project_path);
    if project_path.trim().is_empty() || !p.is_dir() { return GitStatusInfo::default(); }
    let mut cmd = std::process::Command::new("git");
    cmd.args(["-C", project_path, "status", "--porcelain", "-b"]);
    #[cfg(windows)] { use std::os::windows::process::CommandExt; cmd.creation_flags(0x08000000); }
    let Ok(out) = cmd.output() else { return GitStatusInfo::default(); };
    if !out.status.success() { return GitStatusInfo::default(); }
    let text = String::from_utf8_lossy(&out.stdout);
    let mut info = GitStatusInfo { is_git: true, ..Default::default() };
    for (idx, line) in text.lines().enumerate() {
        if idx == 0 && line.starts_with("## ") {
            let rest = &line[3..];
            let bp = rest.split("...").next().unwrap_or(rest);
            info.branch = bp.strip_prefix("No commits yet on ").unwrap_or(bp).split(' ').next().unwrap_or("").trim().to_string();
            if let Some(bs) = rest.find('[') {
                if let Some(be) = rest[bs..].find(']') {
                    for part in rest[bs + 1..bs + be].split(',') {
                        let pt = part.trim();
                        if let Some(n) = pt.strip_prefix("ahead ") { info.ahead = n.trim().parse().unwrap_or(0); }
                        else if let Some(n) = pt.strip_prefix("behind ") { info.behind = n.trim().parse().unwrap_or(0); }
                    }
                }
            }
        } else if !line.trim().is_empty() { info.dirty_count += 1; }
    }
    info
}

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct McpConfigResponse { pub config_path: String, pub mcp_servers: Value }

fn resolve_mcp_settings_path() -> PathBuf {
    let cb_home = get_cb_home();
    let dot_mcp = cb_home.join(".mcp.json");
    if dot_mcp.exists() { return dot_mcp; }
    let plain_mcp = cb_home.join("mcp.json");
    if plain_mcp.exists() { return plain_mcp; }
    let settings_mcp = cb_home.join("settings.json");
    if let Ok(text) = fs::read_to_string(&settings_mcp) {
        if let Ok(root) = serde_json::from_str::<Value>(&text) {
            if root.get("mcpServers").and_then(|v| v.as_object()).is_some_and(|m| !m.is_empty()) { return settings_mcp; }
        }
    }
    dot_mcp
}

pub fn read_mcp_config() -> McpConfigResponse {
    let path = resolve_mcp_settings_path();
    let mut servers = Value::Object(serde_json::Map::new());
    if let Ok(text) = fs::read_to_string(&path) {
        if let Ok(root) = serde_json::from_str::<Value>(&text) {
            if let Some(m) = root.get("mcpServers").and_then(|v| v.as_object()) { servers = Value::Object(m.clone()); }
        }
    }
    McpConfigResponse { config_path: path.to_string_lossy().into_owned(), mcp_servers: servers }
}

pub fn write_mcp_config(mcp_servers: Value) -> Result<McpConfigResponse, String> {
    if !mcp_servers.is_object() { return Err("mcpServers 必须是 JSON 对象".to_string()); }
    let path = resolve_mcp_settings_path();
    if let Some(parent) = path.parent() { let _ = fs::create_dir_all(parent); }
    let mut root = fs::read_to_string(&path).ok().and_then(|t| serde_json::from_str::<Value>(&t).ok()).unwrap_or_else(|| Value::Object(serde_json::Map::new()));
    if let Some(obj) = root.as_object_mut() { obj.insert("mcpServers".to_string(), mcp_servers.clone()); }
    else { let mut map = serde_json::Map::new(); map.insert("mcpServers".to_string(), mcp_servers.clone()); root = Value::Object(map); }
    let json = serde_json::to_string_pretty(&root).map_err(|e| e.to_string())?;
    fs::write(&path, json).map_err(|e| format!("写入 MCP 配置失败: {e}"))?;
    Ok(McpConfigResponse { config_path: path.to_string_lossy().into_owned(), mcp_servers })
}

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct SkillFileItem { pub scope: String, pub name: String, pub path: String, pub description: String, pub content: String }

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct ConfigFileDoc { pub path: String, pub exists: bool, pub content: String }

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct CbConfigHubResponse {
    pub skills_dir_global: String, pub skills: Vec<SkillFileItem>, pub hooks: ConfigFileDoc,
    pub settings: ConfigFileDoc, pub global_prompt: ConfigFileDoc, pub project_prompt: Option<ConfigFileDoc>,
}

fn extract_skill_description(content: &str) -> String {
    for line in content.lines().take(20) {
        if let Some(rest) = line.trim().strip_prefix("description:") { return rest.trim().trim_matches('"').trim_matches('\'').to_string(); }
    }
    for line in content.lines() {
        let t = line.trim();
        if !t.is_empty() && !t.starts_with("---") && !t.starts_with('#') { return t.chars().take(80).collect(); }
    }
    String::new()
}

fn scan_skills_in_dir(dir: &Path, scope: &str, out: &mut Vec<SkillFileItem>, seen: &mut HashSet<String>) {
    let Ok(entries) = fs::read_dir(dir) else { return; };
    for ent in entries.flatten() {
        let p = ent.path();
        if !p.is_dir() { continue; }
        let skill_md = p.join("SKILL.md");
        if !skill_md.exists() { continue; }
        let key = skill_md.to_string_lossy().into_owned();
        if !seen.insert(key.clone()) { continue; }
        let name = p.file_name().and_then(|s| s.to_str()).unwrap_or("unknown").to_string();
        let content = fs::read_to_string(&skill_md).unwrap_or_default();
        let description = extract_skill_description(&content);
        out.push(SkillFileItem { scope: scope.to_string(), name, path: key, description, content });
    }
}

fn read_config_doc(path: PathBuf, default_content: &str) -> ConfigFileDoc {
    let exists = path.exists();
    let content = if exists { fs::read_to_string(&path).unwrap_or_default() } else { default_content.to_string() };
    ConfigFileDoc { path: path.to_string_lossy().into_owned(), exists, content }
}

pub fn read_cb_config_hub(project_path: Option<&str>) -> CbConfigHubResponse {
    let cb_home = get_cb_home();
    let mut skills = Vec::new();
    let mut seen = HashSet::new();
    let global_skills = cb_home.join("skills");
    scan_skills_in_dir(&global_skills, "global", &mut skills, &mut seen);
    let mut project_prompt = None;
    let mut hooks_path = cb_home.join("settings.json");
    if let Some(proj) = project_path {
        let trimmed = proj.trim();
        if !trimmed.is_empty() {
            let proj_dir = PathBuf::from(trimmed);
            if proj_dir.is_dir() {
                scan_skills_in_dir(&proj_dir.join(".codebuddy").join("skills"), "project", &mut skills, &mut seen);
                let cb_md = proj_dir.join("CODEBUDDY.md");
                let agents_md = proj_dir.join("AGENTS.md");
                let claude_md = proj_dir.join("CLAUDE.md");
                let chosen = if cb_md.exists() { cb_md } else if agents_md.exists() { agents_md } else if claude_md.exists() { claude_md } else { cb_md };
                project_prompt = Some(read_config_doc(chosen, ""));
                let proj_settings = proj_dir.join(".codebuddy").join("settings.json");
                if proj_settings.exists() { hooks_path = proj_settings; }
            }
        }
    }
    skills.sort_by(|a, b| a.scope.cmp(&b.scope).then_with(|| a.name.cmp(&b.name)));
    let settings_path = cb_home.join("settings.json");
    let global_cb_md = cb_home.join("CODEBUDDY.md");
    let global_claude_md = cb_home.join("CLAUDE.md");
    let global_prompt_path = if global_cb_md.exists() { global_cb_md } else if global_claude_md.exists() { global_claude_md } else { global_cb_md };
    CbConfigHubResponse {
        skills_dir_global: global_skills.to_string_lossy().into_owned(),
        skills,
        hooks: read_config_doc(hooks_path, "{\n  \"hooks\": {}\n}\n"),
        settings: read_config_doc(settings_path, "{\n}\n"),
        global_prompt: read_config_doc(global_prompt_path, ""),
        project_prompt,
    }
}

pub fn write_cb_config_file(target_path: &str, content: &str, is_json: bool) -> Result<(), String> {
    let trimmed = target_path.trim();
    if trimmed.is_empty() { return Err("目标文件路径不能为空".to_string()); }
    let path = PathBuf::from(trimmed);
    let cb_home = get_cb_home();
    let fname = path.file_name().and_then(|s| s.to_str()).unwrap_or("");
    let under_cb = path.starts_with(&cb_home);
    let allowed = matches!(fname, "CODEBUDDY.md" | "AGENTS.md" | "CLAUDE.md" | "SKILL.md" | "settings.json" | ".mcp.json");
    if !under_cb && !allowed { return Err("安全限制：仅允许写入 CodeBuddy 配置目录或项目规则文件".to_string()); }
    if is_json { serde_json::from_str::<Value>(content).map_err(|e| format!("JSON 格式有误: {e}"))?; }
    if let Some(parent) = path.parent() { fs::create_dir_all(parent).map_err(|e| format!("创建目录失败: {e}"))?; }
    fs::write(&path, content).map_err(|e| format!("写入配置文件失败: {e}"))?;
    Ok(())
}
