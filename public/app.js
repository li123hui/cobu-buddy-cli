(function () {
  window.addEventListener('error', (e) => {
    const el = document.getElementById('projectTree');
    if (el) el.innerHTML = `<div class="loading-state">JS Error: ${e.message}</div>`;
  });

  window.addEventListener('unhandledrejection', (e) => {
    const el = document.getElementById('projectTree');
    if (el) el.innerHTML = `<div class="loading-state">Promise Error: ${e.reason}</div>`;
  });

  function isTauriEnv() {
    return Boolean(
      (window.__TAURI__ && window.__TAURI__.core && window.__TAURI__.core.invoke) ||
      (window.__TAURI_INTERNALS__ && window.__TAURI_INTERNALS__.invoke)
    );
  }

  function tauriInvoke(cmd, args) {
    if (window.__TAURI__ && window.__TAURI__.core && window.__TAURI__.core.invoke) {
      return window.__TAURI__.core.invoke(cmd, args);
    }
    if (window.__TAURI_INTERNALS__ && window.__TAURI_INTERNALS__.invoke) {
      return window.__TAURI_INTERNALS__.invoke(cmd, args);
    }
    return Promise.reject(new Error('Tauri API 不可用'));
  }

  const inTauri = isTauriEnv();

  const api = {
    async getProjects(query = '', includeHidden = false) {
      if (inTauri) {
        return tauriInvoke('get_projects', { query, includeHidden });
      }
      const params = new URLSearchParams();
      if (query) params.set('q', query);
      if (includeHidden) params.set('includeHidden', '1');
      const qs = params.toString();
      const res = await fetch(qs ? `/api/projects?${qs}` : '/api/projects');
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || '加载失败');
      return data;
    },
    async getTranscript(id) {
      if (inTauri) {
        return tauriInvoke('get_transcript', { id });
      }
      const res = await fetch(`/api/sessions/${encodeURIComponent(id)}`);
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || '加载对话失败');
      return data;
    },
    async getSettings() {
      if (inTauri) {
        return tauriInvoke('get_settings');
      }
      const res = await fetch('/api/settings');
      return res.json();
    },
    async saveSettings(settings) {
      if (inTauri) {
        return tauriInvoke('save_settings', { settings });
      }
      const res = await fetch('/api/settings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(settings),
      });
      if (!res.ok) throw new Error('保存失败');
      return res.json();
    },
    async updateSessionMetadata(id, patch) {
      if (inTauri) {
        return tauriInvoke('update_session_metadata', {
          id,
          alias: patch.alias !== undefined ? patch.alias : null,
          pinned: patch.pinned !== undefined ? patch.pinned : null,
          hidden: patch.hidden !== undefined ? patch.hidden : null,
        });
      }
      const res = await fetch('/api/metadata', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id, ...patch }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || '更新失败');
      return data;
    },
    async launchContinue(projectPath, conversationId) {
      if (inTauri) {
        return tauriInvoke('launch_continue', { projectPath, conversationId });
      }
      const res = await fetch('/api/launch/continue', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ projectPath, conversationId }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || '操作失败');
      return data;
    },
    async launchNew(projectPath) {
      if (inTauri) {
        return tauriInvoke('launch_new', { projectPath });
      }
      const res = await fetch('/api/launch/new', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ projectPath }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || '操作失败');
      return data;
    },
    async openExplorer(projectPath) {
      if (inTauri) {
        return tauriInvoke('open_explorer', { projectPath });
      }
      const res = await fetch('/api/launch/explorer', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ projectPath }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || '操作失败');
      return data;
    },
    async openIde(projectPath) {
      if (inTauri) {
        return tauriInvoke('open_ide', { projectPath });
      }
      const res = await fetch('/api/launch/ide', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ projectPath }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || '操作失败');
      return data;
    },
    async getAnalytics() {
      if (inTauri) return tauriInvoke('get_analytics');
      const res = await fetch('/api/analytics');
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || '加载统计失败');
      return data;
    },
    async getGitStatus(projectPath) {
      if (inTauri) return tauriInvoke('get_git_status', { projectPath });
      const res = await fetch(`/api/git-status?path=${encodeURIComponent(projectPath)}`);
      return res.json();
    },
    async getMcpConfig() {
      if (inTauri) return tauriInvoke('get_mcp_config');
      const res = await fetch('/api/mcp');
      return res.json();
    },
    async saveMcpConfig(mcpServers) {
      if (inTauri) return tauriInvoke('save_mcp_config', { mcpServers });
      const res = await fetch('/api/mcp', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ mcpServers }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || '保存 MCP 失败');
      return data;
    },
    async getAgyConfigHub(projectPath) {
      if (inTauri) return tauriInvoke('get_agy_config_hub', { projectPath: projectPath || null });
      const q = projectPath ? `?projectPath=${encodeURIComponent(projectPath)}` : '';
      const res = await fetch(`/api/config-hub${q}`);
      return res.json();
    },
    async saveAgyConfigFile(targetPath, content, isJson) {
      if (inTauri) return tauriInvoke('save_agy_config_file', { targetPath, content, isJson: Boolean(isJson) });
      const res = await fetch('/api/config-file', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ targetPath, content, isJson: Boolean(isJson) }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || '保存配置失败');
      return data;
    },
    async pickFolder() {
      if (inTauri) return tauriInvoke('pick_folder');
      const res = await fetch('/api/pick-folder', { method: 'POST' });
      const data = await res.json();
      return data.path || null;
    },
    async pickVideoFile() {
      if (inTauri) return tauriInvoke('pick_video_file');
      const res = await fetch('/api/pick-file', { method: 'POST' });
      const data = await res.json();
      return data.path || null;
    },
  };

  const RENDER_BATCH = 30;
  const CONTEXT_WARN_TOKENS = 384000;
  const CONTEXT_ALERT_TOKENS = 512000;

  const state = {
    projects: [],
    tempProjects: [],
    expandedProjects: new Set(),
    selectedProject: null,
    selectedSession: null,
    selectedSessionId: null,
    searchQuery: '',
    includeHidden: false,
    allMessages: [],
    displayItems: [],
    renderedStartIndex: 0,
    isLoadingOlder: false,
    telemetry: null,
    inChatHits: [],
    inChatHitIdx: -1,
    editingAliasSession: null,
    settings: {
      closeAction: 'tray',
      terminalMode: 'new_tab',
      shell: 'auto',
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
    },
    mcpServers: {},
    checkpoints: [],
    touchedFiles: [],
    outlineTab: 'turns',
    configHub: null,
    configHubTab: 'mcp',
    selectedSkillPath: '',
  };

  const els = {
    statsLabel: document.getElementById('statsLabel'),
    settingsBtn: document.getElementById('settingsBtn'),
    settingsModal: document.getElementById('settingsModal'),
    closeSettingsBtn: document.getElementById('closeSettingsBtn'),
    saveSettingsBtn: document.getElementById('saveSettingsBtn'),
    shellSelect: document.getElementById('shellSelect'),
    autoRefreshCheckbox: document.getElementById('autoRefreshCheckbox'),
    refreshBtn: document.getElementById('refreshBtn'),
    searchInput: document.getElementById('searchInput'),
    clearSearchBtn: document.getElementById('clearSearchBtn'),
    projectTree: document.getElementById('projectTree'),
    sidebarFooter: document.getElementById('sidebarFooter'),
    toggleHiddenBtn: document.getElementById('toggleHiddenBtn'),
    hiddenCountNum: document.getElementById('hiddenCountNum'),
    topBar: document.getElementById('topBar'),
    bottomDock: document.getElementById('bottomDock'),
    activeProjectName: document.getElementById('activeProjectName'),
    activeSessionBadge: document.getElementById('activeSessionBadge'),
    sessionTelemetry: document.getElementById('sessionTelemetry'),
    activeProjectPath: document.getElementById('activeProjectPath'),
    copyPathBtn: document.getElementById('copyPathBtn'),
    inChatSearchBtn: document.getElementById('inChatSearchBtn'),
    inChatSearchBar: document.getElementById('inChatSearchBar'),
    inChatSearchInput: document.getElementById('inChatSearchInput'),
    inChatMatchCount: document.getElementById('inChatMatchCount'),
    inChatPrevBtn: document.getElementById('inChatPrevBtn'),
    inChatNextBtn: document.getElementById('inChatNextBtn'),
    inChatCloseBtn: document.getElementById('inChatCloseBtn'),
    outlineBtn: document.getElementById('outlineBtn'),
    outlineDrawer: document.getElementById('outlineDrawer'),
    outlineList: document.getElementById('outlineList'),
    outlineTabTurns: document.getElementById('outlineTabTurns'),
    outlineTabFiles: document.getElementById('outlineTabFiles'),
    outlineTabCheckpoints: document.getElementById('outlineTabCheckpoints'),
    closeOutlineBtn: document.getElementById('closeOutlineBtn'),
    exportMdBtn: document.getElementById('exportMdBtn'),
    exportModal: document.getElementById('exportModal'),
    closeExportBtn: document.getElementById('closeExportBtn'),
    cancelExportBtn: document.getElementById('cancelExportBtn'),
    confirmExportBtn: document.getElementById('confirmExportBtn'),
    exportThinkingCb: document.getElementById('exportThinkingCb'),
    exportToolsCb: document.getElementById('exportToolsCb'),
    aliasModal: document.getElementById('aliasModal'),
    aliasInput: document.getElementById('aliasInput'),
    closeAliasBtn: document.getElementById('closeAliasBtn'),
    cancelAliasBtn: document.getElementById('cancelAliasBtn'),
    saveAliasBtn: document.getElementById('saveAliasBtn'),
    btnContinue: document.getElementById('btnContinue'),
    btnNewSession: document.getElementById('btnNewSession'),
    btnOpenIde: document.getElementById('btnOpenIde'),
    btnToggleProxy: document.getElementById('btnToggleProxy'),
    proxyPillText: document.getElementById('proxyPillText'),
    proxyEnabledCheckbox: document.getElementById('proxyEnabledCheckbox'),
    proxyUrlInput: document.getElementById('proxyUrlInput'),
    noProxyInput: document.getElementById('noProxyInput'),
    bootAnimCheckbox: document.getElementById('bootAnimCheckbox'),
    liveBgCheckbox: document.getElementById('liveBgCheckbox'),
    bgOpacityRange: document.getElementById('bgOpacityRange'),
    bgOpacityValue: document.getElementById('bgOpacityValue'),
    bootDurationRange: document.getElementById('bootDurationRange'),
    bootDurationValue: document.getElementById('bootDurationValue'),
    replayBootBtn: document.getElementById('replayBootBtn'),
    introVideoInput: document.getElementById('introVideoInput'),
    loopVideoInput: document.getElementById('loopVideoInput'),
    liveBgCanvas: document.getElementById('liveBgCanvas'),
    liveBgVideo: document.getElementById('liveBgVideo'),
    bootOverlay: document.getElementById('bootOverlay'),
    bootVideo: document.getElementById('bootVideo'),
    bootBuiltin: document.getElementById('bootBuiltin'),
    bootParticleCanvas: document.getElementById('bootParticleCanvas'),
    btnOpenFolder: document.getElementById('btnOpenFolder'),
    conversationContainer: document.getElementById('conversationContainer'),
    addFolderBtn: document.getElementById('addFolderBtn'),
    browseIntroBtn: document.getElementById('browseIntroBtn'),
    browseLoopBtn: document.getElementById('browseLoopBtn'),
    clearIntroBtn: document.getElementById('clearIntroBtn'),
    clearLoopBtn: document.getElementById('clearLoopBtn'),
    analyticsBtn: document.getElementById('analyticsBtn'),
    analyticsModal: document.getElementById('analyticsModal'),
    analyticsView: document.getElementById('analyticsView'),
    analyticsContent: document.getElementById('analyticsContent'),
    analyticsRangePills: document.getElementById('analyticsRangePills'),
    analyticsProjectFilter: document.getElementById('analyticsProjectFilter'),
    analyticsDayChip: document.getElementById('analyticsDayChip'),
    analyticsExportCsvBtn: document.getElementById('analyticsExportCsvBtn'),
    analyticsCloseBtn: document.getElementById('analyticsCloseBtn'),
    mainBodyWrap: document.querySelector('.main-body-wrap'),
    closeAnalyticsBtn: document.getElementById('closeAnalyticsBtn'),
    analyticsBody: document.getElementById('analyticsBody'),
    mcpBtn: document.getElementById('mcpBtn'),
    mcpModal: document.getElementById('mcpModal'),
    closeMcpBtn: document.getElementById('closeMcpBtn'),
    mcpPathLabel: document.getElementById('mcpPathLabel'),
    mcpList: document.getElementById('mcpList'),
    mcpFormTitle: document.getElementById('mcpFormTitle'),
    mcpNameInput: document.getElementById('mcpNameInput'),
    mcpTypeSelect: document.getElementById('mcpTypeSelect'),
    mcpHttpFields: document.getElementById('mcpHttpFields'),
    mcpStdioFields: document.getElementById('mcpStdioFields'),
    mcpUrlInput: document.getElementById('mcpUrlInput'),
    mcpHeadersList: document.getElementById('mcpHeadersList'),
    mcpAddHeaderBtn: document.getElementById('mcpAddHeaderBtn'),
    mcpCmdInput: document.getElementById('mcpCmdInput'),
    mcpArgsInput: document.getElementById('mcpArgsInput'),
    mcpEnvInput: document.getElementById('mcpEnvInput'),
    mcpResetBtn: document.getElementById('mcpResetBtn'),
    mcpSaveServerBtn: document.getElementById('mcpSaveServerBtn'),
    cfgHubTabs: document.getElementById('cfgHubTabs'),
    cfgPanelMcp: document.getElementById('cfgPanelMcp'),
    cfgPanelSkills: document.getElementById('cfgPanelSkills'),
    cfgPanelHooks: document.getElementById('cfgPanelHooks'),
    cfgPanelRules: document.getElementById('cfgPanelRules'),
    cfgSkillsList: document.getElementById('cfgSkillsList'),
    cfgSkillEditorWrap: document.getElementById('cfgSkillEditorWrap'),
    cfgSkillEditingPath: document.getElementById('cfgSkillEditingPath'),
    cfgSkillTextarea: document.getElementById('cfgSkillTextarea'),
    cfgSaveSkillBtn: document.getElementById('cfgSaveSkillBtn'),
    cfgHooksPath: document.getElementById('cfgHooksPath'),
    cfgHooksTextarea: document.getElementById('cfgHooksTextarea'),
    cfgFormatHooksBtn: document.getElementById('cfgFormatHooksBtn'),
    cfgSaveHooksBtn: document.getElementById('cfgSaveHooksBtn'),
    cfgRuleDocSelect: document.getElementById('cfgRuleDocSelect'),
    cfgRulePathLabel: document.getElementById('cfgRulePathLabel'),
    cfgRuleTextarea: document.getElementById('cfgRuleTextarea'),
    cfgFormatRuleBtn: document.getElementById('cfgFormatRuleBtn'),
    cfgSaveRuleBtn: document.getElementById('cfgSaveRuleBtn'),
    themeQuickBtn: document.getElementById('themeQuickBtn'),
    fontSizeRange: document.getElementById('fontSizeRange'),
    fontSizeValue: document.getElementById('fontSizeValue'),
    gitStatusBadge: document.getElementById('gitStatusBadge'),
    toast: document.getElementById('toast'),
  };

  let toastTimer = null;
  function showToast(msg, isError = false) {
    els.toast.textContent = msg;
    els.toast.classList.toggle('error', isError);
    els.toast.classList.remove('hidden');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => els.toast.classList.add('hidden'), 2600);
  }

  function formatTokens(n) {
    if (!n || n <= 0) return '0';
    if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
    if (n >= 1_000) return `${(n / 1_000).toFixed(1)}k`;
    return String(n);
  }

  function formatRelativeTime(ms) {
    if (!ms) return '未知时间';
    const diffSec = Math.floor((Date.now() - ms) / 1000);
    if (diffSec < 60) return '刚刚';
    const diffMin = Math.floor(diffSec / 60);
    if (diffMin < 60) return `${diffMin}分钟前`;
    const diffHr = Math.floor(diffMin / 60);
    if (diffHr < 24) return `${diffHr}小时前`;
    const diffDay = Math.floor(diffHr / 24);
    if (diffDay < 30) return `${diffDay}天前`;
    const d = new Date(ms);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  }

  function formatIsoTime(iso) {
    if (!iso) return '';
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '';
    return d.toLocaleString('zh-CN', { hour12: false });
  }

  async function copyText(text, successMsg) {
    try {
      await navigator.clipboard.writeText(text);
      showToast(successMsg);
    } catch {
      showToast('复制失败，请手动复制', true);
    }
  }

  function renderTelemetryStrip(tele) {
    if (!tele || (!tele.totalTokens && !tele.turns && !tele.steps)) {
      els.sessionTelemetry.classList.add('hidden');
      els.sessionTelemetry.innerHTML = '';
      return;
    }
    const parts = [];
    if (tele.turns > 0) parts.push(`<span>${tele.turns}轮</span>`);
    if (tele.steps > 0) parts.push(`<span>${tele.steps}步</span>`);
    if (tele.totalTokens > 0) parts.push(`<span>${formatTokens(tele.totalTokens)} tok</span>`);
    if (tele.cacheHitPct !== null && tele.cacheHitPct !== undefined) {
      parts.push(`<span class="tele-cache">缓存 ${Math.round(tele.cacheHitPct)}%</span>`);
    }
    if (tele.lastContextTokens > 0) {
      let cls = '';
      let suffix = '';
      if (tele.lastContextTokens >= CONTEXT_ALERT_TOKENS) {
        cls = 'tele-ctx-alert';
        suffix = ' !';
      } else if (tele.lastContextTokens >= CONTEXT_WARN_TOKENS) {
        cls = 'tele-ctx-warn';
      }
      parts.push(`<span class="${cls}" title="最近一次请求的上下文占用">上下文 ${formatTokens(tele.lastContextTokens)}${suffix}</span>`);
    }
    if (parts.length === 0) {
      els.sessionTelemetry.classList.add('hidden');
      return;
    }
    els.sessionTelemetry.innerHTML = parts.join(' · ');
    els.sessionTelemetry.classList.remove('hidden');
  }

  async function loadProjects(query = state.searchQuery, silent = false) {
    if (!silent) els.refreshBtn.classList.add('spinning');
    try {
      const data = await api.getProjects(query, state.includeHidden);

      const realProjects = data.projects || [];
      const realKeys = new Set(realProjects.map((p) => p.key));
      state.tempProjects = state.tempProjects.filter((tp) => !realKeys.has(tp.key));
      state.projects = [...state.tempProjects, ...realProjects];
      els.statsLabel.textContent = `${data.stats.projectCount} 个项目 · ${data.stats.sessionCount} 个会话`;

      const hiddenCount = data.stats.hiddenCount || 0;
      els.hiddenCountNum.textContent = String(hiddenCount);
      els.sidebarFooter.classList.toggle('hidden', hiddenCount === 0 && !state.includeHidden);
      els.toggleHiddenBtn.classList.toggle('active', state.includeHidden);
      els.toggleHiddenBtn.innerHTML = state.includeHidden
        ? `隐藏已归档会话 (${hiddenCount})`
        : `显示已隐藏会话 (${hiddenCount})`;

      if (query) {
        state.projects.forEach((p) => state.expandedProjects.add(p.key));
      } else if (state.expandedProjects.size === 0 && state.projects.length > 0) {
        state.expandedProjects.add(state.projects[0].key);
      }

      renderProjectTree();
    } catch (err) {
      if (!silent) {
        els.projectTree.innerHTML = `<div class="loading-state">加载失败: ${MarkdownRenderer.escapeHtml(err.message)}</div>`;
      }
    } finally {
      if (!silent) els.refreshBtn.classList.remove('spinning');
    }
  }

  function openAliasModal(session) {
    state.editingAliasSession = session;
    els.aliasInput.value = session.alias || '';
    els.aliasModal.classList.remove('hidden');
    setTimeout(() => {
      els.aliasInput.focus();
      els.aliasInput.select();
    }, 30);
  }

  function closeAliasModal() {
    els.aliasModal.classList.add('hidden');
    state.editingAliasSession = null;
  }

  async function saveAlias() {
    const sess = state.editingAliasSession;
    if (!sess) return;
    try {
      await api.updateSessionMetadata(sess.id, { alias: els.aliasInput.value.trim() });
      closeAliasModal();
      await loadProjects(state.searchQuery, true);
      showToast('会话备注已更新');
    } catch (err) {
      showToast(err?.message || '保存备注失败', true);
    }
  }

  function renderProjectTree() {
    if (state.projects.length === 0) {
      els.projectTree.innerHTML = `<div class="loading-state">${state.searchQuery ? '未找到匹配的项目或会话' : '暂无本地会话记录'}</div>`;
      return;
    }

    const fragment = document.createDocumentFragment();
    for (const project of state.projects) {
      const group = document.createElement('div');
      const isExpanded = state.expandedProjects.has(project.key);
      group.className = `project-group${isExpanded ? ' expanded' : ''}`;

      const header = document.createElement('button');
      header.className = 'project-header';
      header.type = 'button';
      header.innerHTML = `
        <svg class="project-chevron" viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2">
          <polyline points="9 18 15 12 9 6" />
        </svg>
        <div class="project-header-info">
          <div class="project-header-name">
            ${!project.exists && project.path ? '<span class="missing-dot" title="本地目录已不存在"></span>' : ''}
            <span>${MarkdownRenderer.escapeHtml(project.name)}</span>
          </div>
          <div class="project-header-sub">${MarkdownRenderer.escapeHtml(project.path || '无工作区路径')}</div>
        </div>
        <span class="project-count">${project.sessions.length}</span>
      `;
      header.addEventListener('click', () => {
        if (state.expandedProjects.has(project.key)) {
          state.expandedProjects.delete(project.key);
          group.classList.remove('expanded');
        } else {
          state.expandedProjects.add(project.key);
          group.classList.add('expanded');
        }
      });

      const list = document.createElement('div');
      list.className = 'session-list';

      for (const session of project.sessions) {
        const wrap = document.createElement('div');
        wrap.className = 'session-item-wrap';

        const displayTitle = session.alias || session.firstPrompt || session.title;
        const item = document.createElement('button');
        item.type = 'button';
        item.className = `session-item${state.selectedSessionId === session.id ? ' active' : ''}${session.pinned ? ' is-pinned' : ''}${session.hidden ? ' is-hidden-session' : ''}`;
        item.innerHTML = `
          <div class="session-summary">
            ${session.pinned ? '<span class="session-pin-badge" title="已置顶">★</span>' : ''}${MarkdownRenderer.escapeHtml(displayTitle)}
          </div>
          ${session.matchSnippet ? `<div class="session-snippet">${MarkdownRenderer.escapeHtml(session.matchSnippet)}</div>` : ''}
          <div class="session-meta">
            <span>${formatRelativeTime(session.lastActiveMs)}</span>
            <span>${session.stepCount ? `${session.stepCount} steps` : ''}</span>
          </div>
        `;
        item.addEventListener('click', () => selectSession(project, session));

        // Hover quick actions: Pin, Alias, Hide
        const actions = document.createElement('div');
        actions.className = 'session-actions';

        const pinBtn = document.createElement('button');
        pinBtn.type = 'button';
        pinBtn.className = `session-act-btn${session.pinned ? ' active-pin' : ''}`;
        pinBtn.title = session.pinned ? '取消置顶' : '置顶会话';
        pinBtn.textContent = session.pinned ? '★' : '☆';
        pinBtn.addEventListener('click', async (e) => {
          e.stopPropagation();
          try {
            await api.updateSessionMetadata(session.id, { pinned: !session.pinned });
            await loadProjects(state.searchQuery, true);
            showToast(session.pinned ? '已取消置顶' : '已置顶会话');
          } catch (err) {
            showToast(err?.message || '操作失败', true);
          }
        });

        const aliasBtn = document.createElement('button');
        aliasBtn.type = 'button';
        aliasBtn.className = 'session-act-btn';
        aliasBtn.title = '编辑备注名';
        aliasBtn.textContent = '✎';
        aliasBtn.addEventListener('click', (e) => {
          e.stopPropagation();
          openAliasModal(session);
        });

        const hideBtn = document.createElement('button');
        hideBtn.type = 'button';
        hideBtn.className = 'session-act-btn';
        hideBtn.title = session.hidden ? '取消隐藏' : '隐藏此会话（仅在管理器中折叠）';
        hideBtn.textContent = session.hidden ? '↩' : '✕';
        hideBtn.addEventListener('click', async (e) => {
          e.stopPropagation();
          try {
            await api.updateSessionMetadata(session.id, { hidden: !session.hidden });
            await loadProjects(state.searchQuery, true);
            showToast(session.hidden ? '已恢复显示' : '已隐藏该会话');
          } catch (err) {
            showToast(err?.message || '操作失败', true);
          }
        });

        actions.appendChild(pinBtn);
        actions.appendChild(aliasBtn);
        actions.appendChild(hideBtn);

        wrap.appendChild(item);
        wrap.appendChild(actions);
        list.appendChild(wrap);
      }

      if (project.isTemp) {
        group.classList.add('is-temp-project');
        const nameRow = header.querySelector('.project-header-name');
        if (nameRow) nameRow.insertAdjacentHTML('beforeend', '<span class="temp-tag" title="临时目录：未创建会话重启后消失">临时</span>');
      }

      const headerWrap = document.createElement('div');
      headerWrap.className = 'project-header-wrap';
      headerWrap.appendChild(header);

      if (project.path && project.exists) {
        const newBtn = document.createElement('button');
        newBtn.type = 'button';
        newBtn.className = 'project-new-btn';
        newBtn.title = `在 ${project.name} 中新开会话窗口`;
        newBtn.textContent = '+';
        newBtn.addEventListener('click', (e) => {
          e.stopPropagation();
          runAction(() => api.launchNew(project.path), `已在 ${project.name} 中新建会话`);
        });
        headerWrap.appendChild(newBtn);
      }

      if (project.isTemp && project.sessions.length === 0) {
        const emptyHint = document.createElement('div');
        emptyHint.className = 'session-item';
        emptyHint.style.opacity = '0.7';
        emptyHint.style.cursor = 'pointer';
        emptyHint.innerHTML = '<div class="session-summary">点击此处或右上角「+」在此目录新建会话</div>';
        emptyHint.addEventListener('click', () => {
          runAction(() => api.launchNew(project.path), `已在 ${project.name} 中新建会话`);
        });
        list.appendChild(emptyHint);
      }

      group.appendChild(headerWrap);
      group.appendChild(list);
      fragment.appendChild(group);
    }

    els.projectTree.innerHTML = '';
    els.projectTree.appendChild(fragment);
  }

  async function selectSession(project, session, preserveScroll = false) {
    if (typeof closeAnalyticsView === 'function') closeAnalyticsView();
    state.selectedProject = project;
    state.selectedSession = session;
    state.selectedSessionId = session.id;
    renderProjectTree();

    els.topBar.classList.remove('hidden');
    els.bottomDock.classList.remove('hidden');
    els.activeProjectName.textContent = project.name;
    els.activeSessionBadge.textContent = session.id.slice(0, 8);
    els.activeSessionBadge.dataset.fullId = session.id;
    els.activeProjectPath.textContent = project.path || '(未绑定本地目录)';
    refreshGitStatus(project.path);

    const hasValidDir = Boolean(project.path && project.exists);
    els.btnContinue.disabled = !hasValidDir;
    els.btnNewSession.disabled = !hasValidDir;
    els.btnOpenIde.disabled = !hasValidDir;
    els.btnOpenFolder.disabled = !hasValidDir;

    if (!preserveScroll) {
      clearInChatSearch();
      els.conversationContainer.innerHTML = '<div class="loading-state">正在加载对话记录...</div>';
    }

    try {
      const data = await api.getTranscript(session.id);
      renderConversation(data, preserveScroll);
    } catch (err) {
      if (!preserveScroll) {
        els.conversationContainer.innerHTML = `<div class="loading-state">加载失败: ${MarkdownRenderer.escapeHtml(err.message)}</div>`;
      }
    }
  }

  function isIntermediateStep(msg) {
    if (!msg) return false;
    if (msg.role !== 'assistant' && msg.role !== 'system') return false;
    const hasText = Boolean((msg.content || '').trim());
    if (hasText) return false;
    return Boolean(
      (msg.thinking && msg.thinking.trim()) ||
      (msg.toolCalls && msg.toolCalls.length > 0) ||
      (msg.toolOutputs && msg.toolOutputs.length > 0)
    );
  }

  function buildDisplayItems(messages) {
    const items = [];
    let pendingGroup = null;

    const flushGroup = () => {
      if (!pendingGroup) return;
      items.push(pendingGroup);
      pendingGroup = null;
    };

    for (let i = 0; i < messages.length; i++) {
      const msg = messages[i];
      if (isIntermediateStep(msg)) {
        if (!pendingGroup) {
          pendingGroup = {
            role: 'process_group',
            firstIndex: i,
            createdAt: msg.createdAt || '',
            steps: [],
          };
        }
        pendingGroup.steps.push(msg);
      } else {
        flushGroup();
        items.push({ ...msg, origIndex: i });
      }
    }
    flushGroup();
    return items;
  }

  function createProcessGroupElement(group, displayIdx) {
    const el = document.createElement('div');
    el.className = 'msg-process-group';
    el.dataset.msgIndex = String(displayIdx);

    let thinkCount = 0;
    let thinkChars = 0;
    let toolCount = 0;
    let outputCount = 0;
    const toolFreq = new Map();

    let innerHtml = '';
    for (const step of group.steps) {
      if (step.thinking) {
        thinkCount += 1;
        thinkChars += step.thinking.length;
        innerHtml += `
          <details class="collapsible nested-collapsible">
            <summary>思考过程 (${step.thinking.length} 字)${step.createdAt ? ` · ${formatIsoTime(step.createdAt)}` : ''}</summary>
            <div class="collapsible-body"><pre class="thinking-text">${MarkdownRenderer.escapeHtml(step.thinking)}</pre></div>
          </details>
        `;
      }
      for (const tc of (step.toolCalls || [])) {
        toolCount += 1;
        const name = tc.name || 'tool';
        toolFreq.set(name, (toolFreq.get(name) || 0) + 1);
        const argsStr = typeof tc.args === 'string' ? tc.args : JSON.stringify(tc.args || {}, null, 2);
        innerHtml += `
          <details class="collapsible nested-collapsible">
            <summary>工具调用: ${MarkdownRenderer.escapeHtml(name)}</summary>
            <div class="collapsible-body">
              <div class="tool-call-card">
                <pre class="tool-call-args">${MarkdownRenderer.escapeHtml(argsStr)}</pre>
              </div>
            </div>
          </details>
        `;
      }
      for (const out of (step.toolOutputs || [])) {
        outputCount += 1;
        innerHtml += `
          <details class="collapsible nested-collapsible">
            <summary>执行输出: ${MarkdownRenderer.escapeHtml(out.type || 'OUTPUT')}</summary>
            <div class="collapsible-body">
              <div class="tool-call-card">
                <pre class="tool-output-pre">${MarkdownRenderer.escapeHtml(out.content)}</pre>
              </div>
            </div>
          </details>
        `;
      }
    }

    const summaryParts = [];
    if (thinkCount > 0) summaryParts.push(`思考 ${thinkCount} 次`);
    if (toolCount > 0) {
      const topTools = Array.from(toolFreq.entries())
        .slice(0, 4)
        .map(([n, c]) => (c > 1 ? `${n} ×${c}` : n))
        .join(', ');
      summaryParts.push(`工具 ${toolCount} 次 (${topTools}${toolFreq.size > 4 ? '…' : ''})`);
    }
    if (outputCount > 0 && toolCount === 0) summaryParts.push(`输出 ${outputCount} 条`);

    const label = `执行过程 · ${group.steps.length} 步${summaryParts.length ? ' · ' + summaryParts.join(' · ') : ''}`;
    el.innerHTML = `
      <details class="collapsible process-group-details">
        <summary class="process-group-summary">
          <span class="process-group-badge">⚡</span>
          <span class="process-group-label">${MarkdownRenderer.escapeHtml(label)}</span>
          <span class="process-group-time">${formatIsoTime(group.createdAt)}</span>
        </summary>
        <div class="collapsible-body process-group-body">${innerHtml}</div>
      </details>
    `;
    return el;
  }

  function createMessageElement(msg, index) {
    if (msg.role === 'process_group') {
      return createProcessGroupElement(msg, index);
    }
    if (msg.role === 'user') {
      const el = document.createElement('div');
      el.className = 'msg-user';
      el.dataset.msgIndex = String(index);
      el.innerHTML = `
        <div class="msg-header">
          <span class="role-badge role-user">你</span>
          <span>${formatIsoTime(msg.createdAt)}</span>
        </div>
        <div class="md-body">${MarkdownRenderer.render(msg.content)}</div>
      `;
      return el;
    }

    if (msg.role === 'error') {
      const el = document.createElement('div');
      el.className = 'msg-error';
      el.dataset.msgIndex = String(index);
      el.innerHTML = `
        <div class="msg-header">
          <span class="role-badge role-error">错误</span>
          <span>${formatIsoTime(msg.createdAt)}</span>
        </div>
        <div class="md-body">${MarkdownRenderer.render(msg.content)}</div>
      `;
      return el;
    }

    const el = document.createElement('div');
    el.className = 'msg-assistant';
    el.dataset.msgIndex = String(index);

    let html = `
      <div class="msg-header">
        <span class="role-badge role-assistant">${msg.role === 'assistant' ? 'CodeBuddy' : '系统日志'}</span>
        ${msg.model ? `<span class="model-tag">${MarkdownRenderer.escapeHtml(msg.model)}</span>` : ''}
        <span>${formatIsoTime(msg.createdAt)}</span>
      </div>
    `;

    if (msg.thinking) {
      html += `
        <details class="collapsible">
          <summary>思考过程 (${msg.thinking.length} 字)</summary>
          <div class="collapsible-body"><pre class="thinking-text">${MarkdownRenderer.escapeHtml(msg.thinking)}</pre></div>
        </details>
      `;
    }

    if ((msg.toolCalls && msg.toolCalls.length > 0) || (msg.toolOutputs && msg.toolOutputs.length > 0)) {
      const callNames = (msg.toolCalls || []).map((t) => t.name).filter(Boolean);
      const summaryLabel = callNames.length > 0
        ? `工具调用 (${callNames.length} 次): ${callNames.join(', ')}`
        : `执行输出 (${msg.toolOutputs.length} 条)`;

      let bodyHtml = '';
      for (const tc of (msg.toolCalls || [])) {
        const argsStr = typeof tc.args === 'string' ? tc.args : JSON.stringify(tc.args || {}, null, 2);
        bodyHtml += `
          <div class="tool-call-card">
            <div class="tool-call-name">${MarkdownRenderer.escapeHtml(tc.name || 'tool')}</div>
            <pre class="tool-call-args">${MarkdownRenderer.escapeHtml(argsStr)}</pre>
          </div>
        `;
      }
      for (const out of (msg.toolOutputs || [])) {
        bodyHtml += `
          <div class="tool-call-card">
            <div class="tool-call-name">${MarkdownRenderer.escapeHtml(out.type || 'OUTPUT')}</div>
            <pre class="tool-output-pre">${MarkdownRenderer.escapeHtml(out.content)}</pre>
          </div>
        `;
      }

      html += `
        <details class="collapsible">
          <summary>${MarkdownRenderer.escapeHtml(summaryLabel)}</summary>
          <div class="collapsible-body">${bodyHtml}</div>
        </details>
      `;
    }

    if (msg.content) {
      html += `<div class="md-body">${MarkdownRenderer.render(msg.content)}</div>`;
    }

    el.innerHTML = html;
    return el;
  }

  function updateLoadMoreBar(list) {
    const existing = list.querySelector('.load-more-bar');
    if (existing) existing.remove();
    if (state.renderedStartIndex <= 0) return;

    const bar = document.createElement('div');
    bar.className = 'load-more-bar';
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'load-more-btn';
    btn.textContent = `向上滑动或点击加载更早的消息 (剩余 ${state.renderedStartIndex} 条)`;
    btn.addEventListener('click', () => prependOlderMessages());
    bar.appendChild(btn);
    list.prepend(bar);
  }

  function ensureMessageRendered(targetIndex) {
    if (targetIndex >= state.renderedStartIndex) return;
    const list = els.conversationContainer.querySelector('.message-list');
    if (!list) return;
    const frag = document.createDocumentFragment();
    for (let i = targetIndex; i < state.renderedStartIndex; i++) {
      frag.appendChild(createMessageElement(state.displayItems[i], i));
    }
    const bar = list.querySelector('.load-more-bar');
    if (bar) bar.remove();
    list.prepend(frag);
    state.renderedStartIndex = targetIndex;
    updateLoadMoreBar(list);
  }

  function prependOlderMessages() {
    if (state.isLoadingOlder || state.renderedStartIndex <= 0) return;
    const list = els.conversationContainer.querySelector('.message-list');
    if (!list) return;

    state.isLoadingOlder = true;
    const prevScrollHeight = els.conversationContainer.scrollHeight;
    const prevScrollTop = els.conversationContainer.scrollTop;

    const newStart = Math.max(0, state.renderedStartIndex - RENDER_BATCH);
    const frag = document.createDocumentFragment();
    for (let i = newStart; i < state.renderedStartIndex; i++) {
      frag.appendChild(createMessageElement(state.displayItems[i], i));
    }

    const bar = list.querySelector('.load-more-bar');
    if (bar) bar.remove();
    list.prepend(frag);
    state.renderedStartIndex = newStart;
    updateLoadMoreBar(list);

    const newScrollHeight = els.conversationContainer.scrollHeight;
    els.conversationContainer.scrollTop = prevScrollTop + (newScrollHeight - prevScrollHeight);
    state.isLoadingOlder = false;
  }

  function jumpToStepIndex(targetStep) {
    if (!state.displayItems.length) return;
    let bestIdx = 0;
    for (let i = 0; i < state.displayItems.length; i++) {
      const item = state.displayItems[i];
      const si = item.stepIndex ?? item.items?.[0]?.stepIndex ?? 0;
      if (si <= targetStep) bestIdx = i;
      else break;
    }
    ensureMessageRendered(bestIdx);
    const targetEl = els.conversationContainer.querySelector(`[data-msg-index="${bestIdx}"]`);
    if (targetEl) {
      targetEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  }

  function renderOutline() {
    const turnCount = state.displayItems.filter((m) => m.role === 'user').length;
    const fileCount = (state.touchedFiles || []).length;
    const cpCount = (state.checkpoints || []).length;
    if (els.outlineTabTurns) els.outlineTabTurns.textContent = `提问 (${turnCount})`;
    if (els.outlineTabFiles) els.outlineTabFiles.textContent = `文件 (${fileCount})`;
    if (els.outlineTabCheckpoints) els.outlineTabCheckpoints.textContent = `检查点 (${cpCount})`;

    [els.outlineTabTurns, els.outlineTabFiles, els.outlineTabCheckpoints].forEach((btn) => {
      if (!btn) return;
      btn.classList.toggle('active', btn.dataset.tab === state.outlineTab);
    });

    els.outlineList.innerHTML = '';
    const frag = document.createDocumentFragment();

    if (state.outlineTab === 'files') {
      if (fileCount === 0) {
        els.outlineList.innerHTML = '<div class="loading-state">本会话暂无文件修改记录</div>';
        return;
      }
      for (const f of state.touchedFiles) {
        const card = document.createElement('div');
        card.className = 'inspector-item';
        const parts = f.path.split(/[\\/]/);
        const fname = parts[parts.length - 1] || f.path;
        const actions = (f.actions || []).join('/');
        card.innerHTML = `
          <div class="inspector-item-top">
            <span class="inspector-file-name" title="${MarkdownRenderer.escapeHtml(f.path)}">${MarkdownRenderer.escapeHtml(fname)}</span>
            <span class="inspector-badge">${MarkdownRenderer.escapeHtml(actions || '修改')} ×${f.count}</span>
          </div>
          <div class="inspector-file-path" title="${MarkdownRenderer.escapeHtml(f.path)}">${MarkdownRenderer.escapeHtml(f.path)}</div>
          <div class="inspector-meta-row">
            <span>最近步 #${f.lastStepIndex}</span>
            <button type="button" class="inspector-copy-btn">复制路径</button>
          </div>
        `;
        card.addEventListener('click', (e) => {
          if (e.target.closest('.inspector-copy-btn')) return;
          jumpToStepIndex(f.lastStepIndex);
        });
        card.querySelector('.inspector-copy-btn').addEventListener('click', (e) => {
          e.stopPropagation();
          navigator.clipboard?.writeText(f.path);
          showToast('已复制文件路径');
        });
        frag.appendChild(card);
      }
      els.outlineList.appendChild(frag);
      return;
    }

    if (state.outlineTab === 'checkpoints') {
      if (cpCount === 0) {
        els.outlineList.innerHTML = '<div class="loading-state">本会话暂无检查点 / 压缩节点</div>';
        return;
      }
      state.checkpoints.forEach((cp, idx) => {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'inspector-item';
        const timeStr = cp.createdAt ? formatIsoTime(cp.createdAt) : '';
        const tokStr = cp.tokens > 0 ? formatTokens(cp.tokens) : '';
        btn.innerHTML = `
          <div class="inspector-item-top">
            <span class="inspector-file-name">#${idx + 1} · Step ${cp.stepIndex}</span>
            <span class="inspector-badge">${MarkdownRenderer.escapeHtml(cp.kind || 'CHECKPOINT')}</span>
          </div>
          ${cp.preview ? `<div class="inspector-file-path">${MarkdownRenderer.escapeHtml(cp.preview)}</div>` : ''}
          <div class="inspector-meta-row">
            <span>${MarkdownRenderer.escapeHtml(timeStr)}</span>
            <span>${MarkdownRenderer.escapeHtml(tokStr)}</span>
          </div>
        `;
        btn.addEventListener('click', () => jumpToStepIndex(cp.stepIndex));
        frag.appendChild(btn);
      });
      els.outlineList.appendChild(frag);
      return;
    }

    let turn = 0;
    state.displayItems.forEach((msg, idx) => {
      if (msg.role !== 'user') return;
      turn += 1;
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'outline-item';
      const preview = (msg.content || '').replace(/\s+/g, ' ').trim();
      btn.innerHTML = `<span class="outline-num">#${turn}</span><span class="outline-text">${MarkdownRenderer.escapeHtml(preview || '(空提问)')}</span>`;
      btn.addEventListener('click', () => {
        ensureMessageRendered(idx);
        const targetEl = els.conversationContainer.querySelector(`[data-msg-index="${idx}"]`);
        if (targetEl) {
          targetEl.scrollIntoView({ behavior: 'smooth', block: 'start' });
        }
      });
      frag.appendChild(btn);
    });
    if (turn === 0) {
      els.outlineList.innerHTML = '<div class="loading-state">暂无用户提问</div>';
    } else {
      els.outlineList.appendChild(frag);
    }
  }

  function renderConversation(data, preserveScroll = false) {
    state.telemetry = data.telemetry || null;
    state.checkpoints = data.checkpoints || [];
    state.touchedFiles = data.touchedFiles || [];
    renderTelemetryStrip(state.telemetry);

    if (data.missingTranscript || !data.messages || data.messages.length === 0) {
      state.allMessages = [];
      state.displayItems = [];
      state.renderedStartIndex = 0;
      renderOutline();
      els.conversationContainer.innerHTML = `
        <div class="empty-welcome">
          <h3>暂无可读的文本对话记录</h3>
          <p>该会话可能尚未生成 transcript.jsonl，或仅包含二进制数据库记录。你仍可直接点击下方【一键继续会话】在终端中恢复它。</p>
        </div>
      `;
      return;
    }

    const wasAtBottom = preserveScroll && (
      els.conversationContainer.scrollHeight - els.conversationContainer.scrollTop - els.conversationContainer.clientHeight < 80
    );

    state.allMessages = data.messages;
    state.displayItems = buildDisplayItems(data.messages);
    state.renderedStartIndex = Math.max(0, state.displayItems.length - RENDER_BATCH);

    const list = document.createElement('div');
    list.className = 'message-list';

    for (let i = state.renderedStartIndex; i < state.displayItems.length; i++) {
      list.appendChild(createMessageElement(state.displayItems[i], i));
    }
    updateLoadMoreBar(list);

    els.conversationContainer.innerHTML = '';
    els.conversationContainer.appendChild(list);
    renderOutline();

    if (!preserveScroll || wasAtBottom) {
      els.conversationContainer.scrollTop = els.conversationContainer.scrollHeight;
    }
  }

  // ===== In-Conversation Search (Ctrl+F) =====
  function clearSearchHighlights() {
    const marks = els.conversationContainer.querySelectorAll('mark.search-hit');
    marks.forEach((m) => {
      const parent = m.parentNode;
      if (parent) {
        parent.replaceChild(document.createTextNode(m.textContent), m);
        parent.normalize();
      }
    });
    state.inChatHits = [];
    state.inChatHitIdx = -1;
    els.inChatMatchCount.textContent = '0/0';
  }

  function runInChatSearch(term) {
    clearSearchHighlights();
    const q = term.trim();
    if (!q || state.allMessages.length === 0) return;

    // Ensure all messages containing the term are rendered so Ctrl+F finds everything
    const ql = q.toLowerCase();
    if (state.renderedStartIndex > 0) {
      ensureMessageRendered(0);
    }

    const walker = document.createTreeWalker(els.conversationContainer, NodeFilter.SHOW_TEXT);
    const textNodes = [];
    let node;
    while ((node = walker.nextNode())) {
      if (node.nodeValue && node.nodeValue.toLowerCase().includes(ql)) {
        textNodes.push(node);
      }
    }

    const hits = [];
    for (const tn of textNodes) {
      const text = tn.nodeValue;
      const lower = text.toLowerCase();
      let pos = 0;
      const frag = document.createDocumentFragment();
      while (pos < text.length) {
        const idx = lower.indexOf(ql, pos);
        if (idx === -1) {
          frag.appendChild(document.createTextNode(text.slice(pos)));
          break;
        }
        if (idx > pos) frag.appendChild(document.createTextNode(text.slice(pos, idx)));
        const mark = document.createElement('mark');
        mark.className = 'search-hit';
        mark.textContent = text.slice(idx, idx + q.length);
        frag.appendChild(mark);
        hits.push(mark);
        pos = idx + q.length;
      }
      tn.parentNode.replaceChild(frag, tn);
    }

    state.inChatHits = hits;
    if (hits.length > 0) {
      jumpToInChatHit(0);
    } else {
      els.inChatMatchCount.textContent = '0/0';
    }
  }

  function jumpToInChatHit(nextIdx) {
    if (state.inChatHits.length === 0) return;
    if (state.inChatHitIdx >= 0 && state.inChatHits[state.inChatHitIdx]) {
      state.inChatHits[state.inChatHitIdx].classList.remove('current-hit');
    }
    state.inChatHitIdx = (nextIdx + state.inChatHits.length) % state.inChatHits.length;
    const target = state.inChatHits[state.inChatHitIdx];
    target.classList.add('current-hit');
    const details = target.closest('details');
    if (details) details.open = true;
    target.scrollIntoView({ behavior: 'smooth', block: 'center' });
    els.inChatMatchCount.textContent = `${state.inChatHitIdx + 1}/${state.inChatHits.length}`;
  }

  function openInChatSearch() {
    if (!state.selectedSessionId) return;
    els.inChatSearchBar.classList.remove('hidden');
    els.inChatSearchInput.focus();
    els.inChatSearchInput.select();
  }

  function clearInChatSearch() {
    clearSearchHighlights();
    els.inChatSearchInput.value = '';
    els.inChatSearchBar.classList.add('hidden');
  }

  // ===== Export Markdown =====
  function buildMarkdownExport(includeThinking, includeTools) {
    const proj = state.selectedProject;
    const sess = state.selectedSession;
    const title = sess?.alias || sess?.firstPrompt || sess?.title || state.selectedSessionId;
    const lines = [
      `# ${title}`,
      '',
      `- **项目**：${proj?.name || '未知'} (\`${proj?.path || ''}\`)`,
      `- **Session ID**：\`${state.selectedSessionId}\``,
      `- **导出时间**：${new Date().toLocaleString('zh-CN', { hour12: false })}`,
      '',
    ];

    for (const msg of state.allMessages) {
      if (msg.role === 'user') {
        lines.push(`## 用户 (${formatIsoTime(msg.createdAt)})`, '', msg.content || '', '');
      } else if (msg.role === 'error') {
        lines.push(`## 错误 (${formatIsoTime(msg.createdAt)})`, '', '```text', msg.content || '', '```', '');
      } else {
        const modelSuffix = msg.model ? ` · ${msg.model}` : '';
        lines.push(`## CodeBuddy${modelSuffix} (${formatIsoTime(msg.createdAt)})`, '');
        if (includeThinking && msg.thinking) {
          lines.push('<details><summary>思考过程</summary>', '', '```text', msg.thinking, '```', '</details>', '');
        }
        if (includeTools && ((msg.toolCalls && msg.toolCalls.length) || (msg.toolOutputs && msg.toolOutputs.length))) {
          lines.push('<details><summary>工具调用与输出</summary>', '');
          for (const tc of (msg.toolCalls || [])) {
            const argsStr = typeof tc.args === 'string' ? tc.args : JSON.stringify(tc.args || {}, null, 2);
            lines.push(`**${tc.name || 'tool'}**`, '```json', argsStr, '```', '');
          }
          for (const out of (msg.toolOutputs || [])) {
            lines.push(`**${out.type || 'OUTPUT'}**`, '```text', out.content || '', '```', '');
          }
          lines.push('</details>', '');
        }
        if (msg.content) {
          lines.push(msg.content, '');
        }
      }
    }
    return lines.join('\n');
  }

  function downloadMarkdown(mdText) {
    const safeId = (state.selectedSessionId || 'session').slice(0, 8);
    const filename = `codebuddy-${safeId}.md`;
    const blob = new Blob([mdText], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    showToast(`已导出 ${filename}`);
  }

  // ===== Event Listeners =====
  els.conversationContainer.addEventListener('scroll', () => {
    if (state.renderedStartIndex > 0 && els.conversationContainer.scrollTop < 120) {
      prependOlderMessages();
    }
  });

  els.conversationContainer.addEventListener('click', (e) => {
    const btn = e.target.closest('.copy-code-btn');
    if (!btn) return;
    const block = btn.closest('.code-block');
    const code = block?.dataset.code || block?.querySelector('pre')?.textContent || '';
    copyText(code, '代码已复制到剪贴板');
  });

  els.copyPathBtn.addEventListener('click', () => {
    const p = state.selectedProject?.path;
    if (p) copyText(p, '项目路径已复制');
  });

  els.activeSessionBadge.addEventListener('click', () => {
    const id = els.activeSessionBadge.dataset.fullId;
    if (id) copyText(id, `已复制 Session ID: ${id}`);
  });

  async function runAction(fn, successMsg) {
    try {
      await fn();
      showToast(successMsg);
    } catch (err) {
      showToast(typeof err === 'string' ? err : (err?.message || '操作失败'), true);
    }
  }

  els.btnContinue.addEventListener('click', () => {
    if (!state.selectedProject?.path || !state.selectedSessionId) return;
    runAction(
      () => api.launchContinue(state.selectedProject.path, state.selectedSessionId),
      '已在终端中继续会话'
    );
  });

  els.btnNewSession.addEventListener('click', () => {
    if (!state.selectedProject?.path) return;
    runAction(
      () => api.launchNew(state.selectedProject.path),
      '已在终端中新建会话'
    );
  });

  els.btnOpenIde.addEventListener('click', () => {
    if (!state.selectedProject?.path) return;
    runAction(
      () => api.openIde(state.selectedProject.path),
      '正在用 IDE 打开目录'
    );
  });

  els.btnOpenFolder.addEventListener('click', () => {
    if (!state.selectedProject?.path) return;
    runAction(
      () => api.openExplorer(state.selectedProject.path),
      '已打开文件夹'
    );
  });

  els.toggleHiddenBtn.addEventListener('click', () => {
    state.includeHidden = !state.includeHidden;
    loadProjects(state.searchQuery);
  });

  // In-chat search controls
  let inChatDebounce = null;
  els.inChatSearchBtn.addEventListener('click', openInChatSearch);
  els.inChatCloseBtn.addEventListener('click', clearInChatSearch);
  els.inChatPrevBtn.addEventListener('click', () => jumpToInChatHit(state.inChatHitIdx - 1));
  els.inChatNextBtn.addEventListener('click', () => jumpToInChatHit(state.inChatHitIdx + 1));
  els.inChatSearchInput.addEventListener('input', () => {
    clearTimeout(inChatDebounce);
    inChatDebounce = setTimeout(() => runInChatSearch(els.inChatSearchInput.value), 160);
  });
  els.inChatSearchInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      jumpToInChatHit(state.inChatHitIdx + (e.shiftKey ? -1 : 1));
    } else if (e.key === 'Escape') {
      clearInChatSearch();
    }
  });

  // Outline drawer
  els.outlineBtn.addEventListener('click', () => els.outlineDrawer.classList.toggle('hidden'));
  els.closeOutlineBtn.addEventListener('click', () => els.outlineDrawer.classList.add('hidden'));
  [els.outlineTabTurns, els.outlineTabFiles, els.outlineTabCheckpoints].forEach((btn) => {
    btn?.addEventListener('click', () => {
      state.outlineTab = btn.dataset.tab || 'turns';
      renderOutline();
    });
  });

  // Export modal
  els.exportMdBtn.addEventListener('click', () => {
    if (!state.selectedSessionId || state.allMessages.length === 0) {
      showToast('当前没有可导出的对话内容', true);
      return;
    }
    els.exportModal.classList.remove('hidden');
  });
  const closeExportModal = () => els.exportModal.classList.add('hidden');
  els.closeExportBtn.addEventListener('click', closeExportModal);
  els.cancelExportBtn.addEventListener('click', closeExportModal);
  els.exportModal.addEventListener('click', (e) => {
    if (e.target === els.exportModal) closeExportModal();
  });
  els.confirmExportBtn.addEventListener('click', () => {
    const md = buildMarkdownExport(els.exportThinkingCb.checked, els.exportToolsCb.checked);
    closeExportModal();
    downloadMarkdown(md);
  });

  // Alias modal
  els.closeAliasBtn.addEventListener('click', closeAliasModal);
  els.cancelAliasBtn.addEventListener('click', closeAliasModal);
  els.saveAliasBtn.addEventListener('click', saveAlias);
  els.aliasModal.addEventListener('click', (e) => {
    if (e.target === els.aliasModal) closeAliasModal();
  });
  els.aliasInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') saveAlias();
    if (e.key === 'Escape') closeAliasModal();
  });

  // Global search & Refresh
  let searchDebounce = null;
  els.searchInput.addEventListener('input', () => {
    const q = els.searchInput.value;
    state.searchQuery = q;
    els.clearSearchBtn.classList.toggle('hidden', !q);
    clearTimeout(searchDebounce);
    searchDebounce = setTimeout(() => loadProjects(q), 220);
  });

  els.clearSearchBtn.addEventListener('click', () => {
    els.searchInput.value = '';
    state.searchQuery = '';
    els.clearSearchBtn.classList.add('hidden');
    loadProjects('');
  });

  els.refreshBtn.addEventListener('click', () => loadProjects(state.searchQuery));

  window.addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
      e.preventDefault();
      els.searchInput.focus();
      els.searchInput.select();
    } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'f' && state.selectedSessionId) {
      e.preventDefault();
      openInChatSearch();
    }
  });

  // Settings Modal
  async function openSettingsModal() {
    try {
      const settings = await api.getSettings();
      state.settings = { ...state.settings, ...settings };
      const closeRadio = document.querySelector(`input[name="closeAction"][value="${state.settings.closeAction === 'exit' ? 'exit' : 'tray'}"]`);
      if (closeRadio) closeRadio.checked = true;
      const modeRadio = document.querySelector(`input[name="terminalMode"][value="${state.settings.terminalMode === 'new_window' ? 'new_window' : 'new_tab'}"]`);
      if (modeRadio) modeRadio.checked = true;
      if (els.shellSelect) els.shellSelect.value = state.settings.shell || 'auto';
      if (els.autoRefreshCheckbox) els.autoRefreshCheckbox.checked = state.settings.autoRefresh !== false;
      const themeRadio = document.querySelector(`input[name="theme"][value="${state.settings.theme || 'liquid'}"]`);
      if (themeRadio) themeRadio.checked = true;
      if (els.fontSizeRange) {
        const fs = state.settings.fontSize || 14;
        els.fontSizeRange.value = String(fs);
        if (els.fontSizeValue) els.fontSizeValue.textContent = `${fs}px`;
      }
      if (els.proxyEnabledCheckbox) els.proxyEnabledCheckbox.checked = Boolean(state.settings.proxyEnabled);
      if (els.proxyUrlInput) els.proxyUrlInput.value = state.settings.proxyUrl || 'http://127.0.0.1:7890';
      if (els.noProxyInput) els.noProxyInput.value = state.settings.noProxy ?? 'localhost,127.0.0.1,::1';
      if (els.bootAnimCheckbox) els.bootAnimCheckbox.checked = state.settings.bootAnimEnabled !== false;
      if (els.liveBgCheckbox) els.liveBgCheckbox.checked = state.settings.liveBgEnabled !== false;
      if (els.bgOpacityRange) {
        const op = Number.isFinite(Number(state.settings.bgOpacity)) ? Number(state.settings.bgOpacity) : 28;
        els.bgOpacityRange.value = String(op);
        if (els.bgOpacityValue) els.bgOpacityValue.textContent = `${op}%`;
      }
      if (els.bootDurationRange) {
        const ms = Number.isFinite(Number(state.settings.bootDurationMs)) ? Number(state.settings.bootDurationMs) : 2000;
        els.bootDurationRange.value = String(ms);
        if (els.bootDurationValue) els.bootDurationValue.textContent = `${(ms / 1000).toFixed(1)}s`;
      }
      if (els.introVideoInput) els.introVideoInput.value = state.settings.introVideoPath || '';
      if (els.loopVideoInput) els.loopVideoInput.value = state.settings.loopVideoPath || '';
    } catch {
      // fallback to defaults
    }
    els.settingsModal.classList.remove('hidden');
  }

  function closeSettingsModal() {
    els.settingsModal.classList.add('hidden');
  }

  els.settingsBtn.addEventListener('click', openSettingsModal);
  els.closeSettingsBtn.addEventListener('click', closeSettingsModal);
  els.settingsModal.addEventListener('click', (e) => {
    if (e.target === els.settingsModal) closeSettingsModal();
  });

  els.saveSettingsBtn.addEventListener('click', async () => {
    const closeChecked = document.querySelector('input[name="closeAction"]:checked');
    const modeChecked = document.querySelector('input[name="terminalMode"]:checked');
    const nextSettings = {
      closeAction: closeChecked ? closeChecked.value : 'tray',
      terminalMode: modeChecked ? modeChecked.value : 'new_tab',
      shell: els.shellSelect ? els.shellSelect.value : 'auto',
      autoRefresh: els.autoRefreshCheckbox ? els.autoRefreshCheckbox.checked : true,
      theme: (document.querySelector('input[name="theme"]:checked')?.value) || state.settings.theme || 'liquid',
      fontSize: els.fontSizeRange ? Number(els.fontSizeRange.value) || 14 : (state.settings.fontSize || 14),
      proxyEnabled: els.proxyEnabledCheckbox ? els.proxyEnabledCheckbox.checked : Boolean(state.settings.proxyEnabled),
      proxyUrl: els.proxyUrlInput ? els.proxyUrlInput.value.trim() : (state.settings.proxyUrl || 'http://127.0.0.1:7890'),
      noProxy: els.noProxyInput ? els.noProxyInput.value.trim() : (state.settings.noProxy || 'localhost,127.0.0.1,::1'),
      bootAnimEnabled: els.bootAnimCheckbox ? els.bootAnimCheckbox.checked : (state.settings.bootAnimEnabled !== false),
      liveBgEnabled: els.liveBgCheckbox ? els.liveBgCheckbox.checked : (state.settings.liveBgEnabled !== false),
      bgOpacity: els.bgOpacityRange ? Number(els.bgOpacityRange.value) : (state.settings.bgOpacity ?? 28),
      bootDurationMs: els.bootDurationRange ? Number(els.bootDurationRange.value) : (state.settings.bootDurationMs ?? 2000),
      introVideoPath: els.introVideoInput ? els.introVideoInput.value.trim() : (state.settings.introVideoPath || ''),
      loopVideoPath: els.loopVideoInput ? els.loopVideoInput.value.trim() : (state.settings.loopVideoPath || ''),
    };
    try {
      state.settings = await api.saveSettings(nextSettings);
      applyAppearance(state.settings);
      closeSettingsModal();
      showToast('设置已保存');
    } catch (err) {
      showToast(typeof err === 'string' ? err : (err?.message || '保存失败'), true);
    }
  });

  // Custom Frameless Titlebar Controls (Tauri)
  const winMinBtn = document.getElementById('winMinBtn');
  const winMaxBtn = document.getElementById('winMaxBtn');
  const winCloseBtn = document.getElementById('winCloseBtn');
  if (inTauri) {
    winMinBtn?.addEventListener('click', () => tauriInvoke('window_minimize'));
    winMaxBtn?.addEventListener('click', () => tauriInvoke('window_toggle_maximize'));
    winCloseBtn?.addEventListener('click', () => tauriInvoke('window_close_action'));

    // Listen to Rust background watcher event
    if (window.__TAURI__?.event?.listen) {
      window.__TAURI__.event.listen('agy-data-changed', () => {
        if (!state.settings.autoRefresh) return;
        loadProjects(state.searchQuery, true);
        if (state.selectedProject && state.selectedSession && els.inChatSearchBar.classList.contains('hidden')) {
          selectSession(state.selectedProject, state.selectedSession, true);
        }
      });
    }
  } else {
    document.getElementById('customTitlebar')?.classList.add('hidden');
  }

  // ===== v1.2: Multi-Theme & Font Size =====
  const THEMES = ['sky', 'frost', 'liquid', 'oled', 'nord', 'amber'];
  const THEME_NAMES = {
    sky: '晴空晨曦',
    frost: '极简白',
    liquid: '液态深蓝',
    oled: 'OLED 纯黑',
    nord: '北欧护眼',
    amber: '曜石琥珀',
  };

  function syncMascotForTheme(_theme) {
    document.querySelectorAll('.brand-icon, .welcome-orb').forEach((el) => {
      if (!el.querySelector('img')) {
        el.innerHTML = '<img src="/assets/hakimi-avatar.png" alt="哈基米" class="hakimi-avatar-img" />';
      }
      el.classList.add('hakimi-mascot');
    });
  }

  function applyAppearance(settings) {
    const t = THEMES.includes(settings?.theme) ? settings.theme : 'liquid';
    const fs = Math.min(18, Math.max(12, Number(settings?.fontSize) || 14));
    document.documentElement.dataset.theme = t;
    document.documentElement.style.setProperty('--msg-font-size', `${fs}px`);
    syncMascotForTheme(t);
    updateProxyPill(settings);
    applyLiveBackground(settings);
  }

  function updateProxyPill(settings) {
    if (!els.btnToggleProxy || !els.proxyPillText) return;
    const on = Boolean(settings?.proxyEnabled && (settings?.proxyUrl || '').trim());
    els.btnToggleProxy.classList.toggle('proxy-on', on);
    els.proxyPillText.textContent = on ? '代理: 开' : '代理: 关';
    els.btnToggleProxy.title = on
      ? `已开启代理注入: ${settings.proxyUrl}（点击关闭）`
      : `当前未开启代理注入（点击开启: ${settings?.proxyUrl || 'http://127.0.0.1:7890'}）`;
  }

  els.btnToggleProxy?.addEventListener('click', async () => {
    const nextEnabled = !state.settings.proxyEnabled;
    const proxyUrl = (state.settings.proxyUrl || '').trim() || 'http://127.0.0.1:7890';
    state.settings = { ...state.settings, proxyEnabled: nextEnabled, proxyUrl };
    updateProxyPill(state.settings);
    try {
      state.settings = await api.saveSettings(state.settings);
      updateProxyPill(state.settings);
      showToast(nextEnabled ? `已开启代理注入 (${state.settings.proxyUrl})` : '已关闭代理注入');
    } catch (err) {
      showToast(err?.message || '切换代理失败', true);
    }
  });

  els.fontSizeRange?.addEventListener('input', () => {
    const fs = Number(els.fontSizeRange.value) || 14;
    if (els.fontSizeValue) els.fontSizeValue.textContent = `${fs}px`;
    document.documentElement.style.setProperty('--msg-font-size', `${fs}px`);
  });

  document.querySelectorAll('input[name="theme"]').forEach((r) => {
    r.addEventListener('change', () => {
      document.documentElement.dataset.theme = r.value;
      syncMascotForTheme(r.value);
    });
  });

  els.themeQuickBtn?.addEventListener('click', async () => {
    const cur = state.settings.theme || 'liquid';
    const next = THEMES[(THEMES.indexOf(cur) + 1) % THEMES.length];
    state.settings = { ...state.settings, theme: next };
    applyAppearance(state.settings);
    showToast(`已切换主题：${THEME_NAMES[next]}`);
    try {
      await api.saveSettings(state.settings);
    } catch {
      // ignore
    }
  });

  // ===== v1.2: Git Status Badge =====
  let gitReqSeq = 0;
  async function refreshGitStatus(projectPath) {
    const seq = ++gitReqSeq;
    els.gitStatusBadge.classList.add('hidden');
    if (!projectPath) return;
    try {
      const info = await api.getGitStatus(projectPath);
      if (seq !== gitReqSeq || !info || !info.isGit) return;
      const parts = [`⎇ ${info.branch || 'HEAD'}`];
      if (info.dirtyCount > 0) parts.push(`+${info.dirtyCount}`);
      else parts.push('✓');
      if (info.ahead > 0) parts.push(`↑${info.ahead}`);
      if (info.behind > 0) parts.push(`↓${info.behind}`);
      els.gitStatusBadge.textContent = parts.join(' ');
      els.gitStatusBadge.classList.toggle('dirty', info.dirtyCount > 0);
      els.gitStatusBadge.classList.remove('hidden');
    } catch {
      // ignore non-git
    }
  }

  // ===== v1.5: Full-Panel Token Usage Analytics Center =====
  const analyticsState = {
    open: false,
    raw: null,
    range: 'all', // '7' | '30' | '90' | 'all'
    projectKey: 'all',
    selectedDay: '',
  };

  function closeAnalyticsView() {
    if (!analyticsState.open) return;
    analyticsState.open = false;
    els.analyticsView?.classList.add('hidden');
    els.mainBodyWrap?.classList.remove('hidden');
    if (state.selectedSessionId) {
      els.topBar.classList.remove('hidden');
      els.bottomDock.classList.remove('hidden');
    }
    els.analyticsBtn?.classList.remove('active');
  }

  function renderAnalyticsDashboard() {
    const raw = analyticsState.raw;
    if (!raw || !els.analyticsContent) return;

    const now = new Date();
    const todayLocal = new Date(now.getTime() + 8 * 3600 * 1000);
    const cutoffStr = (days) => {
      const d = new Date(todayLocal.getTime() - (days - 1) * 86400 * 1000);
      return d.toISOString().slice(0, 10);
    };
    const minDay = analyticsState.range === 'all' ? '' : cutoffStr(Number(analyticsState.range));

    // Populate project filter options preserving current selection
    const projNames = new Map();
    for (const s of raw.sessions || []) {
      if (!projNames.has(s.projectKey)) projNames.set(s.projectKey, s.projectName);
    }
    if (els.analyticsProjectFilter) {
      const prev = analyticsState.projectKey;
      els.analyticsProjectFilter.innerHTML = '<option value="all">项目: 全部项目</option>' +
        Array.from(projNames.entries())
          .map(([k, n]) => `<option value="${MarkdownRenderer.escapeHtml(k)}">${MarkdownRenderer.escapeHtml(n)}</option>`)
          .join('');
      els.analyticsProjectFilter.value = projNames.has(prev) ? prev : 'all';
      analyticsState.projectKey = els.analyticsProjectFilter.value;
    }

    // Update selected day chip
    if (els.analyticsDayChip) {
      if (analyticsState.selectedDay) {
        els.analyticsDayChip.textContent = `日期: ${analyticsState.selectedDay} ×`;
        els.analyticsDayChip.classList.remove('hidden');
      } else {
        els.analyticsDayChip.classList.add('hidden');
      }
    }

    // Compute heatmap across ALL days (filtered by project only)
    const heatDayMap = new Map();
    const projFilteredSessions = (raw.sessions || []).filter((s) =>
      analyticsState.projectKey === 'all' || s.projectKey === analyticsState.projectKey
    );
    for (const s of projFilteredSessions) {
      if (s.daily && s.daily.length > 0) {
        for (const d of s.daily) {
          const prev = heatDayMap.get(d.day) || { tokens: 0, input: 0, cache: 0, output: 0, sessions: 0 };
          prev.tokens += d.tokens;
          prev.input += d.inputTokens;
          prev.cache += d.cacheTokens;
          prev.output += d.outputTokens;
          prev.sessions += 1;
          heatDayMap.set(d.day, prev);
        }
      } else if (s.day && s.day !== '未知') {
        const prev = heatDayMap.get(s.day) || { tokens: 0, input: 0, cache: 0, output: 0, sessions: 0 };
        prev.tokens += s.totalTokens;
        prev.input += s.inputTokens;
        prev.cache += s.cacheTokens;
        prev.output += s.outputTokens;
        prev.sessions += 1;
        heatDayMap.set(s.day, prev);
      }
    }

    // Filter sessions by range + project + selectedDay
    const filteredSessions = projFilteredSessions.filter((s) => {
      if (analyticsState.selectedDay) {
        if (s.daily && s.daily.length > 0) {
          return s.daily.some((d) => d.day === analyticsState.selectedDay);
        }
        return s.day === analyticsState.selectedDay;
      }
      if (!minDay) return true;
      if (s.daily && s.daily.length > 0) {
        return s.daily.some((d) => d.day >= minDay);
      }
      return s.day >= minDay;
    });

    // Aggregate KPIs, daily bars, model distribution, project rankings
    let totalInput = 0, totalCache = 0, totalOutput = 0, totalTurns = 0, totalSteps = 0, peakCtx = 0;
    const dayBarMap = new Map();
    const modelMap = new Map();
    const projMap = new Map();

    for (const s of filteredSessions) {
      totalTurns += s.turns || 0;
      totalSteps += s.steps || 0;
      if ((s.peakContextTokens || 0) > peakCtx) peakCtx = s.peakContextTokens;

      let sIn = s.inputTokens || 0;
      let sCache = s.cacheTokens || 0;
      let sOut = s.outputTokens || 0;

      if (s.daily && s.daily.length > 0 && (minDay || analyticsState.selectedDay)) {
        sIn = 0; sCache = 0; sOut = 0;
        for (const d of s.daily) {
          if (analyticsState.selectedDay && d.day !== analyticsState.selectedDay) continue;
          if (!analyticsState.selectedDay && minDay && d.day < minDay) continue;
          sIn += d.inputTokens;
          sCache += d.cacheTokens;
          sOut += d.outputTokens;
          const de = dayBarMap.get(d.day) || { input: 0, cache: 0, output: 0, tokens: 0 };
          de.input += d.inputTokens;
          de.cache += d.cacheTokens;
          de.output += d.outputTokens;
          de.tokens += d.tokens;
          dayBarMap.set(d.day, de);
        }
      } else if (s.daily && s.daily.length > 0) {
        for (const d of s.daily) {
          const de = dayBarMap.get(d.day) || { input: 0, cache: 0, output: 0, tokens: 0 };
          de.input += d.inputTokens;
          de.cache += d.cacheTokens;
          de.output += d.outputTokens;
          de.tokens += d.tokens;
          dayBarMap.set(d.day, de);
        }
      } else if (s.day && s.day !== '未知') {
        const de = dayBarMap.get(s.day) || { input: 0, cache: 0, output: 0, tokens: 0 };
        de.input += sIn;
        de.cache += sCache;
        de.output += sOut;
        de.tokens += sIn + sCache + sOut;
        dayBarMap.set(s.day, de);
      }

      const sTot = sIn + sCache + sOut;
      totalInput += sIn;
      totalCache += sCache;
      totalOutput += sOut;

      const pe = projMap.get(s.projectKey) || { key: s.projectKey, name: s.projectName, path: s.projectPath, tokens: 0, sessions: 0 };
      pe.tokens += sTot;
      pe.sessions += 1;
      projMap.set(s.projectKey, pe);

      // Use exact per-day model breakdown when date/range filtering is active
      let usedExactDailyModels = false;
      if (s.daily && s.daily.length > 0 && (minDay || analyticsState.selectedDay)) {
        const matchedDays = s.daily.filter((d) => {
          if (analyticsState.selectedDay) return d.day === analyticsState.selectedDay;
          return !minDay || d.day >= minDay;
        });
        if (matchedDays.length > 0 && matchedDays.every((d) => Array.isArray(d.models))) {
          usedExactDailyModels = true;
          for (const d of matchedDays) {
            for (const m of d.models) {
              const me = modelMap.get(m.model) || { tokens: 0, calls: 0 };
              me.tokens += m.tokens;
              me.calls += m.calls;
              modelMap.set(m.model, me);
            }
          }
        }
      }
      if (!usedExactDailyModels) {
        if (s.models && s.models.length > 0) {
          const ratio = s.totalTokens > 0 ? sTot / s.totalTokens : 1;
          for (const m of s.models) {
            const me = modelMap.get(m.model) || { tokens: 0, calls: 0 };
            me.tokens += Math.round(m.tokens * ratio);
            me.calls += m.calls;
            modelMap.set(m.model, me);
          }
        } else if (sTot > 0) {
          const me = modelMap.get('未记录模型') || { tokens: 0, calls: 0 };
          me.tokens += sTot;
          me.calls += 1;
          modelMap.set('未记录模型', me);
        }
      }
    }

    const totalTokens = totalInput + totalCache + totalOutput;
    const cumPrompt = totalInput + totalCache;
    const cacheHitPct = cumPrompt > 0 ? (totalCache / cumPrompt) * 100 : 0;
    const cacheCircum = 2 * Math.PI * 20;
    const cacheDash = (cacheHitPct / 100) * cacheCircum;

    // Build 26-week (182-day) GitHub-style Heatmap ending today
    const endDay = new Date(Date.UTC(todayLocal.getUTCFullYear(), todayLocal.getUTCMonth(), todayLocal.getUTCDate()));
    const endDow = (endDay.getUTCDay() + 6) % 7; // Mon=0..Sun=6
    const totalCells = 26 * 7;
    const startCellDate = new Date(endDay.getTime() - (totalCells - 1 - (6 - endDow)) * 86400 * 1000);
    const heatVals = Array.from(heatDayMap.values()).map((v) => v.tokens).filter((v) => v > 0);
    const maxHeat = Math.max(1, ...heatVals);

    const monthLabels = new Array(26).fill('');
    let prevMonth = -1;
    let heatCellsHtml = '';
    for (let idx = 0; idx < totalCells; idx++) {
      const d = new Date(startCellDate.getTime() + idx * 86400 * 1000);
      const col = Math.floor(idx / 7);
      const row = idx % 7;
      if (row === 0 && d.getUTCMonth() !== prevMonth) {
        prevMonth = d.getUTCMonth();
        monthLabels[col] = `${prevMonth + 1}月`;
      }
      const ds = d.toISOString().slice(0, 10);
      const info = heatDayMap.get(ds);
      const tok = info ? info.tokens : 0;
      let lvl = '';
      if (tok > 0) {
        const ratio = tok / maxHeat;
        lvl = ratio > 0.72 ? 'hm-l4' : ratio > 0.42 ? 'hm-l3' : ratio > 0.16 ? 'hm-l2' : 'hm-l1';
      }
      const sel = analyticsState.selectedDay === ds ? ' selected' : '';
      const tip = info
        ? `${ds} · ${formatTokens(tok)} tok (${info.sessions} 个会话)`
        : `${ds} · 无活动`;
      heatCellsHtml += `<div class="hm-cell ${lvl}${sel}" data-day="${ds}" title="${tip}"></div>`;
    }
    const monthHtml = '<span></span>' + monthLabels.map((m) => `<span>${m}</span>`).join('');

    // Build Stacked Daily Bar Chart (up to 14 most recent active days)
    const barDays = Array.from(dayBarMap.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .slice(-14);
    const maxBarTok = Math.max(1, ...barDays.map(([, v]) => v.tokens));
    const stackedBarsHtml = barDays.length > 0
      ? barDays.map(([day, v]) => {
          const totalPct = Math.max(6, Math.round((v.tokens / maxBarTok) * 100));
          const pOut = v.tokens > 0 ? (v.output / v.tokens) * 100 : 0;
          const pCache = v.tokens > 0 ? (v.cache / v.tokens) * 100 : 0;
          const pIn = Math.max(0, 100 - pOut - pCache);
          const tip = `${day}\n总计: ${formatTokens(v.tokens)}\n新输入: ${formatTokens(v.input)}\n缓存读取: ${formatTokens(v.cache)}\n输出: ${formatTokens(v.output)}`;
          return `
            <div class="stacked-col" data-day="${day}" title="${tip}">
              <span class="stacked-val">${formatTokens(v.tokens)}</span>
              <div class="stacked-bar-shell">
                <div class="stacked-bar" style="height:${totalPct}%">
                  <div class="sb-out" style="height:${pOut.toFixed(1)}%"></div>
                  <div class="sb-cache" style="height:${pCache.toFixed(1)}%"></div>
                  <div class="sb-in" style="height:${pIn.toFixed(1)}%"></div>
                </div>
              </div>
              <span class="stacked-day">${day.slice(5)}</span>
            </div>
          `;
        }).join('')
      : '<div class="loading-state">当前筛选范围内暂无按日数据</div>';

    // Build Model Donut Chart (SVG stroke-dasharray)
    const modelColors = ['#38bdf8', '#a855f7', '#34d399', '#fbbf24', '#f472b6', '#94a3b8'];
    const modelsSorted = Array.from(modelMap.entries())
      .map(([model, v]) => ({ model, tokens: v.tokens, calls: v.calls }))
      .sort((a, b) => b.tokens - a.tokens);
    const modelSum = Math.max(1, modelsSorted.reduce((acc, m) => acc + m.tokens, 0));
    const donutR = 44;
    const donutC = 2 * Math.PI * donutR;
    let offset = 0;
    const donutSegs = modelsSorted.slice(0, 6).map((m, idx) => {
      const len = (m.tokens / modelSum) * donutC;
      const seg = `<circle cx="62" cy="62" r="${donutR}" fill="none" stroke="${modelColors[idx % modelColors.length]}" stroke-width="18" stroke-dasharray="${len.toFixed(2)} ${(donutC - len).toFixed(2)}" stroke-dashoffset="${(-offset).toFixed(2)}" />`;
      offset += len;
      return seg;
    }).join('');

    const donutLegendHtml = modelsSorted.length > 0
      ? modelsSorted.slice(0, 6).map((m, idx) => {
          const pct = ((m.tokens / modelSum) * 100).toFixed(1);
          return `
            <div class="donut-item" title="${MarkdownRenderer.escapeHtml(m.model)}: ${formatTokens(m.tokens)} tok (${m.calls} 次调用)">
              <div class="donut-item-left">
                <span class="legend-dot" style="background:${modelColors[idx % modelColors.length]}"></span>
                <span class="donut-item-name">${MarkdownRenderer.escapeHtml(m.model)}</span>
              </div>
              <span class="donut-item-val">${formatTokens(m.tokens)} (${pct}%)</span>
            </div>
          `;
        }).join('')
      : '<div class="loading-state">暂无模型数据</div>';

    // Build Project Ranking Top 8
    const projSorted = Array.from(projMap.values())
      .sort((a, b) => b.tokens - a.tokens || b.sessions - a.sessions)
      .slice(0, 8);
    const maxProjTok = Math.max(1, ...projSorted.map((p) => p.tokens));
    const projHtml = projSorted.length > 0
      ? projSorted.map((p) => {
          const pct = Math.max(4, Math.round((p.tokens / maxProjTok) * 100));
          return `
            <div class="hbar-row clickable" data-proj-key="${MarkdownRenderer.escapeHtml(p.key)}" title="点击筛选项目: ${MarkdownRenderer.escapeHtml(p.name)}">
              <span class="hbar-name">${MarkdownRenderer.escapeHtml(p.name)}</span>
              <div class="hbar-track"><div class="hbar-inner" style="width:${pct}%"></div></div>
              <span class="hbar-num">${formatTokens(p.tokens)}</span>
            </div>
          `;
        }).join('')
      : '<div class="loading-state">暂无项目数据</div>';

    // Build Top 5 High-Token Sessions (clickable to jump straight to session!)
    const topSessions = [...filteredSessions]
      .sort((a, b) => b.totalTokens - a.totalTokens)
      .slice(0, 5);
    const topSessHtml = topSessions.length > 0
      ? topSessions.map((s) => {
          const displayTitle = s.alias || s.title || s.id.slice(0, 8);
          const ctxCls = s.peakContextTokens >= CONTEXT_ALERT_TOKENS ? 'alert' : s.peakContextTokens >= CONTEXT_WARN_TOKENS ? 'warn' : '';
          return `
            <button type="button" class="top-session-row" data-jump-session="${MarkdownRenderer.escapeHtml(s.id)}" data-jump-proj="${MarkdownRenderer.escapeHtml(s.projectKey)}">
              <div class="top-session-main">
                <div class="top-session-title">${MarkdownRenderer.escapeHtml(displayTitle)}</div>
                <div class="top-session-sub">${MarkdownRenderer.escapeHtml(s.projectName)} · ${s.turns}轮 · ${s.steps}步</div>
              </div>
              <div class="top-session-badges">
                ${s.peakContextTokens > 0 ? `<span class="ts-badge ${ctxCls}">${formatTokens(s.peakContextTokens)} ctx</span>` : ''}
                <span class="ts-badge">${formatTokens(s.totalTokens)}</span>
              </div>
            </button>
          `;
        }).join('')
      : '<div class="loading-state">暂无会话数据</div>';

    const peakCls = peakCtx >= CONTEXT_ALERT_TOKENS ? 'tele-ctx-alert' : peakCtx >= CONTEXT_WARN_TOKENS ? 'tele-ctx-warn' : '';

    els.analyticsContent.innerHTML = `
      <div class="dash-kpi-grid">
        <div class="dash-card dash-kpi-card">
          <div>
            <div class="dash-kpi-label">累计总 Token</div>
            <div class="dash-kpi-val">${formatTokens(totalTokens)}</div>
            <div class="dash-kpi-sub">入 ${formatTokens(totalInput)} · 缓 ${formatTokens(totalCache)} · 出 ${formatTokens(totalOutput)}</div>
          </div>
        </div>
        <div class="dash-card dash-kpi-card">
          <div>
            <div class="dash-kpi-label">平均缓存命中率</div>
            <div class="dash-kpi-val">${cumPrompt > 0 ? `${Math.round(cacheHitPct)}%` : '--'}</div>
            <div class="dash-kpi-sub">命中 ${formatTokens(totalCache)} tok</div>
          </div>
          <svg width="48" height="48" viewBox="0 0 48 48" style="transform:rotate(-90deg);flex-shrink:0">
            <circle cx="24" cy="24" r="20" fill="none" stroke="rgba(148,163,184,0.22)" stroke-width="5" />
            <circle cx="24" cy="24" r="20" fill="none" stroke="#a855f7" stroke-width="5" stroke-linecap="round"
              stroke-dasharray="${cacheDash.toFixed(1)} ${cacheCircum.toFixed(1)}" />
          </svg>
        </div>
        <div class="dash-card dash-kpi-card">
          <div>
            <div class="dash-kpi-label">会话与轮次</div>
            <div class="dash-kpi-val">${filteredSessions.length} <span style="font-size:13px;font-weight:500;color:var(--text-muted)">/ ${totalTurns}轮</span></div>
            <div class="dash-kpi-sub">累计执行 ${totalSteps} 步</div>
          </div>
        </div>
        <div class="dash-card dash-kpi-card">
          <div>
            <div class="dash-kpi-label">峰值上下文</div>
            <div class="dash-kpi-val ${peakCls}">${formatTokens(peakCtx)}</div>
            <div class="dash-kpi-sub">预警线 384k / 512k</div>
          </div>
        </div>
      </div>

      <div class="dash-card">
        <div class="dash-card-header">
          <span class="dash-card-title">按天 Token 热力图（近半年 · 点击任意一天筛选）</span>
          <span class="dash-legend">共 ${heatDayMap.size} 个活跃日</span>
        </div>
        <div class="heatmap-wrap">
          <div class="heatmap-months">${monthHtml}</div>
          <div class="heatmap-body">
            <div class="heatmap-weekdays"><span>一</span><span></span><span>三</span><span></span><span>五</span><span></span><span>日</span></div>
            <div class="heatmap-grid">${heatCellsHtml}</div>
          </div>
        </div>
        <div class="heatmap-footer">
          <span>悬停查看当日消耗，点击格子筛选当天明细</span>
          <span class="hm-scale">少 <i style="background:rgba(148,163,184,0.2)"></i><i class="hm-l1"></i><i class="hm-l2"></i><i class="hm-l3"></i><i class="hm-l4"></i> 多</span>
        </div>
      </div>

      <div class="dash-row-charts">
        <div class="dash-card">
          <div class="dash-card-header">
            <span class="dash-card-title">每日 Token 消耗趋势（堆叠）</span>
            <span class="dash-legend">
              <span><i class="legend-dot" style="background:#38bdf8"></i>新输入</span>
              <span><i class="legend-dot" style="background:#a855f7"></i>缓存读取</span>
              <span><i class="legend-dot" style="background:#34d399"></i>输出</span>
            </span>
          </div>
          <div class="stacked-chart">${stackedBarsHtml}</div>
        </div>
        <div class="dash-card">
          <div class="dash-card-header">
            <span class="dash-card-title">按模型消耗分布</span>
            <span class="dash-legend">与总计 100% 对齐</span>
          </div>
          <div class="donut-wrap">
            <svg class="donut-svg" viewBox="0 0 124 124">
              <circle cx="62" cy="62" r="${donutR}" fill="none" stroke="rgba(148,163,184,0.16)" stroke-width="18" />
              ${donutSegs}
            </svg>
            <div class="donut-legend">${donutLegendHtml}</div>
          </div>
        </div>
      </div>

      <div class="dash-row-bottom">
        <div class="dash-card">
          <div class="dash-card-header">
            <span class="dash-card-title">按项目消耗排行</span>
            <span class="dash-legend">点击筛选</span>
          </div>
          <div class="hbar-list">${projHtml}</div>
        </div>
        <div class="dash-card">
          <div class="dash-card-header">
            <span class="dash-card-title">高消耗会话 Top 5</span>
            <span class="dash-legend">点击跳转会话</span>
          </div>
          <div class="top-session-list">${topSessHtml}</div>
        </div>
      </div>
    `;

    // Bind interactive clicks inside analyticsContent
    els.analyticsContent.querySelectorAll('.hm-cell, .stacked-col').forEach((cell) => {
      cell.addEventListener('click', () => {
        const d = cell.dataset.day;
        if (!d) return;
        analyticsState.selectedDay = analyticsState.selectedDay === d ? '' : d;
        renderAnalyticsDashboard();
      });
    });

    els.analyticsContent.querySelectorAll('.hbar-row.clickable').forEach((row) => {
      row.addEventListener('click', () => {
        const pk = row.dataset.projKey;
        analyticsState.projectKey = analyticsState.projectKey === pk ? 'all' : pk;
        renderAnalyticsDashboard();
      });
    });

    els.analyticsContent.querySelectorAll('.top-session-row').forEach((btn) => {
      btn.addEventListener('click', () => {
        const sid = btn.dataset.jumpSession;
        const pkey = btn.dataset.jumpProj;
        const proj = state.projects.find((p) => p.key === pkey);
        const sess = proj?.sessions?.find((s) => s.id === sid);
        if (proj && sess) {
          state.expandedProjects.add(proj.key);
          selectSession(proj, sess);
        } else {
          showToast('该会话可能已被隐藏，请先开启显示已隐藏会话', true);
        }
      });
    });
  }

  async function openAnalyticsView() {
    if (analyticsState.open) {
      closeAnalyticsView();
      return;
    }
    analyticsState.open = true;
    els.analyticsBtn?.classList.add('active');
    els.topBar.classList.add('hidden');
    els.bottomDock.classList.add('hidden');
    els.inChatSearchBar.classList.add('hidden');
    els.mainBodyWrap?.classList.add('hidden');
    els.analyticsView?.classList.remove('hidden');
    els.analyticsContent.innerHTML = '<div class="loading-state">正在计算本地会话用量...</div>';
    try {
      analyticsState.raw = await api.getAnalytics();
      renderAnalyticsDashboard();
    } catch (err) {
      els.analyticsContent.innerHTML = `<div class="loading-state">统计失败: ${MarkdownRenderer.escapeHtml(typeof err === 'string' ? err : (err?.message || '未知错误'))}</div>`;
    }
  }

  els.analyticsBtn?.addEventListener('click', openAnalyticsView);
  els.analyticsCloseBtn?.addEventListener('click', closeAnalyticsView);
  els.analyticsDayChip?.addEventListener('click', () => {
    analyticsState.selectedDay = '';
    renderAnalyticsDashboard();
  });
  els.analyticsRangePills?.addEventListener('click', (e) => {
    const btn = e.target.closest('.range-pill');
    if (!btn) return;
    analyticsState.range = btn.dataset.range || 'all';
    analyticsState.selectedDay = '';
    els.analyticsRangePills.querySelectorAll('.range-pill').forEach((b) => b.classList.toggle('active', b === btn));
    renderAnalyticsDashboard();
  });
  els.analyticsProjectFilter?.addEventListener('change', () => {
    analyticsState.projectKey = els.analyticsProjectFilter.value || 'all';
    renderAnalyticsDashboard();
  });
  els.analyticsExportCsvBtn?.addEventListener('click', () => {
    const sessions = analyticsState.raw?.sessions || [];
    if (sessions.length === 0) {
      showToast('暂无可导出的统计数据', true);
      return;
    }
    const header = 'SessionID,Project,Title,Day,Turns,Steps,InputTokens,CacheTokens,OutputTokens,TotalTokens,PeakContextTokens';
    const rows = sessions.map((s) => [
      s.id,
      `"${String(s.projectName || '').replace(/"/g, '""')}"`,
      `"${String(s.alias || s.title || '').replace(/"/g, '""')}"`,
      s.day,
      s.turns,
      s.steps,
      s.inputTokens,
      s.cacheTokens,
      s.outputTokens,
      s.totalTokens,
      s.peakContextTokens,
    ].join(','));
    const csv = '\uFEFF' + [header, ...rows].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `codebuddy-token-analytics-${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    showToast('已导出 Token 统计 CSV');
  });

  // ===== v1.2: MCP Server Manager =====
  function syncMcpFormVisibility() {
    const isHttp = els.mcpTypeSelect.value === 'http';
    els.mcpHttpFields.classList.toggle('hidden', !isHttp);
    els.mcpStdioFields.classList.toggle('hidden', isHttp);
  }

  function addMcpHeaderRow(key = '', val = '') {
    if (!els.mcpHeadersList) return;
    const row = document.createElement('div');
    row.className = 'mcp-header-row';
    row.innerHTML = `
      <input class="glass-input mcp-hdr-key" type="text" placeholder="请求头名（如 Authorization / X-API-Key）" autocomplete="off" />
      <input class="glass-input mcp-hdr-val" type="text" placeholder="认证值（如 Bearer xxxxx 或密钥）" autocomplete="off" />
      <button type="button" class="btn btn-ghost mcp-header-del" title="移除此请求头">×</button>
    `;
    row.querySelector('.mcp-hdr-key').value = key;
    row.querySelector('.mcp-hdr-val').value = val;
    row.querySelector('.mcp-header-del').addEventListener('click', () => {
      row.remove();
      if (els.mcpHeadersList.children.length === 0) addMcpHeaderRow();
    });
    els.mcpHeadersList.appendChild(row);
  }

  function setMcpHeaders(headersObj) {
    if (!els.mcpHeadersList) return;
    els.mcpHeadersList.innerHTML = '';
    const entries = headersObj && typeof headersObj === 'object' ? Object.entries(headersObj) : [];
    if (entries.length === 0) {
      addMcpHeaderRow();
    } else {
      for (const [k, v] of entries) addMcpHeaderRow(k, String(v ?? ''));
    }
  }

  function collectMcpHeaders() {
    const out = {};
    if (!els.mcpHeadersList) return out;
    els.mcpHeadersList.querySelectorAll('.mcp-header-row').forEach((row) => {
      const k = row.querySelector('.mcp-hdr-key')?.value.trim() || '';
      const v = row.querySelector('.mcp-hdr-val')?.value.trim() || '';
      if (k && v) out[k] = v;
    });
    return out;
  }

  function resetMcpForm() {
    els.mcpNameInput.value = '';
    els.mcpNameInput.disabled = false;
    els.mcpTypeSelect.value = 'http';
    els.mcpUrlInput.value = '';
    setMcpHeaders(null);
    els.mcpCmdInput.value = '';
    els.mcpArgsInput.value = '';
    els.mcpEnvInput.value = '';
    els.mcpFormTitle.textContent = '添加 / 编辑 MCP 服务器';
    syncMcpFormVisibility();
  }

  function renderMcpList() {
    const entries = Object.entries(state.mcpServers || {});
    if (entries.length === 0) {
      els.mcpList.innerHTML = '<div class="loading-state">当前未配置任何 MCP 服务器，可在下方直接添加。</div>';
      return;
    }
    const frag = document.createDocumentFragment();
    for (const [name, cfg] of entries) {
      const remoteUrl = cfg.serverUrl || cfg.url || cfg.httpUrl || '';
      const isHttp = Boolean(remoteUrl);
      const card = document.createElement('div');
      card.className = 'mcp-card';
      const detail = isHttp
        ? remoteUrl
        : `${cfg.command || ''} ${(cfg.args || []).join(' ')}`.trim();
      card.innerHTML = `
        <div class="mcp-card-info">
          <div class="mcp-card-title">
            <span>${MarkdownRenderer.escapeHtml(name)}</span>
            <span class="mcp-type-tag">${isHttp ? 'HTTP' : 'STDIO'}</span>
          </div>
          <div class="mcp-card-sub">${MarkdownRenderer.escapeHtml(detail || '(空配置)')}</div>
        </div>
        <div class="mcp-card-actions">
          <button type="button" class="btn btn-ghost mcp-edit-btn">编辑</button>
          <button type="button" class="btn btn-ghost mcp-del-btn">删除</button>
        </div>
      `;
      card.querySelector('.mcp-edit-btn').addEventListener('click', () => {
        els.mcpNameInput.value = name;
        els.mcpFormTitle.textContent = `正在编辑: ${name}`;
        if (isHttp) {
          els.mcpTypeSelect.value = 'http';
          els.mcpUrlInput.value = remoteUrl;
          setMcpHeaders(cfg.headers);
        } else {
          els.mcpTypeSelect.value = 'stdio';
          els.mcpCmdInput.value = cfg.command || '';
          els.mcpArgsInput.value = Array.isArray(cfg.args) ? cfg.args.join(' ') : '';
          els.mcpEnvInput.value = cfg.env ? JSON.stringify(cfg.env) : '';
        }
        syncMcpFormVisibility();
      });
      card.querySelector('.mcp-del-btn').addEventListener('click', async () => {
        const next = { ...state.mcpServers };
        delete next[name];
        try {
          const res = await api.saveMcpConfig(next);
          state.mcpServers = res.mcpServers || {};
          renderMcpList();
          showToast(`已删除 MCP: ${name}`);
        } catch (err) {
          showToast(err?.message || '删除失败', true);
        }
      });
      frag.appendChild(card);
    }
    els.mcpList.innerHTML = '';
    els.mcpList.appendChild(frag);
  }

  function switchConfigHubTab(tab) {
    state.configHubTab = tab || 'mcp';
    els.cfgHubTabs?.querySelectorAll('.cfg-tab').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.cfgTab === state.configHubTab);
    });
    els.cfgPanelMcp?.classList.toggle('hidden', state.configHubTab !== 'mcp');
    els.cfgPanelSkills?.classList.toggle('hidden', state.configHubTab !== 'skills');
    els.cfgPanelHooks?.classList.toggle('hidden', state.configHubTab !== 'hooks');
    els.cfgPanelRules?.classList.toggle('hidden', state.configHubTab !== 'rules');
  }

  function renderConfigHubSkills() {
    if (!els.cfgSkillsList) return;
    const skills = state.configHub?.skills || [];
    if (skills.length === 0) {
      els.cfgSkillsList.innerHTML = `<div class="loading-state">未发现本地 Skills（全局目录：${MarkdownRenderer.escapeHtml(state.configHub?.skillsDirGlobal || '~/.codebuddy/skills')}）</div>`;
      els.cfgSkillEditorWrap?.classList.add('hidden');
      return;
    }
    const frag = document.createDocumentFragment();
    for (const sk of skills) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'cfg-skill-item' + (state.selectedSkillPath === sk.path ? ' active' : '');
      const scopeTag = sk.scope === 'project' ? '项目' : '全局';
      btn.innerHTML = `
        <div class="inspector-item-top">
          <span class="inspector-file-name">${MarkdownRenderer.escapeHtml(sk.name)}</span>
          <span class="inspector-badge">${scopeTag}</span>
        </div>
        <div class="cfg-skill-desc">${MarkdownRenderer.escapeHtml(sk.description || sk.path)}</div>
      `;
      btn.addEventListener('click', () => {
        state.selectedSkillPath = sk.path;
        els.cfgSkillEditingPath.textContent = sk.path;
        els.cfgSkillTextarea.value = sk.content || '';
        els.cfgSkillEditorWrap?.classList.remove('hidden');
        renderConfigHubSkills();
      });
      frag.appendChild(btn);
    }
    els.cfgSkillsList.innerHTML = '';
    els.cfgSkillsList.appendChild(frag);
  }

  function renderSelectedRuleDoc() {
    const hub = state.configHub;
    if (!hub || !els.cfgRuleDocSelect) return;
    const key = els.cfgRuleDocSelect.value;
    let doc = null;
    let isJson = false;
    if (key === 'projectPrompt') {
      doc = hub.projectPrompt;
    } else if (key === 'globalPrompt') {
      doc = hub.globalPrompt;
    } else {
      doc = hub.settings;
      isJson = true;
    }
    els.cfgFormatRuleBtn?.classList.toggle('hidden', !isJson);
    if (!doc) {
      els.cfgRulePathLabel.textContent = '请先在左侧选中一个项目，再编辑项目级 AGENTS.md / GEMINI.md';
      els.cfgRuleTextarea.value = '';
      els.cfgRuleTextarea.disabled = true;
      els.cfgSaveRuleBtn.disabled = true;
      return;
    }
    els.cfgRuleTextarea.disabled = false;
    els.cfgSaveRuleBtn.disabled = false;
    els.cfgRulePathLabel.textContent = doc.path + (doc.exists ? '' : '（尚未创建，保存后自动新建）');
    els.cfgRuleTextarea.value = doc.content || '';
  }

  async function loadConfigHubData() {
    try {
      const projPath = state.selectedProject?.path || null;
      const hub = await api.getAgyConfigHub(projPath);
      state.configHub = hub;
      state.selectedSkillPath = '';
      els.cfgSkillEditorWrap?.classList.add('hidden');
      renderConfigHubSkills();
      if (els.cfgHooksPath) {
        els.cfgHooksPath.textContent = (hub.hooks?.path || '') + (hub.hooks?.exists ? '' : '（尚未创建，保存后自动新建）');
      }
      if (els.cfgHooksTextarea) els.cfgHooksTextarea.value = hub.hooks?.content || '{\n  "hooks": {}\n}\n';
      if (els.cfgRuleDocSelect) {
        els.cfgRuleDocSelect.value = hub.projectPrompt ? 'projectPrompt' : 'globalPrompt';
      }
      renderSelectedRuleDoc();
    } catch (err) {
      showToast(err?.message || '读取配置中心失败', true);
    }
  }

  async function openMcpModal() {
    els.mcpModal.classList.remove('hidden');
    switchConfigHubTab('mcp');
    resetMcpForm();
    els.mcpList.innerHTML = '<div class="loading-state">正在读取 MCP 配置...</div>';
    try {
      const res = await api.getMcpConfig();
      els.mcpPathLabel.textContent = res.configPath || '';
      state.mcpServers = res.mcpServers || {};
      renderMcpList();
    } catch (err) {
      els.mcpList.innerHTML = `<div class="loading-state">读取失败: ${MarkdownRenderer.escapeHtml(err.message || String(err))}</div>`;
    }
    loadConfigHubData();
  }

  const closeMcpModal = () => els.mcpModal.classList.add('hidden');
  els.mcpBtn?.addEventListener('click', openMcpModal);
  els.closeMcpBtn?.addEventListener('click', closeMcpModal);
  els.mcpModal?.addEventListener('click', (e) => {
    if (e.target === els.mcpModal) closeMcpModal();
  });
  els.mcpTypeSelect?.addEventListener('change', syncMcpFormVisibility);
  els.mcpAddHeaderBtn?.addEventListener('click', () => addMcpHeaderRow());
  els.cfgHubTabs?.querySelectorAll('.cfg-tab').forEach((btn) => {
    btn.addEventListener('click', () => switchConfigHubTab(btn.dataset.cfgTab));
  });
  els.cfgRuleDocSelect?.addEventListener('change', renderSelectedRuleDoc);
  els.cfgSaveSkillBtn?.addEventListener('click', async () => {
    if (!state.selectedSkillPath) return;
    try {
      await api.saveAgyConfigFile(state.selectedSkillPath, els.cfgSkillTextarea.value, false);
      const sk = (state.configHub?.skills || []).find((s) => s.path === state.selectedSkillPath);
      if (sk) sk.content = els.cfgSkillTextarea.value;
      showToast('已保存 SKILL.md');
    } catch (err) {
      showToast(err?.message || '保存失败', true);
    }
  });
  els.cfgFormatHooksBtn?.addEventListener('click', () => {
    try {
      const parsed = JSON.parse(els.cfgHooksTextarea.value);
      els.cfgHooksTextarea.value = JSON.stringify(parsed, null, 2) + '\n';
    } catch (err) {
      showToast(`JSON 格式有误: ${err.message}`, true);
    }
  });
  els.cfgSaveHooksBtn?.addEventListener('click', async () => {
    const target = state.configHub?.hooks?.path;
    if (!target) return;
    try {
      await api.saveAgyConfigFile(target, els.cfgHooksTextarea.value, true);
      state.configHub.hooks.exists = true;
      state.configHub.hooks.content = els.cfgHooksTextarea.value;
      els.cfgHooksPath.textContent = target;
      showToast('已保存 hooks.json');
    } catch (err) {
      showToast(err?.message || '保存失败', true);
    }
  });
  els.cfgFormatRuleBtn?.addEventListener('click', () => {
    try {
      const parsed = JSON.parse(els.cfgRuleTextarea.value);
      els.cfgRuleTextarea.value = JSON.stringify(parsed, null, 2) + '\n';
    } catch (err) {
      showToast(`JSON 格式有误: ${err.message}`, true);
    }
  });
  els.cfgSaveRuleBtn?.addEventListener('click', async () => {
    const key = els.cfgRuleDocSelect?.value;
    const hub = state.configHub;
    if (!hub) return;
    const doc = key === 'projectPrompt' ? hub.projectPrompt : key === 'globalPrompt' ? hub.globalPrompt : hub.settings;
    if (!doc?.path) return;
    const isJson = key === 'settings';
    try {
      await api.saveAgyConfigFile(doc.path, els.cfgRuleTextarea.value, isJson);
      doc.exists = true;
      doc.content = els.cfgRuleTextarea.value;
      els.cfgRulePathLabel.textContent = doc.path;
      showToast('已保存配置文件');
    } catch (err) {
      showToast(err?.message || '保存失败', true);
    }
  });
  els.mcpResetBtn?.addEventListener('click', resetMcpForm);
  els.mcpSaveServerBtn?.addEventListener('click', async () => {
    const name = els.mcpNameInput.value.trim();
    if (!name) {
      showToast('请输入 MCP 服务名称', true);
      return;
    }
    let serverObj;
    if (els.mcpTypeSelect.value === 'http') {
      const url = els.mcpUrlInput.value.trim();
      if (!url) {
        showToast('请输入远程 MCP URL', true);
        return;
      }
      serverObj = { serverUrl: url };
      const headers = collectMcpHeaders();
      if (Object.keys(headers).length > 0) serverObj.headers = headers;
    } else {
      const command = els.mcpCmdInput.value.trim();
      if (!command) {
        showToast('请输入可执行命令', true);
        return;
      }
      const argsStr = els.mcpArgsInput.value.trim();
      serverObj = { command, args: argsStr ? argsStr.split(/\s+/) : [] };
      const envStr = els.mcpEnvInput.value.trim();
      if (envStr) {
        try {
          serverObj.env = JSON.parse(envStr);
        } catch {
          showToast('环境变量必须是合法的 JSON 对象', true);
          return;
        }
      }
    }
    const next = { ...state.mcpServers, [name]: serverObj };
    try {
      const res = await api.saveMcpConfig(next);
      state.mcpServers = res.mcpServers || {};
      renderMcpList();
      resetMcpForm();
      showToast(`已保存 MCP: ${name}`);
    } catch (err) {
      showToast(err?.message || '保存失败', true);
    }
  });

  // ===== v1.2: Keyboard-First Navigation (Up/Down/Enter/Esc) =====
  function hasOpenModal() {
    return [els.settingsModal, els.aliasModal, els.exportModal, els.analyticsModal, els.mcpModal]
      .some((m) => m && !m.classList.contains('hidden'));
  }

  function closeAllModals() {
    [els.settingsModal, els.aliasModal, els.exportModal, els.analyticsModal, els.mcpModal]
      .forEach((m) => m && m.classList.add('hidden'));
  }

  function getFlatVisibleSessions() {
    const flat = [];
    for (const proj of state.projects) {
      if (!state.expandedProjects.has(proj.key)) continue;
      for (const sess of proj.sessions) {
        flat.push({ project: proj, session: sess });
      }
    }
    return flat;
  }

  window.addEventListener('keydown', (e) => {
    const tag = (document.activeElement?.tagName || '').toLowerCase();
    const isTyping = tag === 'input' || tag === 'textarea' || tag === 'select';

    if (e.key === 'Escape') {
      if (hasOpenModal()) {
        closeAllModals();
        return;
      }
      if (!els.inChatSearchBar.classList.contains('hidden')) {
        clearInChatSearch();
        return;
      }
    }

    if (isTyping || hasOpenModal()) return;

    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      const flat = getFlatVisibleSessions();
      if (flat.length === 0) return;
      e.preventDefault();
      const curIdx = flat.findIndex((x) => x.session.id === state.selectedSessionId);
      const nextIdx = e.key === 'ArrowDown'
        ? (curIdx < 0 ? 0 : (curIdx + 1) % flat.length)
        : (curIdx <= 0 ? flat.length - 1 : curIdx - 1);
      const target = flat[nextIdx];
      selectSession(target.project, target.session);
    } else if (e.key === 'Enter' && tag !== 'button') {
      if (state.selectedProject?.path && state.selectedSessionId && state.selectedProject.exists) {
        e.preventDefault();
        runAction(
          () => api.launchContinue(state.selectedProject.path, state.selectedSessionId),
          '已在终端中继续会话'
        );
      }
    }
  });

  // ===== v1.3: Boot Splash Animation & Live Animated Background =====
  function toLocalMediaUrl(filePath) {
    const p = String(filePath || '').trim();
    if (!p) return '';
    if (inTauri && window.__TAURI__?.core?.convertFileSrc) {
      return window.__TAURI__.core.convertFileSrc(p);
    }
    return `/api/media?path=${encodeURIComponent(p)}`;
  }

  let liveBgRaf = null;
  let liveBgParticles = [];

  function getThemeRibbonPalette() {
    const t = document.documentElement.dataset.theme || 'liquid';
    if (t === 'sky') return ['#0ea5e9', '#38bdf8', '#ff7e67', '#7dd3fc'];
    if (t === 'frost') return ['#1a73e8', '#6366f1', '#ec4899', '#38bdf8'];
    if (t === 'nord') return ['#88c0d0', '#81a1c1', '#b48ead', '#ebcb8b'];
    if (t === 'amber') return ['#f59e0b', '#fb923c', '#34d399', '#fbbf24'];
    return ['#0a84ff', '#bf5af2', '#38bdf8', '#30d158'];
  }

  function stopLiveBgCanvas() {
    if (liveBgRaf) {
      cancelAnimationFrame(liveBgRaf);
      liveBgRaf = null;
    }
  }

  function startLiveBgCanvas() {
    const canvas = els.liveBgCanvas;
    if (!canvas) return;
    stopLiveBgCanvas();
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const resize = () => {
      canvas.width = window.innerWidth;
      canvas.height = window.innerHeight;
    };
    resize();

    if (liveBgParticles.length === 0) {
      for (let i = 0; i < 42; i++) {
        liveBgParticles.push({
          x: Math.random() * canvas.width,
          y: Math.random() * canvas.height,
          r: 1 + Math.random() * 2.4,
          vx: (Math.random() - 0.5) * 0.28,
          vy: -0.12 - Math.random() * 0.35,
          phase: Math.random() * Math.PI * 2,
          colorIdx: i % 4,
        });
      }
    }

    let t = 0;
    const draw = () => {
      if (document.hidden) {
        liveBgRaf = requestAnimationFrame(draw);
        return;
      }
      if (canvas.width !== window.innerWidth || canvas.height !== window.innerHeight) {
        resize();
      }
      t += 0.008;
      const w = canvas.width;
      const h = canvas.height;
      const pal = getThemeRibbonPalette();
      ctx.clearRect(0, 0, w, h);

      // Flowing twin starlight ribbons
      for (let r = 0; r < 2; r++) {
        ctx.beginPath();
        const baseY = h * (r === 0 ? 0.32 : 0.68);
        for (let x = 0; x <= w; x += 28) {
          const y = baseY + Math.sin(x * 0.004 + t * (r === 0 ? 1.1 : -0.9) + r * 2.1) * 48
            + Math.cos(x * 0.009 - t * 0.6) * 20;
          if (x === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        const grad = ctx.createLinearGradient(0, 0, w, 0);
        grad.addColorStop(0, 'transparent');
        grad.addColorStop(0.25, pal[r]);
        grad.addColorStop(0.75, pal[r + 1]);
        grad.addColorStop(1, 'transparent');
        ctx.strokeStyle = grad;
        ctx.lineWidth = r === 0 ? 2.2 : 1.6;
        ctx.globalAlpha = 0.55;
        ctx.stroke();
      }

      // Drifting sparkle stars
      for (const p of liveBgParticles) {
        p.x += p.vx;
        p.y += p.vy;
        if (p.y < -10) { p.y = h + 10; p.x = Math.random() * w; }
        if (p.x < -10) p.x = w + 10;
        if (p.x > w + 10) p.x = -10;
        const twinkle = 0.35 + 0.65 * Math.abs(Math.sin(t * 2.4 + p.phase));
        ctx.globalAlpha = twinkle * 0.85;
        ctx.fillStyle = pal[p.colorIdx % pal.length];
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.globalAlpha = 1;
      liveBgRaf = requestAnimationFrame(draw);
    };
    liveBgRaf = requestAnimationFrame(draw);
  }

  function applyLiveBackground(settings) {
    const enabled = settings?.liveBgEnabled !== false;
    const opacity = Math.min(60, Math.max(0, Number(settings?.bgOpacity ?? 28))) / 100;
    document.documentElement.style.setProperty('--live-bg-opacity', String(enabled ? opacity : 0));

    if (!enabled || opacity <= 0) {
      document.documentElement.classList.remove('has-live-video');
      stopLiveBgCanvas();
      els.liveBgCanvas?.classList.add('hidden');
      if (els.liveBgVideo) {
        els.liveBgVideo.pause();
        els.liveBgVideo.classList.add('hidden');
      }
      return;
    }

    const loopPath = (settings?.loopVideoPath || '').trim();
    if (loopPath && els.liveBgVideo) {
      const url = toLocalMediaUrl(loopPath);
      stopLiveBgCanvas();
      els.liveBgCanvas?.classList.add('hidden');
      if (els.liveBgVideo.dataset.srcPath !== loopPath) {
        els.liveBgVideo.dataset.srcPath = loopPath;
        els.liveBgVideo.src = url;
        els.liveBgVideo.onerror = () => {
          document.documentElement.classList.remove('has-live-video');
          els.liveBgVideo.classList.add('hidden');
          els.liveBgCanvas?.classList.remove('hidden');
          startLiveBgCanvas();
        };
      }
      els.liveBgVideo.muted = true;
      els.liveBgVideo.defaultMuted = true;
      els.liveBgVideo.disableRemotePlayback = true;
      els.liveBgVideo.classList.remove('hidden');
      document.documentElement.classList.add('has-live-video');
      els.liveBgVideo.play().catch(() => {
        document.documentElement.classList.remove('has-live-video');
        els.liveBgVideo.classList.add('hidden');
        els.liveBgCanvas?.classList.remove('hidden');
        startLiveBgCanvas();
      });
    } else {
      document.documentElement.classList.remove('has-live-video');
      if (els.liveBgVideo) {
        els.liveBgVideo.pause();
        els.liveBgVideo.classList.add('hidden');
      }
      els.liveBgCanvas?.classList.remove('hidden');
      startLiveBgCanvas();
    }
  }

  let bootTimer = null;
  let bootFinishTimer = null;
  function dismissBootOverlay() {
    clearTimeout(bootTimer);
    clearTimeout(bootFinishTimer);
    if (!els.bootOverlay || els.bootOverlay.classList.contains('hidden')) return;
    els.bootOverlay.classList.add('boot-fade-out');
    if (els.bootVideo) {
      els.bootVideo.pause();
      els.bootVideo.removeAttribute('src');
      els.bootVideo.load();
    }
    bootFinishTimer = setTimeout(() => {
      els.bootOverlay.classList.add('hidden');
      els.bootOverlay.classList.remove('boot-fade-out');
    }, 860);
  }

  function playBootAnimation(settings) {
    if (!els.bootOverlay) return;
    clearTimeout(bootTimer);
    clearTimeout(bootFinishTimer);
    els.bootOverlay.classList.remove('hidden', 'boot-fade-out');

    const introPath = (settings?.introVideoPath || '').trim();
    if (introPath && els.bootVideo) {
      els.bootBuiltin?.classList.add('hidden');
      els.bootVideo.classList.remove('hidden');
      els.bootVideo.src = toLocalMediaUrl(introPath);
      els.bootVideo.currentTime = 0;
      els.bootVideo.onended = () => dismissBootOverlay();
      els.bootVideo.onerror = () => {
        els.bootVideo.classList.add('hidden');
        els.bootBuiltin?.classList.remove('hidden');
        const durMs = Math.min(10000, Math.max(500, Number(settings?.bootDurationMs) || 2000));
    bootTimer = setTimeout(dismissBootOverlay, durMs);
      };
      els.bootVideo.play().catch(() => {
        els.bootVideo.muted = true;
        els.bootVideo.play().catch(() => dismissBootOverlay());
      });
      const durMs = Math.min(10000, Math.max(500, Number(settings?.bootDurationMs) || 2000));
      bootTimer = setTimeout(dismissBootOverlay, durMs);
      return;
    }

    // Built-in line-art twin-star + particle burst boot splash
    els.bootVideo?.classList.add('hidden');
    if (els.bootBuiltin) {
      els.bootBuiltin.classList.remove('hidden');
      // Restart CSS animations cleanly on replay
      const clone = els.bootBuiltin.cloneNode(true);
      els.bootBuiltin.parentNode.replaceChild(clone, els.bootBuiltin);
      els.bootBuiltin = clone;
      els.bootParticleCanvas = clone.querySelector('#bootParticleCanvas');
    }

    // Sparkle burst on boot canvas
    const bc = els.bootParticleCanvas;
    if (bc) {
      bc.width = window.innerWidth;
      bc.height = window.innerHeight;
      const ctx = bc.getContext('2d');
      const cx = bc.width / 2;
      const cy = bc.height / 2 - 22;
      const pal = getThemeRibbonPalette();
      const sparks = Array.from({ length: 48 }, (_, i) => {
        const ang = (Math.PI * 2 * i) / 48 + Math.random() * 0.25;
        const spd = 1.4 + Math.random() * 4.2;
        return { x: cx, y: cy, vx: Math.cos(ang) * spd, vy: Math.sin(ang) * spd, r: 1.4 + Math.random() * 2.4, life: 1, col: pal[i % pal.length] };
      });
      let frame = 0;
      const step = () => {
        if (els.bootOverlay.classList.contains('hidden')) return;
        frame++;
        ctx.clearRect(0, 0, bc.width, bc.height);
        if (frame > 24) {
          for (const s of sparks) {
            s.x += s.vx;
            s.y += s.vy;
            s.vx *= 0.97;
            s.vy *= 0.97;
            s.life *= 0.965;
            ctx.globalAlpha = Math.max(0, s.life);
            ctx.fillStyle = s.col;
            ctx.beginPath();
            ctx.arc(s.x, s.y, s.r, 0, Math.PI * 2);
            ctx.fill();
          }
          ctx.globalAlpha = 1;
        }
        if (frame < 130) requestAnimationFrame(step);
      };
      requestAnimationFrame(step);
    }

    bootTimer = setTimeout(dismissBootOverlay, 2400);
  }

  els.bootOverlay?.addEventListener('click', dismissBootOverlay);
  window.addEventListener('keydown', () => {
    if (els.bootOverlay && !els.bootOverlay.classList.contains('hidden')) {
      dismissBootOverlay();
    }
  }, true);

  els.bootDurationRange?.addEventListener('input', () => {
    const ms = Number(els.bootDurationRange.value) || 2000;
    if (els.bootDurationValue) els.bootDurationValue.textContent = `${(ms / 1000).toFixed(1)}s`;
  });

  els.bgOpacityRange?.addEventListener('input', () => {
    const op = Number(els.bgOpacityRange.value) || 0;
    if (els.bgOpacityValue) els.bgOpacityValue.textContent = `${op}%`;
    document.documentElement.style.setProperty('--live-bg-opacity', String(op / 100));
  });

  els.replayBootBtn?.addEventListener('click', () => {
    closeSettingsModal();
    playBootAnimation({
      ...state.settings,
      introVideoPath: els.introVideoInput ? els.introVideoInput.value.trim() : state.settings.introVideoPath,
      bootDurationMs: els.bootDurationRange ? Number(els.bootDurationRange.value) : (state.settings.bootDurationMs ?? 2000),
    });
  });

  // ===== v1.3.2: Native Windows Folder & Video File Pickers =====
  els.addFolderBtn?.addEventListener('click', async () => {
    try {
      const picked = await api.pickFolder();
      if (!picked) return;
      const cleanPath = picked.replace(/[\\/]+$/, '');
      const key = cleanPath.toLowerCase();
      const existing = state.projects.find((p) => p.key === key);
      if (existing) {
        state.expandedProjects.add(existing.key);
        renderProjectTree();
        showToast(`目录已存在：${existing.name}`);
        return;
      }
      const parts = cleanPath.split(/[\\/]/).filter(Boolean);
      const name = parts[parts.length - 1] || cleanPath;
      const tempProj = {
        key,
        name,
        path: cleanPath,
        exists: true,
        lastActiveMs: Date.now(),
        hasPinned: false,
        isTemp: true,
        sessions: [],
      };
      state.tempProjects.unshift(tempProj);
      state.projects = [tempProj, ...state.projects];
      state.expandedProjects.add(key);
      renderProjectTree();
      showToast(`已临时添加目录「${name}」，可点「+」直接新建会话`);
    } catch (err) {
      showToast(typeof err === 'string' ? err : (err?.message || '打开目录选择框失败'), true);
    }
  });

  els.browseIntroBtn?.addEventListener('click', async () => {
    try {
      const p = await api.pickVideoFile();
      if (p && els.introVideoInput) els.introVideoInput.value = p;
    } catch (err) {
      showToast(typeof err === 'string' ? err : (err?.message || '打开文件选择框失败'), true);
    }
  });

  els.browseLoopBtn?.addEventListener('click', async () => {
    try {
      const p = await api.pickVideoFile();
      if (p && els.loopVideoInput) els.loopVideoInput.value = p;
    } catch (err) {
      showToast(typeof err === 'string' ? err : (err?.message || '打开文件选择框失败'), true);
    }
  });

  els.clearIntroBtn?.addEventListener('click', () => {
    if (els.introVideoInput) els.introVideoInput.value = '';
  });

  els.clearLoopBtn?.addEventListener('click', () => {
    if (els.loopVideoInput) els.loopVideoInput.value = '';
  });

  // Initial load
  api.getSettings()
    .then((s) => {
      state.settings = { ...state.settings, ...s };
      applyAppearance(state.settings);
      if (state.settings.bootAnimEnabled !== false) {
        playBootAnimation(state.settings);
      }
    })
    .catch(() => {
      applyAppearance(state.settings);
    });
  loadProjects();
})();
