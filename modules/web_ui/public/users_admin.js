let adminUsersCache = [];
let selectedKeysUserUuid = null;
let selectedKeysUsername = '';
let selectedNfcUserUuid = null;
let selectedNfcUsername = '';

function isAdminUser() {
  return Boolean(currentUser && currentUser.role === 'ADMIN');
}

function showUsersModalError(msg) {
  showError(msg, 'usersAdminError');
}

function showGeneratedApiKey(label, apiKey) {
  const box = document.getElementById('usersGeneratedKeyBox');
  if (!box) return;
  if (!apiKey) {
    box.style.display = 'none';
    box.textContent = '';
    return;
  }
  box.textContent = `Nueva API Key (${label}) — cópiala ahora, no volverá a mostrarse: ${apiKey}`;
  box.style.display = 'block';
}

function activateUsersTab(tabId) {
  document.querySelectorAll('.users-tab-btn').forEach(btn => {
    btn.classList.toggle('active', btn.dataset.usersTab === tabId);
  });
  document.querySelectorAll('.users-tab-pane').forEach(pane => {
    pane.style.display = pane.id === tabId ? 'block' : 'none';
  });
}

function resetUserForm() {
  document.getElementById('editUserUuid').value = '';
  document.getElementById('userFormTitle').textContent = 'Nuevo Usuario';
  document.getElementById('userUsername').value = '';
  document.getElementById('userUsername').disabled = false;
  document.getElementById('userDisplayName').value = '';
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

function renderUsersAdminTable() {
  const tbody = document.getElementById('usersAdminTableBody');
  if (!adminUsersCache.length) {
    tbody.innerHTML = '<tr><td colspan="7" class="subtitle">Sin usuarios registrados.</td></tr>';
    return;
  }
  const isAdmin = isAdminUser();
  tbody.innerHTML = adminUsersCache.map(u => {
    const uuid = escapeHtml(u.user_uuid);
    const uname = escapeHtml(u.username);
    const isSelf = currentUser && currentUser.user_uuid === u.user_uuid;
    const isTargetAdmin = u.role === 'ADMIN';
    const canModifyTarget = isAdmin || !isTargetAdmin;

    let actionBtns = '';
    if (canModifyTarget) {
      actionBtns += `<button type="button" class="secondary" data-user-edit="${uuid}">Editar</button> `;
      actionBtns += `<button type="button" class="secondary" data-user-keys="${uuid}" data-user-name="${uname}">Llaves</button> `;
      actionBtns += `<button type="button" class="secondary" data-user-nfc="${uuid}" data-user-name="${uname}">NFC</button> `;
      if (u.is_active) {
        actionBtns += `<button type="button" class="secondary" data-user-reset="${uuid}" data-user-name="${uname}">Reset</button> `;
      }
    }
    if (isAdmin && u.is_locked) {
      actionBtns += `<button type="button" class="btn-primary" data-user-unlock="${uuid}" data-user-name="${uname}">Desbloquear</button> `;
    }
    if (u.is_active && !isSelf) {
      if (isAdmin) {
        actionBtns += `<button type="button" class="secondary" data-user-deactivate="${uuid}" data-user-name="${uname}">Desactivar</button>`;
      } else if (!isTargetAdmin) {
        actionBtns += `<button type="button" class="secondary" data-user-req-del="${uuid}" data-user-name="${uname}">Solicitar baja</button>`;
      }
    }

    const permTag = u.can_manage_users && u.role !== 'ADMIN' ? ' · Gestor' : '';
    const statusLabel = `${u.is_active ? 'Activo' : 'Inactivo'}${u.is_locked ? ' (Bloqueado)' : ''}`;
    return `
      <tr>
        <td><code>${uname}</code></td>
        <td>${escapeHtml(u.display_name)}</td>
        <td><span class="badge">${escapeHtml(u.role)}${permTag}</span></td>
        <td>${escapeHtml(u.manager_display_name || '-')}</td>
        <td>${Number(u.active_keys_count || 0)}</td>
        <td>${statusLabel}</td>
        <td>${actionBtns || '<span class="subtitle">Protegido</span>'}</td>
      </tr>`;
  }).join('');
}

async function loadUsersAdminData() {
  showUsersModalError(null);
  const [usersRes, reqRes] = await Promise.all([
    fetch('/?api=/users'),
    fetch('/?api=/users/deletion-requests')
  ]);
  if (usersRes.status === 401 || reqRes.status === 401) {
    await handleExpiredSession();
    return;
  }
  if (!usersRes.ok) {
    const err = await usersRes.json().catch(() => ({}));
    showUsersModalError(err.detail || 'No se pudo cargar la lista de usuarios.');
    return;
  }
  adminUsersCache = await usersRes.json();
  renderSupervisorSelect();
  renderUsersAdminTable();

  if (reqRes.ok) {
    const requests = await reqRes.json();
    renderDeletionRequests(requests);
  }
}

function renderDeletionRequests(requests) {
  const container = document.getElementById('deletionRequestsList');
  if (!Array.isArray(requests) || !requests.length) {
    container.innerHTML = '<div class="subtitle">No hay solicitudes de baja registradas.</div>';
    return;
  }
  const isAdmin = isAdminUser();
  container.innerHTML = requests.map(r => {
    const reqUuid = escapeHtml(r.request_uuid);
    const decisionControls = (isAdmin && r.status === 'PENDING') ? `
      <div style="margin-top:0.5rem;display:flex;gap:0.5rem;">
        <button type="button" class="btn-primary" data-del-decide="${reqUuid}" data-decision="APPROVED">Aprobar baja</button>
        <button type="button" class="secondary" data-del-decide="${reqUuid}" data-decision="REJECTED">Rechazar</button>
      </div>` : '';
    const reviewedInfo = r.reviewed_by_username
      ? ` · Revisado por <code>${escapeHtml(r.reviewed_by_username)}</code> (${escapeHtml(r.review_notes || 'sin notas')})`
      : '';
    return `
      <div class="log-item">
        <div><strong>${escapeHtml(r.target_display_name)}</strong> (<code>${escapeHtml(r.target_username)}</code>) · <span class="badge">${escapeHtml(r.status)}</span></div>
        <div class="subtitle">Solicitado por <code>${escapeHtml(r.requested_by_username)}</code>${reviewedInfo}</div>
        <div>Motivo: ${escapeHtml(r.reason)}</div>
        ${decisionControls}
      </div>`;
  }).join('');
}

async function submitUserForm(e) {
  e.preventDefault();
  showUsersModalError(null);
  showGeneratedApiKey('', '');
  const editUuid = document.getElementById('editUserUuid').value;
  const managerVal = document.getElementById('userManagerUuid').value;

  let res;
  if (!editUuid) {
    const payload = {
      username: document.getElementById('userUsername').value.trim(),
      display_name: document.getElementById('userDisplayName').value.trim(),
      email: document.getElementById('userEmail').value.trim() || null,
      role: document.getElementById('userRole').value,
      manager_uuid: managerVal || null,
      can_manage_users: isAdminUser() ? document.getElementById('userCanManage').checked : false,
      device_label: document.getElementById('userDeviceLabel').value.trim() || 'default',
      generate_initial_key: true
    };
    res = await fetch('/?api=/users', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'fetch' },
      body: JSON.stringify(payload)
    });
  } else {
    const payload = {
      display_name: document.getElementById('userDisplayName').value.trim(),
      email: document.getElementById('userEmail').value.trim() || null,
      role: document.getElementById('userRole').value,
      manager_uuid: managerVal || null,
      clear_manager: !managerVal
    };
    if (isAdminUser()) {
      payload.can_manage_users = document.getElementById('userCanManage').checked;
    }
    res = await fetch(`/?api=/users/${encodeURIComponent(editUuid)}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'fetch' },
      body: JSON.stringify(payload)
    });
  }

  if (res.status === 401) {
    await handleExpiredSession();
    return;
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    showUsersModalError(data.detail || 'No se pudo guardar el usuario.');
    return;
  }

  if (data.initial_api_key) {
    showGeneratedApiKey(data.username, data.initial_api_key);
  } else {
    showNotice(`Usuario ${data.username} actualizado.`);
  }
  resetUserForm();
  await loadUsersAdminData();
  await loadCatalogs();
}

async function openUserKeys(userUuid, username) {
  selectedKeysUserUuid = userUuid;
  selectedKeysUsername = username;
  document.getElementById('userKeysTitle').textContent = `Credenciales de ${username}`;
  document.getElementById('userKeysPanel').style.display = 'block';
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
  const listEl = document.getElementById('userKeysList');
  listEl.innerHTML = keys.length
    ? keys.map(k => `
        <div class="log-item" style="display:flex;justify-content:space-between;align-items:center;">
          <div>
            <strong>${escapeHtml(k.device_label)}</strong>
            <span class="badge">${k.is_revoked ? 'Revocada' : 'Activa'}</span>
            <span class="subtitle">· ${escapeHtml(k.created_at)}</span>
          </div>
          ${k.is_revoked ? '' : `<button type="button" class="secondary" data-revoke-key="${Number(k.id)}">Revocar</button>`}
        </div>`).join('')
    : '<div class="subtitle">Sin credenciales registradas.</div>';
}

async function createUserApiKey(e) {
  e.preventDefault();
  if (!selectedKeysUserUuid) return;
  showUsersModalError(null);
  const label = document.getElementById('newKeyDeviceLabel').value.trim();
  const res = await fetch(`/?api=/users/${encodeURIComponent(selectedKeysUserUuid)}/keys`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'fetch' },
    body: JSON.stringify({ device_label: label })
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
  showGeneratedApiKey(`${selectedKeysUsername} / ${data.device_label}`, data.api_key);
  await openUserKeys(selectedKeysUserUuid, selectedKeysUsername);
  await loadUsersAdminData();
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
    document.getElementById('userDisplayName').value = u.display_name;
    document.getElementById('userEmail').value = u.email || '';
    document.getElementById('userRole').value = u.role;
    renderSupervisorSelect();
    document.getElementById('userManagerUuid').value = u.manager_uuid || '';
    document.getElementById('userCanManage').checked = Boolean(u.can_manage_users);
    document.getElementById('userDeviceLabelWrap').style.display = 'none';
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
    const res = await fetch(`/?api=/users/${encodeURIComponent(resetBtn.dataset.userReset)}/password-reset-token`, {
      method: 'POST',
      headers: { 'X-Requested-With': 'fetch' }
    });
    if (res.status === 401) {
      await handleExpiredSession();
      return;
    }
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      showUsersModalError(data.detail || 'No se pudo generar el token temporal.');
      return;
    }
    showGeneratedApiKey(`Reset ${data.username}`, data.reset_token);
    return;
  }

  const unlockBtn = e.target.closest('button[data-user-unlock]');
  if (unlockBtn) {
    const res = await fetch(`/?api=/users/${encodeURIComponent(unlockBtn.dataset.userUnlock)}/unlock`, {
      method: 'POST',
      headers: { 'X-Requested-With': 'fetch' }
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
      headers: { 'X-Requested-With': 'fetch' }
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
      body: JSON.stringify({ reason: reason.trim() })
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
    showNotice(`Solicitud de baja enviada al administrador para ${reqBtn.dataset.userName}.`);
    await loadUsersAdminData();
  }
}

document.getElementById('btnOpenUsersAdmin')?.addEventListener('click', async () => {
  showGeneratedApiKey('', '');
  resetUserForm();
  document.getElementById('userKeysPanel').style.display = 'none';
  document.getElementById('userNfcPanel').style.display = 'none';
  activateUsersTab('tabUsersList');
  document.getElementById('modalUsersAdmin').style.display = 'flex';
  await loadUsersAdminData();
});

async function openUserNfcCards(userUuid, username) {
  selectedNfcUserUuid = userUuid;
  selectedNfcUsername = username;
  document.getElementById('userNfcTitle').textContent = `Tarjetas NFC de ${username}`;
  document.getElementById('userNfcPanel').style.display = 'block';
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
  const listEl = document.getElementById('userNfcList');
  listEl.innerHTML = cards.length
    ? cards.map(c => `
        <div class="log-item" style="display:flex;justify-content:space-between;align-items:center;">
          <div>
            <strong>${escapeHtml(c.card_label)}</strong>
            <span class="badge">${c.is_revoked ? 'Revocada' : (c.is_locked ? 'Bloqueada' : 'Activa')}</span>
            <span class="subtitle">· ${escapeHtml(c.created_at)}</span>
          </div>
          ${c.is_revoked ? '' : `<button type="button" class="secondary" data-revoke-nfc="${Number(c.id)}">Revocar</button>`}
        </div>`).join('')
    : '<div class="subtitle">Sin tarjetas NFC registradas.</div>';
}

document.getElementById('btnCloseNfcPanel')?.addEventListener('click', () => {
  document.getElementById('userNfcPanel').style.display = 'none';
  selectedNfcUserUuid = null;
});

document.getElementById('formCreateNfcCard')?.addEventListener('submit', async (e) => {
  e.preventDefault();
  if (!selectedNfcUserUuid) return;
  showUsersModalError(null);
  const res = await fetch(`/?api=/users/${encodeURIComponent(selectedNfcUserUuid)}/nfc-cards`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'fetch' },
    body: JSON.stringify({
      card_label: document.getElementById('newNfcCardLabel').value.trim(),
      pin: document.getElementById('newNfcCardPin').value.trim()
    })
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
  showGeneratedApiKey(`NFC ${selectedNfcUsername} / ${data.card_label}`, data.nfc_token);
  await openUserNfcCards(selectedNfcUserUuid, selectedNfcUsername);
});

document.getElementById('userNfcList')?.addEventListener('click', async (e) => {
  const btn = e.target.closest('button[data-revoke-nfc]');
  if (!btn || !selectedNfcUserUuid) return;
  const res = await fetch(`/?api=/users/${encodeURIComponent(selectedNfcUserUuid)}/nfc-cards/${encodeURIComponent(btn.dataset.revokeNfc)}`, {
    method: 'DELETE',
    headers: { 'X-Requested-With': 'fetch' }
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

document.getElementById('btnCloseUsersAdmin')?.addEventListener('click', () => {
  document.getElementById('modalUsersAdmin').style.display = 'none';
});

document.getElementById('btnResetUserForm')?.addEventListener('click', resetUserForm);
document.getElementById('btnCloseKeysPanel')?.addEventListener('click', () => {
  document.getElementById('userKeysPanel').style.display = 'none';
  selectedKeysUserUuid = null;
});

document.querySelectorAll('.users-tab-btn').forEach(btn => {
  btn.addEventListener('click', () => activateUsersTab(btn.dataset.usersTab));
});

document.getElementById('formUserCreateEdit')?.addEventListener('submit', submitUserForm);
document.getElementById('usersAdminTableBody')?.addEventListener('click', handleUsersTableClick);
document.getElementById('formCreateApiKey')?.addEventListener('submit', createUserApiKey);

document.getElementById('userKeysList')?.addEventListener('click', async (e) => {
  const btn = e.target.closest('button[data-revoke-key]');
  if (!btn || !selectedKeysUserUuid) return;
  const res = await fetch(`/?api=/users/${encodeURIComponent(selectedKeysUserUuid)}/keys/${encodeURIComponent(btn.dataset.revokeKey)}`, {
    method: 'DELETE',
    headers: { 'X-Requested-With': 'fetch' }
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

document.getElementById('deletionRequestsList')?.addEventListener('click', async (e) => {
  const btn = e.target.closest('button[data-del-decide]');
  if (!btn) return;
  const reviewNotes = prompt('Notas de revisión (opcional):') || '';
  const res = await fetch(`/?api=/users/deletion-requests/${encodeURIComponent(btn.dataset.delDecide)}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'fetch' },
    body: JSON.stringify({ decision: btn.dataset.decision, review_notes: reviewNotes.trim() || null })
  });
  if (res.status === 401) {
    await handleExpiredSession();
    return;
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    showUsersModalError(data.detail || 'No se pudo procesar la solicitud.');
    return;
  }
  showNotice(`Solicitud marcada como ${data.status}.`);
  await loadUsersAdminData();
  await loadCatalogs();
});
