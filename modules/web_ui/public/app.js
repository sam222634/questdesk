let currentUser = null;
let catalogs = { queues: [], statuses: [], priorities: [], users: [] };
let allTickets = [];
let selectedTicketCode = null;
let lastTicketDetail = null;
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
  currentBitacoraSections = [];
  activePresetFilter = null;
  lastActivityResetMs = 0;

  [
    'ticketsCardsGrid',
    'ticketsTableBody',
    'bitacoraSections',
    'workLogsContainer',
    'auditLogsContainer',
    'quickStatusActions',
    'queueDistribution',
    'usersCardsGrid',
    'usersAdminTableBody',
    'deletionRequestsList',
    'recoveryRequestsList',
  ].forEach(id => {
    const el = document.getElementById(id);
    if (el) el.innerHTML = '';
  });

  [
    'ticketForm',
    'formChangeStatus',
    'formDelegateTicket',
    'formAddWorkLog',
    'loginForm',
    'loginPasswordForm',
    'loginNfcForm',
    'formChangePassword',
    'formEditBitacora',
    'formUserCreateEdit',
  ].forEach(id => {
    document.getElementById(id)?.reset();
  });

  [
    'modalNewTicket',
    'modalChangePassword',
    'modalEditBitacora',
    'modalUserKeys',
    'modalUserNfc',
    'modalUserForm',
  ].forEach(id => {
    const el = document.getElementById(id);
    if (el) el.style.display = 'none';
  });

  setPendingCountBadges(0, 0, false, false);

  ['btnNavUsersTop', 'btnNavUsersDrawer', 'btnOpenNewTicket'].forEach(id => {
    const el = document.getElementById(id);
    if (el) el.style.display = 'none';
  });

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
  document.getElementById('drawerEmail').textContent = user.email || 'Sin correo registrado';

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
    showError('Tu sesión se cerró por inactividad.', 'loginError');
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
  preserveSelect('filterQueue', '<option value="">Todas las áreas</option>' + queueOptions);
  preserveSelect('queue_slug', queueOptions);

  const statusOptions = catalogs.statuses.map(s =>
    `<option value="${escapeHtml(s.name)}">${escapeHtml(formatStatusLabel(s.name))}</option>`
  ).join('');
  preserveSelect('filterStatus', '<option value="">Todos los estados</option>' + statusOptions);
  preserveSelect('manageStatusSelect', statusOptions);

  const prioOptions = catalogs.priorities.map(p =>
    `<option value="${escapeHtml(p.name)}">${escapeHtml(formatPriorityLabel(p.name))}</option>`
  ).join('');
  preserveSelect('filterPriority', '<option value="">Todas las prioridades</option>' + prioOptions);
  preserveSelect('priority_name', prioOptions, 'MEDIUM');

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
      ? '<option value="" disabled selected>Selecciona un responsable</option>' + userOptions
      : '<option value="">Asignarme a mí</option>' + userOptions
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
  document.getElementById('kpiNew').textContent = String(Number(s.count_new || 0));
  document.getElementById('kpiInProgress').textContent = String(Number(s.count_in_progress || 0));
  document.getElementById('kpiBlocked').textContent = String(Number(s.count_blocked || 0));
  document.getElementById('kpiHighPrio').textContent = String(Number(s.count_high_prio || 0));
  document.getElementById('kpiResolved').textContent = String(Number(s.count_resolved || 0));
  document.getElementById('kpiEffort').textContent = `${Number(s.total_minutes || 0)}m / ${Number(s.total_points || 0)} pts`;

  const distContainer = document.getElementById('queueDistribution');
  const byQueue = Array.isArray(s.by_queue) ? s.by_queue : [];
  if (!byQueue.length) {
    distContainer.innerHTML = '<div class="mut sm">Sin distribución por área registrada.</div>';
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

const PRESET_FILTER_LABELS = {
  NEW_OR_ASSIGNED: 'Nuevos / Asignados',
  HIGH_OR_CRITICAL: 'Alta prioridad',
  RESOLVED_OR_CLOSED: 'Resueltos / Cerrados',
};

function renderTicketsTable() {
  const search = document.getElementById('filterSearch').value.trim().toLowerCase();
  const statusVal = document.getElementById('filterStatus').value;
  const prioVal = document.getElementById('filterPriority').value;

  const filtered = allTickets.filter(t => {
    if (activePresetFilter === 'NEW_OR_ASSIGNED' && !['NEW', 'ASSIGNED'].includes(t.status_name)) {
      return false;
    }
    if (activePresetFilter === 'RESOLVED_OR_CLOSED' && !t.is_closed && !['RESOLVED', 'CLOSED'].includes(t.status_name)) {
      return false;
    }
    if (activePresetFilter === 'HIGH_OR_CRITICAL' && !['HIGH', 'CRITICAL'].includes(t.priority_name)) {
      return false;
    }
    if (statusVal && t.status_name !== statusVal) {
      return false;
    }
    if (prioVal && t.priority_name !== prioVal) {
      return false;
    }
    if (!search) return true;
    return (
      String(t.ticket_code).toLowerCase().includes(search) ||
      String(t.title).toLowerCase().includes(search) ||
      String(t.assignee_display_name || '').toLowerCase().includes(search)
    );
  });

  const presetSuffix = activePresetFilter && PRESET_FILTER_LABELS[activePresetFilter]
    ? ` · Filtro rápido: ${PRESET_FILTER_LABELS[activePresetFilter]}`
    : '';
  document.getElementById('ticketsCount').textContent = `${filtered.length} registros${presetSuffix}`;
  const tbody = document.getElementById('ticketsTableBody');
  const cardsGrid = document.getElementById('ticketsCardsGrid');
  if (!filtered.length) {
    tbody.innerHTML = '<tr><td colspan="8" class="mut">No hay tickets que coincidan con los filtros actuales.</td></tr>';
    if (cardsGrid) {
      cardsGrid.innerHTML = '<div class="card pad mut">No hay tickets que coincidan con los filtros actuales.</div>';
    }
    return;
  }

  tbody.innerHTML = filtered.map(t => {
    const code = escapeHtml(t.ticket_code);
    return `
      <tr class="clk" data-ticket-code="${code}">
        <td class="mono">${code}</td>
        <td class="wrap-cell"><strong>${escapeHtml(t.title)}</strong></td>
        <td>${escapeHtml(t.queue_name)}</td>
        <td><span class="badge b-${escapeHtml(t.priority_name)}">${escapeHtml(formatPriorityLabel(t.priority_name))}</span></td>
        <td><span class="badge b-${escapeHtml(t.status_name)}">${escapeHtml(formatStatusLabel(t.status_name))}</span></td>
        <td>${escapeHtml(t.assignee_display_name || '-')}</td>
        <td class="mono">${Number(t.estimated_points)}</td>
        <td class="mono">${Number(t.total_minutes)} min</td>
      </tr>`;
  }).join('');

  if (cardsGrid) {
    cardsGrid.innerHTML = filtered.map(t => {
      const code = escapeHtml(t.ticket_code);
      return `
        <article class="item-card clk" data-ticket-code="${code}">
          <div class="row">
            <span class="mono mut">${code}</span>
            <span class="sp"></span>
            <span class="badge b-${escapeHtml(t.priority_name)}">${escapeHtml(formatPriorityLabel(t.priority_name))}</span>
            <span class="badge b-${escapeHtml(t.status_name)}">${escapeHtml(formatStatusLabel(t.status_name))}</span>
          </div>
          <div style="font-weight:600;">${escapeHtml(t.title)}</div>
          <div class="row sm mut">
            <span>${escapeHtml(t.queue_name)}</span>
            <span>·</span>
            <span>${escapeHtml(t.assignee_display_name || 'Sin asignar')}</span>
            <span class="sp"></span>
            <span class="mono">${Number(t.estimated_points)} pts · ${Number(t.total_minutes)} min</span>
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
    showError(summaryData.detail || 'No se pudo consultar el resumen operativo.');
    return;
  }
  if (!ticketsRes.ok) {
    showError(ticketsData.detail || 'No se pudo consultar la lista de tickets.');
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
      ? `<button type="button" data-edit-section="${key}">Editar</button>`
      : '';
    const emptyHint = s.content && s.content.trim()
      ? `<div class="md-preview" style="margin-top:6px;">${renderMarkdownPreview(s.content)}</div>`
      : '<div class="mut sm" style="margin-top:6px;">Sin contenido registrado.</div>';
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
    showError(err.detail || 'No se pudo abrir el ticket seleccionado.');
    return;
  }

  const detail = await detailRes.json();
  lastTicketDetail = detail;
  const bitacora = bitacoraRes.ok ? await bitacoraRes.json() : { sections: [] };

  document.getElementById('detailCode').textContent = detail.ticket_code;
  const stBadge = document.getElementById('detailStatusBadge');
  stBadge.textContent = formatStatusLabel(detail.status_name);
  stBadge.className = `badge b-${detail.status_name}`;

  const prBadge = document.getElementById('detailPrioBadge');
  prBadge.textContent = formatPriorityLabel(detail.priority_name);
  prBadge.className = `badge b-${detail.priority_name}`;

  document.getElementById('detailTitle').textContent = detail.title;
  document.getElementById('detailMetaBar').textContent =
    `Área: ${detail.queue_name} · Responsable: ${detail.assignee_display_name} (${detail.assignee_username}) · Esfuerzo: ${detail.estimated_points} pts · Tiempo acumulado: ${detail.total_minutes} min`;

  const canEdit = detail.can_edit === true;
  document.getElementById('readOnlyNotice').style.display = canEdit ? 'none' : 'block';
  ['formChangeStatus', 'formDelegateTicket', 'formAddWorkLog'].forEach(id => {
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
      options.push({ uuid: back.user_uuid, label: `${back.display_name} (${back.username}) - asignador anterior` });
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
    returnBtn.textContent = `Devolver a ${detail.last_delegator.display_name}`;
    returnBtn.style.display = 'block';
    returnBtn.disabled = false;
  } else {
    returnBtn.style.display = 'none';
  }

  const quickActions = document.getElementById('quickStatusActions');
  quickActions.innerHTML = '';
  if (canEdit && detail.status_name !== 'IN_PROGRESS' && !detail.is_closed) {
    quickActions.innerHTML += '<button type="button" data-quick-status="IN_PROGRESS">En progreso</button>';
  }
  if (canEdit && !detail.is_closed) {
    quickActions.innerHTML += '<button type="button" class="pri" data-quick-status="RESOLVED">Resolver</button>';
  }

  document.getElementById('manageStatusSelect').value = detail.status_name;
  renderBitacoraSections(bitacora.sections || [], canEdit);

  const workLogs = Array.isArray(detail.work_logs) ? detail.work_logs : [];
  document.getElementById('workLogsContainer').innerHTML = workLogs.length
    ? workLogs.map(w => `
        <div class="log-item">
          <strong>${w.duration_minutes != null ? `${Number(w.duration_minutes)} min` : 'En curso'}</strong>
          <span class="mut sm"> · ${escapeHtml(w.started_at)}</span>
          <div>${escapeHtml(w.notes || '')}</div>
        </div>`).join('')
    : '<div class="mut sm">Sin sesiones registradas.</div>';

  const auditLogs = Array.isArray(detail.audit_logs) ? detail.audit_logs : [];
  document.getElementById('auditLogsContainer').innerHTML = auditLogs.length
    ? auditLogs.map(a => `
        <div class="log-item">
          <strong>${escapeHtml(a.action)}</strong> por <span class="mono">${escapeHtml(a.actor)}</span>
          <span class="mut sm">(${escapeHtml(a.created_at)})</span>
          <div class="mono mut sm">${escapeHtml(JSON.stringify(a.new_value || {}))}</div>
        </div>`).join('')
    : '<div class="mut sm">Sin eventos de auditoría.</div>';

  if (openView) {
    showAppView('detail');
  }
}

function openBitacoraEditor(sectionKey) {
  const section = currentBitacoraSections.find(s => s.key === sectionKey);
  if (!section) return;
  showError(null, 'editBitacoraError');
  document.getElementById('editBitacoraKey').value = section.key;
  document.getElementById('editBitacoraTitle').textContent = `Editar: ${section.title}`;
  document.getElementById('editBitacoraMode').value = 'replace';
  const textarea = document.getElementById('editBitacoraContent');
  textarea.value = section.content || '';
  document.getElementById('editBitacoraCount').textContent = `${textarea.value.length.toLocaleString('es')} / 20 000`;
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
    showNotice(`Sección guardada en ${selectedTicketCode}.`);
    await selectTicket(selectedTicketCode, false);
  } else {
    showError(res.data.detail || 'No se pudo guardar la sección.', 'editBitacoraError');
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
    document.getElementById('modalNewTicket').style.display = 'none';
    showNotice(`Ticket ${res.data.ticket_code} creado.`);
    await loadTickets();
    await selectTicket(res.data.ticket_code, true);
  } else {
    showError(res.data.detail || 'No se pudo crear el ticket.');
  }
}

async function changeStatus(statusName, notes = null) {
  if (!selectedTicketCode) return;
  showError(null);
  const res = await apiJson(`/?api=/tickets/${encodeURIComponent(selectedTicketCode)}/status`, {
    method: 'PATCH',
    body: { status_name: statusName, notes },
  });
  if (res.expired) return;
  if (res.ok) {
    showNotice(`Estado de ${selectedTicketCode} actualizado a ${statusName}.`);
    await loadTickets();
  } else {
    showError(res.data.detail || 'No se pudo actualizar el estado.');
  }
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
    showNotice(`Ticket ${selectedTicketCode} asignado a ${res.data.new_assignee_display_name}.`);
    await loadTickets();
  } else {
    showError(res.data.detail || 'No se pudo delegar el ticket.');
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
    showNotice(`Tiempo registrado en ${selectedTicketCode}.`);
    await loadTickets();
  } else {
    showError(res.data.detail || 'No se pudo registrar la sesión.');
  }
}

document.getElementById('btnLogout')?.addEventListener('click', () => handleLogout(false));
['mousemove', 'keydown', 'click', 'scroll', 'touchstart'].forEach(evt => {
  document.addEventListener(evt, recordUserActivity, { passive: true });
});

document.getElementById('btnOpenNewTicket')?.addEventListener('click', () => {
  document.getElementById('modalNewTicket').style.display = 'grid';
});
document.getElementById('btnCloseNewTicket')?.addEventListener('click', () => {
  document.getElementById('modalNewTicket').style.display = 'none';
});
document.getElementById('ticketForm')?.addEventListener('submit', createTicket);

function refreshDynamicCatalogLabels() {
  if (!currentUser) return;
  populateUserIdentityUi(currentUser);
  populateCatalogSelects();
  renderTicketsTable();
  if (lastTicketDetail) {
    document.getElementById('detailStatusBadge').textContent = formatStatusLabel(lastTicketDetail.status_name);
    document.getElementById('detailPrioBadge').textContent = formatPriorityLabel(lastTicketDetail.priority_name);
  }
}

document.getElementById('filterSearch')?.addEventListener('input', renderTicketsTable);
document.getElementById('filterPriority')?.addEventListener('change', () => {
  activePresetFilter = null;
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
  document.getElementById('editBitacoraCount').textContent = `${textarea.value.length.toLocaleString('es')} / 20 000`;
});
document.getElementById('editBitacoraContent')?.addEventListener('input', (e) => {
  document.getElementById('editBitacoraCount').textContent = `${e.target.value.length.toLocaleString('es')} / 20 000`;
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

document.getElementById('formDelegateTicket')?.addEventListener('submit', (e) => {
  e.preventDefault();
  assignTicket(
    document.getElementById('delegateUserSelect').value,
    document.getElementById('delegateNotes').value
  );
});

document.getElementById('btnReturnDelegator')?.addEventListener('click', () => {
  if (lastTicketDetail?.last_delegator?.user_uuid) {
    assignTicket(lastTicketDetail.last_delegator.user_uuid, 'Devuelto al asignador anterior');
  }
});

document.getElementById('formAddWorkLog')?.addEventListener('submit', addWorkLog);

checkSession();
