import fs from 'node:fs';
import { spawn, spawnSync } from 'node:child_process';
import { isValidConversationId } from './cb-data.js';

function assertValidDirectory(projectPath) {
  if (!projectPath || typeof projectPath !== 'string') {
    throw new Error('项目路径不能为空');
  }
  if (!fs.existsSync(projectPath)) {
    throw new Error(`目录不存在: ${projectPath}`);
  }
  const stat = fs.statSync(projectPath);
  if (!stat.isDirectory()) {
    throw new Error(`路径不是文件夹: ${projectPath}`);
  }
}

function commandExists(bin) {
  const res = spawnSync('where', [bin], { stdio: 'ignore' });
  return res.status === 0;
}

function resolveShell(pref = 'auto') {
  if (pref === 'pwsh') return 'pwsh';
  if (pref === 'powershell') return 'powershell.exe';
  if (pref === 'cmd') return 'cmd.exe';
  if (commandExists('pwsh')) return 'pwsh';
  if (commandExists('powershell.exe')) return 'powershell.exe';
  return 'cmd.exe';
}

/**
 * Launch Windows Terminal (or fallback shell) in the given directory and run codebuddy.
 */
function buildShellCommand(agyCommand, chosenShell, proxyEnabled, proxyUrl, noProxy) {
  const p = String(proxyUrl || '').trim();
  if (!proxyEnabled || !p) return agyCommand;
  const np = String(noProxy || '').trim();
  if (chosenShell === 'cmd.exe') {
    const sp = p.replace(/["&|<>^\r\n]/g, '');
    const parts = [
      `set "HTTP_PROXY=${sp}"`,
      `set "HTTPS_PROXY=${sp}"`,
      `set "ALL_PROXY=${sp}"`,
      `set "http_proxy=${sp}"`,
      `set "https_proxy=${sp}"`,
      `set "all_proxy=${sp}"`,
    ];
    if (np) {
      const snp = np.replace(/["&|<>^\r\n]/g, '');
      parts.push(`set "NO_PROXY=${snp}"`, `set "no_proxy=${snp}"`);
    }
    parts.push(agyCommand);
    return parts.join(' && ');
  }
  const sp = p.replace(/'/g, "''");
  const parts = [
    `$env:HTTP_PROXY='${sp}'`,
    `$env:HTTPS_PROXY='${sp}'`,
    `$env:ALL_PROXY='${sp}'`,
    `$env:http_proxy='${sp}'`,
    `$env:https_proxy='${sp}'`,
    `$env:all_proxy='${sp}'`,
  ];
  if (np) {
    const snp = np.replace(/'/g, "''");
    parts.push(`$env:NO_PROXY='${snp}'`, `$env:no_proxy='${snp}'`);
  }
  parts.push(agyCommand);
  return parts.join('\n');
}

export function launchWindowsTerminal({
  projectPath,
  conversationId = '',
  terminalMode = 'new_tab',
  shell = 'auto',
  proxyEnabled = false,
  proxyUrl = '',
  noProxy = '',
}) {
  assertValidDirectory(projectPath);

  let agyCommand = 'codebuddy';
  if (conversationId) {
    if (!isValidConversationId(conversationId)) {
      throw new Error('无效的会话 ID');
    }
    agyCommand = `codebuddy --resume ${conversationId}`;
  }

  const chosenShell = resolveShell(shell);
  const fullCommand = buildShellCommand(agyCommand, chosenShell, proxyEnabled, proxyUrl, noProxy);
  const shellArgs = chosenShell === 'cmd.exe'
    ? ['cmd.exe', '/K', fullCommand]
    : [chosenShell, '-NoExit', '-EncodedCommand', Buffer.from(fullCommand, 'utf16le').toString('base64')];

  if (commandExists('wt.exe')) {
    const wtArgs = terminalMode === 'new_tab'
      ? ['-w', '0', 'new-tab', '-d', projectPath, '--', ...shellArgs]
      : ['-d', projectPath, '--', ...shellArgs];
    const child = spawn('wt.exe', wtArgs, {
      detached: true,
      stdio: 'ignore',
      windowsHide: false,
    });
    child.unref();
    return { command: `wt.exe ${wtArgs.join(' ')}` };
  }

  const child = spawn(shellArgs[0], shellArgs.slice(1), {
    cwd: projectPath,
    detached: true,
    stdio: 'ignore',
    windowsHide: false,
  });
  child.unref();
  return { command: `${shellArgs[0]} ${shellArgs.slice(1).join(' ')}` };
}

/**
 * Open the given directory in Windows File Explorer.
 */
export function openExplorer({ projectPath }) {
  assertValidDirectory(projectPath);

  const child = spawn('explorer.exe', [projectPath], {
    detached: true,
    stdio: 'ignore',
    windowsHide: false,
  });
  child.unref();

  return {
    command: `explorer.exe "${projectPath}"`,
  };
}

/**
 * Open the given directory in Antigravity IDE or VS Code.
 */
export function openIde({ projectPath }) {
  assertValidDirectory(projectPath);
  for (const bin of ['antigravity', 'antigravity.cmd', 'code', 'code.cmd']) {
    if (commandExists(bin)) {
      const child = spawn(bin, [projectPath], {
        detached: true,
        stdio: 'ignore',
        windowsHide: false,
      });
      child.unref();
      return { command: `${bin} "${projectPath}"` };
    }
  }
  throw new Error('未在 PATH 中检测到 antigravity 或 code 命令');
}
