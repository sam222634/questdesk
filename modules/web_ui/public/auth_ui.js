let activeRecoveryType = 'PASSWORD';
let activeRecoveryToken = '';
let activeValidatedCredentialType = '';

const RECOVERY_META = {
  PASSWORD: {
    title: 'Recuperar contraseña',
    subtitle: 'Ingresa tu correo registrado para recibir un enlace de restablecimiento de contraseña.',
  },
  NFC_PIN: {
    title: 'Recuperar PIN NFC',
    subtitle: 'Ingresa tu correo registrado para recibir un enlace de actualización de PIN de tus tarjetas NFC activas.',
  },
  API_KEY: {
    title: 'Recuperar API Key',
    subtitle: 'Ingresa tu correo registrado para recibir un enlace de emisión de una nueva API Key.',
  },
};

function getRecoverTokenFromUrl() {
  return new URLSearchParams(window.location.search).get('recover_token') || '';
}

function clearRecoverTokenFromUrl() {
  if (!window.location.search.includes('recover_token')) return;
  const cleanUrl = window.location.pathname;
  window.history.replaceState({}, '', cleanUrl);
}

function showRecoveryNotice(boxId, msg) {
  const box = document.getElementById(boxId);
  if (!box) return;
  if (!msg) {
    box.style.display = 'none';
    box.textContent = '';
    return;
  }
  box.textContent = msg;
  box.style.display = 'block';
}

function activateLoginTab(tabId) {
  document.querySelectorAll('.login-tab-btn').forEach(btn => {
    btn.classList.toggle('on', btn.dataset.loginTab === tabId);
  });
  document.querySelectorAll('.login-tab-pane').forEach(pane => {
    pane.style.display = pane.id === tabId ? 'block' : 'none';
  });
}

function openRecoveryRequestScreen(credentialType) {
  activeRecoveryType = RECOVERY_META[credentialType] ? credentialType : 'PASSWORD';
  const meta = RECOVERY_META[activeRecoveryType];
  document.getElementById('recoveryRequestTitle').textContent = meta.title;
  document.getElementById('recoveryRequestSubtitle').textContent = meta.subtitle;

  showError(null, 'recoveryRequestError');
  showRecoveryNotice('recoveryRequestNotice', null);
  document.getElementById('formRecoveryAdmin')?.reset();
  const details = document.getElementById('recoveryAdminDetails');
  if (details) details.open = false;

  const loginUserVal = (document.getElementById('loginUsername')?.value || '').trim();
  const emailInput = document.getElementById('recoveryEmailInput');
  if (emailInput) {
    emailInput.value = loginUserVal.includes('@') ? loginUserVal : '';
  }

  document.getElementById('loginScreen').style.display = 'none';
  document.getElementById('recoveryConfirmScreen').style.display = 'none';
  document.getElementById('recoveryRequestScreen').style.display = 'grid';
}

function returnToLoginScreen() {
  clearRecoverTokenFromUrl();
  document.getElementById('recoveryRequestScreen').style.display = 'none';
  document.getElementById('recoveryConfirmScreen').style.display = 'none';
  document.getElementById('loginScreen').style.display = 'grid';
  showError(null, 'loginError');
  showRecoveryNotice('loginNotice', null);
}

function toggleRecoveryConfirmFields(credentialType) {
  const pwdGroup = document.getElementById('recPwdFields');
  const pinGroup = document.getElementById('recPinFields');
  const keyGroup = document.getElementById('recKeyFields');

  const newPwd = document.getElementById('recConfirmNewPassword');
  const repPwd = document.getElementById('recConfirmRepeatPassword');
  const newPin = document.getElementById('recConfirmNewPin');
  const repPin = document.getElementById('recConfirmRepeatPin');

  pwdGroup.style.display = credentialType === 'PASSWORD' ? 'block' : 'none';
  pinGroup.style.display = credentialType === 'NFC_PIN' ? 'block' : 'none';
  keyGroup.style.display = credentialType === 'API_KEY' ? 'block' : 'none';

  newPwd.required = credentialType === 'PASSWORD';
  repPwd.required = credentialType === 'PASSWORD';
  newPin.required = credentialType === 'NFC_PIN';
  repPin.required = credentialType === 'NFC_PIN';

  const submitBtn = document.getElementById('btnRecoveryConfirmSubmit');
  if (credentialType === 'API_KEY') {
    submitBtn.textContent = 'Generar nueva API Key';
  } else if (credentialType === 'NFC_PIN') {
    submitBtn.textContent = 'Actualizar PIN NFC';
  } else {
    submitBtn.textContent = 'Actualizar contraseña';
  }
}

async function initRecoveryConfirmView(token) {
  activeRecoveryToken = token;
  activeValidatedCredentialType = '';

  document.getElementById('loginScreen').style.display = 'none';
  document.getElementById('recoveryRequestScreen').style.display = 'none';
  document.getElementById('recoveryConfirmScreen').style.display = 'grid';
  document.getElementById('formRecoveryConfirm').style.display = 'none';
  document.getElementById('recConfirmApiKeyBox').style.display = 'none';
  showError(null, 'recoveryConfirmError');
  showRecoveryNotice('recoveryConfirmNotice', null);

  const statusEl = document.getElementById('recoveryValidateStatus');
  statusEl.textContent = 'Validando enlace de recuperación...';

  const res = await fetch('/?auth=recovery-validate', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'fetch' },
    body: JSON.stringify({ token }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.valid) {
    statusEl.textContent = 'No se pudo validar el enlace.';
    showError(data.detail || 'El enlace de recuperación es inválido, ya fue usado o expiró.', 'recoveryConfirmError');
    return;
  }

  activeValidatedCredentialType = data.credential_type;
  const meta = RECOVERY_META[activeValidatedCredentialType] || RECOVERY_META.PASSWORD;
  document.getElementById('recoveryConfirmTitle').textContent = meta.title;
  statusEl.textContent = `Cuenta verificada: ${data.display_name || 'Usuario'}.`;

  toggleRecoveryConfirmFields(activeValidatedCredentialType);
  document.getElementById('formRecoveryConfirm').reset();
  if (activeValidatedCredentialType === 'API_KEY') {
    document.getElementById('recConfirmDeviceLabel').value = 'web_recuperada';
  }
  document.getElementById('formRecoveryConfirm').style.display = 'block';
}

async function handleRecoveryEmailSubmit(e) {
  e.preventDefault();
  showError(null, 'recoveryRequestError');
  showRecoveryNotice('recoveryRequestNotice', null);

  const email = document.getElementById('recoveryEmailInput').value.trim();
  const res = await fetch('/?auth=recovery-request', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'fetch' },
    body: JSON.stringify({ email, credential_type: activeRecoveryType }),
  });
  const data = await res.json().catch(() => ({}));
  if (res.ok) {
    showRecoveryNotice(
      'recoveryRequestNotice',
      data.detail || 'Si el correo corresponde a una cuenta activa, recibirás un enlace de recuperación.'
    );
  } else {
    showError(data.detail || 'No se pudo procesar la solicitud de recuperación.', 'recoveryRequestError');
  }
}

async function handleRecoveryAdminSubmit(e) {
  e.preventDefault();
  showError(null, 'recoveryRequestError');
  showRecoveryNotice('recoveryRequestNotice', null);

  const payload = {
    first_name: document.getElementById('recAdminFirstName').value.trim(),
    last_name: document.getElementById('recAdminLastName').value.trim(),
    username: document.getElementById('recAdminUsername').value.trim() || null,
    credential_type: activeRecoveryType,
    notes: document.getElementById('recAdminNotes').value.trim() || null,
  };

  const res = await fetch('/?auth=recovery-admin-request', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'fetch' },
    body: JSON.stringify(payload),
  });
  const data = await res.json().catch(() => ({}));
  if (res.ok) {
    document.getElementById('formRecoveryAdmin').reset();
    showRecoveryNotice('recoveryRequestNotice', data.detail || 'Tu solicitud fue enviada al administrador.');
  } else {
    showError(data.detail || 'No se pudo enviar la solicitud al administrador.', 'recoveryRequestError');
  }
}

async function handleRecoveryConfirmSubmit(e) {
  e.preventDefault();
  showError(null, 'recoveryConfirmError');
  showRecoveryNotice('recoveryConfirmNotice', null);

  const payload = { token: activeRecoveryToken };

  if (activeValidatedCredentialType === 'PASSWORD') {
    const newVal = document.getElementById('recConfirmNewPassword').value;
    const confVal = document.getElementById('recConfirmRepeatPassword').value;
    if (newVal !== confVal) {
      showError('Las contraseñas ingresadas no coinciden.', 'recoveryConfirmError');
      return;
    }
    payload.new_value = newVal;
    payload.confirm_value = confVal;
  } else if (activeValidatedCredentialType === 'NFC_PIN') {
    const newVal = document.getElementById('recConfirmNewPin').value.trim();
    const confVal = document.getElementById('recConfirmRepeatPin').value.trim();
    if (!/^[0-9]{4,8}$/.test(newVal)) {
      showError('El nuevo PIN debe tener entre 4 y 8 dígitos numéricos.', 'recoveryConfirmError');
      return;
    }
    if (newVal !== confVal) {
      showError('Los PIN ingresados no coinciden.', 'recoveryConfirmError');
      return;
    }
    payload.new_value = newVal;
    payload.confirm_value = confVal;
  } else if (activeValidatedCredentialType === 'API_KEY') {
    payload.device_label = document.getElementById('recConfirmDeviceLabel').value.trim() || 'web_recuperada';
  }

  const res = await fetch('/?auth=recovery-confirm', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'fetch' },
    body: JSON.stringify(payload),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    showError(data.detail || 'No se pudo completar la recuperación.', 'recoveryConfirmError');
    return;
  }

  document.getElementById('formRecoveryConfirm').reset();
  document.getElementById('formRecoveryConfirm').style.display = 'none';
  showRecoveryNotice('recoveryConfirmNotice', data.detail || 'Credencial actualizada correctamente.');

  if (data.new_api_key) {
    document.getElementById('recConfirmApiKeyValue').textContent = data.new_api_key;
    document.getElementById('recConfirmApiKeyBox').style.display = 'block';
  }
}

async function handleLogin(e) {
  e.preventDefault();
  showError(null, 'loginError');
  showRecoveryNotice('loginNotice', null);
  const apiKey = document.getElementById('loginApiKey').value;
  const res = await fetch('/?auth=login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'fetch' },
    body: JSON.stringify({ api_key: apiKey }),
  });
  const data = await res.json().catch(() => ({}));
  if (res.ok && data.ok) {
    document.getElementById('loginForm').reset();
    await checkSession();
  } else {
    showError(data.detail || 'Credencial inválida o revocada.', 'loginError');
  }
}

async function handlePasswordLogin(e) {
  e.preventDefault();
  showError(null, 'loginError');
  showRecoveryNotice('loginNotice', null);
  const res = await fetch('/?auth=login-password', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'fetch' },
    body: JSON.stringify({
      username: document.getElementById('loginUsername').value.trim(),
      password: document.getElementById('loginPassword').value,
    }),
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
  showRecoveryNotice('loginNotice', null);
  const res = await fetch('/?auth=login-nfc', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'fetch' },
    body: JSON.stringify({
      nfc_token: document.getElementById('loginNfcToken').value.trim(),
      pin: document.getElementById('loginNfcPin').value.trim(),
    }),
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
    showError('Este navegador no soporta lectura Web NFC.', 'loginError');
    return;
  }
  try {
    const reader = new NDEFReader();
    await reader.scan();
    showRecoveryNotice('loginNotice', 'Acerca la tarjeta NFC al dispositivo...');
    reader.onreading = (event) => {
      for (const record of event.message.records) {
        if (record.recordType === 'text') {
          const decoded = new TextDecoder(record.encoding || 'utf-8').decode(record.data);
          document.getElementById('loginNfcToken').value = decoded.trim();
          showRecoveryNotice('loginNotice', 'Tarjeta NFC leída. Ingresa tu PIN.');
          document.getElementById('loginNfcPin').focus();
          break;
        }
      }
    };
  } catch (err) {
    showError(`No se pudo iniciar la lectura NFC: ${err.message || err}`, 'loginError');
  }
}

async function handleChangePassword(e) {
  e.preventDefault();
  showError(null, 'changePasswordError');
  const currentPassword = document.getElementById('currentPasswordInput').value;
  const newPassword = document.getElementById('newPasswordInput').value;
  const confirmPassword = document.getElementById('confirmNewPasswordInput').value;
  if (newPassword !== confirmPassword) {
    showError('La nueva contraseña y su confirmación no coinciden.', 'changePasswordError');
    return;
  }

  const res = await fetch('/?api=/auth/change-password', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'fetch' },
    body: JSON.stringify({
      current_password: currentPassword || null,
      new_password: newPassword,
    }),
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

document.getElementById('loginForm')?.addEventListener('submit', handleLogin);
document.getElementById('loginPasswordForm')?.addEventListener('submit', handlePasswordLogin);
document.getElementById('loginNfcForm')?.addEventListener('submit', handleNfcLogin);
document.getElementById('formRecoveryEmail')?.addEventListener('submit', handleRecoveryEmailSubmit);
document.getElementById('formRecoveryAdmin')?.addEventListener('submit', handleRecoveryAdminSubmit);
document.getElementById('formRecoveryConfirm')?.addEventListener('submit', handleRecoveryConfirmSubmit);
document.getElementById('formChangePassword')?.addEventListener('submit', handleChangePassword);

document.querySelectorAll('.login-tab-btn').forEach(btn => {
  btn.addEventListener('click', () => activateLoginTab(btn.dataset.loginTab));
});

document.querySelectorAll('[data-open-recovery]').forEach(btn => {
  btn.addEventListener('click', () => openRecoveryRequestScreen(btn.dataset.openRecovery));
});

document.getElementById('btnBackToLogin')?.addEventListener('click', returnToLoginScreen);
document.getElementById('btnReturnToLoginAfterRecovery')?.addEventListener('click', returnToLoginScreen);

document.getElementById('btnCopyRecoveredKey')?.addEventListener('click', async () => {
  const val = document.getElementById('recConfirmApiKeyValue')?.textContent || '';
  if (!val || !navigator.clipboard) return;
  try {
    await navigator.clipboard.writeText(val);
    document.getElementById('btnCopyRecoveredKey').textContent = 'Clave copiada';
  } catch (err) {
    console.warn('No se pudo copiar la clave:', err);
  }
});

if ('NDEFReader' in window) {
  const btnScan = document.getElementById('btnScanWebNfc');
  if (btnScan) {
    btnScan.style.display = 'block';
    btnScan.addEventListener('click', readWebNfcToken);
  }
}

document.getElementById('btnOpenChangePassword')?.addEventListener('click', () => {
  if (typeof closeUserMenu === 'function') closeUserMenu();
  showError(null, 'changePasswordError');
  document.getElementById('formChangePassword').reset();
  document.getElementById('modalChangePassword').style.display = 'grid';
});

document.getElementById('btnCloseChangePassword')?.addEventListener('click', () => {
  document.getElementById('modalChangePassword').style.display = 'none';
});
