-- Migración idempotente Fase 4A: payload semántico de pg_notify sin IDs enteros internos
CREATE OR REPLACE FUNCTION notify_ticket_event()
RETURNS TRIGGER AS $$
DECLARE
    payload JSON;
    event_name TEXT;
    v_status_name VARCHAR(50);
    v_is_closed BOOLEAN;
    v_queue_slug VARCHAR(50);
    v_queue_name VARCHAR(100);
    v_priority_name VARCHAR(30);
    v_priority_weight INT;
    v_assignee_uuid UUID;
    v_assignee_username VARCHAR(50);
BEGIN
    IF TG_OP = 'INSERT' THEN
        event_name := 'ticket.created';
    ELSIF TG_OP = 'UPDATE' THEN
        IF OLD.status_id IS DISTINCT FROM NEW.status_id THEN
            event_name := 'ticket.status_changed';
        ELSIF OLD.assigned_user_id IS DISTINCT FROM NEW.assigned_user_id THEN
            event_name := 'ticket.assigned';
        ELSE
            event_name := 'ticket.updated';
        END IF;
    END IF;

    SELECT name, is_closed INTO v_status_name, v_is_closed FROM ticket_statuses WHERE id = NEW.status_id;
    SELECT slug, name INTO v_queue_slug, v_queue_name FROM ticket_queues WHERE id = NEW.queue_id;
    SELECT name, weight INTO v_priority_name, v_priority_weight FROM ticket_priorities WHERE id = NEW.priority_id;
    SELECT user_uuid, username INTO v_assignee_uuid, v_assignee_username FROM users WHERE id = NEW.assigned_user_id;

    payload := json_build_object(
        'event', event_name,
        'ticket_code', NEW.ticket_code,
        'status_name', v_status_name,
        'is_closed', v_is_closed,
        'queue_slug', v_queue_slug,
        'queue_name', v_queue_name,
        'priority_name', v_priority_name,
        'priority_weight', v_priority_weight,
        'assignee_uuid', v_assignee_uuid,
        'assignee_username', v_assignee_username,
        'estimated_points', NEW.estimated_points,
        'timestamp', NOW()
    );

    PERFORM pg_notify('ticket_events', payload::text);
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;
