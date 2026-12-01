import psycopg
from app.repositories.base import (
    ConflictError,
    ForbiddenError,
    NotFoundError,
    RepositoryError,
    UnauthorizedError,
    ValidationError,
)


def translate_pg_error(exc: psycopg.Error, step: str) -> RepositoryError:
    diag_msg = (exc.diag.message_primary if exc.diag and exc.diag.message_primary else str(exc)).strip()
    sqlstate = getattr(exc, "sqlstate", None)

    if sqlstate == "28000":
        return UnauthorizedError(message=diag_msg, step=step)
    if sqlstate == "42501":
        return ForbiddenError(message=diag_msg, step=step)
    if sqlstate == "23505":
        return ConflictError(message=diag_msg, step=step)
    if sqlstate == "P0002":
        return NotFoundError(message=diag_msg, step=step)
    if sqlstate in ("22023", "23514", "23503"):
        return ValidationError(message=diag_msg, step=step)
    return RepositoryError(message=diag_msg, step=step, status_code=400)
