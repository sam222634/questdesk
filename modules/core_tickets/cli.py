#!/usr/bin/env python3
"""
Cliente CLI ligero para QuestDesk (sin dependencias externas; usa librería estándar de Python).
Permite gestionar y delegar tickets desde la terminal enviando X-API-Key en cabecera.
"""
import argparse
import json
import os
import sys
import urllib.error
import urllib.parse
import urllib.request

API_BASE = os.environ.get("QUESTDESK_API_URL", "http://localhost:8000/api/v1")


def _get_api_key() -> str:
    key = os.environ.get("QUESTDESK_API_KEY", "").strip()
    if not key:
        print("Define la variable de entorno QUESTDESK_API_KEY antes de usar la CLI.", file=sys.stderr)
        sys.exit(1)
    return key


def _request(method: str, path: str, data: dict | None = None):
    api_key = _get_api_key()
    url = f"{API_BASE}{path}"
    body = json.dumps(data).encode("utf-8") if data is not None else None
    headers = {"X-API-Key": api_key}
    if body:
        headers["Content-Type"] = "application/json"
    req = urllib.request.Request(url, data=body, headers=headers, method=method)
    try:
        with urllib.request.urlopen(req, timeout=10) as resp:
            return json.loads(resp.read().decode("utf-8"))
    except urllib.error.HTTPError as err:
        detail = err.read().decode("utf-8", errors="replace")
        print(f"Error HTTP {err.code}: {detail}", file=sys.stderr)
        sys.exit(1)
    except urllib.error.URLError as err:
        print(f"No se pudo conectar con {API_BASE}: {err.reason}", file=sys.stderr)
        sys.exit(1)


def cmd_list(args):
    params = {}
    if args.status:
        params["status"] = args.status
    if args.queue:
        params["queue"] = args.queue
    if args.all:
        params["include_closed"] = "true"
    query = f"?{urllib.parse.urlencode(params)}" if params else ""
    tickets = _request("GET", f"/tickets{query}")
    if not tickets:
        print("No hay tickets que coincidan con el filtro.")
        return
    print(f"{'CÓDIGO':<10} {'ESTADO':<13} {'PRIO':<9} {'PTS':<4} {'MIN':<5} {'RESPONSABLE':<18} TÍTULO")
    print("-" * 92)
    for t in tickets:
        assignee = (t.get("assignee_display_name") or "Local")[:17]
        print(
            f"{t['ticket_code']:<10} {t['status_name']:<13} {t['priority_name']:<9} "
            f"{t['estimated_points']:<4} {t['total_minutes']:<5} {assignee:<18} {t['title']}"
        )


def cmd_new(args):
    payload = {
        "title": args.title,
        "description": args.desc or args.title,
        "queue_slug": args.queue,
        "priority_name": args.prio.upper(),
        "estimated_points": args.points,
        "channel": "CLI",
    }
    if args.assignee_uuid:
        payload["assignee_uuid"] = args.assignee_uuid
    res = _request("POST", "/tickets", payload)
    print(f"Ticket creado: {res['ticket_code']} (Responsable: {res['assignee_display_name']}) -> {res['bitacora_uri']}")


def cmd_status(args, status_name: str):
    res = _request(
        "PATCH",
        f"/tickets/{args.code}/status",
        {"status_name": status_name, "notes": args.notes},
    )
    print(f"{res['ticket_code']}: {res['previous_status']} -> {res['new_status']}")


def cmd_delegate(args):
    res = _request(
        "PATCH",
        f"/tickets/{args.code}/assign",
        {"target_user_uuid": args.user_uuid, "notes": args.notes},
    )
    print(f"{res['ticket_code']} delegado por {res['delegated_by']} a {res['new_assignee_display_name']}")


def cmd_users(_args):
    cat = _request("GET", "/catalogs")
    print(f"Modo: {cat.get('mode', 'enterprise')} | Puede crear tickets: {cat.get('can_create', False)}")
    users = cat.get("users", [])
    if not users:
        print("No tienes usuarios disponibles para asignar.")
        return
    print(f"{'UUID':<38} {'USERNAME':<16} {'ROL':<12} NOMBRE")
    print("-" * 88)
    for u in users:
        print(f"{u['user_uuid']:<38} {u['username']:<16} {u['role']:<12} {u['display_name']}")


def cmd_bitacora(args):
    if args.section:
        if args.text is None:
            print("Debes indicar --text cuando especificas --section.", file=sys.stderr)
            sys.exit(1)
        res = _request(
            "PUT",
            f"/tickets/{args.code}/bitacora/sections/{args.section}",
            {"content": args.text, "mode": args.mode},
        )
        print(f"{res['ticket_code']} [{res['section']}] actualizado en {res['uri']}")
        return

    res = _request("GET", f"/tickets/{args.code}/bitacora")
    print(f"Bitácora: {res['uri']}")
    for s in res.get("sections", []):
        tag = "editable" if s["editable"] else "solo lectura"
        print(f"\n## {s['number']}. {s['title']} ({s['key']} - {tag})\n{s['content']}")


def main():
    parser = argparse.ArgumentParser(description="QuestDesk CLI — Gestor de Tickets")
    sub = parser.add_subparsers(dest="cmd", required=True)

    p_list = sub.add_parser("list", help="Listar tickets autorizados")
    p_list.add_argument("--status", help="Filtrar por estado (NEW, IN_PROGRESS, RESOLVED...)")
    p_list.add_argument("--queue", help="Filtrar por cola (general, infra, dev, personal)")
    p_list.add_argument("--all", action="store_true", help="Incluir tickets resueltos/cerrados")

    p_new = sub.add_parser("new", help="Crear un nuevo ticket")
    p_new.add_argument("title", help="Título del ticket")
    p_new.add_argument("-d", "--desc", help="Descripción detallada")
    p_new.add_argument("-q", "--queue", default="general", help="Cola (general, infra, dev, personal)")
    p_new.add_argument("-p", "--prio", default="MEDIUM", help="Prioridad (LOW, MEDIUM, HIGH, CRITICAL)")
    p_new.add_argument("--points", type=int, default=1, help="Esfuerzo estimado (1-10)")
    p_new.add_argument("--assignee-uuid", help="UUID opaco del usuario responsable")

    p_start = sub.add_parser("start", help="Iniciar trabajo/foco en un ticket (IN_PROGRESS)")
    p_start.add_argument("code", help="Código del ticket (ej. DEV-0001)")
    p_start.add_argument("-n", "--notes", help="Nota de inicio de sesión")

    p_done = sub.add_parser("done", help="Marcar ticket como resuelto (RESOLVED)")
    p_done.add_argument("code", help="Código del ticket (ej. DEV-0001)")
    p_done.add_argument("-n", "--notes", help="Nota de resolución")

    p_del = sub.add_parser("delegate", help="Delegar un ticket a otro usuario/subordinado por su UUID")
    p_del.add_argument("code", help="Código del ticket (ej. DEV-0001)")
    p_del.add_argument("user_uuid", help="UUID del usuario destino")
    p_del.add_argument("-n", "--notes", help="Motivo de la delegación")

    sub.add_parser("users", help="Listar usuarios asignables y modo activo")

    p_bit = sub.add_parser("bitacora", help="Leer o actualizar bloques de la bitácora Markdown")
    p_bit.add_argument("code", help="Código del ticket (ej. DEV-0001)")
    p_bit.add_argument("--section", choices=["investigacion", "causa_raiz", "solucion"], help="Bloque a modificar")
    p_bit.add_argument("--text", help="Contenido Markdown para el bloque")
    p_bit.add_argument("--mode", choices=["replace", "append"], default="replace", help="Reemplazar o agregar al final")

    args = parser.parse_args()
    if args.cmd == "list":
        cmd_list(args)
    elif args.cmd == "new":
        cmd_new(args)
    elif args.cmd == "start":
        cmd_status(args, "IN_PROGRESS")
    elif args.cmd == "done":
        cmd_status(args, "RESOLVED")
    elif args.cmd == "delegate":
        cmd_delegate(args)
    elif args.cmd == "users":
        cmd_users(args)
    elif args.cmd == "bitacora":
        cmd_bitacora(args)


if __name__ == "__main__":
    main()
