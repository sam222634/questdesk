const THEME_STORAGE_KEY = 'questdesk_theme';
const TICKETS_VIEW_KEY = 'questdesk_tickets_view';
const USERS_VIEW_KEY = 'questdesk_users_view';
const CATALOG_LANG_KEY = 'questdesk_catalog_lang';
let currentAppView = 'summary';

const STATUS_LABELS_ES = {
  NEW: 'Nuevo',
  ASSIGNED: 'Asignado',
  IN_PROGRESS: 'En progreso',
  BLOCKED: 'Bloqueado',
  RESOLVED: 'Resuelto',
  CLOSED: 'Cerrado',
};
const PRIORITY_LABELS_ES = {
  LOW: 'Baja',
  MEDIUM: 'Media',
  HIGH: 'Alta',
  CRITICAL: 'Crítica',
};
const ROLE_LABELS_ES = {
  AGENT: 'Agente',
  SUPERVISOR: 'Supervisor',
  ADMIN: 'Administrador',
};
const REQUEST_STATUS_LABELS_ES = {
  PENDING: 'Pendiente',
  APPROVED: 'Aprobada',
  REJECTED: 'Rechazada',
  RESOLVED: 'Resuelta',
};

function getCatalogLang() {
  try {
    return localStorage.getItem(CATALOG_LANG_KEY) === 'en' ? 'en' : 'es';
  } catch (err) {
    console.warn('No se pudo leer preferencia de idioma:', err);
    return 'es';
  }
}

function formatCatalogLabel(code, esMap) {
  const raw = String(code ?? '');
  if (getCatalogLang() === 'en') return raw;
  return esMap[raw.toUpperCase()] || raw;
}

const formatStatusLabel = code => formatCatalogLabel(code, STATUS_LABELS_ES);
const formatPriorityLabel = code => formatCatalogLabel(code, PRIORITY_LABELS_ES);
const formatRoleLabel = code => formatCatalogLabel(code, ROLE_LABELS_ES);
const formatRequestStatusLabel = code => formatCatalogLabel(code, REQUEST_STATUS_LABELS_ES);

function refreshRoleSelectLabels() {
  const roleSelect = document.getElementById('userRole');
  if (!roleSelect) return;
  Array.from(roleSelect.options).forEach(opt => {
    opt.textContent = formatRoleLabel(opt.value);
  });
}

function applyCatalogLang(lang) {
  const effective = lang === 'en' ? 'en' : 'es';
  try {
    localStorage.setItem(CATALOG_LANG_KEY, effective);
  } catch (err) {
    console.warn('No se pudo guardar preferencia de idioma:', err);
  }
  const langSelect = document.getElementById('langSelectDrawer');
  if (langSelect) langSelect.value = effective;
  refreshRoleSelectLabels();
  if (typeof refreshDynamicCatalogLabels === 'function') refreshDynamicCatalogLabels();
  if (typeof refreshUsersLangUi === 'function') refreshUsersLangUi();
}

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
  ['themeSelectAuth', 'themeSelectDrawer'].forEach(id => {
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

  ['themeSelectAuth', 'themeSelectDrawer'].forEach(id => {
    document.getElementById(id)?.addEventListener('change', (e) => {
      applyThemePreference(e.target.value);
    });
  });
}

function getSavedViewMode(storageKey) {
  try {
    return localStorage.getItem(storageKey) === 'table' ? 'table' : 'cards';
  } catch (err) {
    console.warn('No se pudo leer preferencia de vista:', err);
    return 'cards';
  }
}

function saveViewMode(storageKey, mode) {
  try {
    localStorage.setItem(storageKey, mode);
  } catch (err) {
    console.warn('No se pudo guardar preferencia de vista:', err);
  }
}

function applyTicketsViewMode(mode) {
  const effective = mode === 'table' ? 'table' : 'cards';
  saveViewMode(TICKETS_VIEW_KEY, effective);
  const cardsEl = document.getElementById('ticketsCardsGrid');
  const tableEl = document.getElementById('ticketsTableWrap');
  if (cardsEl) cardsEl.style.display = effective === 'cards' ? 'grid' : 'none';
  if (tableEl) tableEl.style.display = effective === 'table' ? 'block' : 'none';
  document.querySelectorAll('[data-tickets-view]').forEach(btn => {
    btn.classList.toggle('on', btn.dataset.ticketsView === effective);
  });
}

function applyUsersViewMode(mode) {
  const effective = mode === 'table' ? 'table' : 'cards';
  saveViewMode(USERS_VIEW_KEY, effective);
  const cardsEl = document.getElementById('usersCardsGrid');
  const tableEl = document.getElementById('usersTableWrap');
  if (cardsEl) cardsEl.style.display = effective === 'cards' ? 'grid' : 'none';
  if (tableEl) tableEl.style.display = effective === 'table' ? 'block' : 'none';
  document.querySelectorAll('[data-users-view]').forEach(btn => {
    btn.classList.toggle('on', btn.dataset.usersView === effective);
  });
}

function setPendingCountBadges(delCount, recCount, canManage, isAdmin) {
  const setBadge = (id, count) => {
    const el = document.getElementById(id);
    if (!el) return;
    el.textContent = String(count);
    el.classList.toggle('zero', count <= 0);
  };
  const total = delCount + (isAdmin ? recCount : 0);
  setBadge('navUsersPendingTop', total);
  setBadge('navUsersPendingDrawer', total);
  setBadge('badgePendingDeletions', delCount);
  setBadge('badgePendingRecoveries', recCount);

  const kpiDel = document.getElementById('kpiPendingDeletions');
  const kpiRec = document.getElementById('kpiPendingRecoveries');
  if (kpiDel) kpiDel.textContent = String(delCount);
  if (kpiRec) kpiRec.textContent = String(recCount);

  const section = document.getElementById('summaryPendingSection');
  const recCard = document.getElementById('kpiCardPendingRecoveries');
  if (section) section.style.display = canManage ? 'grid' : 'none';
  if (recCard) recCard.style.display = isAdmin ? 'grid' : 'none';
}

async function apiJson(url, options = {}) {
  const method = (options.method || 'GET').toUpperCase();
  const headers = {};
  if (method !== 'GET' || options.body !== undefined) {
    headers['X-Requested-With'] = 'fetch';
  }
  const fetchOpts = { method, headers };
  if (options.body !== undefined) {
    headers['Content-Type'] = 'application/json';
    fetchOpts.body = typeof options.body === 'string' ? options.body : JSON.stringify(options.body);
  }
  const res = await fetch(url, fetchOpts);
  if (res.status === 401) {
    if (typeof handleExpiredSession === 'function') {
      await handleExpiredSession();
    }
    return { ok: false, expired: true, status: 401, data: {} };
  }
  const data = await res.json().catch(() => ({}));
  return { ok: res.ok, expired: false, status: res.status, data };
}

function closeVisibleModals() {
  document.querySelectorAll('.modal-bg').forEach(modal => {
    modal.style.display = 'none';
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

function showAppView(viewName, options = {}) {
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

  if (viewName === 'summary' && !options.skipSummaryRefresh && typeof refreshPendingRequestBadges === 'function') {
    refreshPendingRequestBadges();
  }
  if (viewName === 'users' && typeof loadUsersAdminData === 'function') {
    if (typeof activateUsersTab === 'function') {
      activateUsersTab(options.usersTab || 'tabUsersList');
    }
    loadUsersAdminData();
  }
}

async function navigateToTicketsWithFilter(opts = {}) {
  const filterStatus = document.getElementById('filterStatus');
  const filterPriority = document.getElementById('filterPriority');
  const filterQueue = document.getElementById('filterQueue');
  const showClosed = document.getElementById('showClosed');
  const filterSearch = document.getElementById('filterSearch');

  if (typeof setActivePresetFilter === 'function') {
    setActivePresetFilter(opts.preset || null);
  }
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
  applyCatalogLang(getCatalogLang());
  applyTicketsViewMode(getSavedViewMode(TICKETS_VIEW_KEY));
  applyUsersViewMode(getSavedViewMode(USERS_VIEW_KEY));

  document.getElementById('langSelectDrawer')?.addEventListener('change', (e) => {
    applyCatalogLang(e.target.value);
  });

  document.querySelectorAll('[data-tickets-view]').forEach(btn => {
    btn.addEventListener('click', () => applyTicketsViewMode(btn.dataset.ticketsView));
  });
  document.querySelectorAll('[data-users-view]').forEach(btn => {
    btn.addEventListener('click', () => applyUsersViewMode(btn.dataset.usersView));
  });
  document.querySelectorAll('[data-open-users-tab]').forEach(btn => {
    btn.addEventListener('click', () => showAppView('users', { usersTab: btn.dataset.openUsersTab }));
  });

  document.getElementById('btnUserMenu')?.addEventListener('click', (e) => {
    e.stopPropagation();
    toggleUserMenu();
  });

  document.addEventListener('click', (e) => {
    if (e.target.classList?.contains('modal-bg')) {
      closeVisibleModals();
      return;
    }
    const drawer = document.getElementById('userMenuDrawer');
    if (!drawer || drawer.style.display === 'none') return;
    if (!e.target.closest('#userMenuDrawer') && !e.target.closest('#btnUserMenu')) {
      closeUserMenu();
    }
  });

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      closeUserMenu();
      closeVisibleModals();
    }
  });

  document.getElementById('btnBrandHome')?.addEventListener('click', () => showAppView('summary'));
  document.getElementById('btnBackToTickets')?.addEventListener('click', () => showAppView('tickets'));

  document.querySelectorAll('[data-nav-view]').forEach(btn => {
    btn.addEventListener('click', () => showAppView(btn.dataset.navView));
  });
});
