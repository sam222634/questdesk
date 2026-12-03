from contextlib import asynccontextmanager
from fastapi import Depends, FastAPI, Request
from fastapi.responses import JSONResponse
from app.config import settings
from app.database import close_db_pool, init_db_pool
from app.repositories import RepositoryError
from app.routers import auth, catalogs, tickets, users
from app.schemas import AuthenticatedUser
from app.security import get_current_user


@asynccontextmanager
async def lifespan(_app: FastAPI):
    init_db_pool()
    try:
        yield
    finally:
        close_db_pool()


app = FastAPI(
    title=settings.app_title,
    version=settings.app_version,
    description="Módulo 1: Intermediario API de Tickets con Patrón Repositorio y Transacciones ACID.",
    lifespan=lifespan,
)


@app.exception_handler(RepositoryError)
async def repository_error_handler(_request: Request, exc: RepositoryError):
    """
    Si falla cualquier paso intermedio de una transacción, tras el ROLLBACK
    devuelve un JSON estructurado indicando qué paso falló y por qué, sin tumbar el servicio.
    """
    return JSONResponse(
        status_code=exc.status_code,
        content={
            "ok": False,
            "failed_step": exc.step,
            "detail": exc.message,
        },
    )


app.include_router(auth.router)
app.include_router(catalogs.router)
app.include_router(tickets.router)
app.include_router(users.router)


@app.get("/health", tags=["Sistema"])
def healthcheck():
    return {"status": "ok", "service": "core-tickets", "version": settings.app_version}


@app.get("/api/v1/auth/me", tags=["Autenticación"])
def get_authenticated_profile(current_user: AuthenticatedUser = Depends(get_current_user)):
    return {
        "user_uuid": str(current_user.user_uuid),
        "username": current_user.username,
        "first_name": current_user.first_name,
        "last_name": current_user.last_name,
        "display_name": current_user.display_name,
        "email": current_user.email,
        "role": current_user.role,
        "can_manage_users": current_user.can_manage_users,
    }
