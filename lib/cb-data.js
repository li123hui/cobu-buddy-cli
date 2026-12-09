import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { execFileSync } from 'node:child_process';

export function getCbHome() {
  if (process.env.CODEBUDDY_CONFIG_DIR && process.env.CODEBUDDY_CONFIG_DIR.trim()) {
    return process.env.CODEBUDDY_CONFIG_DIR.trim();
  }
  return path.join(os.homedir(), '.codebuddy');
}

export const getAgyHome = getCbHome;

export function isValidConversationId(id) {
  return typeof id === 'string' && /^[A-Za-z0-9_-]{4,128}$/.test(id);
}

export function normalizeWorkspacePath(raw) {
  if (!raw || typeof raw !== 'string') return '';
  let p = raw.trim();
  if (!p) return '';
  if (process.platform === 'win32') {
    if (p.startsWith('file:///')) {
      p = decodeURIComponent(p.slice(8)).replace(/\//g, '\\');
    } else if (p.startsWith('file://')) {
      p = decodeURIComponent(p.slice(7)).replace(/\//g, '\\');
    } else {
      p = p.replace(/\//g, '\\');
    }
    while (p.length > 3 && p.endsWith('\\')) p = p.slice(0, -1);
    if (/^[a-z]:\\/.test(p)) p = p[0].toUpperCase() + p.slice(1);
    return p;
  }
  if (p.startsWith('file://')) p = decodeURIComponent(p.slice(7));
  p = p.replace(/\\/g, '/');
  while (p.length > 1 && p.endsWith('/')) p = p.slice(0, -1);
  return p;
}

function decodeCompressedDir(dirName) {
  if (/^[A-Za-z]--/.test(dirName)) {
    return normalizeWorkspacePath(`${dirName[0].toUpperCase()}:\\${dirName.slice(3).replace(/-/g, '\\')}`);
  }
  if (dirName.startsWith('-')) {
    return normalizeWorkspacePath('/' + dirName.slice(1).replace(/-/g, '/'));
  }
  return dirName;
}

function cleanUserContent(raw) {
  if (!raw || typeof raw !== 'string') return '';
  let s = raw;
  for (const tag of [
    'system-reminder', 'ide_opened_file', 'ide_selection',
    'local-command-stdout', 'local-command-caveat',
    'command-message', 'command-name', 'command-args',
  ]) {
    s = s.replace(new RegExp(`<${tag}[^>]*>[\\s\\S]*?<\\/${tag}>`, 'g'), '');
  }
  return s.trim();
}

function extractText(val) {
  if (typeof val === 'string') return val;
  if (Array.isArray(val)) {
    return val
      .map((item) => {
        if (typeof item === 'string') return item;
        if (item && (item.type === 'text' || !item.type) && typeof item.text === 'string') return item.text;
        return '';
      })
      .filter(Boolean)
      .join('\n');
  }
  return '';
}

function parseTimestampMs(val) {
  if (!val) return 0;
  if (typeof val === 'number') return val > 1e12 ? val : val * 1000;
  if (typeof val === 'string') {
    const t = Date.parse(val);
    return Number.isFinite(t) ? t : 0;
  }
  return 0;
}

function readHistoryMap(cbHome) {
  const map = new Map();
  const hp = path.join(cbHome, 'history.jsonl');
  if (!fs.existsSync(hp)) return map;
  try {
    const lines = fs.readFileSync(hp, 'utf8').split(/\r?\n/);
    for (const line of lines) {
      if (!line.trim()) continue;
      let v;
      try { v = JSON.parse(line); } catch { continue; }
      const id = v.sessionId || v.conversationId || v.session_id;
      if (!isValidConversationId(id)) continue;
      const rec = map.get(id) || { workspace: '', firstPrompt: '', fallbackPrompt: '', lastTimestamp: 0 };
      if (!rec.workspace) {
        const ws = v.project || v.cwd || v.workspace || v.projectPath;
        if (ws) rec.workspace = normalizeWorkspacePath(ws);
      }
      const ts = parseTimestampMs(v.timestamp || v.created_at);
      if (ts > rec.lastTimestamp) rec.lastTimestamp = ts;
      const disp = cleanUserContent(v.display || v.prompt || v.text || '');
      if (disp) {
        if (!disp.startsWith('/') && !rec.firstPrompt) rec.firstPrompt = disp;
        else if (!rec.fallbackPrompt) rec.fallbackPrompt = disp;
      }
      map.set(id, rec);
    }
  } catch { /* ignore */ }
  return map;
}

function findTranscriptPath(cbHome, sessionId) {
  if (!isValidConversationId(sessionId)) return null;
  const projectsRoot = path.join(cbHome, 'projects');
  if (!fs.existsSync(projectsRoot)) return null;
  for (const ent of fs.readdirSync(projectsRoot, { withFileTypes: true })) {
    if (!ent.isDirectory()) continue;
    const direct = path.join(projectsRoot, ent.name, `${sessionId}.jsonl`);
    if (fs.existsSync(direct)) return direct;
    const nested = path.join(projectsRoot, ent.name, 'sessions', `${sessionId}.jsonl`);
    if (fs.existsSync(nested)) return nested;
  }
  return null;
}

export function getProjectsAndSessions(searchQuery = '', metadata = {}, includeHidden = false) {
  const cbHome = getCbHome();
  const historyMap = readHistoryMap(cbHome);
  const sessionMap = new Map();
  const projectsRoot = path.join(cbHome, 'projects');

  if (fs.existsSync(projectsRoot)) {
    for (const ent of fs.readdirSync(projectsRoot, { withFileTypes: true })) {
      if (!ent.isDirectory() || ent.name.startsWith('.')) continue;
      const dirPath = path.join(projectsRoot, ent.name);
      const scanDirs = [dirPath];
      if (fs.existsSync(path.join(dirPath, 'sessions'))) scanDirs.push(path.join(dirPath, 'sessions'));

      let sharedCwd = '';
      const items = [];
      for (const sd of scanDirs) {
        for (const f of fs.readdirSync(sd, { withFileTypes: true })) {
          if (!f.isFile() || !f.name.endsWith('.jsonl') || f.name.startsWith('agent-')) continue;
          const id = f.name.slice(0, -6);
          if (!isValidConversationId(id)) continue;
          const fp = path.join(sd, f.name);
          const stat = fs.statSync(fp);
          let cwd = '';
          let firstPrompt = '';
          let summaryTitle = '';
          let stepCount = 0;
          let lastMs = stat.mtimeMs;
          let isSidechain = false;
          try {
            const lines = fs.readFileSync(fp, 'utf8').split(/\r?\n/);
            for (const line of lines) {
              if (!line.trim()) continue;
              let v;
              try { v = JSON.parse(line); } catch { continue; }
              if (v.isSidechain === true) { isSidechain = true; break; }
              if (!cwd && (v.cwd || v.projectPath || v.workspace)) {
                cwd = normalizeWorkspacePath(v.cwd || v.projectPath || v.workspace);
              }
              const ts = parseTimestampMs(v.timestamp || v.created_at);
              if (ts > lastMs) lastMs = ts;
              if (v.type === 'custom-title' && v.customTitle) summaryTitle = String(v.customTitle).trim();
              if (v.type === 'summary' && !summaryTitle && (v.summary || v.content)) {
                summaryTitle = String(v.summary || v.content).trim();
              }
              const role = v.message?.role || '';
              const isUser = v.type === 'user' || role === 'user';
              const isAssistant = v.type === 'assistant' || role === 'assistant';
              if (isUser || isAssistant) stepCount++;
              if (isUser && !v.isMeta && !firstPrompt) {
                const txt = cleanUserContent(extractText(v.message?.content ?? v.content));
                if (txt) firstPrompt = txt;
              }
            }
          } catch { continue; }
          if (isSidechain || (stepCount === 0 && !firstPrompt && !summaryTitle)) continue;
          if (!sharedCwd && cwd) sharedCwd = cwd;
          items.push({ id, fp, cwd, firstPrompt, summaryTitle, stepCount, lastMs });
        }
      }
      if (!sharedCwd) sharedCwd = decodeCompressedDir(ent.name);
      for (const it of items) {
        const hist = historyMap.get(it.id);
        const workspace = it.cwd || hist?.workspace || sharedCwd;
        const fpText = it.firstPrompt || hist?.firstPrompt || it.summaryTitle || hist?.fallbackPrompt || '(无标题会话)';
        sessionMap.set(it.id, {
          id: it.id,
          title: it.summaryTitle || fpText,
          firstPrompt: fpText,
          workspace,
          stepCount: it.stepCount,
          lastActiveMs: Math.max(it.lastMs, hist?.lastTimestamp || 0),
          transcriptPath: it.fp,
        });
      }
    }
  }

  const q = String(searchQuery || '').trim().toLowerCase();
  const projectMap = new Map();
  let hiddenCount = 0;

  for (const sess of sessionMap.values()) {
    const meta = metadata[sess.id] || {};
    const alias = meta.alias || '';
    const pinned = Boolean(meta.pinned);
    const hidden = Boolean(meta.hidden);
    if (hidden) {
      hiddenCount++;
      if (!includeHidden) continue;
    }
    const projPath = sess.workspace || '__NO_WORKSPACE__';
    const projKey = projPath.toLowerCase();
    const projName = projPath === '__NO_WORKSPACE__' ? '未绑定目录的会话' : (path.basename(projPath) || projPath);

    let matchSnippet = '';
    if (q) {
      const metaHit = [projName, projPath, sess.title, sess.firstPrompt, alias, sess.id]
        .some((s) => String(s).toLowerCase().includes(q));
      if (!metaHit) {
        if (sess.transcriptPath && fs.existsSync(sess.transcriptPath)) {
          const raw = fs.readFileSync(sess.transcriptPath, 'utf8');
          const idx = raw.toLowerCase().indexOf(q);
          if (idx === -1) continue;
          matchSnippet = raw.slice(Math.max(0, idx - 40), idx + q.length + 60).replace(/\s+/g, ' ');
        } else {
          continue;
        }
      }
    }

    if (!projectMap.has(projKey)) {
      const realPath = projPath === '__NO_WORKSPACE__' ? '' : projPath;
      projectMap.set(projKey, {
        key: projKey,
        name: projName,
        path: realPath,
        exists: Boolean(realPath && fs.existsSync(realPath)),
        lastActiveMs: 0,
        hasPinned: false,
        sessions: [],
      });
    }
    const proj = projectMap.get(projKey);
    if (sess.lastActiveMs > proj.lastActiveMs) proj.lastActiveMs = sess.lastActiveMs;
    if (pinned) proj.hasPinned = true;
    proj.sessions.push({
      id: sess.id,
      title: sess.title,
      firstPrompt: sess.firstPrompt,
      stepCount: sess.stepCount,
      lastActiveMs: sess.lastActiveMs,
      hasTranscript: Boolean(sess.transcriptPath),
      matchSnippet,
      alias,
      pinned,
      hidden,
    });
  }

  const projects = Array.from(projectMap.values());
  for (const p of projects) {
    p.sessions.sort((a, b) => Number(b.pinned) - Number(a.pinned) || b.lastActiveMs - a.lastActiveMs);
  }
  projects.sort((a, b) => Number(b.hasPinned) - Number(a.hasPinned) || b.lastActiveMs - a.lastActiveMs);

  return {
    projects,
    stats: {
      projectCount: projects.length,
      sessionCount: projects.reduce((acc, p) => acc + p.sessions.length, 0),
      hiddenCount,
    },
  };
}

export function getSessionTranscript(sessionId) {
  if (!isValidConversationId(sessionId)) throw new Error('无效的会话 ID');
  const cbHome = getCbHome();
  const tp = findTranscriptPath(cbHome, sessionId);
  if (!tp) {
    return {
      messages: [],
      missingTranscript: true,
      telemetry: { turns: 0, steps: 0, totalTokens: 0, totalInputTokens: 0, totalCacheTokens: 0, totalOutputTokens: 0, lastContextTokens: 0, cacheHitPct: null },
      totalMessages: 0,
      checkpoints: [],
      touchedFiles: [],
    };
  }
  const messages = [];
  const pendingOutputs = [];
  const checkpoints = [];
  let turns = 0;
  let stepIndex = 0;

  const flushOutputs = () => {
    if (!pendingOutputs.length) return;
    if (messages.length && messages[messages.length - 1].role === 'assistant') {
      messages[messages.length - 1].toolOutputs.push(...pendingOutputs);
    }
    pendingOutputs.length = 0;
  };

  for (const line of fs.readFileSync(tp, 'utf8').split(/\r?\n/)) {
    if (!line.trim()) continue;
    let step;
    try { step = JSON.parse(line); } catch { continue; }
    const createdAt = String(step.timestamp || step.created_at || '');
    const rtype = step.type || '';
    const role = step.message?.role || '';

    if (rtype === 'user' || role === 'user') {
      const cv = step.message?.content ?? step.content;
      const parts = [];
      if (typeof cv === 'string') {
        const c = cleanUserContent(cv);
        if (c) parts.push(c);
      } else if (Array.isArray(cv)) {
        for (const item of cv) {
          if (item?.type === 'tool_result') {
            const txt = extractText(item.content);
            if (txt) pendingOutputs.push({ stepIndex, type: 'TOOL_RESULT', createdAt, content: txt });
          } else {
            const c = cleanUserContent(extractText(item));
            if (c) parts.push(c);
          }
        }
      }
      if (!step.isMeta && parts.length) {
        flushOutputs();
        turns++;
        messages.push({ role: 'user', stepIndex: stepIndex++, createdAt, model: '', content: parts.join('\n'), thinking: '', toolCalls: [], toolOutputs: [] });
      }
    } else if (rtype === 'assistant' || role === 'assistant') {
      flushOutputs();
      const cv = step.message?.content ?? step.content;
      const textParts = [];
      const thinkingParts = [];
      const toolCalls = [];
      if (typeof cv === 'string') {
        if (cv.trim()) textParts.push(cv.trim());
      } else if (Array.isArray(cv)) {
        for (const item of cv) {
          if (item?.type === 'text' && item.text) textParts.push(item.text.trim());
          else if (item?.type === 'thinking' && (item.thinking || item.text)) thinkingParts.push(String(item.thinking || item.text).trim());
          else if (item?.type === 'tool_use') toolCalls.push({ name: item.name || 'tool', arguments: item.input || {} });
        }
      }
      if (textParts.length || thinkingParts.length || toolCalls.length) {
        messages.push({
          role: 'assistant',
          stepIndex: stepIndex++,
          createdAt,
          model: step.message?.model || step.model || '',
          content: textParts.join('\n\n'),
          thinking: thinkingParts.join('\n\n'),
          toolCalls,
          toolOutputs: [],
        });
      }
    }
  }
  flushOutputs();
  return {
    messages,
    missingTranscript: false,
    telemetry: { turns, steps: stepIndex, totalTokens: 0, totalInputTokens: 0, totalCacheTokens: 0, totalOutputTokens: 0, lastContextTokens: 0, cacheHitPct: null },
    totalMessages: messages.length,
    checkpoints,
    touchedFiles: [],
  };
}

export function getProjectGitStatus(projectPath) {
  if (!projectPath || !fs.existsSync(projectPath)) {
    return { isGit: false, branch: '', dirtyCount: 0, ahead: 0, behind: 0 };
  }
  try {
    const out = execFileSync('git', ['-C', projectPath, 'status', '--porcelain', '-b'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
    const lines = out.split(/\r?\n/);
    let branch = '';
    let dirtyCount = 0;
    for (let i = 0; i < lines.length; i++) {
      if (i === 0 && lines[i].startsWith('## ')) {
        branch = lines[i].slice(3).split('...')[0].replace(/^No commits yet on /, '').split(' ')[0].trim();
      } else if (lines[i].trim()) {
        dirtyCount++;
      }
    }
    return { isGit: true, branch, dirtyCount, ahead: 0, behind: 0 };
  } catch {
    return { isGit: false, branch: '', dirtyCount: 0, ahead: 0, behind: 0 };
  }
}

export function getUsageAnalytics(metadata = {}) {
  const res = getProjectsAndSessions('', metadata, true);
  return {
    totalSessions: res.stats.sessionCount,
    totalTurns: 0,
    totalSteps: 0,
    totalTokens: 0,
    totalInputTokens: 0,
    totalCacheTokens: 0,
    totalOutputTokens: 0,
    peakContextTokens: 0,
    avgCacheHitPct: null,
    sessions: [],
  };
}

export function readMcpConfig() {
  const cbHome = getCbHome();
  const p = path.join(cbHome, '.mcp.json');
  let mcpServers = {};
  if (fs.existsSync(p)) {
    try {
      const root = JSON.parse(fs.readFileSync(p, 'utf8'));
      if (root && typeof root.mcpServers === 'object') mcpServers = root.mcpServers;
    } catch { /* ignore */ }
  }
  return { configPath: p, mcpServers };
}

export function writeMcpConfig(mcpServers) {
  const cbHome = getCbHome();
  fs.mkdirSync(cbHome, { recursive: true });
  const p = path.join(cbHome, '.mcp.json');
  let root = {};
  if (fs.existsSync(p)) {
    try { root = JSON.parse(fs.readFileSync(p, 'utf8')); } catch { root = {}; }
  }
  root.mcpServers = mcpServers;
  fs.writeFileSync(p, JSON.stringify(root, null, 2), 'utf8');
  return { configPath: p, mcpServers };
}
