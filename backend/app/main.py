from contextlib import asynccontextmanager
import os
from pathlib import Path

from fastapi.middleware.cors import CORSMiddleware
from fastapi import FastAPI, HTTPException
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles
from sqlalchemy import text

from app.api.cheat_sheets import router as cheat_sheets_router
from app.api.conversations import router as conversations_router
from app.api.personalization import router as personalization_router
from app.api.progress import router as progress_router
from app.api.questions import router as questions_router
from app.api.tutor import router as tutor_router
from app.api.voice import router as voice_router
from app.core.database import Base, engine
import app.models.conversation  # noqa: F401
import app.models.learner  # noqa: F401
import app.models.question  # noqa: F401


@asynccontextmanager
async def lifespan(_app: FastAPI):
    try:
        Base.metadata.create_all(bind=engine)
    except Exception:
        pass
    yield


app = FastAPI(
    title="LAIT API",
    description="Learner-Adaptive AI Tutor for GATE DA",
    version="0.3.0",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=[origin.strip() for origin in os.getenv(
        "CORS_ORIGINS", "http://localhost:5173,http://localhost:5174,http://127.0.0.1:5173,http://127.0.0.1:5174"
    ).split(",") if origin.strip()],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"]
)

app.include_router(questions_router)
app.include_router(progress_router)
app.include_router(conversations_router)
app.include_router(personalization_router)
app.include_router(tutor_router)
app.include_router(cheat_sheets_router)
app.include_router(voice_router)


@app.get("/")
def root():
    index = Path(__file__).resolve().parent / "static" / "index.html"
    if index.exists():
        return FileResponse(index)
    return {
        "application": "LAIT",
        "status": "running",
        "version": "0.3.0"
    }


@app.get("/health")
def health_check():
    try:
        with engine.connect() as connection:
            connection.execute(text("SELECT 1"))
        return {"status": "healthy", "database": "connected"}
    except Exception:
        raise HTTPException(status_code=503, detail="Database unavailable")


static_directory = Path(__file__).resolve().parent / "static"
if static_directory.exists():
    app.mount("/", StaticFiles(directory=static_directory, html=True), name="frontend")
