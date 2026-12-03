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
