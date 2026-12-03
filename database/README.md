# Contrato: database

## Descripción General
Capa de persistencia relacional y lógica de autorización en PostgreSQL 17 para QuestDesk. Aísla la integridad transaccional, la jerarquía de usuarios, las credenciales, la auditoría inmutable y el bus de eventos `ticket_events`.

## Interfaz
- Tablas en [01_schema.sql](./01_schema.sql): `users`, `user_credentials`, `user_hierarchy`, `user_deletion_requests`, `user_passwords`, `password_reset_tokens`, `user_nfc_tokens`, `ticket_queues`, `ticket_statuses`, `ticket_priorities`, `tickets`, `ticket_sources`, `ticket_work_logs`, `ticket_documents`, `ticket_audit_log`.
- Vista resumida en [02_functions_and_views.sql](./02_functions_and_views.sql): `v_tickets_summary`.
- Funciones de acceso y escritura en [02_functions_and_views.sql](./02_functions_and_views.sql): `fn_authenticate_by_key_hash`, `fn_get_user_by_uuid`, `fn_assert_ticket_access`, `fn_assert_ticket_write`, `fn_reserve_queue_folio`, `fn_get_priority`, `fn_get_status`, `fn_insert_ticket`, `fn_assert_unique_message_id`, `fn_insert_source`, `fn_insert_document`, `fn_insert_audit`, `fn_lock_ticket_by_code`, `fn_set_ticket_status`, `fn_set_ticket_assignee`, `fn_sync_work_log_on_status`, `fn_insert_work_log`, `fn_mark_ticket_assigned`, `fn_close_open_work_logs`, `fn_get_last_delegator`.
- Triggers en [01_schema.sql](./01_schema.sql): `trg_tickets_updated_at` (`set_ticket_updated_at`) y `trg_ticket_events` (`notify_ticket_event`).
- Migraciones idempotentes incrementales: [03_fase3a_users_admin.sql](./03_fase3a_users_admin.sql), [04_fase3b_auth_methods.sql](./04_fase3b_auth_methods.sql), [05_fase4a_event_contract.sql](./05_fase4a_event_contract.sql).

## Invariantes
- `v_tickets_summary` y `notify_ticket_event()` nunca exponen hashes de `user_credentials`, `user_passwords`, `password_reset_tokens` ni `user_nfc_tokens`.
- `notify_ticket_event()` publica únicamente identificadores públicos (`ticket_code`, `status_name`, `queue_slug`, `priority_name`, `assignee_uuid`, `assignee_username`) en el canal `ticket_events`.
- La escritura sobre un ticket existente exige `fn_lock_ticket_by_code` (`FOR UPDATE`) seguido de `fn_assert_ticket_write` (solo responsable actual o `ADMIN`).
- `fn_mark_ticket_assigned` rechaza reasignar tickets cuyo estado tenga `is_closed = TRUE`.
- `fn_get_last_delegator` solo considera actores activos (`u.is_active = TRUE`) distintos al responsable actual.

## Efectos Secundarios
- `fn_reserve_queue_folio` incrementa `ticket_queues.next_seq`; dentro de una transacción fallida se revierte automáticamente.
- Cada `INSERT` o `UPDATE` sobre `tickets` emite un payload JSON en `pg_notify('ticket_events', ...)`.
- `duration_minutes` en `ticket_work_logs` se calcula en PostgreSQL como columna generada almacenada.

## Verificación
- Aplicar en una instancia existente: `docker exec -i tickets_db psql -U tickets_admin -d tickets_core < database/<archivo>.sql`.
- Inspeccionar esquema y eventos: `docker exec tickets_core_api pytest -v tests/test_event_contract.py`.
