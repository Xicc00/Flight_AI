import json
import time
from pathlib import Path
from typing import Optional
from fastapi import APIRouter, Depends, File, HTTPException, UploadFile
from fastapi.responses import FileResponse
from sqlalchemy.orm import Session

from ..auth import WorkspaceContext, get_workspace_context, log_audit, require_admin
from ..config import MODELS_DIR, settings
from ..database import get_db
from ..models import DatasetSnapshot, TrainedModel
from ..schemas import TrainModelRequest
from ..services.ml_engine import THESIS_BASELINE, load_forest_json, train_random_forest_on_records, validate_forest_payload
from ..services.runtime_cache import get_parsed_dataset, get_scored_dataset

router = APIRouter(prefix="/api/models", tags=["models"])


def serialize_model(m: TrainedModel, active_id: Optional[int]) -> dict:
    try:
        deciles = json.loads(m.decile_rates_json or "[]")
    except Exception:
        deciles = []
    try:
        params = json.loads(m.params_json or "{}")
    except Exception:
        params = {}
    return {
        "id": m.id,
        "dataset_id": m.dataset_id,
        "name": m.name,
        "version_tag": m.version_tag,
        "roc_auc": m.roc_auc,
        "top20_booking_rate": m.top20_booking_rate,
        "test_base_rate": m.test_base_rate,
        "test_rows": m.test_rows,
        "n_estimators": m.n_estimators,
        "max_depth": m.max_depth,
        "decile_rates": deciles,
        "params": params,
        "is_prebuilt": m.is_prebuilt,
        "is_active": m.id == active_id,
        "created_by_name": m.created_by_name,
        "created_at": m.created_at.isoformat() if m.created_at else None,
    }


@router.get("")
def list_models(
    dataset_id: Optional[int] = None,
    ctx: WorkspaceContext = Depends(get_workspace_context),
    db: Session = Depends(get_db),
):
    ws = ctx.workspace
    models = (
        db.query(TrainedModel)
        .filter(TrainedModel.workspace_id == ws.id)
        .order_by(TrainedModel.id.desc())
        .all()
    )
    active_model = next((m for m in models if m.id == ws.active_model_id), models[0] if models else None)

    ds_id = dataset_id or ws.active_dataset_id
    snap = db.query(DatasetSnapshot).filter(DatasetSnapshot.id == ds_id, DatasetSnapshot.workspace_id == ws.id).first() if ds_id else None
    global_drivers = []
    scored_rows = 0
    if snap and active_model:
        _, scored = get_scored_dataset(snap, active_model)
        if scored is not None:
            global_drivers = scored["global_drivers"]
            scored_rows = len(scored["scores"])

    return {
        "thesis_baseline": THESIS_BASELINE,
        "active_model": serialize_model(active_model, ws.active_model_id) if active_model else None,
        "models": [serialize_model(m, ws.active_model_id) for m in models],
        "global_drivers": global_drivers,
        "scored_rows": scored_rows,
    }


@router.post("/train")
def train_new_agency_model(
    req: TrainModelRequest,
    ctx: WorkspaceContext = Depends(get_workspace_context),
    db: Session = Depends(get_db),
):
    require_admin(ctx, "train a new model")
    ws = ctx.workspace
    ds_id = req.dataset_id or ws.active_dataset_id
    if not ds_id:
        raise HTTPException(status_code=400, detail="Load or upload a dataset before training a model.")

    snap = db.query(DatasetSnapshot).filter(DatasetSnapshot.id == ds_id, DatasetSnapshot.workspace_id == ws.id).first()
    if not snap:
        raise HTTPException(status_code=404, detail="Dataset snapshot not found.")

    ds = get_parsed_dataset(snap)
    if ds.get("blocked") or len(ds.get("records", [])) < 200:
        raise HTTPException(status_code=400, detail="Dataset is blocked or has fewer than 200 usable attempts.")

    count_existing = db.query(TrainedModel).filter(TrainedModel.workspace_id == ws.id).count()
    version_tag = f"v{count_existing + 1}.0-ds{snap.id}"
    model_name = (req.name or "").strip() or f"Agency RF ({snap.name} · {req.n_estimators} trees)"
    out_file = MODELS_DIR / f"ws_{ws.id}_{int(time.time() * 1000)}_forest.json"

    try:
        payload = train_random_forest_on_records(
            ds["records"],
            out_path=out_file,
            model_name=model_name,
            n_estimators=req.n_estimators,
            max_depth=req.max_depth,
            min_samples_leaf=req.min_samples_leaf,
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))

    metrics = payload["metrics"]
    tm = TrainedModel(
        workspace_id=ws.id,
        dataset_id=snap.id,
        name=model_name,
        version_tag=version_tag,
        model_path=str(out_file),
        roc_auc=metrics["auc"],
        top20_booking_rate=metrics["top20_booking_rate"],
        test_base_rate=metrics["test_base_rate"],
        test_rows=metrics["test_rows"],
        n_estimators=req.n_estimators,
        max_depth=req.max_depth,
        decile_rates_json=json.dumps(metrics["decile_rates"]),
        params_json=json.dumps(payload["params"]),
        is_prebuilt=False,
        created_by_name=ctx.user.full_name,
    )
    db.add(tm)
    db.flush()
    ws.active_model_id = tm.id

    log_audit(
        db,
        workspace_id=ws.id,
        actor_name=ctx.user.full_name,
        actor_role=ctx.role,
        action="MODEL_TRAINED",
        entity_type="model",
        entity_ref=version_tag,
        detail=f"Trained '{model_name}' on {snap.name}: ROC-AUC={tm.roc_auc:.4f}, Top-20%={tm.top20_booking_rate:.2%}.",
    )
    db.commit()
    db.refresh(tm)

    _, scored = get_scored_dataset(snap, tm)
    return {
        "model": serialize_model(tm, ws.active_model_id),
        "global_drivers": scored["global_drivers"] if scored else [],
    }


@router.post("/upload")
async def upload_forest_model(
    file: UploadFile = File(...),
    ctx: WorkspaceContext = Depends(get_workspace_context),
    db: Session = Depends(get_db),
):
    require_admin(ctx, "upload a model")
    raw = await file.read(settings.MAX_UPLOAD_MB * 1024 * 1024 + 1)
    if len(raw) > settings.MAX_UPLOAD_MB * 1024 * 1024:
        raise HTTPException(status_code=413, detail=f"Model file is larger than {settings.MAX_UPLOAD_MB} MB.")
    try:
        payload = json.loads(raw.decode("utf-8"))
    except Exception:
        raise HTTPException(status_code=400, detail="Invalid JSON model file.")
    if not isinstance(payload, dict):
        raise HTTPException(status_code=400, detail="forest.json must be a JSON object.")

    problem = validate_forest_payload(payload)
    if problem:
        raise HTTPException(status_code=400, detail=problem)

    ws = ctx.workspace
    out_file = MODELS_DIR / f"ws_{ws.id}_{int(time.time() * 1000)}_uploaded_forest.json"
    out_file.write_bytes(raw)

    metrics = payload.get("metrics") or {}
    params = payload.get("params") or {}
    count_existing = db.query(TrainedModel).filter(TrainedModel.workspace_id == ws.id).count()
    version_tag = f"v{count_existing + 1}.0-upload"

    tm = TrainedModel(
        workspace_id=ws.id,
        dataset_id=ws.active_dataset_id,
        name=payload.get("name") or (file.filename or "Uploaded Random Forest"),
        version_tag=version_tag,
        model_path=str(out_file),
        roc_auc=float(metrics.get("auc", 0.0)),
        top20_booking_rate=float(metrics.get("top20_booking_rate", 0.0)),
        test_base_rate=float(metrics.get("test_base_rate", 0.15)),
        test_rows=int(metrics.get("test_rows", 0)),
        n_estimators=len(payload["trees"]),
        max_depth=int(params.get("max_depth", 8)),
        decile_rates_json=json.dumps(metrics.get("decile_rates", [])),
        params_json=json.dumps(params),
        is_prebuilt=False,
        created_by_name=ctx.user.full_name,
    )
    db.add(tm)
    db.flush()
    ws.active_model_id = tm.id
    log_audit(
        db,
        workspace_id=ws.id,
        actor_name=ctx.user.full_name,
        actor_role=ctx.role,
        action="MODEL_UPLOADED",
        entity_type="model",
        entity_ref=version_tag,
        detail=f"Uploaded model file '{file.filename}'.",
    )
    db.commit()
    db.refresh(tm)
    return serialize_model(tm, ws.active_model_id)


@router.post("/{model_id}/activate")
def activate_model(
    model_id: int,
    ctx: WorkspaceContext = Depends(get_workspace_context),
    db: Session = Depends(get_db),
):
    require_admin(ctx, "change the active model")
    tm = db.query(TrainedModel).filter(TrainedModel.id == model_id, TrainedModel.workspace_id == ctx.workspace.id).first()
    if not tm:
        raise HTTPException(status_code=404, detail="Model not found.")
    ctx.workspace.active_model_id = tm.id
    db.commit()
    return serialize_model(tm, ctx.workspace.active_model_id)


@router.get("/{model_id}/download")
def download_model(
    model_id: int,
    ctx: WorkspaceContext = Depends(get_workspace_context),
    db: Session = Depends(get_db),
):
    tm = db.query(TrainedModel).filter(TrainedModel.id == model_id, TrainedModel.workspace_id == ctx.workspace.id).first()
    if not tm or not Path(tm.model_path).exists():
        raise HTTPException(status_code=404, detail="Model artifact not found.")
    return FileResponse(tm.model_path, media_type="application/json", filename=f"{tm.version_tag}_forest.json")
