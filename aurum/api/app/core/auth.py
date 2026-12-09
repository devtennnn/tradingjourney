"""Supabase Auth verification. AURUM shares the AROM TRADE login: the browser sends the Supabase access token,
the API verifies its signature, issuer, audience and expiry before trusting anything in it."""
import time
from dataclasses import dataclass, field
from functools import lru_cache

import httpx

import jwt
from fastapi import Depends, HTTPException, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer

from app.core.config import Settings, get_settings

_bearer = HTTPBearer(auto_error=False)
_ASYMMETRIC = {"ES256", "RS256", "EdDSA"}


@dataclass(frozen=True)
class CurrentUser:
    id: str
    email: str | None
    role: str
    token: str = field(default="", repr=False)   # the member's own access token, for calls made on their behalf


@lru_cache
def _jwks_client(url: str) -> jwt.PyJWKClient:
    return jwt.PyJWKClient(url, cache_keys=True, lifespan=600)


def decode_token(token: str, settings: Settings) -> dict:
    """Returns the verified claims or raises jwt.InvalidTokenError."""
    alg = jwt.get_unverified_header(token).get("alg")
    opts = {"require": ["exp", "sub", "aud"]}
    if alg == "HS256":
        if not settings.supabase_jwt_secret:
            return verify_with_auth_server(token, settings)
        key = settings.supabase_jwt_secret
    elif alg in _ASYMMETRIC:
        if not settings.supabase_url:
            raise jwt.InvalidTokenError("no Supabase URL configured")
        key = _jwks_client(settings.jwks_url).get_signing_key_from_jwt(token).key
    else:
        raise jwt.InvalidTokenError(f"algorithm {alg!r} not accepted")
    return jwt.decode(token, key, algorithms=[alg], audience=settings.jwt_audience,
                      issuer=settings.jwt_issuer if settings.supabase_url else None, options=opts)


_seen: dict[str, tuple[float, dict]] = {}


def verify_with_auth_server(token: str, settings: Settings) -> dict:
    """No shared secret configured: ask Supabase Auth itself (GET /auth/v1/user). Successful answers are cached
    for 60 s per token so a page load does not call Auth once per request."""
    now = time.time()
    hit = _seen.get(token)
    if hit and now - hit[0] < 60:
        return hit[1]
    if not (settings.supabase_url and settings.supabase_anon_key):
        raise jwt.InvalidTokenError("HS256 token but neither a secret nor the Auth server is configured")
    try:
        r = httpx.get(settings.supabase_url.rstrip("/") + "/auth/v1/user", timeout=5,
                      headers={"apikey": settings.supabase_anon_key, "Authorization": "Bearer " + token})
    except httpx.HTTPError:
        raise jwt.InvalidTokenError("Auth server unreachable") from None
    if r.status_code != 200:
        raise jwt.InvalidTokenError("Auth server rejected the token")
    u = r.json()
    unverified = jwt.decode(token, options={"verify_signature": False})
    if u.get("id") != unverified.get("sub") or u.get("aud") != settings.jwt_audience:
        raise jwt.InvalidTokenError("token / user mismatch")
    claims = {"sub": u["id"], "email": u.get("email"), "role": unverified.get("role"), "aud": u.get("aud")}
    if len(_seen) > 5000:
        _seen.clear()
    _seen[token] = (now, claims)
    return claims


def current_user(creds: HTTPAuthorizationCredentials | None = Depends(_bearer),
                 settings: Settings = Depends(get_settings)) -> CurrentUser:
    if creds is None or creds.scheme.lower() != "bearer":
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Sign in required", headers={"WWW-Authenticate": "Bearer"})
    try:
        c = decode_token(creds.credentials, settings)
    except jwt.InvalidTokenError:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Invalid or expired session", headers={"WWW-Authenticate": "Bearer"})
    if c.get("role") != "authenticated":
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Invalid session")
    return CurrentUser(id=c["sub"], email=c.get("email"), role=c["role"], token=creds.credentials)
