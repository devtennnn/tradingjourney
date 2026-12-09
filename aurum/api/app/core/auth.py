"""Supabase Auth verification. AURUM shares the AROM TRADE login: the browser sends the Supabase access token,
the API verifies its signature, issuer, audience and expiry before trusting anything in it."""
from dataclasses import dataclass
from functools import lru_cache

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


@lru_cache
def _jwks_client(url: str) -> jwt.PyJWKClient:
    return jwt.PyJWKClient(url, cache_keys=True, lifespan=600)


def decode_token(token: str, settings: Settings) -> dict:
    """Returns the verified claims or raises jwt.InvalidTokenError."""
    alg = jwt.get_unverified_header(token).get("alg")
    opts = {"require": ["exp", "sub", "aud"]}
    if alg == "HS256":
        if not settings.supabase_jwt_secret:
            raise jwt.InvalidTokenError("HS256 token but no shared secret configured")
        key = settings.supabase_jwt_secret
    elif alg in _ASYMMETRIC:
        if not settings.supabase_url:
            raise jwt.InvalidTokenError("no Supabase URL configured")
        key = _jwks_client(settings.jwks_url).get_signing_key_from_jwt(token).key
    else:
        raise jwt.InvalidTokenError(f"algorithm {alg!r} not accepted")
    return jwt.decode(token, key, algorithms=[alg], audience=settings.jwt_audience,
                      issuer=settings.jwt_issuer if settings.supabase_url else None, options=opts)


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
    return CurrentUser(id=c["sub"], email=c.get("email"), role=c["role"])
