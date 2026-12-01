let currentUser = null;
let catalogs = { queues: [], statuses: [], priorities: [], users: [] };
let allTickets = [];
let selectedTicketCode = null;
let idleTimeoutMs = 15 * 60 * 1000;
let idleTimerId = null;
let lastActivityResetMs = 0;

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
  if (!msg) {
    box.style.display = 'none';
    box.textContent = '';
    return;
  }
  box.textContent = msg;
  box.style.display = 'block';
  setTimeout(() => {
    box.style.display = 'none';
  }, 3500);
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
      html += '<pre class="frontmatter">';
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
    if (line.startsWith('# ')) {
      html += `<h1>${escapeHtml(line.slice(2))}</h1>`;
    } else if (line.startsWith('## ')) {
      html += `<h2>${escapeHtml(line.slice(3))}</h2>`;
    } else if (line.startsWith('### ')) {
      html += `<h3>${escapeHtml(line.slice(4))}</h3>`;
    } else if (line.startsWith('- [x] ') || line.startsWith('- [X] ')) {
      html += `<div><input type="checkbox" checked disabled style="width:auto;margin-right:0.4rem;">${escapeHtml(line.slice(6))}</div>`;
    } else if (line.startsWith('- [ ] ')) {
      html += `<div><input type="checkbox" disabled style="width:auto;margin-right:0.4rem;">${escapeHtml(line.slice(6))}</div>`;
    } else if (line.startsWith('- ')) {
      html += `<div>&bull; ${escapeHtml(line.slice(2))}</div>`;
    } else if (line.trim() === '') {
      html += '<br/>';
    } else {
      html += `<p style="margin:0.25rem 0;">${escapeHtml(line)}</p>`;
    }
  }
  if (inCode) html += '</code></pre>';
  return html;
}

function clearClientState() {
  currentUser = null;
  catalogs = { queues: [], statuses: [], priorities: [], users: [] };
  allTickets = [];
  selectedTicketCode = null;
  lastActivityResetMs = 0;

  const clearIds = [
    'ticketsTableBody',
    'bitacoraSections',
    'workLogsContainer',
    'auditLogsContainer',
    'quickStatusActions',
    'queueDistribution',
  ];
  clearIds.forEach(id => {
    const el = document.getElementById(id);
    if (el) el.innerHTML = '';
  });

  const inspectorContent = document.getElementById('inspectorContent');
  const inspectorEmpty = document.getElementById('inspectorEmpty');
  if (inspectorContent) inspectorContent.style.display = 'none';
  if (inspectorEmpty) inspectorEmpty.style.display = 'block';

  ['ticketForm', 'formChangeStatus', 'formDelegateTicket', 'formAddWorkLog', 'loginForm', 'loginPasswordForm', 'loginNfcForm', 'formResetRequest', 'formResetConfirm', 'formChangePassword'].forEach(id => {
    const form = document.getElementById(id);
    if (form) form.reset();
  });

  const modalUsers = document.getElementById('modalUsersAdmin');
  if (modalUsers) modalUsers.style.display = 'none';
  const modalPass = document.getElementById('modalChangePassword');
  if (modalPass) modalPass.style.display = 'none';
  const btnUsers = document.getElementById('btnOpenUsersAdmin');
  if (btnUsers) btnUsers.style.display = 'none';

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

async function checkSession(expiredNotice = false) {
  const res = await fetch('/?auth=status');
  const data = await res.json().catch(() => ({ authenticated: false }));
  if (Number(data.idle_timeout_seconds) > 0) {
    idleTimeoutMs = Number(data.idle_timeout_seconds) * 1000;
  }

  if (data.authenticated && data.user) {
    currentUser = data.user;
    document.getElementById('loginScreen').style.display = 'none';
    document.getElementById('appScreen').style.display = 'block';
    document.getElementById('userDisplayName').textContent = `${currentUser.display_name} (${currentUser.username})`;
    document.getElementById('userRoleBadge').textContent = currentUser.role;
    const btnUsers = document.getElementById('btnOpenUsersAdmin');
    if (btnUsers) {
      const canManage = currentUser.role === 'ADMIN' || currentUser.can_manage_users === true;
      btnUsers.style.display = canManage ? '' : 'none';
    }
    lastActivityResetMs = Date.now();
    resetIdleTimer();
    await loadCatalogs();
    await loadTickets();
  } else {
    stopIdleTimer();
    clearClientState();
    document.getElementById('appScreen').style.display = 'none';
    document.getElementById('loginScreen').style.display = 'flex';
    if (data.expired || expiredNotice) {
      showError('Tu sesión se cerró automáticamente por inactividad.', 'loginError');
    }
  }
}

async function handleLogin(e) {
  e.preventDefault();
  showError(null, 'loginError');
  showError(null, 'loginNotice');
  const apiKey = document.getElementById('loginApiKey').value;
  const res = await fetch('/?auth=login', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Requested-With': 'fetch'
    },
    body: JSON.stringify({ api_key: apiKey })
  });
  const data = await res.json().catch(() => ({}));
  if (res.ok && data.ok) {
    document.getElementById('loginForm').reset();
    await checkSession();
  } else {
    showError(data.detail || 'Credencial inválida o revocada.', 'loginError');
  }
}

function activateLoginTab(tabId) {
  document.querySelectorAll('.login-tab-btn').forEach(btn => {
    btn.classList.toggle('active', btn.dataset.loginTab === tabId);
  });
  document.querySelectorAll('.login-tab-pane').forEach(pane => {
    pane.style.display = pane.id === tabId ? 'block' : 'none';
  });
}

function showLoginNotice(msg) {
  const box = document.getElementById('loginNotice');
  if (!box) return;
  if (!msg) {
    box.style.display = 'none';
    box.textContent = '';
    return;
  }
  box.textContent = msg;
  box.style.display = 'block';
}

async function handlePasswordLogin(e) {
  e.preventDefault();
  showError(null, 'loginError');
  showLoginNotice(null);
  const res = await fetch('/?auth=login-password', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'fetch' },
    body: JSON.stringify({
      username: document.getElementById('loginUsername').value.trim(),
      password: document.getElementById('loginPassword').value
    })
  });
  const data = await res.json().catch(() => ({}));
  if (res.ok && data.ok) {
    document.getElementById('loginPasswordForm').reset();
    await checkSession();
  } else {
    showError(data.detail || 'Usuario o contraseña incorrectos.', 'loginError');
  }
}

async function handleNfcLogin(e) {
  e.preventDefault();
  showError(null, 'loginError');
  showLoginNotice(null);
  const res = await fetch('/?auth=login-nfc', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'fetch' },
    body: JSON.stringify({
      nfc_token: document.getElementById('loginNfcToken').value.trim(),
      pin: document.getElementById('loginNfcPin').value.trim()
    })
  });
  const data = await res.json().catch(() => ({}));
  if (res.ok && data.ok) {
    document.getElementById('loginNfcForm').reset();
    await checkSession();
  } else {
    showError(data.detail || 'Tarjeta NFC o PIN inválido.', 'loginError');
  }
}

async function readWebNfcToken() {
  if (!('NDEFReader' in window)) {
    showError('Este navegador no soporta Web NFC.', 'loginError');
    return;
  }
  try {
    const reader = new NDEFReader();
    await reader.scan();
    showLoginNotice('Acerca la tarjeta NFC al dispositivo...');
    reader.onreading = (event) => {
      for (const record of event.message.records) {
        if (record.recordType === 'text') {
          const decoded = new TextDecoder(record.encoding || 'utf-8').decode(record.data);
          document.getElementById('loginNfcToken').value = decoded.trim();
          showLoginNotice('Tarjeta NFC leída. Ingresa tu PIN.');
          document.getElementById('loginNfcPin').focus();
          break;
        }
      }
    };
  } catch (err) {
    showError(`No se pudo iniciar la lectura NFC: ${err.message || err}`, 'loginError');
  }
}

async function handleResetRequest(e) {
  e.preventDefault();
  showError(null, 'loginError');
  showLoginNotice(null);
  const res = await fetch('/?auth=reset-request', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'fetch' },
    body: JSON.stringify({ identifier: document.getElementById('resetIdentifier').value.trim() })
  });
  const data = await res.json().catch(() => ({}));
  if (res.ok) {
    showLoginNotice(data.detail || 'Solicitud procesada.');
  } else {
    showError(data.detail || 'No se pudo procesar la solicitud.', 'loginError');
  }
}

async function handleResetConfirm(e) {
  e.preventDefault();
  showError(null, 'loginError');
  showLoginNotice(null);
  const res = await fetch('/?auth=reset-confirm', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'fetch' },
    body: JSON.stringify({
      token: document.getElementById('resetToken').value.trim(),
      new_password: document.getElementById('resetNewPassword').value
    })
  });
  const data = await res.json().catch(() => ({}));
  if (res.ok) {
    document.getElementById('formResetConfirm').reset();
    document.getElementById('resetPasswordPanel').style.display = 'none';
    showLoginNotice(data.detail || 'Contraseña restablecida. Ya puedes iniciar sesión.');
  } else {
    showError(data.detail || 'No se pudo restablecer la contraseña.', 'loginError');
  }
}

async function handleChangePassword(e) {
  e.preventDefault();
  showError(null, 'changePasswordError');
  const currentPassword = document.getElementById('currentPasswordInput').value;
  const newPassword = document.getElementById('newPasswordInput').value;
  const res = await fetch('/?api=/auth/change-password', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'fetch' },
    body: JSON.stringify({
      current_password: currentPassword || null,
      new_password: newPassword
    })
  });
  if (res.status === 401) {
    const err = await res.json().catch(() => ({}));
    if (err.failed_step === 'session_expired' || err.failed_step === 'session_auth') {
      await handleExpiredSession();
      return;
    }
    showError(err.detail || 'Contraseña actual incorrecta.', 'changePasswordError');
    return;
  }
  const data = await res.json().catch(() => ({}));
  if (res.ok) {
    document.getElementById('formChangePassword').reset();
    document.getElementById('modalChangePassword').style.display = 'none';
    showNotice('Contraseña guardada correctamente.');
  } else {
    showError(data.detail || 'No se pudo guardar la contraseña.', 'changePasswordError');
  }
}

async function handleLogout(fromIdle = false) {
  stopIdleTimer();
  await fetch('/?auth=logout', {
    method: 'POST',
    headers: { 'X-Requested-With': 'fetch' }
  }).catch((err) => {
    console.warn('No se pudo notificar el cierre de sesión al servidor:', err);
  });
  clearClientState();
  await checkSession(fromIdle === true);
}

async function loadCatalogs() {
  const res = await fetch('/?api=/catalogs');
  if (res.status === 401) {
    await handleExpiredSession();
    return;
  }
  if (!res.ok) return;
  catalogs = await res.json();

  const filterQueue = document.getElementById('filterQueue');
  const newQueue = document.getElementById('queue_slug');
  filterQueue.innerHTML = '<option value="">Todas las áreas</option>' +
    catalogs.queues.map(q => `<option value="${escapeHtml(q.slug)}">${escapeHtml(q.name)} (${escapeHtml(q.prefix)})</option>`).join('');
  newQueue.innerHTML = catalogs.queues.map(q => `<option value="${escapeHtml(q.slug)}">${escapeHtml(q.name)} (${escapeHtml(q.prefix)})</option>`).join('');

  const filterStatus = document.getElementById('filterStatus');
  const manageStatus = document.getElementById('manageStatusSelect');
  filterStatus.innerHTML = '<option value="">Todos los estados</option>' +
    catalogs.statuses.map(s => `<option value="${escapeHtml(s.name)}">${escapeHtml(s.name)}</option>`).join('');
  manageStatus.innerHTML = catalogs.statuses.map(s => `<option value="${escapeHtml(s.name)}">${escapeHtml(s.name)}</option>`).join('');

  const newPrio = document.getElementById('priority_name');
  newPrio.innerHTML = catalogs.priorities.map(p =>
    `<option value="${escapeHtml(p.name)}" ${p.name === 'MEDIUM' ? 'selected' : ''}>${escapeHtml(p.name)}</option>`
  ).join('');

  const delegateSelect = document.getElementById('delegateUserSelect');
  const newAssignee = document.getElementById('newTicketAssignee');
  const userOptions = catalogs.users.map(u =>
    `<option value="${escapeHtml(u.user_uuid)}">${escapeHtml(u.display_name)} (${escapeHtml(u.username)} - ${escapeHtml(u.role)})</option>`
  ).join('');
  delegateSelect.innerHTML = userOptions;
  const enterprise = catalogs.mode !== 'personal';
  newAssignee.required = enterprise;
  newAssignee.innerHTML = enterprise
    ? '<option value="" disabled selected>Selecciona un responsable</option>' + userOptions
    : '<option value="">Asignarme a mí</option>' + userOptions;
  document.getElementById('btnOpenNewTicket').style.display = catalogs.can_create ? '' : 'none';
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
  distContainer.innerHTML = byQueue.length
    ? byQueue.map(q => `<span class="queue-pill"><strong>${escapeHtml(q.queue_name)}:</strong> ${Number(q.count)}</span>`).join('')
    : '<span>Sin distribución por área</span>';
}

function renderTicketsTable() {
  const search = document.getElementById('filterSearch').value.trim().toLowerCase();
  const filtered = allTickets.filter(t => {
    if (!search) return true;
    return (
      String(t.ticket_code).toLowerCase().includes(search) ||
      String(t.title).toLowerCase().includes(search) ||
      String(t.assignee_display_name || '').toLowerCase().includes(search)
    );
  });

  document.getElementById('ticketsCount').textContent = `${filtered.length} registros`;
  const tbody = document.getElementById('ticketsTableBody');

  if (!filtered.length) {
    tbody.innerHTML = '<tr><td colspan="8" class="subtitle">No hay tickets que coincidan con los criterios actuales.</td></tr>';
    return;
  }

  tbody.innerHTML = filtered.map(t => {
    const code = escapeHtml(t.ticket_code);
    const isSelected = selectedTicketCode === t.ticket_code ? 'selected' : '';
    return `
      <tr class="${isSelected}" data-ticket-code="${code}">
        <td><span class="code">${code}</span></td>
        <td><strong>${escapeHtml(t.title)}</strong></td>
        <td>${escapeHtml(t.queue_name)}</td>
        <td><span class="badge prio-${escapeHtml(t.priority_name)}">${escapeHtml(t.priority_name)}</span></td>
        <td><span class="badge">${escapeHtml(t.status_name)}</span></td>
        <td>${escapeHtml(t.assignee_display_name || '')}</td>
        <td>${Number(t.estimated_points)} pts</td>
        <td>${Number(t.total_minutes)} min</td>
      </tr>`;
  }).join('');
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
    fetch(`/?api=/tickets&${params.toString()}`)
  ]);

  if (summaryRes.status === 401 || ticketsRes.status === 401) {
    await handleExpiredSession();
    return;
  }

  const [summaryData, ticketsData] = await Promise.all([
    summaryRes.json().catch(() => ({})),
    ticketsRes.json().catch(() => [])
  ]);

  if (!summaryRes.ok) {
    showError(`Error al consultar métricas [${summaryData.failed_step || 'summary'}]: ${summaryData.detail || 'Error'}`);
    return;
  }
  if (!ticketsRes.ok) {
    showError(`Error al consultar tickets [${ticketsData.failed_step || 'api'}]: ${ticketsData.detail || 'Error'}`);
    return;
  }

  allTickets = Array.isArray(ticketsData) ? ticketsData : [];
  updateDashboardKPIs(summaryData);
  renderTicketsTable();

  if (selectedTicketCode) {
    await selectTicket(selectedTicketCode, false);
  }
}

async function selectTicket(code, switchTabToBitacora = false) {
  selectedTicketCode = code;
  renderTicketsTable();
  showError(null);

  const [detailRes, bitacoraRes] = await Promise.all([
    fetch(`/?api=/tickets/${encodeURIComponent(code)}`),
    fetch(`/?api=/tickets/${encodeURIComponent(code)}/bitacora`)
  ]);

  if (detailRes.status === 401 || bitacoraRes.status === 401) {
    await handleExpiredSession();
    return;
  }

  if (!detailRes.ok) {
    const err = await detailRes.json().catch(() => ({}));
    showError(`No se pudo abrir el expediente [${err.failed_step || 'acceso'}]: ${err.detail || 'Error'}`);
    return;
  }

  const detail = await detailRes.json();
  const bitacora = bitacoraRes.ok ? await bitacoraRes.json() : { uri: detail.bitacora_uri, content: '' };

  document.getElementById('inspectorEmpty').style.display = 'none';
  document.getElementById('inspectorContent').style.display = 'block';

  document.getElementById('detailCode').textContent = detail.ticket_code;
  document.getElementById('detailStatusBadge').textContent = detail.status_name;
  const prioBadge = document.getElementById('detailPrioBadge');
  prioBadge.textContent = detail.priority_name;
  prioBadge.className = `badge prio-${detail.priority_name}`;
  document.getElementById('detailTitle').textContent = detail.title;

  document.getElementById('detailMetaBar').textContent =
    `Área: ${detail.queue_name} · Responsable: ${detail.assignee_display_name} (${detail.assignee_username}) · Esfuerzo: ${detail.estimated_points} pts · Tiempo acumulado: ${detail.total_minutes} min`;

  const canEdit = detail.can_edit === true;
  document.getElementById('readOnlyNotice').style.display = canEdit ? 'none' : 'block';
  ['formChangeStatus', 'formDelegateTicket', 'formAddWorkLog'].forEach(id => {
    document.getElementById(id).querySelectorAll('input, select, button').forEach(el => { el.disabled = !canEdit; });
  });
  if (canEdit) {
    const delegateSelect = document.getElementById('delegateUserSelect');
    const options = catalogs.users.map(u => ({ uuid: u.user_uuid, label: `${u.display_name} (${u.username} - ${u.role})` }));
    const back = detail.last_delegator;
    if (back && !options.some(o => o.uuid === back.user_uuid)) {
      options.push({ uuid: back.user_uuid, label: `${back.display_name} (${back.username}) - quien me lo delegó` });
    }
    delegateSelect.innerHTML = options.map(o => `<option value="${escapeHtml(o.uuid)}">${escapeHtml(o.label)}</option>`).join('');
    if (!options.length) {
      document.getElementById('formDelegateTicket').querySelectorAll('input, select, button').forEach(el => { el.disabled = true; });
    }
  }

  const quickActions = document.getElementById('quickStatusActions');
  quickActions.innerHTML = '';
  if (canEdit && detail.status_name !== 'IN_PROGRESS' && !detail.is_closed) {
    quickActions.innerHTML += `<button type="button" class="secondary" data-quick-status="IN_PROGRESS">Iniciar Foco</button> `;
  }
  if (canEdit && !detail.is_closed) {
    quickActions.innerHTML += `<button type="button" class="secondary" data-quick-status="RESOLVED">Resolver</button>`;
  }

  document.getElementById('manageStatusSelect').value = detail.status_name;

  document.getElementById('bitacoraPathLabel').textContent = bitacora.uri || detail.bitacora_uri || '';
  renderBitacoraSections(bitacora.sections || [], canEdit);

  const workLogs = Array.isArray(detail.work_logs) ? detail.work_logs : [];
  document.getElementById('workLogsContainer').innerHTML = workLogs.length
    ? workLogs.map(w => `
        <div class="log-item">
          <strong>${w.duration_minutes != null ? `${w.duration_minutes} min` : 'En curso'}</strong>
          · Inicio: ${escapeHtml(w.started_at)}
          <div>${escapeHtml(w.notes || '')}</div>
        </div>`).join('')
    : '<div class="subtitle">Sin sesiones registradas.</div>';

  const auditLogs = Array.isArray(detail.audit_logs) ? detail.audit_logs : [];
  document.getElementById('auditLogsContainer').innerHTML = auditLogs.length
    ? auditLogs.map(a => `
        <div class="log-item">
          <strong>${escapeHtml(a.action)}</strong> por <code>${escapeHtml(a.actor)}</code>
          <span class="subtitle">(${escapeHtml(a.created_at)})</span>
          <div><code>${escapeHtml(JSON.stringify(a.new_value || {}))}</code></div>
        </div>`).join('')
    : '<div class="subtitle">Sin eventos de auditoría.</div>';

  if (switchTabToBitacora) {
    activateTab('tabBitacora');
  }
}

function renderBitacoraSections(sections, canEdit) {
  const container = document.getElementById('bitacoraSections');
  container.innerHTML = sections.map(s => {
    const key = escapeHtml(s.key);
    const editable = canEdit && s.editable;
    const controls = editable ? `
      <details class="section-edit">
        <summary>Modificar bloque</summary>
        <textarea class="md-editor" rows="8" maxlength="20000" data-section-text="${key}">${escapeHtml(s.content)}</textarea>
        <button type="button" class="btn-primary" data-section-save="${key}" data-mode="replace">Guardar bloque</button>
      </details>
      <details class="section-edit">
        <summary>Agregar al final</summary>
        <textarea class="md-editor" rows="4" maxlength="20000" data-section-append="${key}" placeholder="Texto a agregar..."></textarea>
        <button type="button" class="secondary" data-section-save="${key}" data-mode="append">Agregar</button>
      </details>` : `<div class="subtitle">${s.editable ? 'Solo lectura.' : 'Bloque fijo, generado con el ticket.'}</div>`;
    return `
      <section class="subcard bitacora-section">
        <h4>${Number(s.number)}. ${escapeHtml(s.title)}</h4>
        <div class="md-preview">${renderMarkdownPreview(s.content)}</div>
        ${controls}
      </section>`;
  }).join('');
}

async function saveBitacoraSection(key, mode) {
  if (!selectedTicketCode) return;
  showError(null);
  const selector = mode === 'append' ? `[data-section-append="${key}"]` : `[data-section-text="${key}"]`;
  const content = document.querySelector(selector).value;
  if (mode === 'append' && !content.trim()) return;
  const res = await fetch(`/?api=/tickets/${encodeURIComponent(selectedTicketCode)}/bitacora/sections/${encodeURIComponent(key)}`, {
    method: 'PUT',
    headers: {
      'Content-Type': 'application/json',
      'X-Requested-With': 'fetch'
    },
    body: JSON.stringify({ content, mode })
  });
  if (res.status === 401) {
    await handleExpiredSession();
    return;
  }
  if (res.ok) {
    showNotice(`Bloque guardado en ${selectedTicketCode}.md y auditado.`);
    await selectTicket(selectedTicketCode, false);
  } else {
    const err = await res.json().catch(() => ({}));
    showError(`Error al guardar bitácora [${err.failed_step || 'bitacora'}]: ${err.detail || 'Error'}`);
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
    channel: 'WEB_UI'
  };
  if (assigneeVal) {
    payload.assignee_uuid = assigneeVal;
  }

  const res = await fetch('/?api=/tickets', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Requested-With': 'fetch'
    },
    body: JSON.stringify(payload)
  });

  if (res.status === 401) {
    await handleExpiredSession();
    return;
  }
  if (res.ok) {
    const created = await res.json();
    document.getElementById('ticketForm').reset();
    document.getElementById('modalNewTicket').style.display = 'none';
    showNotice(`Ticket ${created.ticket_code} creado.`);
    await loadTickets();
    await selectTicket(created.ticket_code, true);
  } else {
    const err = await res.json().catch(() => ({}));
    showError(`Transacción revertida en paso [${err.failed_step || 'validación'}]: ${err.detail || 'Error'}`);
  }
}

async function changeStatus(statusName, notes = null) {
  if (!selectedTicketCode) return;
  showError(null);
  const res = await fetch(`/?api=/tickets/${encodeURIComponent(selectedTicketCode)}/status`, {
    method: 'PATCH',
    headers: {
      'Content-Type': 'application/json',
      'X-Requested-With': 'fetch'
    },
    body: JSON.stringify({ status_name: statusName, notes })
  });
  if (res.status === 401) {
    await handleExpiredSession();
    return;
  }
  if (res.ok) {
    showNotice(`Estado de ${selectedTicketCode} actualizado a ${statusName}.`);
    await loadTickets();
  } else {
    const err = await res.json().catch(() => ({}));
    showError(`Transacción revertida en paso [${err.failed_step || 'estado'}]: ${err.detail || 'Error'}`);
  }
}

async function delegateTicket(e) {
  e.preventDefault();
  if (!selectedTicketCode) return;
  showError(null);
  const targetUuid = document.getElementById('delegateUserSelect').value;
  const notes = document.getElementById('delegateNotes').value;

  const res = await fetch(`/?api=/tickets/${encodeURIComponent(selectedTicketCode)}/assign`, {
    method: 'PATCH',
    headers: {
      'Content-Type': 'application/json',
      'X-Requested-With': 'fetch'
    },
    body: JSON.stringify({ target_user_uuid: targetUuid, notes })
  });
  if (res.status === 401) {
    await handleExpiredSession();
    return;
  }
  if (res.ok) {
    const data = await res.json();
    document.getElementById('delegateNotes').value = '';
    showNotice(`Ticket ${selectedTicketCode} delegado a ${data.new_assignee_display_name}.`);
    await loadTickets();
  } else {
    const err = await res.json().catch(() => ({}));
    showError(`Delegación rechazada en paso [${err.failed_step || 'jerarquía'}]: ${err.detail || 'Error'}`);
  }
}

async function addWorkLog(e) {
  e.preventDefault();
  if (!selectedTicketCode) return;
  showError(null);
  const notes = document.getElementById('workLogNotes').value;
  const res = await fetch(`/?api=/tickets/${encodeURIComponent(selectedTicketCode)}/work-logs`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Requested-With': 'fetch'
    },
    body: JSON.stringify({ notes })
  });
  if (res.status === 401) {
    await handleExpiredSession();
    return;
  }
  if (res.ok) {
    document.getElementById('workLogNotes').value = '';
    showNotice(`Sesión registrada en ${selectedTicketCode}.`);
    await loadTickets();
  } else {
    const err = await res.json().catch(() => ({}));
    showError(`Error al registrar tiempo [${err.failed_step || 'work_log'}]: ${err.detail || 'Error'}`);
  }
}

function activateTab(tabId) {
  document.querySelectorAll('.tab-btn').forEach(btn => {
    btn.classList.toggle('active', btn.dataset.tab === tabId);
  });
  document.querySelectorAll('.tab-pane').forEach(pane => {
    pane.style.display = pane.id === tabId ? 'block' : 'none';
  });
}

document.getElementById('loginForm').addEventListener('submit', handleLogin);
document.getElementById('loginPasswordForm')?.addEventListener('submit', handlePasswordLogin);
document.getElementById('loginNfcForm')?.addEventListener('submit', handleNfcLogin);
document.getElementById('formResetRequest')?.addEventListener('submit', handleResetRequest);
document.getElementById('formResetConfirm')?.addEventListener('submit', handleResetConfirm);
document.getElementById('formChangePassword')?.addEventListener('submit', handleChangePassword);

document.querySelectorAll('.login-tab-btn').forEach(btn => {
  btn.addEventListener('click', () => activateLoginTab(btn.dataset.loginTab));
});

document.getElementById('btnToggleResetPanel')?.addEventListener('click', () => {
  const panel = document.getElementById('resetPasswordPanel');
  panel.style.display = panel.style.display === 'none' ? 'block' : 'none';
});

if ('NDEFReader' in window) {
  const btnScan = document.getElementById('btnScanWebNfc');
  if (btnScan) {
    btnScan.style.display = 'block';
    btnScan.addEventListener('click', readWebNfcToken);
  }
}

document.getElementById('btnOpenChangePassword')?.addEventListener('click', () => {
  showError(null, 'changePasswordError');
  document.getElementById('formChangePassword').reset();
  document.getElementById('modalChangePassword').style.display = 'flex';
});

document.getElementById('btnCloseChangePassword')?.addEventListener('click', () => {
  document.getElementById('modalChangePassword').style.display = 'none';
});

document.getElementById('btnLogout').addEventListener('click', () => handleLogout(false));

['mousemove', 'keydown', 'click', 'scroll', 'touchstart'].forEach(evt => {
  document.addEventListener(evt, recordUserActivity, { passive: true });
});

document.getElementById('btnOpenNewTicket').addEventListener('click', () => {
  document.getElementById('modalNewTicket').style.display = 'flex';
});
document.getElementById('btnCloseNewTicket').addEventListener('click', () => {
  document.getElementById('modalNewTicket').style.display = 'none';
});
document.getElementById('ticketForm').addEventListener('submit', createTicket);

document.getElementById('filterSearch').addEventListener('input', renderTicketsTable);
document.getElementById('filterQueue').addEventListener('change', loadTickets);
document.getElementById('filterStatus').addEventListener('change', loadTickets);
document.getElementById('showClosed').addEventListener('change', loadTickets);

document.getElementById('ticketsTableBody').addEventListener('click', (e) => {
  const row = e.target.closest('tr[data-ticket-code]');
  if (row) {
    selectTicket(row.dataset.ticketCode, false);
  }
});

document.querySelectorAll('.tab-btn').forEach(btn => {
  btn.addEventListener('click', () => activateTab(btn.dataset.tab));
});

document.getElementById('bitacoraSections').addEventListener('click', (e) => {
  const btn = e.target.closest('button[data-section-save]');
  if (btn) {
    saveBitacoraSection(btn.dataset.sectionSave, btn.dataset.mode);
  }
});

document.getElementById('quickStatusActions').addEventListener('click', (e) => {
  const btn = e.target.closest('button[data-quick-status]');
  if (btn) {
    changeStatus(btn.dataset.quickStatus);
  }
});

document.getElementById('formChangeStatus').addEventListener('submit', (e) => {
  e.preventDefault();
  changeStatus(
    document.getElementById('manageStatusSelect').value,
    document.getElementById('manageStatusNotes').value || null
  );
  document.getElementById('manageStatusNotes').value = '';
});

document.getElementById('formDelegateTicket').addEventListener('submit', delegateTicket);
document.getElementById('formAddWorkLog').addEventListener('submit', addWorkLog);

checkSession();
