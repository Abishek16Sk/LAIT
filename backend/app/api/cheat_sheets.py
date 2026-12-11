from fastapi import APIRouter, Depends, HTTPException
from fastapi.responses import Response
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.api.questions import get_db
from app.core.auth import get_current_user
from app.models.learner import CheatSheet, LearnerProfile
from app.services.cheat_sheet import generate_personalized_cheat_sheet
from app.services.pdf_export import render_cheat_sheet_pdf

router = APIRouter(prefix="/api/cheat-sheets", tags=["Personalized Cheat Sheets"])


class CheatSheetRequest(BaseModel):
    subject: str | None = Field(default="All Weak Topics", max_length=100)
    learner_tier: str | None = Field(default="auto", pattern="^(auto|foundation_builder|balanced_consolidator|gate_sprinter)$")
    focus_note: str | None = Field(default=None, max_length=600)


def _serialize_sheet(sheet: CheatSheet) -> dict:
    return {
        "id": sheet.id,
        "subject": sheet.subject,
        "learner_tier": sheet.learner_tier,
        "title": sheet.title,
        "content_markdown": sheet.content_markdown,
        "sources": sheet.sources or [],
        "metadata": sheet.metadata_json or {},
        "created_at": sheet.created_at.isoformat(),
    }


@router.get("")
def list_cheat_sheets(
    db: Session = Depends(get_db),
    current_user: dict = Depends(get_current_user),
):
    sheets = db.scalars(
        select(CheatSheet)
        .where(CheatSheet.learner_id == current_user["id"])
        .order_by(CheatSheet.created_at.desc(), CheatSheet.id.desc())
        .limit(30)
    ).all()
    return {"cheat_sheets": [_serialize_sheet(item) for item in sheets]}


@router.post("/generate")
def create_cheat_sheet(
    request: CheatSheetRequest,
    db: Session = Depends(get_db),
    current_user: dict = Depends(get_current_user),
):
    tier_arg = None if request.learner_tier == "auto" else request.learner_tier
    generated = generate_personalized_cheat_sheet(
        db,
        current_user["id"],
        subject=request.subject,
        requested_tier=tier_arg,
        focus_note=request.focus_note,
    )
    sheet = CheatSheet(
        learner_id=current_user["id"],
        subject=generated["subject"],
        learner_tier=generated["learner_tier"],
        title=generated["title"],
        content_markdown=generated["content_markdown"],
        sources=generated["sources"],
        metadata_json=generated["metadata_json"],
    )
    db.add(sheet)
    db.commit()
    db.refresh(sheet)
    return {"cheat_sheet": _serialize_sheet(sheet)}


@router.get("/{sheet_id}/pdf")
def download_cheat_sheet_pdf(
    sheet_id: int,
    db: Session = Depends(get_db),
    current_user: dict = Depends(get_current_user),
):
    sheet = db.scalar(
        select(CheatSheet).where(
            CheatSheet.id == sheet_id,
            CheatSheet.learner_id == current_user["id"],
        )
    )
    if sheet is None:
        raise HTTPException(status_code=404, detail="Cheat sheet not found.")
    profile = db.get(LearnerProfile, current_user["id"])
    meta = sheet.metadata_json or {}
    pdf_bytes = render_cheat_sheet_pdf(
        title=sheet.title,
        subject=sheet.subject,
        tier_label=meta.get("tier_label", sheet.learner_tier),
        tier_reason=meta.get("tier_reason", "Personalized via LAIT BKT + Rasch IRT."),
        content_markdown=sheet.content_markdown,
        learner_name=profile.display_name if profile else current_user.get("email"),
    )
    safe_name = "".join(ch if ch.isalnum() or ch in "-_" else "_" for ch in sheet.subject).strip("_") or "LAIT"
    return Response(
        content=pdf_bytes,
        media_type="application/pdf",
        headers={"Content-Disposition": f'attachment; filename="{safe_name}_cheat_sheet.pdf"'},
    )


@router.delete("/{sheet_id}")
def delete_cheat_sheet(
    sheet_id: int,
    db: Session = Depends(get_db),
    current_user: dict = Depends(get_current_user),
):
    sheet = db.scalar(
        select(CheatSheet).where(
            CheatSheet.id == sheet_id,
            CheatSheet.learner_id == current_user["id"],
        )
    )
    if sheet is None:
        raise HTTPException(status_code=404, detail="Cheat sheet not found.")
    db.delete(sheet)
    db.commit()
    return {"deleted": True, "id": sheet_id}
