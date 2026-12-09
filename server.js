import { spawnSync } from 'node:child_process';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  getAgyHome,
  getProjectsAndSessions,
  getSessionTranscript,
  isValidConversationId,
  getUsageAnalytics,
  getProjectGitStatus,
  readMcpConfig,
  writeMcpConfig,
} from './lib/cb-data.js';
import { launchWindowsTerminal, openExplorer, openIde } from './lib/launcher.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = path.join(__dirname, 'public');
const SETTINGS_PATH = path.join(__dirname, 'settings.json');
const METADATA_PATH = path.join(__dirname, 'session_metadata.json');
const PORT = Number(process.env.PORT || 3847);
const HOST = '127.0.0.1';

const DEFAULT_SETTINGS = {
  closeAction: 'tray', // 'tray' | 'exit'
  terminalMode: 'new_tab', // 'new_tab' | 'new_window'
  shell: 'auto', // 'auto' | 'pwsh' | 'powershell' | 'cmd'
  autoRefresh: true,
  theme: 'liquid',
  fontSize: 14,
  proxyEnabled: false,
  proxyUrl: 'http://127.0.0.1:7890',
  noProxy: 'localhost,127.0.0.1,::1',
  bootAnimEnabled: true,
  liveBgEnabled: true,
  bgOpacity: 28,
  bootDurationMs: 2000,
  introVideoPath: '',
  loopVideoPath: '',
};

function sanitizeSettings(parsed) {
  const validShells = new Set(['auto', 'pwsh', 'powershell', 'cmd']);
  const validThemes = new Set(['sky', 'liquid', 'oled', 'frost', 'nord', 'amber']);
  const fsNum = Number(parsed?.fontSize);
  return {
    closeAction: parsed?.closeAction === 'exit' ? 'exit' : 'tray',
    terminalMode: parsed?.terminalMode === 'new_window' ? 'new_window' : 'new_tab',
    shell: validShells.has(parsed?.shell) ? parsed.shell : 'auto',
    autoRefresh: typeof parsed?.autoRefresh === 'boolean' ? parsed.autoRefresh : true,
    theme: validThemes.has(parsed?.theme) ? parsed.theme : 'liquid',
    fontSize: Number.isFinite(fsNum) ? Math.min(18, Math.max(12, Math.round(fsNum))) : 14,
    proxyEnabled: Boolean(parsed?.proxyEnabled),
    proxyUrl: typeof parsed?.proxyUrl === 'string' ? parsed.proxyUrl.trim() : 'http://127.0.0.1:7890',
    noProxy: typeof parsed?.noProxy === 'string' ? parsed.noProxy.trim() : 'localhost,127.0.0.1,::1',
    bootAnimEnabled: typeof parsed?.bootAnimEnabled === 'boolean' ? parsed.bootAnimEnabled : true,
    liveBgEnabled: typeof parsed?.liveBgEnabled === 'boolean' ? parsed.liveBgEnabled : true,
    bgOpacity: Number.isFinite(Number(parsed?.bgOpacity)) ? Math.min(60, Math.max(0, Math.round(Number(parsed.bgOpacity)))) : 28,
    bootDurationMs: Number.isFinite(Number(parsed?.bootDurationMs)) ? Math.min(10000, Math.max(500, Math.round(Number(parsed.bootDurationMs)))) : 2000,
    introVideoPath: typeof parsed?.introVideoPath === 'string' ? parsed.introVideoPath.trim() : '',
    loopVideoPath: typeof parsed?.loopVideoPath === 'string' ? parsed.loopVideoPath.trim() : '',
  };
}

function loadSettings() {
  try {
    if (fs.existsSync(SETTINGS_PATH)) {
      const parsed = JSON.parse(fs.readFileSync(SETTINGS_PATH, 'utf8'));
      return sanitizeSettings(parsed);
    }
  } catch {
    // ignore malformed settings
  }
  return { ...DEFAULT_SETTINGS };
}

function saveSettings(next) {
  const sanitized = sanitizeSettings(next);
  fs.writeFileSync(SETTINGS_PATH, JSON.stringify(sanitized, null, 2), 'utf8');
  return sanitized;
}

function loadMetadata() {
  try {
    if (fs.existsSync(METADATA_PATH)) {
      return JSON.parse(fs.readFileSync(METADATA_PATH, 'utf8')) || {};
    }
  } catch {
    // ignore malformed metadata
  }
  return {};
}

function saveMetadata(map) {
  fs.writeFileSync(METADATA_PATH, JSON.stringify(map, null, 2), 'utf8');
}

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
};

function sendJson(res, statusCode, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  res.end(body);
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > 1024 * 1024) {
        reject(new Error('Request body too large'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      try {
        const text = Buffer.concat(chunks).toString('utf8');
        resolve(text ? JSON.parse(text) : {});
      } catch {
        reject(new Error('Invalid JSON body'));
      }
    });
    req.on('error', reject);
  });
}

function serveStatic(reqPath, res) {
  const safePath = reqPath === '/' ? '/index.html' : reqPath;
  const resolved = path.resolve(PUBLIC_DIR, `.${safePath}`);
  if (!resolved.startsWith(PUBLIC_DIR)) {
    res.writeHead(403);
    res.end('Forbidden');
    return;
  }
  if (!fs.existsSync(resolved) || fs.statSync(resolved).isDirectory()) {
    res.writeHead(404);
    res.end('Not Found');
    return;
  }
  const ext = path.extname(resolved).toLowerCase();
  res.writeHead(200, {
    'Content-Type': MIME_TYPES[ext] || 'application/octet-stream',
    'Cache-Control': 'no-cache',
  });
  fs.createReadStream(resolved).pipe(res);
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url || '/', `http://${HOST}:${PORT}`);
  const pathname = url.pathname;

  try {
    if (req.method === 'GET' && pathname === '/api/media') {
      const target = url.searchParams.get('path') || '';
      if (!target || !fs.existsSync(target) || fs.statSync(target).isDirectory()) {
        res.writeHead(404);
        res.end('Not Found');
        return;
      }
      const stat = fs.statSync(target);
      const ext = path.extname(target).toLowerCase();
      const ct = ext === '.webm' ? 'video/webm' : ext === '.png' ? 'image/png' : ext === '.jpg' ? 'image/jpeg' : 'video/mp4';
      res.writeHead(200, { 'Content-Type': ct, 'Content-Length': stat.size });
      fs.createReadStream(target).pipe(res);
      return;
    }

    if (req.method === 'GET' && pathname === '/api/health') {
      return sendJson(res, 200, { ok: true, agyHome: getAgyHome(), port: PORT });
    }

    if (req.method === 'GET' && pathname === '/api/settings') {
      return sendJson(res, 200, loadSettings());
    }

    if (req.method === 'POST' && pathname === '/api/settings') {
      const body = await readJsonBody(req);
      return sendJson(res, 200, saveSettings(body));
    }

    if (req.method === 'POST' && pathname === '/api/metadata') {
      const body = await readJsonBody(req);
      const id = body.id || '';
      if (!isValidConversationId(id)) {
        return sendJson(res, 400, { error: '无效的会话 ID' });
      }
      const map = loadMetadata();
      const prev = map[id] || { alias: '', pinned: false, hidden: false };
      const next = {
        alias: typeof body.alias === 'string' ? body.alias.trim() : prev.alias,
        pinned: typeof body.pinned === 'boolean' ? body.pinned : prev.pinned,
        hidden: typeof body.hidden === 'boolean' ? body.hidden : prev.hidden,
      };
      if (!next.alias && !next.pinned && !next.hidden) {
        delete map[id];
      } else {
        map[id] = next;
      }
      saveMetadata(map);
      return sendJson(res, 200, next);
    }

    if (req.method === 'GET' && pathname === '/api/analytics') {
      return sendJson(res, 200, getUsageAnalytics(loadMetadata()));
    }

    if (req.method === 'GET' && pathname === '/api/git-status') {
      const targetPath = url.searchParams.get('path') || '';
      return sendJson(res, 200, getProjectGitStatus(targetPath));
    }

    if (req.method === 'GET' && pathname === '/api/mcp') {
      return sendJson(res, 200, readMcpConfig());
    }

    if (req.method === 'POST' && pathname === '/api/mcp') {
      const body = await readJsonBody(req);
      return sendJson(res, 200, writeMcpConfig(body.mcpServers));
    }

    if (req.method === 'GET' && pathname === '/api/projects') {
      const query = url.searchParams.get('q') || '';
      const includeHidden = url.searchParams.get('includeHidden') === '1';
      const data = getProjectsAndSessions(query, loadMetadata(), includeHidden);
      return sendJson(res, 200, data);
    }

    if (req.method === 'GET' && pathname.startsWith('/api/sessions/')) {
      const id = decodeURIComponent(pathname.slice('/api/sessions/'.length));
      const data = getSessionTranscript(id);
      return sendJson(res, 200, data);
    }

    if (req.method === 'POST' && pathname === '/api/launch/continue') {
      const body = await readJsonBody(req);
      const settings = loadSettings();
      const result = launchWindowsTerminal({
        projectPath: body.projectPath,
        conversationId: body.conversationId,
        terminalMode: settings.terminalMode,
        shell: settings.shell,
        proxyEnabled: settings.proxyEnabled,
        proxyUrl: settings.proxyUrl,
        noProxy: settings.noProxy,
      });
      return sendJson(res, 200, { ok: true, ...result });
    }

    if (req.method === 'POST' && pathname === '/api/launch/new') {
      const body = await readJsonBody(req);
      const settings = loadSettings();
      const result = launchWindowsTerminal({
        projectPath: body.projectPath,
        terminalMode: settings.terminalMode,
        shell: settings.shell,
        proxyEnabled: settings.proxyEnabled,
        proxyUrl: settings.proxyUrl,
        noProxy: settings.noProxy,
      });
      return sendJson(res, 200, { ok: true, ...result });
    }

    if (req.method === 'POST' && pathname === '/api/launch/explorer') {
      const body = await readJsonBody(req);
      const result = openExplorer({ projectPath: body.projectPath });
      return sendJson(res, 200, { ok: true, ...result });
    }

    if (req.method === 'POST' && pathname === '/api/pick-folder') {
      const script = `[Console]::OutputEncoding=[System.Text.Encoding]::UTF8; Add-Type -AssemblyName System.Windows.Forms; $d=New-Object System.Windows.Forms.FolderBrowserDialog; $d.Description='选择项目目录'; $f=New-Object System.Windows.Forms.Form -Property @{TopMost=$true}; if($d.ShowDialog($f) -eq 'OK'){Write-Output $d.SelectedPath}; $f.Dispose()`;
      const enc = Buffer.from(script, 'utf16le').toString('base64');
      const r = spawnSync('powershell.exe', ['-NoProfile', '-STA', '-WindowStyle', 'Hidden', '-EncodedCommand', enc], { encoding: 'utf8', windowsHide: true });
      return sendJson(res, 200, { path: (r.stdout || '').trim() || null });
    }

    if (req.method === 'POST' && pathname === '/api/pick-file') {
      const script = `[Console]::OutputEncoding=[System.Text.Encoding]::UTF8; Add-Type -AssemblyName System.Windows.Forms; $d=New-Object System.Windows.Forms.OpenFileDialog; $d.Title='选择视频文件'; $d.Filter='视频文件 (*.mp4;*.webm;*.mkv)|*.mp4;*.webm;*.mkv|所有文件 (*.*)|*.*'; $f=New-Object System.Windows.Forms.Form -Property @{TopMost=$true}; if($d.ShowDialog($f) -eq 'OK'){Write-Output $d.FileName}; $f.Dispose()`;
      const enc = Buffer.from(script, 'utf16le').toString('base64');
      const r = spawnSync('powershell.exe', ['-NoProfile', '-STA', '-WindowStyle', 'Hidden', '-EncodedCommand', enc], { encoding: 'utf8', windowsHide: true });
      return sendJson(res, 200, { path: (r.stdout || '').trim() || null });
    }

    if (req.method === 'POST' && pathname === '/api/launch/ide') {
      const body = await readJsonBody(req);
      const result = openIde({ projectPath: body.projectPath });
      return sendJson(res, 200, { ok: true, ...result });
    }

    if (req.method === 'GET') {
      return serveStatic(pathname, res);
    }

    sendJson(res, 405, { error: 'Method Not Allowed' });
  } catch (err) {
    sendJson(res, 400, { error: err?.message || 'Internal Server Error' });
  }
});

server.listen(PORT, HOST, () => {
  console.log(`Antigravity CLI Desktop Manager listening at http://${HOST}:${PORT}`);
});
