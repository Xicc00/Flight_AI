from contextlib import asynccontextmanager
from pathlib import Path
from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, HTMLResponse, JSONResponse
from fastapi.staticfiles import StaticFiles

from .config import FRONTEND_DIST_DIR, settings
from .database import Base, SessionLocal, engine
from .routers import (
    actions_router,
    admin_router,
    agent_router,
    analytics_router,
    auth_router,
    dataset_router,
    experiment_router,
    metrics_router,
    model_router,
    predict_router,
    report_router,
    workspace_router,
)
from .services import jobs
from .services.migrations import run_migrations
from .services.seed import ensure_example_campaign, seed_initial_data


@asynccontextmanager
async def lifespan(_app: FastAPI):
    Base.metadata.create_all(bind=engine)
    run_migrations(engine)
    db = SessionLocal()
    try:
        seed_initial_data(db)
        ensure_example_campaign(db)
    finally:
        db.close()
    jobs.start()
    yield
    jobs.stop()


app = FastAPI(
    title=settings.APP_NAME,
    version=settings.APP_VERSION,
    description="Course prototype: finds one booking pattern to verify and drafts one checkout experiment each week.",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.CORS_ORIGINS if "*" not in settings.CORS_ORIGINS else ["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(auth_router.router)
app.include_router(workspace_router.router)
app.include_router(dataset_router.router)
app.include_router(analytics_router.router)
app.include_router(model_router.router)
app.include_router(experiment_router.router)
app.include_router(agent_router.router)
app.include_router(predict_router.router)
app.include_router(actions_router.router)
app.include_router(report_router.router)
app.include_router(metrics_router.router)
app.include_router(admin_router.router)


@app.get("/api/health")
def healthcheck():
    return {
        "status": "healthy",
        "service": settings.APP_NAME,
        "version": settings.APP_VERSION,
        "frontend_bundled": (FRONTEND_DIST_DIR / "index.html").exists(),
        "demo_login_enabled": settings.DEMO_LOGIN_ENABLED,
    }


# Serve built React SPA in production / Docker single-container mode
if (FRONTEND_DIST_DIR / "assets").exists():
    app.mount("/assets", StaticFiles(directory=str(FRONTEND_DIST_DIR / "assets")), name="assets")


@app.get("/{full_path:path}", include_in_schema=False)
async def serve_spa(full_path: str, _request: Request):
    if full_path.startswith("api/"):
        return JSONResponse({"detail": "API endpoint not found."}, status_code=404)
    index_file = FRONTEND_DIST_DIR / "index.html"
    if index_file.exists():
        candidate = (FRONTEND_DIST_DIR / full_path).resolve()
        if full_path and candidate.is_file() and str(candidate).startswith(str(FRONTEND_DIST_DIR.resolve())):
            return FileResponse(str(candidate))
        return HTMLResponse(
            content=index_file.read_text(encoding="utf-8"),
            headers={
                "Cache-Control": "no-store, no-cache, must-revalidate, max-age=0",
                "Pragma": "no-cache",
                "Expires": "0",
            },
        )
    return JSONResponse({
        "service": settings.APP_NAME,
        "version": settings.APP_VERSION,
        "docs": "/docs",
        "note": "Frontend dev server runs at http://localhost:5173 or run 'npm run build' in frontend/ to serve SPA here.",
    })
