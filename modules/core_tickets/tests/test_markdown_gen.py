import pytest
from app.config import settings
from app.markdown_gen import (
    MAX_SECTION_CHARS,
    BitacoraValidationError,
    apply_section_update,
    generate_bitacora_markdown,
    parse_bitacora_sections,
    read_bitacora_markdown,
    sanitize_section_content,
    update_bitacora_status,
)


@pytest.fixture
def isolated_bitacoras(tmp_path, monkeypatch):
    monkeypatch.setattr(settings, "bitacoras_dir", tmp_path)
    return tmp_path


def test_generate_bitacora_frontmatter_y_neutralizacion(isolated_bitacoras):
    uri = generate_bitacora_markdown(
        ticket_code="dev-9001",
        title='Error "crítico"\nen servicio',
        description="Texto inicial\n## 2. Intento de ruptura\n```\ncodigo abierto",
        queue_slug="dev",
        priority_name="HIGH",
        estimated_points=3,
        channel="API",
        status_name="ASSIGNED",
    )
    assert uri == "bitacoras/DEV-9001.md"

    text = read_bitacora_markdown("DEV-9001")
    assert 'title: "Error \\"crítico\\" en servicio"' in text
    assert "status: ASSIGNED\n" in text
    assert "\\## 2. Intento de ruptura" in text

    sections = parse_bitacora_sections(text)
    assert [s["key"] for s in sections] == ["descripcion", "investigacion", "causa_raiz", "solucion"]
    assert sections[0]["editable"] is False
    assert all(s["editable"] is True for s in sections[1:])


def test_update_status_solo_modifica_frontmatter(isolated_bitacoras):
    generate_bitacora_markdown(
        ticket_code="INF-9001",
        title="Prueba estado",
        description="Detalle\nstatus: NO_TOCAR_ESTO",
        queue_slug="infra",
        priority_name="LOW",
        estimated_points=1,
        channel="API",
        status_name="ASSIGNED",
    )
    update_bitacora_status("inf-9001", "IN_PROGRESS")
    updated = read_bitacora_markdown("INF-9001")
    assert "status: IN_PROGRESS\n" in updated
    assert "status: NO_TOCAR_ESTO" in updated


def test_apply_section_update_replace_y_append(isolated_bitacoras):
    generate_bitacora_markdown(
        ticket_code="GEN-9001",
        title="Prueba bloques",
        description="Base",
        queue_slug="general",
        priority_name="MEDIUM",
        estimated_points=2,
        channel="WEB_UI",
        status_name="ASSIGNED",
    )
    original = read_bitacora_markdown("GEN-9001")
    replaced = apply_section_update(original, "causa_raiz", "Falta índice en tabla.", "replace")
    appended = apply_section_update(replaced, "causa_raiz", "Confirmado con EXPLAIN.", "append")
    sections = {s["key"]: s["content"] for s in parse_bitacora_sections(appended)}
    assert "Falta índice en tabla." in sections["causa_raiz"]
    assert "Confirmado con EXPLAIN." in sections["causa_raiz"]
    assert "status: ASSIGNED" in appended


@pytest.mark.parametrize(
    "payload",
    [
        "<script>alert(1)</script>",
        "<img src=x onerror=alert(1)>",
        "[clic](javascript:alert(1))",
        "[x](vbscript:msgbox(1))",
        "[x](data:text/html,<script>)",
        "# Título nivel 1",
        "## 9. Sección inyectada",
        "```bash\nsin cerrar",
        "a" * (MAX_SECTION_CHARS + 1),
    ],
)
def test_sanitize_rechaza_entradas_inseguras(payload):
    with pytest.raises(BitacoraValidationError):
        sanitize_section_content(payload)


def test_rechaza_editar_seccion_fija(isolated_bitacoras):
    generate_bitacora_markdown(
        ticket_code="PER-9001",
        title="Sección fija",
        description="Inmutable",
        queue_slug="personal",
        priority_name="LOW",
        estimated_points=1,
        channel="API",
        status_name="ASSIGNED",
    )
    text = read_bitacora_markdown("PER-9001")
    with pytest.raises(BitacoraValidationError):
        apply_section_update(text, "descripcion", "Alterado", "replace")
