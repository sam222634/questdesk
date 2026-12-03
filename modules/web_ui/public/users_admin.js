let adminUsersCache = [];
let selectedKeysUserUuid = null;
let selectedKeysUsername = '';
let selectedNfcUserUuid = null;
let selectedNfcUsername = '';
let lastGeneratedSecretValue = '';

function isAdminUser() {
  return Boolean(currentUser && currentUser.role === 'ADMIN');
}

function showUsersModalError(msg) {
  showError(msg, 'usersAdminError');
}

function showGeneratedSecret(label, value, copyValue = '') {
  const box = document.getElementById('usersGeneratedKeyBox');
  const textEl = document.getElementById('usersGeneratedKeyText');
  const copyBtn = document.getElementById('btnCopyGeneratedSecret');
  if (!box || !textEl) return;

  if (!value) {
    lastGeneratedSecretValue = '';
    box.style.display = 'none';
    textEl.textContent = '';
    return;
  }

  lastGeneratedSecretValue = copyValue || value;
  textEl.textContent = `${label}: ${value}`;
  if (copyBtn) copyBtn.textContent = 'Copiar valor generado';
  box.style.display = 'block';
}

function activateUsersTab(tabId) {
  document.querySelectorAll('.users-tab-btn').forEach(btn => {
    btn.classList.toggle('on', btn.dataset.usersTab === tabId);
  });
  document.querySelectorAll('.users-tab-pane').forEach(pane => {
    pane.style.display = pane.id === tabId ? 'grid' : 'none';
  });
}

function resetUserForm() {
  document.getElementById('editUserUuid').value = '';
  document.getElementById('userFormTitle').textContent = 'Nuevo usuario';
  document.getElementById('userUsername').value = '';
  document.getElementById('userUsername').disabled = false;
  document.getElementById('userFirstName').value = '';
  document.getElementById('userLastName').value = '';
  document.getElementById('userEmail').value = '';
  document.getElementById('userRole').value = 'AGENT';
  document.getElementById('userManagerUuid').value = '';
  document.getElementById('userDeviceLabel').value = 'pc_principal';
  document.getElementById('userDeviceLabelWrap').style.display = 'block';
  document.getElementById('userCanManage').checked = false;

  const isAdmin = isAdminUser();
  const adminOpt = document.querySelector('#userRole option[value="ADMIN"]');
  if (adminOpt) adminOpt.disabled = !isAdmin;
  document.getElementById('userCanManageWrap').style.display = isAdmin ? 'flex' : 'none';
}

function renderSupervisorSelect() {
  const select = document.getElementById('userManagerUuid');
  const editingUuid = document.getElementById('editUserUuid').value;
  const currentVal = select.value;
  const activeUsers = adminUsersCache.filter(u => u.is_active && u.user_uuid !== editingUuid);
  select.innerHTML = '<option value="">Sin supervisor</option>' +
    activeUsers.map(u => `<option value="${escapeHtml(u.user_uuid)}">${escapeHtml(u.display_name)} (${escapeHtml(u.role)})</option>`).join('');
  if (currentVal && activeUsers.some(u => u.user_uuid === currentVal)) {
    select.value = currentVal;
  }
}

function openUserFormModal() {
  showError(null, 'userModalFormError');
  document.getElementById('modalUserForm').style.display = 'grid';
}

function closeUserFormModal() {
  showError(null, 'userModalFormError');
  document.getElementById('modalUserForm').style.display = 'none';
}

function renderUsersAdminTable() {
  const tbody = document.getElementById('usersAdminTableBody');
  const cardsGrid = document.getElementById('usersCardsGrid');
  if (!adminUsersCache.length) {
    tbody.innerHTML = '<tr><td colspan="7" class="mut">Sin usuarios registrados.</td></tr>';
    if (cardsGrid) cardsGrid.innerHTML = '<div class="card pad mut">Sin usuarios registrados.</div>';
    return;
  }
  const isAdmin = isAdminUser();
  const cardsHtml = [];
  tbody.innerHTML = adminUsersCache.map(u => {
    const uuid = escapeHtml(u.user_uuid);
    const uname = escapeHtml(u.username);
    const fullName = `${u.first_name || ''} ${u.last_name || ''}`.trim() || u.display_name;
    const isSelf = currentUser && currentUser.user_uuid === u.user_uuid;
    const isTargetAdmin = u.role === 'ADMIN';
    const canModifyTarget = isAdmin || !isTargetAdmin;

    let actionBtns = '';
    if (canModifyTarget) {
      actionBtns += `<button type="button" data-user-edit="${uuid}">Editar</button> `;
      actionBtns += `<button type="button" data-user-keys="${uuid}" data-user-name="${uname}">Llaves</button> `;
      actionBtns += `<button type="button" data-user-nfc="${uuid}" data-user-name="${uname}">NFC</button> `;
      if (u.is_active) {
        actionBtns += `<button type="button" data-user-reset="${uuid}" data-user-name="${uname}">Enlace</button> `;
      }
    }
    if (isAdmin && u.is_locked) {
      actionBtns += `<button type="button" class="pri" data-user-unlock="${uuid}" data-user-name="${uname}">Desbloquear</button> `;
    }
    if (u.is_active && !isSelf) {
      if (isAdmin) {
        actionBtns += `<button type="button" class="dng" data-user-deactivate="${uuid}" data-user-name="${uname}">Desactivar</button>`;
      } else if (!isTargetAdmin) {
        actionBtns += `<button type="button" class="dng" data-user-req-del="${uuid}" data-user-name="${uname}">Solicitar baja</button>`;
      }
    }

    const permTag = u.can_manage_users && u.role !== 'ADMIN' ? ' · Gestor' : '';
    const statusBadge = u.is_locked
      ? '<span class="badge b-BLOCKED">Bloqueado</span>'
      : (u.is_active ? '<span class="badge b-RESOLVED">Activo</span>' : '<span class="badge">Inactivo</span>');

    cardsHtml.push(`
      <article class="item-card">
        <div class="row">
          <strong>${escapeHtml(fullName)}</strong>
          <span class="sp"></span>
          ${statusBadge}
        </div>
        <div class="row sm mut">
          <span class="mono">@${uname}</span>
          <span>·</span>
          <span class="badge">${escapeHtml(u.role)}${permTag}</span>
          <span>·</span>
          <span class="mono">${Number(u.active_keys_count || 0)} llaves</span>
        </div>
        ${u.email ? `<div class="sm mut">${escapeHtml(u.email)}</div>` : ''}
        <div class="sm mut">Supervisor: ${escapeHtml(u.manager_display_name || '-')}</div>
        <div class="row" style="gap:6px;margin-top:4px;">${actionBtns || '<span class="mut sm">Protegido</span>'}</div>
      </article>`);

    return `
      <tr>
        <td class="mono">${uname}</td>
        <td>
          <div>${escapeHtml(fullName)}</div>
          <div class="mut sm">${escapeHtml(u.email || '')}</div>
        </td>
        <td><span class="badge">${escapeHtml(u.role)}${permTag}</span></td>
        <td>${escapeHtml(u.manager_display_name || '-')}</td>
        <td class="mono">${Number(u.active_keys_count || 0)}</td>
        <td>${statusBadge}</td>
        <td><div class="row" style="gap:6px;">${actionBtns || '<span class="mut sm">Protegido</span>'}</div></td>
      </tr>`;
  }).join('');

  if (cardsGrid) {
    cardsGrid.innerHTML = cardsHtml.join('');
  }
}

function renderDeletionRequests(requests) {
  const container = document.getElementById('deletionRequestsList');
  if (!Array.isArray(requests) || !requests.length) {
    container.innerHTML = '<div class="mut sm">No hay solicitudes de baja registradas.</div>';
    return;
  }
  const isAdmin = isAdminUser();
  container.innerHTML = requests.map(r => {
    const reqUuid = escapeHtml(r.request_uuid);
    const decisionControls = (isAdmin && r.status === 'PENDING') ? `
      <div class="row" style="margin-top:8px;">
        <button type="button" class="dng" data-del-decide="${reqUuid}" data-decision="APPROVED">Aprobar baja</button>
        <button type="button" data-del-decide="${reqUuid}" data-decision="REJECTED">Rechazar</button>
      </div>` : '';
    const reviewedInfo = r.reviewed_by_username
      ? ` · Revisado por ${escapeHtml(r.reviewed_by_username)} (${escapeHtml(r.review_notes || 'sin notas')})`
      : '';
    return `
      <div class="log-item">
        <div><strong>${escapeHtml(r.target_display_name)}</strong> (<span class="mono">${escapeHtml(r.target_username)}</span>) · <span class="badge b-${escapeHtml(r.status)}">${escapeHtml(r.status)}</span></div>
        <div class="mut sm">Solicitado por ${escapeHtml(r.requested_by_username)}${reviewedInfo}</div>
        <div>Motivo: ${escapeHtml(r.reason)}</div>
        ${decisionControls}
      </div>`;
  }).join('');
}

function renderRecoveryRequests(requests) {
  const container = document.getElementById('recoveryRequestsList');
  if (!container) return;
  if (!Array.isArray(requests) || !requests.length) {
    container.innerHTML = '<div class="mut sm">No hay solicitudes de recuperación registradas.</div>';
    return;
  }
  container.innerHTML = requests.map(r => {
    const reqUuid = escapeHtml(r.request_uuid);
    const fullName = `${r.requested_first_name || ''} ${r.requested_last_name || ''}`.trim();
    const matchInfo = r.matched_username
      ? `Coincidencia: ${escapeHtml(r.matched_display_name || r.matched_username)} (${escapeHtml(r.matched_username)})`
      : 'Sin coincidencia automática';
    const issueBtn = (r.status === 'PENDING' && r.matched_user_uuid)
      ? `<button type="button" class="pri" data-rec-issue="${escapeHtml(r.matched_user_uuid)}" data-rec-ctype="${escapeHtml(r.credential_type)}">Generar enlace (${escapeHtml(r.credential_type)})</button>`
      : '';
    const decisionControls = r.status === 'PENDING' ? `
      <div class="row" style="margin-top:8px;">
        ${issueBtn}
        <button type="button" data-rec-decide="${reqUuid}" data-decision="RESOLVED">Marcar resuelta</button>
        <button type="button" class="dng" data-rec-decide="${reqUuid}" data-decision="REJECTED">Rechazar</button>
      </div>` : '';
    const reviewedInfo = r.reviewed_by_username
      ? ` · Atendido por ${escapeHtml(r.reviewed_by_username)} (${escapeHtml(r.review_notes || 'sin notas')})`
      : '';
    return `
      <div class="log-item">
        <div>
          <strong>${escapeHtml(fullName)}</strong>
          ${r.requested_username ? `(<span class="mono">${escapeHtml(r.requested_username)}</span>)` : ''}
          · <span class="badge">${escapeHtml(r.credential_type)}</span>
          <span class="badge b-${escapeHtml(r.status)}">${escapeHtml(r.status)}</span>
        </div>
        <div class="mut sm">${matchInfo}${reviewedInfo}</div>
        ${r.notes ? `<div class="sm">Notas: ${escapeHtml(r.notes)}</div>` : ''}
        ${decisionControls}
      </div>`;
  }).join('');
}

async function loadUsersAdminData() {
  showUsersModalError(null);
  const isAdmin = isAdminUser();
  const recoveryTabBtn = document.getElementById('btnTabUsersRecovery');
  if (recoveryTabBtn) recoveryTabBtn.style.display = isAdmin ? '' : 'none';

  const requestsToFetch = [
    fetch('/?api=/users'),
    fetch('/?api=/users/deletion-requests'),
  ];
  if (isAdmin) {
    requestsToFetch.push(fetch('/?api=/users/recovery-requests'));
  }

  const responses = await Promise.all(requestsToFetch);
  if (responses.some(r => r.status === 401)) {
    await handleExpiredSession();
    return;
  }

  const [usersRes, delRes, recRes] = responses;
  if (!usersRes.ok) {
    const err = await usersRes.json().catch(() => ({}));
    showUsersModalError(err.detail || 'No se pudo cargar la lista de usuarios.');
    return;
  }
  adminUsersCache = await usersRes.json();
  renderSupervisorSelect();
  renderUsersAdminTable();

  let delList = [];
  let recList = [];
  if (delRes.ok) {
    delList = await delRes.json();
    renderDeletionRequests(delList);
  }
  if (recRes && recRes.ok) {
    recList = await recRes.json();
    renderRecoveryRequests(recList);
  }
  const delPending = Array.isArray(delList) ? delList.filter(r => r.status === 'PENDING').length : 0;
  const recPending = Array.isArray(recList) ? recList.filter(r => r.status === 'PENDING').length : 0;
  const canManage = isAdmin || Boolean(currentUser && currentUser.can_manage_users === true);
  setPendingCountBadges(delPending, recPending, canManage, isAdmin);
}

async function submitUserForm(e) {
  e.preventDefault();
  showError(null, 'userModalFormError');
  showGeneratedSecret('', '');

  const editUuid = document.getElementById('editUserUuid').value;
  const managerVal = document.getElementById('userManagerUuid').value;
  const firstName = document.getElementById('userFirstName').value.trim();
  const lastName = document.getElementById('userLastName').value.trim();

  let res;
  if (!editUuid) {
    const payload = {
      username: document.getElementById('userUsername').value.trim(),
      first_name: firstName,
      last_name: lastName,
      display_name: `${firstName} ${lastName}`.trim(),
      email: document.getElementById('userEmail').value.trim() || null,
      role: document.getElementById('userRole').value,
      manager_uuid: managerVal || null,
      can_manage_users: isAdminUser() ? document.getElementById('userCanManage').checked : false,
      device_label: document.getElementById('userDeviceLabel').value.trim() || 'default',
      generate_initial_key: true,
    };
    res = await fetch('/?api=/users', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'fetch' },
      body: JSON.stringify(payload),
    });
  } else {
    const payload = {
      first_name: firstName,
      last_name: lastName,
      display_name: `${firstName} ${lastName}`.trim(),
      email: document.getElementById('userEmail').value.trim() || null,
      role: document.getElementById('userRole').value,
      manager_uuid: managerVal || null,
      clear_manager: !managerVal,
    };
    if (isAdminUser()) {
      payload.can_manage_users = document.getElementById('userCanManage').checked;
    }
    res = await fetch(`/?api=/users/${encodeURIComponent(editUuid)}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'fetch' },
      body: JSON.stringify(payload),
    });
  }

  if (res.status === 401) {
    await handleExpiredSession();
    return;
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    showError(data.detail || 'No se pudo guardar el usuario.', 'userModalFormError');
    return;
  }

  closeUserFormModal();
  if (data.initial_api_key) {
    showGeneratedSecret(`API Key inicial (${data.username}) — cópiala ahora`, data.initial_api_key);
  } else {
    showNotice(`Usuario ${data.username} guardado.`);
  }
  resetUserForm();
  await loadUsersAdminData();
  await loadCatalogs();
}

async function issueRecoveryLink(userUuid, credentialType = 'PASSWORD') {
  const res = await fetch(`/?api=/users/${encodeURIComponent(userUuid)}/password-reset-token`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'fetch' },
    body: JSON.stringify({ credential_type: credentialType }),
  });
  if (res.status === 401) {
    await handleExpiredSession();
    return;
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    showUsersModalError(data.detail || 'No se pudo generar el enlace de recuperación.');
    return;
  }
  const url = data.recovery_url || data.reset_token;
  showGeneratedSecret(`Enlace de recuperación (${data.username} · ${data.credential_type})`, url, url);
}

async function openUserKeys(userUuid, username) {
  selectedKeysUserUuid = userUuid;
  selectedKeysUsername = username;
  document.getElementById('userKeysTitle').textContent = `API Keys · ${username}`;
  document.getElementById('modalUserKeys').style.display = 'grid';
  showUsersModalError(null);

  const res = await fetch(`/?api=/users/${encodeURIComponent(userUuid)}/keys`);
  if (res.status === 401) {
    await handleExpiredSession();
    return;
  }
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    showUsersModalError(err.detail || 'No se pudieron consultar las credenciales.');
    return;
  }
  const keys = await res.json();
  document.getElementById('userKeysList').innerHTML = keys.length
    ? keys.map(k => `
        <div class="log-item row">
          <div>
            <strong>${escapeHtml(k.device_label)}</strong>
            <span class="badge">${k.is_revoked ? 'Revocada' : 'Activa'}</span>
            <div class="mut sm">${escapeHtml(k.created_at)}</div>
          </div>
          <span class="sp"></span>
          ${k.is_revoked ? '' : `<button type="button" class="dng" data-revoke-key="${Number(k.id)}">Revocar</button>`}
        </div>`).join('')
    : '<div class="mut sm">Sin API Keys registradas.</div>';
}

async function openUserNfcCards(userUuid, username) {
  selectedNfcUserUuid = userUuid;
  selectedNfcUsername = username;
  document.getElementById('userNfcTitle').textContent = `Tarjetas NFC · ${username}`;
  document.getElementById('modalUserNfc').style.display = 'grid';
  showUsersModalError(null);

  const res = await fetch(`/?api=/users/${encodeURIComponent(userUuid)}/nfc-cards`);
  if (res.status === 401) {
    await handleExpiredSession();
    return;
  }
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    showUsersModalError(err.detail || 'No se pudieron consultar las tarjetas NFC.');
    return;
  }
  const cards = await res.json();
  document.getElementById('userNfcList').innerHTML = cards.length
    ? cards.map(c => `
        <div class="log-item row">
          <div>
            <strong>${escapeHtml(c.card_label)}</strong>
            <span class="badge">${c.is_revoked ? 'Revocada' : (c.is_locked ? 'Bloqueada' : 'Activa')}</span>
            <div class="mut sm">${escapeHtml(c.created_at)}</div>
          </div>
          <span class="sp"></span>
          ${c.is_revoked ? '' : `<button type="button" class="dng" data-revoke-nfc="${Number(c.id)}">Revocar</button>`}
        </div>`).join('')
    : '<div class="mut sm">Sin tarjetas NFC registradas.</div>';
}

async function handleUsersTableClick(e) {
  const editBtn = e.target.closest('button[data-user-edit]');
  if (editBtn) {
    const u = adminUsersCache.find(x => x.user_uuid === editBtn.dataset.userEdit);
    if (!u) return;
    document.getElementById('editUserUuid').value = u.user_uuid;
    document.getElementById('userFormTitle').textContent = `Editar usuario: ${u.username}`;
    document.getElementById('userUsername').value = u.username;
    document.getElementById('userUsername').disabled = true;
    document.getElementById('userFirstName').value = u.first_name || '';
    document.getElementById('userLastName').value = u.last_name || '';
    document.getElementById('userEmail').value = u.email || '';
    document.getElementById('userRole').value = u.role;
    renderSupervisorSelect();
    document.getElementById('userManagerUuid').value = u.manager_uuid || '';
    document.getElementById('userCanManage').checked = Boolean(u.can_manage_users);
    document.getElementById('userDeviceLabelWrap').style.display = 'none';
    openUserFormModal();
    return;
  }

  const keysBtn = e.target.closest('button[data-user-keys]');
  if (keysBtn) {
    await openUserKeys(keysBtn.dataset.userKeys, keysBtn.dataset.userName);
    return;
  }

  const nfcBtn = e.target.closest('button[data-user-nfc]');
  if (nfcBtn) {
    await openUserNfcCards(nfcBtn.dataset.userNfc, nfcBtn.dataset.userName);
    return;
  }

  const resetBtn = e.target.closest('button[data-user-reset]');
  if (resetBtn) {
    const ctype = document.getElementById('directoryResetType')?.value || 'PASSWORD';
    await issueRecoveryLink(resetBtn.dataset.userReset, ctype);
    return;
  }

  const unlockBtn = e.target.closest('button[data-user-unlock]');
  if (unlockBtn) {
    const res = await fetch(`/?api=/users/${encodeURIComponent(unlockBtn.dataset.userUnlock)}/unlock`, {
      method: 'POST',
      headers: { 'X-Requested-With': 'fetch' },
    });
    if (res.status === 401) {
      await handleExpiredSession();
      return;
    }
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      showUsersModalError(data.detail || 'No se pudo desbloquear el usuario.');
      return;
    }
    showNotice(`Acceso desbloqueado para ${unlockBtn.dataset.userName}.`);
    await loadUsersAdminData();
    return;
  }

  const deactBtn = e.target.closest('button[data-user-deactivate]');
  if (deactBtn) {
    if (!confirm(`¿Desactivar al usuario ${deactBtn.dataset.userName} y revocar todas sus llaves?`)) return;
    const res = await fetch(`/?api=/users/${encodeURIComponent(deactBtn.dataset.userDeactivate)}`, {
      method: 'DELETE',
      headers: { 'X-Requested-With': 'fetch' },
    });
    if (res.status === 401) {
      await handleExpiredSession();
      return;
    }
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      showUsersModalError(data.detail || 'No se pudo desactivar el usuario.');
      return;
    }
    showNotice(`Usuario ${deactBtn.dataset.userName} desactivado.`);
    await loadUsersAdminData();
    await loadCatalogs();
    return;
  }

  const reqBtn = e.target.closest('button[data-user-req-del]');
  if (reqBtn) {
    const reason = prompt(`Motivo para solicitar la baja de ${reqBtn.dataset.userName}:`);
    if (!reason || reason.trim().length < 5) {
      if (reason !== null) showUsersModalError('El motivo debe tener al menos 5 caracteres.');
      return;
    }
    const res = await fetch(`/?api=/users/${encodeURIComponent(reqBtn.dataset.userReqDel)}/deletion-requests`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'fetch' },
      body: JSON.stringify({ reason: reason.trim() }),
    });
    if (res.status === 401) {
      await handleExpiredSession();
      return;
    }
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      showUsersModalError(data.detail || 'No se pudo enviar la solicitud de baja.');
      return;
    }
    showNotice(`Solicitud de baja enviada para ${reqBtn.dataset.userName}.`);
    await loadUsersAdminData();
  }
}

document.getElementById('btnCopyGeneratedSecret')?.addEventListener('click', async () => {
  if (!lastGeneratedSecretValue || !navigator.clipboard) return;
  try {
    await navigator.clipboard.writeText(lastGeneratedSecretValue);
    document.getElementById('btnCopyGeneratedSecret').textContent = 'Valor copiado';
  } catch (err) {
    console.warn('No se pudo copiar el valor generado:', err);
  }
});

document.getElementById('btnOpenNewUser')?.addEventListener('click', () => {
  resetUserForm();
  openUserFormModal();
});
document.getElementById('btnCloseUserForm')?.addEventListener('click', closeUserFormModal);
document.getElementById('btnCancelUserForm')?.addEventListener('click', closeUserFormModal);
document.getElementById('btnCloseKeysPanel')?.addEventListener('click', () => {
  document.getElementById('modalUserKeys').style.display = 'none';
  selectedKeysUserUuid = null;
});
document.getElementById('btnCloseNfcPanel')?.addEventListener('click', () => {
  document.getElementById('modalUserNfc').style.display = 'none';
  selectedNfcUserUuid = null;
});

document.querySelectorAll('.users-tab-btn').forEach(btn => {
  btn.addEventListener('click', () => activateUsersTab(btn.dataset.usersTab));
});

document.getElementById('formUserCreateEdit')?.addEventListener('submit', submitUserForm);
document.getElementById('usersAdminTableBody')?.addEventListener('click', handleUsersTableClick);
document.getElementById('usersCardsGrid')?.addEventListener('click', handleUsersTableClick);

document.getElementById('formCreateApiKey')?.addEventListener('submit', async (e) => {
  e.preventDefault();
  if (!selectedKeysUserUuid) return;
  const label = document.getElementById('newKeyDeviceLabel').value.trim();
  const res = await fetch(`/?api=/users/${encodeURIComponent(selectedKeysUserUuid)}/keys`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'fetch' },
    body: JSON.stringify({ device_label: label }),
  });
  if (res.status === 401) {
    await handleExpiredSession();
    return;
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    showUsersModalError(data.detail || 'No se pudo generar la credencial.');
    return;
  }
  document.getElementById('newKeyDeviceLabel').value = '';
  showGeneratedSecret(`API Key (${selectedKeysUsername} / ${data.device_label})`, data.api_key);
  await openUserKeys(selectedKeysUserUuid, selectedKeysUsername);
  await loadUsersAdminData();
});

document.getElementById('userKeysList')?.addEventListener('click', async (e) => {
  const btn = e.target.closest('button[data-revoke-key]');
  if (!btn || !selectedKeysUserUuid) return;
  const res = await fetch(`/?api=/users/${encodeURIComponent(selectedKeysUserUuid)}/keys/${encodeURIComponent(btn.dataset.revokeKey)}`, {
    method: 'DELETE',
    headers: { 'X-Requested-With': 'fetch' },
  });
  if (res.status === 401) {
    await handleExpiredSession();
    return;
  }
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    showUsersModalError(err.detail || 'No se pudo revocar la credencial.');
    return;
  }
  showNotice('Credencial revocada.');
  await openUserKeys(selectedKeysUserUuid, selectedKeysUsername);
  await loadUsersAdminData();
});

document.getElementById('formCreateNfcCard')?.addEventListener('submit', async (e) => {
  e.preventDefault();
  if (!selectedNfcUserUuid) return;
  const res = await fetch(`/?api=/users/${encodeURIComponent(selectedNfcUserUuid)}/nfc-cards`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'fetch' },
    body: JSON.stringify({
      card_label: document.getElementById('newNfcCardLabel').value.trim(),
      pin: document.getElementById('newNfcCardPin').value.trim(),
    }),
  });
  if (res.status === 401) {
    await handleExpiredSession();
    return;
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    showUsersModalError(data.detail || 'No se pudo emitir la tarjeta NFC.');
    return;
  }
  document.getElementById('newNfcCardPin').value = '';
  showGeneratedSecret(`Token NFC (${selectedNfcUsername} / ${data.card_label})`, data.nfc_token);
  await openUserNfcCards(selectedNfcUserUuid, selectedNfcUsername);
});

document.getElementById('userNfcList')?.addEventListener('click', async (e) => {
  const btn = e.target.closest('button[data-revoke-nfc]');
  if (!btn || !selectedNfcUserUuid) return;
  const res = await fetch(`/?api=/users/${encodeURIComponent(selectedNfcUserUuid)}/nfc-cards/${encodeURIComponent(btn.dataset.revokeNfc)}`, {
    method: 'DELETE',
    headers: { 'X-Requested-With': 'fetch' },
  });
  if (res.status === 401) {
    await handleExpiredSession();
    return;
  }
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    showUsersModalError(err.detail || 'No se pudo revocar la tarjeta NFC.');
    return;
  }
  showNotice('Tarjeta NFC revocada.');
  await openUserNfcCards(selectedNfcUserUuid, selectedNfcUsername);
  await loadUsersAdminData();
});

document.getElementById('deletionRequestsList')?.addEventListener('click', async (e) => {
  const btn = e.target.closest('button[data-del-decide]');
  if (!btn) return;
  const reviewNotes = prompt('Notas de revisión (opcional):') || '';
  const res = await fetch(`/?api=/users/deletion-requests/${encodeURIComponent(btn.dataset.delDecide)}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'fetch' },
    body: JSON.stringify({ decision: btn.dataset.decision, review_notes: reviewNotes.trim() || null }),
  });
  if (res.status === 401) {
    await handleExpiredSession();
    return;
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    showUsersModalError(data.detail || 'No se pudo procesar la solicitud de baja.');
    return;
  }
  showNotice(`Solicitud de baja marcada como ${data.status}.`);
  await loadUsersAdminData();
  await loadCatalogs();
});

document.getElementById('recoveryRequestsList')?.addEventListener('click', async (e) => {
  const issueBtn = e.target.closest('button[data-rec-issue]');
  if (issueBtn) {
    await issueRecoveryLink(issueBtn.dataset.recIssue, issueBtn.dataset.recCtype || 'PASSWORD');
    return;
  }

  const decBtn = e.target.closest('button[data-rec-decide]');
  if (!decBtn) return;
  const reviewNotes = prompt('Notas de atención (opcional):') || '';
  const res = await fetch(`/?api=/users/recovery-requests/${encodeURIComponent(decBtn.dataset.recDecide)}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'fetch' },
    body: JSON.stringify({ decision: decBtn.dataset.decision, review_notes: reviewNotes.trim() || null }),
  });
  if (res.status === 401) {
    await handleExpiredSession();
    return;
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    showUsersModalError(data.detail || 'No se pudo procesar la solicitud de recuperación.');
    return;
  }
  showNotice(`Solicitud de recuperación marcada como ${data.status}.`);
  await loadUsersAdminData();
});
