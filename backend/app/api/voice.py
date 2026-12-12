from fastapi import APIRouter, Depends, HTTPException
from fastapi.responses import Response
from pydantic import BaseModel, Field

from app.core.auth import get_current_user
from app.services.voice import VoiceServiceError, synthesize_lait_voice, voice_config

router = APIRouter(prefix="/api/voice", tags=["Voice"])


class VoiceSpeakRequest(BaseModel):
    text: str = Field(min_length=1, max_length=6000)


@router.get("/status")
def read_voice_status(_current_user: dict = Depends(get_current_user)):
    return voice_config()


@router.post("/speak")
def speak_with_lait_voice(
    payload: VoiceSpeakRequest,
    _current_user: dict = Depends(get_current_user),
):
    try:
        audio_bytes, voice_id, model_id = synthesize_lait_voice(payload.text)
    except VoiceServiceError as exc:
        raise HTTPException(status_code=exc.status_code, detail=exc.detail)
    return Response(
        content=audio_bytes,
        media_type="audio/mpeg",
        headers={
            "X-LAIT-Voice-ID": voice_id,
            "X-LAIT-Voice-Model": model_id,
            "Cache-Control": "no-store",
        },
    )
