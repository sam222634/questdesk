<?php
if (!defined('QUESTDESK_ENTRYPOINT')) {
    http_response_code(403);
    exit;
}
?>
  <div id="modalNewTicket" class="modal-bg" style="display:none;" role="dialog" aria-modal="true" aria-labelledby="newTicketTitle">
    <div class="card modal">
      <h1 id="newTicketTitle" style="margin-bottom:16px;" data-i18n="modal.newTicketTitle">Nuevo ticket</h1>
      <form id="ticketForm">
        <div class="f">
          <label for="title" data-i18n="modal.ticketTitleLabel">Título del problema</label>
          <input type="text" id="title" required data-i18n-placeholder="modal.ticketTitlePlaceholder" placeholder="Ej. Error al generar certificado" />
        </div>
        <div class="f">
          <label for="description" data-i18n="modal.ticketDescLabel">Descripción técnica</label>
          <textarea id="description" rows="4" required data-i18n-placeholder="modal.ticketDescPlaceholder" placeholder="Contexto y pasos para reproducirlo"></textarea>
        </div>
        <div class="grid2">
          <div class="f">
            <label for="queue_slug" data-i18n="modal.queueLabel">Área / Cola</label>
            <select id="queue_slug" required></select>
          </div>
          <div class="f">
            <label for="priority_name" data-i18n="modal.priorityLabel">Prioridad</label>
            <div class="prio-select-wrap">
              <span id="newTicketPrioDot" class="prio-dot prio-MEDIUM" aria-hidden="true"></span>
              <select id="priority_name" required></select>
            </div>
          </div>
        </div>
        <div class="grid2">
          <div class="f">
            <label for="estimated_points" data-i18n="modal.pointsLabel">Puntos estimados</label>
            <input type="number" id="estimated_points" min="1" max="100" value="2" required />
          </div>
          <div class="f">
            <label for="newTicketAssignee" data-i18n="modal.assigneeLabel">Responsable</label>
            <select id="newTicketAssignee"></select>
          </div>
        </div>
        <div class="foot">
          <button type="button" id="btnCloseNewTicket" data-i18n="modal.cancel">Cancelar</button>
          <button type="submit" class="pri" data-i18n="modal.createTicketBtn">Crear ticket</button>
        </div>
      </form>
    </div>
  </div>

  <div id="modalChangePassword" class="modal-bg" style="display:none;" role="dialog" aria-modal="true" aria-labelledby="changePwdTitle">
    <div class="card modal">
      <h1 id="changePwdTitle" style="margin-bottom:12px;" data-i18n="modal.changePwdTitle">Cambiar contraseña</h1>
      <div id="changePasswordError" class="alert" role="alert" style="display:none;"></div>
      <form id="formChangePassword">
        <div class="f">
          <label for="currentPasswordInput" data-i18n="modal.currentPwd">Contraseña actual (si ya tienes una)</label>
          <input type="password" id="currentPasswordInput" autocomplete="current-password" />
        </div>
        <div class="f">
          <label for="newPasswordInput" data-i18n="modal.newPwd">Nueva contraseña (mín. 8 caracteres)</label>
          <input type="password" id="newPasswordInput" required minlength="8" autocomplete="new-password" />
        </div>
        <div class="f">
          <label for="confirmNewPasswordInput" data-i18n="modal.confirmPwd">Confirmar nueva contraseña</label>
          <input type="password" id="confirmNewPasswordInput" required minlength="8" autocomplete="new-password" />
        </div>
        <div class="foot">
          <button type="button" id="btnCloseChangePassword" data-i18n="modal.cancel">Cancelar</button>
          <button type="submit" class="pri" data-i18n="modal.savePwdBtn">Guardar contraseña</button>
        </div>
      </form>
    </div>
  </div>

  <div id="modalEditBitacora" class="modal-bg" style="display:none;" role="dialog" aria-modal="true" aria-labelledby="editBitacoraTitle">
    <div class="card modal">
      <h1 id="editBitacoraTitle" style="margin-bottom:12px;" data-i18n="modal.editBitTitle">Editar sección de bitácora</h1>
      <div id="editBitacoraError" class="alert" role="alert" style="display:none;"></div>
      <form id="formEditBitacora">
        <input type="hidden" id="editBitacoraKey" />
        <div class="f">
          <label for="editBitacoraMode" data-i18n="modal.bitMode">Modo de actualización</label>
          <select id="editBitacoraMode">
            <option value="replace" data-i18n="modal.bitReplace">Reemplazar contenido de la sección</option>
            <option value="append" data-i18n="modal.bitAppend">Agregar al final de la sección</option>
          </select>
        </div>
        <div class="f">
          <label for="editBitacoraContent" data-i18n="modal.bitContent">Contenido en Markdown (sin etiquetas HTML ni encabezados # / ##)</label>
          <textarea id="editBitacoraContent" rows="10" maxlength="20000"></textarea>
          <div class="row sm mut" style="margin-top:4px;">
            <span class="sp"></span>
            <span id="editBitacoraCount">0 / 20 000</span>
          </div>
        </div>
        <div class="foot">
          <button type="button" id="btnCloseEditBitacora" data-i18n="modal.cancel">Cancelar</button>
          <button type="submit" class="pri" data-i18n="modal.saveSectionBtn">Guardar sección</button>
        </div>
      </form>
    </div>
  </div>

  <div id="modalUserKeys" class="modal-bg" style="display:none;" role="dialog" aria-modal="true" aria-labelledby="userKeysTitle">
    <div class="card modal">
      <div class="row" style="margin-bottom:12px;">
        <h1 id="userKeysTitle" data-i18n="modal.keysTitle">API Keys del usuario</h1>
        <span class="sp"></span>
        <button type="button" id="btnCloseKeysPanel" data-i18n="modal.close">Cerrar</button>
      </div>
      <form id="formCreateApiKey" class="row" style="margin-bottom:12px;">
        <input type="text" id="newKeyDeviceLabel" required data-i18n-placeholder="modal.keyDevicePlaceholder" placeholder="Etiqueta de dispositivo (ej. laptop)" style="flex:1;" />
        <button type="submit" class="pri" data-i18n="modal.issueKeyBtn">Emitir API Key</button>
      </form>
      <div id="userKeysList"></div>
    </div>
  </div>

  <div id="modalUserNfc" class="modal-bg" style="display:none;" role="dialog" aria-modal="true" aria-labelledby="userNfcTitle">
    <div class="card modal">
      <div class="row" style="margin-bottom:12px;">
        <h1 id="userNfcTitle" data-i18n="modal.nfcTitle">Tarjetas NFC del usuario</h1>
        <span class="sp"></span>
        <button type="button" id="btnCloseNfcPanel" data-i18n="modal.close">Cerrar</button>
      </div>
      <form id="formCreateNfcCard" class="grid2" style="margin-bottom:12px;">
        <input type="text" id="newNfcCardLabel" required data-i18n-placeholder="modal.nfcLabelPlaceholder" placeholder="Etiqueta de tarjeta" />
        <div class="row" style="flex-wrap:nowrap;">
          <input type="password" id="newNfcCardPin" required inputmode="numeric" minlength="4" maxlength="8" data-i18n-placeholder="modal.nfcPinPlaceholder" placeholder="PIN (4-8 dígitos)" />
          <button type="submit" class="pri" data-i18n="modal.issueBtn">Emitir</button>
        </div>
      </form>
      <div id="userNfcList"></div>
    </div>
  </div>

  <div id="modalUserForm" class="modal-bg" style="display:none;" role="dialog" aria-modal="true" aria-labelledby="userFormTitle">
    <div class="card modal">
      <div class="row" style="margin-bottom:12px;">
        <h1 id="userFormTitle" data-i18n="users.newTitle">Nuevo usuario</h1>
        <span class="sp"></span>
        <button type="button" id="btnCloseUserForm" data-i18n="modal.close">Cerrar</button>
      </div>
      <div id="userModalFormError" class="alert" role="alert" style="display:none;"></div>
      <form id="formUserCreateEdit">
        <input type="hidden" id="editUserUuid" />
        <div class="grid2">
          <div class="f">
            <label for="userFirstName" data-i18n="rec.firstName">Nombre</label>
            <input type="text" id="userFirstName" required placeholder="Carlos" />
          </div>
          <div class="f">
            <label for="userLastName" data-i18n="rec.lastName">Apellido</label>
            <input type="text" id="userLastName" required placeholder="Pérez" />
          </div>
          <div class="f">
            <label for="userUsername" data-i18n="modal.usernameSlug">Usuario (slug único)</label>
            <input type="text" id="userUsername" required data-i18n-placeholder="modal.usernamePlaceholder" placeholder="ej. carlos_perez" />
          </div>
          <div class="f">
            <label for="userEmail" data-i18n="modal.email">Correo electrónico</label>
            <input type="email" id="userEmail" placeholder="carlos@empresa.local" />
          </div>
          <div class="f">
            <label for="userRole" data-i18n="modal.role">Rol operativo</label>
            <select id="userRole">
              <option value="AGENT">AGENT</option>
              <option value="SUPERVISOR">SUPERVISOR</option>
              <option value="ADMIN">ADMIN</option>
            </select>
          </div>
          <div class="f">
            <label for="userManagerUuid" data-i18n="modal.manager">Supervisor directo</label>
            <select id="userManagerUuid"></select>
          </div>
          <div class="f" id="userDeviceLabelWrap">
            <label for="userDeviceLabel" data-i18n="modal.initKeyLabel">Etiqueta de llave inicial</label>
            <input type="text" id="userDeviceLabel" value="pc_principal" />
          </div>
          <div class="f" id="userCanManageWrap" style="display:flex;align-items:flex-end;">
            <label class="check-inline">
              <input type="checkbox" id="userCanManage" />
              <span data-i18n="modal.canManage">Puede gestionar usuarios no-ADMIN</span>
            </label>
          </div>
        </div>
        <div class="foot">
          <button type="button" id="btnCancelUserForm" data-i18n="modal.cancel">Cancelar</button>
          <button type="submit" class="pri" data-i18n="modal.saveUserBtn">Guardar usuario</button>
        </div>
      </form>
    </div>
  </div>
