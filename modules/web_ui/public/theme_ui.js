const THEME_STORAGE_KEY = 'questdesk_theme';
let currentAppView = 'summary';

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function showError(msg, targetId = 'errorBox') {
  const box = document.getElementById(targetId);
  if (!box) return;
  if (!msg) {
    box.style.display = 'none';
    box.textContent = '';
    return;
  }
  box.textContent = msg;
  box.style.display = 'block';
}

function showNotice(msg) {
  const box = document.getElementById('noticeBox');
  if (!box) return;
  if (!msg) {
    box.style.display = 'none';
    box.textContent = '';
    return;
  }
  box.textContent = msg;
  box.style.display = 'block';
  setTimeout(() => {
    box.style.display = 'none';
  }, 3200);
}

function validateBitacoraInput(text) {
  if (text.length > 20000) return 'El contenido supera el límite de 20 000 caracteres.';
  if (/<\/?[a-z!][^>]*>/i.test(text)) return 'No se permite HTML dentro de la bitácora.';
  if (/(javascript|vbscript|data):/i.test(text)) return 'Se bloquean esquemas no permitidos en enlaces.';
  if (/^\s*#{1,2}\s/m.test(text)) return 'No uses encabezados # ni ##; las secciones ya están definidas.';
  return '';
}

function renderMarkdownPreview(md) {
  const lines = String(md ?? '').split('\n');
  let html = '';
  let inCode = false;
  let inFrontmatter = false;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (i === 0 && line.trim() === '---') {
      inFrontmatter = true;
      html += '<pre>';
      continue;
    }
    if (inFrontmatter) {
      if (line.trim() === '---') {
        inFrontmatter = false;
        html += '</pre>';
      } else {
        html += escapeHtml(line) + '\n';
      }
      continue;
    }
    if (line.trim().startsWith('```')) {
      inCode = !inCode;
      html += inCode ? '<pre><code>' : '</code></pre>';
      continue;
    }
    if (inCode) {
      html += escapeHtml(line) + '\n';
      continue;
    }
    if (line.startsWith('### ')) {
      html += `<h3>${escapeHtml(line.slice(4))}</h3>`;
    } else if (line.startsWith('- [x] ') || line.startsWith('- [X] ')) {
      html += `<div>[x] ${escapeHtml(line.slice(6))}</div>`;
    } else if (line.startsWith('- [ ] ')) {
      html += `<div>[ ] ${escapeHtml(line.slice(6))}</div>`;
    } else if (line.startsWith('- ')) {
      html += `<div>&bull; ${escapeHtml(line.slice(2))}</div>`;
    } else if (line.trim() === '') {
      html += '<div style="height:6px;"></div>';
    } else {
      html += `<p style="margin:2px 0;">${escapeHtml(line)}</p>`;
    }
  }
  if (inCode) html += '</code></pre>';
  return html;
}

function applyThemePreference(theme) {
  const valid = theme === 'light' || theme === 'dark' ? theme : 'system';
  if (valid === 'system') {
    document.documentElement.removeAttribute('data-theme');
  } else {
    document.documentElement.setAttribute('data-theme', valid);
  }
  try {
    localStorage.setItem(THEME_STORAGE_KEY, valid);
  } catch (err) {
    console.warn('No se pudo guardar el tema en localStorage:', err);
  }
  ['themeSelectAuth', 'themeSelectTop', 'themeSelectDrawer'].forEach(id => {
    const sel = document.getElementById(id);
    if (sel) sel.value = valid;
  });
}

function initThemePreference() {
  let saved = 'system';
  try {
    saved = localStorage.getItem(THEME_STORAGE_KEY) || 'system';
  } catch (err) {
    console.warn('No se pudo leer el tema de localStorage:', err);
  }
  applyThemePreference(saved);

  ['themeSelectAuth', 'themeSelectTop', 'themeSelectDrawer'].forEach(id => {
    document.getElementById(id)?.addEventListener('change', (e) => {
      applyThemePreference(e.target.value);
    });
  });
}

function closeUserMenu() {
  const drawer = document.getElementById('userMenuDrawer');
  const burger = document.getElementById('btnUserMenu');
  if (drawer) drawer.style.display = 'none';
  if (burger) burger.setAttribute('aria-expanded', 'false');
}

function toggleUserMenu() {
  const drawer = document.getElementById('userMenuDrawer');
  const burger = document.getElementById('btnUserMenu');
  if (!drawer) return;
  const open = drawer.style.display === 'none' || drawer.style.display === '';
  drawer.style.display = open ? 'block' : 'none';
  if (burger) burger.setAttribute('aria-expanded', open ? 'true' : 'false');
}

function showAppView(viewName) {
  currentAppView = viewName;
  closeUserMenu();
  const views = {
    summary: 'viewSummary',
    tickets: 'viewTickets',
    detail: 'viewTicketDetail',
    users: 'viewUsers',
  };
  Object.entries(views).forEach(([key, elId]) => {
    const el = document.getElementById(elId);
    if (el) el.style.display = key === viewName ? 'grid' : 'none';
  });

  const activeNavKey = viewName === 'detail' ? 'tickets' : viewName;
  document.querySelectorAll('[data-nav-view]').forEach(btn => {
    btn.classList.toggle('on', btn.dataset.navView === activeNavKey);
  });

  if (viewName === 'users' && typeof loadUsersAdminData === 'function') {
    if (typeof activateUsersTab === 'function') activateUsersTab('tabUsersList');
    loadUsersAdminData();
  }
}

async function navigateToTicketsWithFilter(opts = {}) {
  const filterStatus = document.getElementById('filterStatus');
  const filterPriority = document.getElementById('filterPriority');
  const filterQueue = document.getElementById('filterQueue');
  const showClosed = document.getElementById('showClosed');
  const filterSearch = document.getElementById('filterSearch');

  if (filterSearch) filterSearch.value = '';
  if (filterStatus) filterStatus.value = opts.status || '';
  if (filterPriority) filterPriority.value = opts.priority || '';
  if (filterQueue) filterQueue.value = opts.queue || '';
  if (showClosed) showClosed.checked = Boolean(opts.includeClosed);

  showAppView('tickets');
  if (typeof loadTickets === 'function') {
    await loadTickets();
  }
}

document.addEventListener('DOMContentLoaded', () => {
  initThemePreference();

  document.getElementById('btnUserMenu')?.addEventListener('click', (e) => {
    e.stopPropagation();
    toggleUserMenu();
  });

  document.addEventListener('click', (e) => {
    const drawer = document.getElementById('userMenuDrawer');
    if (!drawer || drawer.style.display === 'none') return;
    if (!e.target.closest('#userMenuDrawer') && !e.target.closest('#btnUserMenu')) {
      closeUserMenu();
    }
  });

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') closeUserMenu();
  });

  document.getElementById('btnBrandHome')?.addEventListener('click', () => showAppView('summary'));
  document.getElementById('btnBackToTickets')?.addEventListener('click', () => showAppView('tickets'));

  document.querySelectorAll('[data-nav-view]').forEach(btn => {
    btn.addEventListener('click', () => showAppView(btn.dataset.navView));
  });
});
