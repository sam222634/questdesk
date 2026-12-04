let currentUser = null;
let catalogs = { queues: [], statuses: [], priorities: [], users: [] };
let allTickets = [];
let selectedTicketCode = null;
let lastTicketDetail = null;
let lastSummaryData = null;
let currentBitacoraSections = [];
let activePresetFilter = null;
let idleTimeoutMs = 15 * 60 * 1000;
let idleTimerId = null;
let lastActivityResetMs = 0;

function setActivePresetFilter(preset) {
  activePresetFilter = preset || null;
}

function clearClientState() {
  currentUser = null;
  catalogs = { queues: [], statuses: [], priorities: [], users: [] };
  allTickets = [];
  selectedTicketCode = null;
  lastTicketDetail = null;
  lastSummaryData = null;
  currentBitacoraSections = [];
  activePresetFilter = null;
  lastActivityResetMs = 0;

  ['ticketsCardsGrid', 'ticketsTableBody', 'bitacoraSections', 'workLogsContainer', 'auditLogsContainer',
    'quickStatusActions', 'queueDistribution', 'usersCardsGrid', 'usersAdminTableBody',
    'deletionRequestsList', 'recoveryRequestsList'].forEach(id => {
    const el = document.getElementById(id);
    if (el) el.innerHTML = '';
  });

  ['ticketForm', 'formChangeStatus', 'formDelegateTicket', 'formAddWorkLog', 'loginForm',
    'loginPasswordForm', 'loginNfcForm', 'formChangePassword', 'formEditBitacora', 'formUserCreateEdit'
  ].forEach(id => document.getElementById(id)?.reset());

  ['modalNewTicket', 'modalChangePassword', 'modalEditBitacora', 'modalUserKeys', 'modalUserNfc',
    'modalUserForm', 'btnNavUsersTop', 'btnNavUsersDrawer', 'btnOpenNewTicket'].forEach(id => {
    const el = document.getElementById(id);
    if (el) el.style.display = 'none';
  });

  setPendingCountBadges(0, 0, false, false);

  if (typeof closeUserMenu === 'function') closeUserMenu();

  try {
    sessionStorage.clear();
  } catch (err) {
    console.warn('No se pudo limpiar sessionStorage:', err);
  }
}

function stopIdleTimer() {
  if (idleTimerId !== null) {
    clearTimeout(idleTimerId);
    idleTimerId = null;
  }
}

function resetIdleTimer() {
  if (!currentUser) return;
  stopIdleTimer();
  idleTimerId = setTimeout(() => {
    handleLogout(true);
  }, idleTimeoutMs);
}

function recordUserActivity() {
  if (!currentUser) return;
  const now = Date.now();
  if (now - lastActivityResetMs < 5000) return;
  lastActivityResetMs = now;
  resetIdleTimer();
}

async function handleExpiredSession() {
  stopIdleTimer();
  clearClientState();
  await checkSession(true);
}

function populateUserIdentityUi(user) {
  document.getElementById('userDisplayName').textContent = user.display_name || user.username;
  document.getElementById('userRoleBadge').textContent = formatRoleLabel(user.role);
  document.getElementById('drawerDisplayName').textContent = user.display_name || user.username;
  document.getElementById('drawerUsername').textContent = `@${user.username}`;
  document.getElementById('drawerRole').textContent = formatRoleLabel(user.role);
  document.getElementById('drawerEmail').textContent = user.email || t('menu.noEmail');

  const canManage = user.role === 'ADMIN' || user.can_manage_users === true;
  document.getElementById('btnNavUsersTop').style.display = canManage ? '' : 'none';
  document.getElementById('btnNavUsersDrawer').style.display = canManage ? '' : 'none';
}

async function checkSession(expiredNotice = false) {
  const res = await fetch('/?auth=status');
  const data = await res.json().catch(() => ({ authenticated: false }));
  if (Number(data.idle_timeout_seconds) > 0) {
    idleTimeoutMs = Number(data.idle_timeout_seconds) * 1000;
  }

  if (data.authenticated && data.user) {
    currentUser = data.user;
    document.getElementById('loginScreen').style.display = 'none';
    document.getElementById('recoveryRequestScreen').style.display = 'none';
    document.getElementById('recoveryConfirmScreen').style.display = 'none';
    document.getElementById('appScreen').style.display = 'block';

    populateUserIdentityUi(currentUser);
    lastActivityResetMs = Date.now();
    resetIdleTimer();
    showAppView('summary', { skipSummaryRefresh: true });
    await Promise.all([loadCatalogs(), loadTickets(), refreshPendingRequestBadges()]);
    return;
  }

  stopIdleTimer();
  clearClientState();
  document.getElementById('appScreen').style.display = 'none';

  const recoverToken = typeof getRecoverTokenFromUrl === 'function' ? getRecoverTokenFromUrl() : '';
  if (recoverToken && typeof initRecoveryConfirmView === 'function') {
    await initRecoveryConfirmView(recoverToken);
    return;
  }

  document.getElementById('recoveryRequestScreen').style.display = 'none';
  document.getElementById('recoveryConfirmScreen').style.display = 'none';
  document.getElementById('loginScreen').style.display = 'grid';
  if (data.expired || expiredNotice) {
    showError(t('auth.idleClosed'), 'loginError');
  }
}

async function handleLogout(fromIdle = false) {
  stopIdleTimer();
  await fetch('/?auth=logout', {
    method: 'POST',
    headers: { 'X-Requested-With': 'fetch' },
  }).catch((err) => {
    console.warn('No se pudo notificar el cierre de sesión al servidor:', err);
  });
  clearClientState();
  await checkSession(fromIdle === true);
}

function populateCatalogSelects() {
  if (!catalogs || !Array.isArray(catalogs.queues)) return;

  const preserveSelect = (id, html, fallback = '') => {
    const el = document.getElementById(id);
    if (!el) return;
    const prev = el.value;
    el.innerHTML = html;
    if (prev && Array.from(el.options).some(o => o.value === prev)) {
      el.value = prev;
    } else if (fallback && Array.from(el.options).some(o => o.value === fallback)) {
      el.value = fallback;
    }
  };

  const queueOptions = catalogs.queues.map(q =>
    `<option value="${escapeHtml(q.slug)}">${escapeHtml(q.name)} (${escapeHtml(q.prefix)})</option>`
  ).join('');
  preserveSelect('filterQueue', `<option value="">${escapeHtml(t('tickets.allAreas'))}</option>` + queueOptions);
  preserveSelect('queue_slug', queueOptions);

  const statusOptions = catalogs.statuses.map(s =>
    `<option value="${escapeHtml(s.name)}">${escapeHtml(formatStatusLabel(s.name))}</option>`
  ).join('');
  preserveSelect('filterStatus', `<option value="">${escapeHtml(t('tickets.allStatuses'))}</option>` + statusOptions);
  preserveSelect('manageStatusSelect', statusOptions);

  const prioOptions = catalogs.priorities.map(p =>
    `<option value="${escapeHtml(p.name)}">${escapeHtml(prioOptionText(p.name))}</option>`
  ).join('');
  preserveSelect('filterPriority', `<option value="">${escapeHtml(t('tickets.allPriorities'))}</option>` + prioOptions);
  preserveSelect('priority_name', prioOptions, 'MEDIUM');
  preserveSelect('managePrioritySelect', prioOptions, 'MEDIUM');
  syncPrioSelectIndicator('filterPriority', 'filterPriorityDot');
  syncPrioSelectIndicator('priority_name', 'newTicketPrioDot');
  syncPrioSelectIndicator('managePrioritySelect', 'managePriorityDot');

  const userOptions = catalogs.users.map(u =>
    `<option value="${escapeHtml(u.user_uuid)}">${escapeHtml(u.display_name)} (${escapeHtml(u.username)} - ${escapeHtml(formatRoleLabel(u.role))})</option>`
  ).join('');
  preserveSelect('delegateUserSelect', userOptions);

  const newAssignee = document.getElementById('newTicketAssignee');
  const enterprise = catalogs.mode !== 'personal';
  newAssignee.required = enterprise;
  preserveSelect(
    'newTicketAssignee',
    enterprise
      ? `<option value="" disabled selected>${escapeHtml(t('modal.selectAssignee'))}</option>` + userOptions
      : `<option value="">${escapeHtml(t('modal.assignToMe'))}</option>` + userOptions
  );
  document.getElementById('btnOpenNewTicket').style.display = catalogs.can_create ? '' : 'none';
}

async function loadCatalogs() {
  const res = await fetch('/?api=/catalogs');
  if (res.status === 401) {
    await handleExpiredSession();
    return;
  }
  if (!res.ok) return;
  catalogs = await res.json();
  populateCatalogSelects();
}

function updateDashboardKPIs(summary) {
  const s = summary || {};
  lastSummaryData = s;
  document.getElementById('kpiNew').textContent = String(Number(s.count_new || 0));
  document.getElementById('kpiInProgress').textContent = String(Number(s.count_in_progress || 0));
  document.getElementById('kpiBlocked').textContent = String(Number(s.count_blocked || 0));
  document.getElementById('kpiHighPrio').textContent = String(Number(s.count_high_prio || 0));
  document.getElementById('kpiResolved').textContent = String(Number(s.count_resolved || 0));
  document.getElementById('kpiEffort').textContent = `${Number(s.total_minutes || 0)}m / ${Number(s.total_points || 0)} pts`;
  renderPriorityDistribution('priorityDistribution', s.by_priority);

  const distContainer = document.getElementById('queueDistribution');
  const byQueue = Array.isArray(s.by_queue) ? s.by_queue : [];
  if (!byQueue.length) {
    distContainer.innerHTML = `<div class="mut sm">${escapeHtml(t('summary.noQueues'))}</div>`;
    return;
  }
  const maxCount = Math.max(1, ...byQueue.map(q => Number(q.count || 0)));
  distContainer.innerHTML = byQueue.map(q => {
    const count = Number(q.count || 0);
    const pct = Math.round((count / maxCount) * 100);
    return `
      <button type="button" class="bar-row clickable" data-queue-slug="${escapeHtml(q.queue_slug || '')}">
        <span class="sm">${escapeHtml(q.queue_name)}</span>
        <span class="bar-track"><span class="bar-fill" style="width:${pct}%;"></span></span>
        <span class="mono">${count}</span>
      </button>`;
  }).join('');
}

async function refreshPendingRequestBadges() {
  if (!currentUser) {
    setPendingCountBadges(0, 0, false, false);
    return;
  }
  const isAdmin = currentUser.role === 'ADMIN';
  const canManage = isAdmin || currentUser.can_manage_users === true;
  if (!canManage) {
    setPendingCountBadges(0, 0, false, false);
    return;
  }

  const reqs = [fetch('/?api=/users/deletion-requests')];
  if (isAdmin) reqs.push(fetch('/?api=/users/recovery-requests'));

  const responses = await Promise.all(reqs);
  if (responses.some(r => r.status === 401)) {
    await handleExpiredSession();
    return;
  }
  const delList = responses[0]?.ok ? await responses[0].json().catch(() => []) : [];
  const recList = responses[1]?.ok ? await responses[1].json().catch(() => []) : [];
  const delPending = Array.isArray(delList) ? delList.filter(r => r.status === 'PENDING').length : 0;
  const recPending = Array.isArray(recList) ? recList.filter(r => r.status === 'PENDING').length : 0;
  setPendingCountBadges(delPending, recPending, canManage, isAdmin);
}

const PRESET_FILTER_KEYS = {
  NEW_OR_ASSIGNED: 'summary.kpiNew',
  HIGH_OR_CRITICAL: 'summary.kpiHighPrio',
  RESOLVED_OR_CLOSED: 'summary.kpiResolved',
};

function renderTicketsTable() {
  const search = document.getElementById('filterSearch').value.trim().toLowerCase();
  const statusVal = document.getElementById('filterStatus').value;
  const prioVal = document.getElementById('filterPriority').value;

  const filtered = allTickets.filter(tkt => {
    if (activePresetFilter === 'NEW_OR_ASSIGNED' && !['NEW', 'ASSIGNED'].includes(tkt.status_name)) {
      return false;
    }
    if (activePresetFilter === 'RESOLVED_OR_CLOSED' && !tkt.is_closed && !['RESOLVED', 'CLOSED'].includes(tkt.status_name)) {
      return false;
    }
    if (activePresetFilter === 'HIGH_OR_CRITICAL' && !['HIGH', 'CRITICAL'].includes(tkt.priority_name)) {
      return false;
    }
    if (statusVal && tkt.status_name !== statusVal) {
      return false;
    }
    if (prioVal && tkt.priority_name !== prioVal) {
      return false;
    }
    if (!search) return true;
    return (
      String(tkt.ticket_code).toLowerCase().includes(search) ||
      String(tkt.title).toLowerCase().includes(search) ||
      String(tkt.assignee_display_name || '').toLowerCase().includes(search)
    );
  });

  document.getElementById('ticketsCount').textContent = activePresetFilter && PRESET_FILTER_KEYS[activePresetFilter]
    ? t('tickets.countPreset', { count: filtered.length, preset: t(PRESET_FILTER_KEYS[activePresetFilter]) })
    : t('tickets.count', { count: filtered.length });
  const tbody = document.getElementById('ticketsTableBody');
  const cardsGrid = document.getElementById('ticketsCardsGrid');
  if (!filtered.length) {
    const emptyMsg = escapeHtml(t('tickets.empty'));
    tbody.innerHTML = `<tr><td colspan="8" class="mut">${emptyMsg}</td></tr>`;
    if (cardsGrid) {
      cardsGrid.innerHTML = `<div class="card pad mut">${emptyMsg}</div>`;
    }
    return;
  }

  tbody.innerHTML = filtered.map(tkt => {
    const code = escapeHtml(tkt.ticket_code);
    const prioCls = normalizePrio(tkt.priority_name);
    return `
      <tr class="clk ${prioCls !== 'NONE' ? `prio-row-${prioCls}` : ''}" data-ticket-code="${code}">
        <td class="mono">${code}</td>
        <td class="wrap-cell"><strong>${escapeHtml(tkt.title)}</strong></td>
        <td>${escapeHtml(tkt.queue_name)}</td>
        <td>${prioBadge(tkt.priority_name)}</td>
        <td><span class="badge b-${escapeHtml(tkt.status_name)}">${escapeHtml(formatStatusLabel(tkt.status_name))}</span></td>
        <td>${escapeHtml(tkt.assignee_display_name || '-')}</td>
        <td class="mono">${Number(tkt.estimated_points)}</td>
        <td class="mono">${Number(tkt.total_minutes)} min</td>
      </tr>`;
  }).join('');

  if (cardsGrid) {
    cardsGrid.innerHTML = filtered.map(tkt => {
      const code = escapeHtml(tkt.ticket_code);
      const prioCls = normalizePrio(tkt.priority_name);
      return `
        <article class="item-card clk ${prioCls !== 'NONE' ? `prio-row-${prioCls}` : ''}" data-ticket-code="${code}">
          <div class="row">
            <span class="mono mut">${code}</span>
            <span class="sp"></span>
            ${prioBadge(tkt.priority_name)}
            <span class="badge b-${escapeHtml(tkt.status_name)}">${escapeHtml(formatStatusLabel(tkt.status_name))}</span>
          </div>
          <div style="font-weight:600;">${escapeHtml(tkt.title)}</div>
          <div class="row sm mut">
            <span>${escapeHtml(tkt.queue_name)}</span>
            <span>·</span>
            <span>${escapeHtml(tkt.assignee_display_name || t('tickets.unassigned'))}</span>
            <span class="sp"></span>
            <span class="mono">${Number(tkt.estimated_points)} pts · ${Number(tkt.total_minutes)} min</span>
          </div>
        </article>`;
    }).join('');
  }
}

async function loadTickets() {
  const includeClosed = document.getElementById('showClosed').checked;
  const queue = document.getElementById('filterQueue').value;
  const status = document.getElementById('filterStatus').value;

  const params = new URLSearchParams({ include_closed: String(includeClosed) });
  if (queue) params.set('queue', queue);
  if (status) params.set('status', status);

  const [summaryRes, ticketsRes] = await Promise.all([
    fetch('/?api=/tickets/summary'),
    fetch(`/?api=/tickets&${params.toString()}`),
  ]);

  if (summaryRes.status === 401 || ticketsRes.status === 401) {
    await handleExpiredSession();
    return;
  }

  const [summaryData, ticketsData] = await Promise.all([
    summaryRes.json().catch(() => ({})),
    ticketsRes.json().catch(() => []),
  ]);

  if (!summaryRes.ok) {
    showError(summaryData.detail || t('summary.err'));
    return;
  }
  if (!ticketsRes.ok) {
    showError(ticketsData.detail || t('tickets.err'));
    return;
  }

  allTickets = Array.isArray(ticketsData) ? ticketsData : [];
  updateDashboardKPIs(summaryData);
  renderTicketsTable();

  if (selectedTicketCode && currentAppView === 'detail') {
    await selectTicket(selectedTicketCode, false);
  }
}

function renderBitacoraSections(sections, canEdit) {
  currentBitacoraSections = Array.isArray(sections) ? sections : [];
  const container = document.getElementById('bitacoraSections');
  container.innerHTML = currentBitacoraSections.map(s => {
    const key = escapeHtml(s.key);
    const editBtn = (canEdit && s.editable)
      ? `<button type="button" data-edit-section="${key}">${escapeHtml(t('detail.edit'))}</button>`
      : '';
    const emptyHint = s.content && s.content.trim()
      ? `<div class="md-preview" style="margin-top:6px;">${renderMarkdownPreview(s.content)}</div>`
      : `<div class="mut sm" style="margin-top:6px;">${escapeHtml(t('detail.noSectionContent'))}</div>`;
    return `
      <section class="sec" style="margin-top:0;">
        <div class="row">
          <h3>${Number(s.number)}. ${escapeHtml(s.title)}</h3>
          <span class="sp"></span>
          ${editBtn}
        </div>
        ${emptyHint}
      </section>`;
  }).join('');
}

async function selectTicket(code, openView = true) {
  selectedTicketCode = code;
  showError(null);

  const [detailRes, bitacoraRes] = await Promise.all([
    fetch(`/?api=/tickets/${encodeURIComponent(code)}`),
    fetch(`/?api=/tickets/${encodeURIComponent(code)}/bitacora`),
  ]);

  if (detailRes.status === 401 || bitacoraRes.status === 401) {
    await handleExpiredSession();
    return;
  }

  if (!detailRes.ok) {
    const err = await detailRes.json().catch(() => ({}));
    showError(err.detail || t('detail.openErr'));
    return;
  }

  const detail = await detailRes.json();
  lastTicketDetail = detail;
  const bitacora = bitacoraRes.ok ? await bitacoraRes.json() : { sections: [] };

  document.getElementById('detailCode').textContent = detail.ticket_code;
  const stBadge = document.getElementById('detailStatusBadge');
  stBadge.textContent = formatStatusLabel(detail.status_name);
  stBadge.className = `badge b-${detail.status_name}`;
  applyDetailPriorityVisuals(detail);

  document.getElementById('detailTitle').textContent = detail.title;
  document.getElementById('detailMetaBar').textContent = t('detail.meta', {
    queue: detail.queue_name,
    name: detail.assignee_display_name,
    user: detail.assignee_username,
    pts: detail.estimated_points,
    min: detail.total_minutes,
  });

  const canEdit = detail.can_edit === true;
  document.getElementById('readOnlyNotice').style.display = canEdit ? 'none' : 'block';
  ['formChangeStatus', 'formChangePriority', 'formDelegateTicket', 'formAddWorkLog'].forEach(id => {
    document.getElementById(id).querySelectorAll('input, select, button').forEach(el => {
      el.disabled = !canEdit;
    });
  });

  if (canEdit) {
    const delegateSelect = document.getElementById('delegateUserSelect');
    const options = catalogs.users.map(u => ({
      uuid: u.user_uuid,
      label: `${u.display_name} (${u.username} - ${formatRoleLabel(u.role)})`,
    }));
    const back = detail.last_delegator;
    if (back && !options.some(o => o.uuid === back.user_uuid)) {
      options.push({ uuid: back.user_uuid, label: `${back.display_name} (${back.username}) - ${t('detail.prevAssigner')}` });
    }
    delegateSelect.innerHTML = options.map(o => `<option value="${escapeHtml(o.uuid)}">${escapeHtml(o.label)}</option>`).join('');
    if (!options.length) {
      document.getElementById('formDelegateTicket').querySelectorAll('input, select, button').forEach(el => {
        el.disabled = true;
      });
    }
  }

  const returnBtn = document.getElementById('btnReturnDelegator');
  if (canEdit && detail.last_delegator && !detail.is_closed) {
    returnBtn.textContent = t('detail.returnBtn', { name: detail.last_delegator.display_name });
    returnBtn.style.display = 'block';
    returnBtn.disabled = false;
  } else {
    returnBtn.style.display = 'none';
  }

  const quickActions = document.getElementById('quickStatusActions');
  quickActions.innerHTML = '';
  if (canEdit && detail.status_name !== 'IN_PROGRESS' && !detail.is_closed) {
    quickActions.innerHTML += `<button type="button" data-quick-status="IN_PROGRESS">${escapeHtml(t('detail.startProgress'))}</button>`;
  }
  if (canEdit && !detail.is_closed) {
    quickActions.innerHTML += `<button type="button" class="pri" data-quick-status="RESOLVED">${escapeHtml(t('detail.resolve'))}</button>`;
  }

  document.getElementById('manageStatusSelect').value = detail.status_name;
  renderBitacoraSections(bitacora.sections || [], canEdit);

  const workLogs = Array.isArray(detail.work_logs) ? detail.work_logs : [];
  document.getElementById('workLogsContainer').innerHTML = workLogs.length
    ? workLogs.map(w => `
        <div class="log-item">
          <strong>${w.duration_minutes != null ? `${Number(w.duration_minutes)} min` : escapeHtml(t('detail.inProgress'))}</strong>
          <span class="mut sm"> · ${escapeHtml(w.started_at)}</span>
          <div>${escapeHtml(w.notes || '')}</div>
        </div>`).join('')
    : `<div class="mut sm">${escapeHtml(t('detail.noWorkLogs'))}</div>`;

  document.getElementById('auditLogsContainer').innerHTML = renderAuditLogsHtml(detail.audit_logs);

  if (openView) {
    showAppView('detail');
  }
}

function formatBitacoraCount(len) {
  const lang = getUiLang();
  return `${Number(len).toLocaleString(lang)} / ${(20000).toLocaleString(lang)}`;
}

function openBitacoraEditor(sectionKey) {
  const section = currentBitacoraSections.find(s => s.key === sectionKey);
  if (!section) return;
  showError(null, 'editBitacoraError');
  document.getElementById('editBitacoraKey').value = section.key;
  document.getElementById('editBitacoraTitle').textContent = t('detail.editSectionTitle', { title: section.title });
  document.getElementById('editBitacoraMode').value = 'replace';
  const textarea = document.getElementById('editBitacoraContent');
  textarea.value = section.content || '';
  document.getElementById('editBitacoraCount').textContent = formatBitacoraCount(textarea.value.length);
  document.getElementById('modalEditBitacora').style.display = 'grid';
}

async function submitBitacoraSection(e) {
  e.preventDefault();
  if (!selectedTicketCode) return;
  showError(null, 'editBitacoraError');

  const key = document.getElementById('editBitacoraKey').value;
  const mode = document.getElementById('editBitacoraMode').value;
  const content = document.getElementById('editBitacoraContent').value;
  if (mode === 'append' && !content.trim()) return;

  const valErr = validateBitacoraInput(content);
  if (valErr) {
    showError(valErr, 'editBitacoraError');
    return;
  }

  const res = await apiJson(
    `/?api=/tickets/${encodeURIComponent(selectedTicketCode)}/bitacora/sections/${encodeURIComponent(key)}`,
    { method: 'PUT', body: { content, mode } }
  );
  if (res.expired) return;
  if (res.ok) {
    document.getElementById('modalEditBitacora').style.display = 'none';
    showNotice(t('detail.sectionSaved', { code: selectedTicketCode }));
    await selectTicket(selectedTicketCode, false);
  } else {
    showError(res.data.detail || t('detail.sectionErr'), 'editBitacoraError');
  }
}

async function createTicket(e) {
  e.preventDefault();
  showError(null);
  const assigneeVal = document.getElementById('newTicketAssignee').value;
  const payload = {
    title: document.getElementById('title').value,
    description: document.getElementById('description').value,
    queue_slug: document.getElementById('queue_slug').value,
    priority_name: document.getElementById('priority_name').value,
    estimated_points: parseInt(document.getElementById('estimated_points').value, 10),
    channel: 'WEB_UI',
  };
  if (assigneeVal) payload.assignee_uuid = assigneeVal;

  const res = await apiJson('/?api=/tickets', { method: 'POST', body: payload });
  if (res.expired) return;
  if (res.ok) {
    document.getElementById('ticketForm').reset();
    document.getElementById('priority_name').value = 'MEDIUM';
    syncPrioSelectIndicator('priority_name', 'newTicketPrioDot');
    document.getElementById('modalNewTicket').style.display = 'none';
    showNotice(t('detail.createdOk', { code: res.data.ticket_code }));
    await loadTickets();
    await selectTicket(res.data.ticket_code, true);
  } else {
    showError(res.data.detail || t('detail.createErr'));
  }
}

async function patchTicketField(subpath, body, okMsg, errKey) {
  if (!selectedTicketCode) return;
  showError(null);
  const res = await apiJson(`/?api=/tickets/${encodeURIComponent(selectedTicketCode)}/${subpath}`, { method: 'PATCH', body });
  if (res.expired) return;
  if (res.ok) {
    showNotice(okMsg);
    await loadTickets();
  } else {
    showError(res.data.detail || t(errKey));
  }
}

function changeStatus(statusName, notes = null) {
  return patchTicketField('status', { status_name: statusName, notes }, t('detail.statusOk', { code: selectedTicketCode, status: formatStatusLabel(statusName) }), 'detail.statusErr');
}

function changePriority(priorityName) {
  return patchTicketField('priority', { priority_name: priorityName }, t('detail.priorityOk', { code: selectedTicketCode, priority: formatPriorityLabel(priorityName) }), 'detail.priorityErr');
}

async function assignTicket(targetUuid, notes) {
  if (!selectedTicketCode) return;
  showError(null);
  const res = await apiJson(`/?api=/tickets/${encodeURIComponent(selectedTicketCode)}/assign`, {
    method: 'PATCH',
    body: { target_user_uuid: targetUuid, notes },
  });
  if (res.expired) return;
  if (res.ok) {
    document.getElementById('delegateNotes').value = '';
    showNotice(t('detail.assignOk', { code: selectedTicketCode, name: res.data.new_assignee_display_name }));
    await loadTickets();
  } else {
    showError(res.data.detail || t('detail.assignErr'));
  }
}

async function addWorkLog(e) {
  e.preventDefault();
  if (!selectedTicketCode) return;
  showError(null);
  const notes = document.getElementById('workLogNotes').value;
  const res = await apiJson(`/?api=/tickets/${encodeURIComponent(selectedTicketCode)}/work-logs`, {
    method: 'POST',
    body: { notes },
  });
  if (res.expired) return;
  if (res.ok) {
    document.getElementById('workLogNotes').value = '';
    showNotice(t('detail.workOk', { code: selectedTicketCode }));
    await loadTickets();
  } else {
    showError(res.data.detail || t('detail.workErr'));
  }
}

document.getElementById('btnLogout')?.addEventListener('click', () => handleLogout(false));
['mousemove', 'keydown', 'click', 'scroll', 'touchstart'].forEach(evt => {
  document.addEventListener(evt, recordUserActivity, { passive: true });
});

document.getElementById('btnOpenNewTicket')?.addEventListener('click', () => {
  syncPrioSelectIndicator('priority_name', 'newTicketPrioDot');
  document.getElementById('modalNewTicket').style.display = 'grid';
});
document.getElementById('priority_name')?.addEventListener('change', () => syncPrioSelectIndicator('priority_name', 'newTicketPrioDot'));
document.getElementById('managePrioritySelect')?.addEventListener('change', () => syncPrioSelectIndicator('managePrioritySelect', 'managePriorityDot'));
document.getElementById('btnCloseNewTicket')?.addEventListener('click', () => {
  document.getElementById('modalNewTicket').style.display = 'none';
});
document.getElementById('ticketForm')?.addEventListener('submit', createTicket);

function refreshDynamicCatalogLabels() {
  if (!currentUser) return;
  populateUserIdentityUi(currentUser);
  populateCatalogSelects();
  if (lastSummaryData) renderPriorityDistribution('priorityDistribution', lastSummaryData.by_priority);
  renderTicketsTable();
  if (currentAppView === 'detail' && selectedTicketCode) {
    selectTicket(selectedTicketCode, false);
  }
}

document.getElementById('filterSearch')?.addEventListener('input', renderTicketsTable);
document.getElementById('filterPriority')?.addEventListener('change', () => {
  activePresetFilter = null;
  syncPrioSelectIndicator('filterPriority', 'filterPriorityDot');
  renderTicketsTable();
});
document.getElementById('filterQueue')?.addEventListener('change', () => {
  activePresetFilter = null;
  loadTickets();
});
document.getElementById('filterStatus')?.addEventListener('change', () => {
  activePresetFilter = null;
  loadTickets();
});
document.getElementById('showClosed')?.addEventListener('change', () => {
  activePresetFilter = null;
  loadTickets();
});

document.getElementById('ticketsTableBody')?.addEventListener('click', (e) => {
  const row = e.target.closest('tr[data-ticket-code]');
  if (row) selectTicket(row.dataset.ticketCode, true);
});
document.getElementById('ticketsCardsGrid')?.addEventListener('click', (e) => {
  const card = e.target.closest('[data-ticket-code]');
  if (card) selectTicket(card.dataset.ticketCode, true);
});

document.querySelectorAll('[data-kpi-filter]').forEach(card => {
  card.addEventListener('click', () => {
    const kpi = card.dataset.kpiFilter;
    if (kpi === 'new') navigateToTicketsWithFilter({ preset: 'NEW_OR_ASSIGNED', includeClosed: false });
    else if (kpi === 'in_progress') navigateToTicketsWithFilter({ status: 'IN_PROGRESS', includeClosed: false });
    else if (kpi === 'blocked') navigateToTicketsWithFilter({ status: 'BLOCKED', includeClosed: false });
    else if (kpi === 'high_prio') navigateToTicketsWithFilter({ preset: 'HIGH_OR_CRITICAL', includeClosed: false });
    else if (kpi === 'resolved') navigateToTicketsWithFilter({ preset: 'RESOLVED_OR_CLOSED', includeClosed: true });
  });
});

document.getElementById('priorityDistribution')?.addEventListener('click', (e) => {
  const btn = e.target.closest('[data-prio-filter]');
  if (btn && btn.dataset.prioFilter) {
    navigateToTicketsWithFilter({ priority: btn.dataset.prioFilter, includeClosed: true });
  }
});

document.getElementById('queueDistribution')?.addEventListener('click', (e) => {
  const bar = e.target.closest('[data-queue-slug]');
  if (bar && bar.dataset.queueSlug) {
    navigateToTicketsWithFilter({ queue: bar.dataset.queueSlug, includeClosed: true });
  }
});

document.getElementById('bitacoraSections')?.addEventListener('click', (e) => {
  const btn = e.target.closest('button[data-edit-section]');
  if (btn) openBitacoraEditor(btn.dataset.editSection);
});
document.getElementById('editBitacoraMode')?.addEventListener('change', (e) => {
  const key = document.getElementById('editBitacoraKey').value;
  const section = currentBitacoraSections.find(s => s.key === key);
  const textarea = document.getElementById('editBitacoraContent');
  textarea.value = e.target.value === 'replace' && section ? (section.content || '') : '';
  document.getElementById('editBitacoraCount').textContent = formatBitacoraCount(textarea.value.length);
});
document.getElementById('editBitacoraContent')?.addEventListener('input', (e) => {
  document.getElementById('editBitacoraCount').textContent = formatBitacoraCount(e.target.value.length);
});
document.getElementById('btnCloseEditBitacora')?.addEventListener('click', () => {
  document.getElementById('modalEditBitacora').style.display = 'none';
});
document.getElementById('formEditBitacora')?.addEventListener('submit', submitBitacoraSection);

document.getElementById('quickStatusActions')?.addEventListener('click', (e) => {
  const btn = e.target.closest('button[data-quick-status]');
  if (btn) changeStatus(btn.dataset.quickStatus);
});

document.getElementById('formChangeStatus')?.addEventListener('submit', (e) => {
  e.preventDefault();
  changeStatus(
    document.getElementById('manageStatusSelect').value,
    document.getElementById('manageStatusNotes').value || null
  );
  document.getElementById('manageStatusNotes').value = '';
});

document.getElementById('formChangePriority')?.addEventListener('submit', (e) => {
  e.preventDefault();
  changePriority(document.getElementById('managePrioritySelect').value);
});

document.getElementById('formDelegateTicket')?.addEventListener('submit', (e) => {
  e.preventDefault();
  assignTicket(
    document.getElementById('delegateUserSelect').value,
    document.getElementById('delegateNotes').value
  );
});

document.getElementById('btnReturnDelegator')?.addEventListener('click', () => {
  if (lastTicketDetail?.last_delegator?.user_uuid) {
    assignTicket(lastTicketDetail.last_delegator.user_uuid, t('detail.returnNote'));
  }
});

document.getElementById('formAddWorkLog')?.addEventListener('submit', addWorkLog);

checkSession();
