import hashlib
import json
import os
import threading
import time
from urllib.error import HTTPError, URLError
from urllib.request import Request, urlopen

from fastapi import Header, HTTPException

_TOKEN_CACHE_TTL_SECONDS = 60.0
_TOKEN_CACHE_MAX = 256
_token_cache: dict[str, tuple[float, dict]] = {}
_token_cache_lock = threading.Lock()


def _cached_user(token_hash: str) -> dict | None:
    now = time.monotonic()
    with _token_cache_lock:
        entry = _token_cache.get(token_hash)
        if not entry:
            return None
        expires_at, user = entry
        if expires_at <= now:
            _token_cache.pop(token_hash, None)
            return None
        return dict(user)


def _store_cached_user(token_hash: str, user: dict) -> None:
    with _token_cache_lock:
        if len(_token_cache) >= _TOKEN_CACHE_MAX:
            _token_cache.clear()
        _token_cache[token_hash] = (time.monotonic() + _TOKEN_CACHE_TTL_SECONDS, dict(user))


def get_current_user(authorization: str | None = Header(default=None)) -> dict:
    supabase_url = os.getenv("SUPABASE_URL", "").rstrip("/")
    anon_key = os.getenv("SUPABASE_ANON_KEY", "")
    if not supabase_url or not anon_key:
        raise HTTPException(status_code=503, detail="Supabase Auth is not configured on the server.")
    if not authorization or not authorization.lower().startswith("bearer "):
        raise HTTPException(status_code=401, detail="Sign in to continue.")
    token = authorization[7:].strip()
    if not token:
        raise HTTPException(status_code=401, detail="Sign in to continue.")
    token_hash = hashlib.sha256(token.encode("utf-8")).hexdigest()
    cached = _cached_user(token_hash)
    if cached is not None:
        return cached
    request = Request(
        f"{supabase_url}/auth/v1/user",
        headers={"apikey": anon_key, "Authorization": f"Bearer {token}"},
    )
    try:
        with urlopen(request, timeout=8) as response:
            user = json.loads(response.read().decode("utf-8"))
    except HTTPError as error:
        if error.code in {400, 401, 403}:
            raise HTTPException(status_code=401, detail="Your session has expired. Sign in again.") from error
        raise HTTPException(status_code=503, detail="Supabase Auth could not verify your session.") from error
    except (URLError, TimeoutError, json.JSONDecodeError) as error:
        raise HTTPException(status_code=503, detail="Supabase Auth is temporarily unavailable.") from error
    user_id = user.get("id") if isinstance(user, dict) else None
    if not user_id:
        raise HTTPException(status_code=401, detail="Your session is invalid. Sign in again.")
    resolved = {"id": str(user_id), "email": user.get("email"), "metadata": user.get("user_metadata") or {}}
    _store_cached_user(token_hash, resolved)
    return resolved
