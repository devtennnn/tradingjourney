import time

import jwt
import pytest
from cryptography.hazmat.primitives.asymmetric import ec
from fastapi.testclient import TestClient

from app.core import auth
from app.core.config import get_settings
from app.main import create_app

S = get_settings()


def tok(key=None, alg="HS256", **kw):
    c = {"sub": "11111111-1111-1111-1111-111111111111", "aud": "authenticated", "role": "authenticated",
         "email": "a@b.c", "exp": int(time.time()) + 600, "iss": S.jwt_issuer}
    c.update(kw)
    return jwt.encode(c, key or S.supabase_jwt_secret, algorithm=alg)


def test_hs256_ok():
    assert auth.decode_token(tok(), S)["sub"].startswith("1111")


@pytest.mark.parametrize("kw", [{"exp": int(time.time()) - 5}, {"aud": "anon"}, {"iss": "https://evil/auth/v1"}])
def test_bad_claims(kw):
    with pytest.raises(jwt.InvalidTokenError):
        auth.decode_token(tok(**kw), S)


def test_wrong_secret():
    with pytest.raises(jwt.InvalidTokenError):
        auth.decode_token(tok(key="another-secret-that-is-long-enough-0123456789abcdef"), S)


def test_alg_none_rejected():
    t = jwt.encode({"sub": "x", "aud": "authenticated", "exp": int(time.time()) + 60}, None, algorithm="none")
    with pytest.raises(jwt.InvalidTokenError):
        auth.decode_token(t, S)


def test_es256_via_jwks(monkeypatch):
    k = ec.generate_private_key(ec.SECP256R1())

    class FakeKey:
        key = k.public_key()

    class FakeClient:
        def get_signing_key_from_jwt(self, _):
            return FakeKey()

    monkeypatch.setattr(auth, "_jwks_client", lambda url: FakeClient())
    assert auth.decode_token(tok(key=k, alg="ES256"), S)["role"] == "authenticated"
    other = ec.generate_private_key(ec.SECP256R1())
    with pytest.raises(jwt.InvalidTokenError):
        auth.decode_token(tok(key=other, alg="ES256"), S)


def test_me_requires_login():
    c = TestClient(create_app())
    assert c.get("/v1/me").status_code == 401
    assert c.get("/v1/me", headers={"Authorization": "Bearer junk"}).status_code == 401


def test_service_role_token_not_accepted_as_member():
    c = TestClient(create_app())
    r = c.get("/v1/me", headers={"Authorization": "Bearer " + tok(role="service_role")})
    assert r.status_code == 401


class _R:
    def __init__(self, code, body):
        self.status_code, self._b = code, body

    def json(self):
        return self._b


def _no_secret():
    return S.model_copy(update={"supabase_jwt_secret": "", "supabase_anon_key": "anon-public-key"})


def test_hs256_without_secret_asks_auth_server(monkeypatch):
    calls = []

    def fake_get(url, headers, timeout):
        calls.append((url, headers["apikey"]))
        return _R(200, {"id": "11111111-1111-1111-1111-111111111111", "aud": "authenticated", "email": "a@b.c"})
    monkeypatch.setattr(auth.httpx, "get", fake_get)
    auth._seen.clear()
    t = tok(key="whatever-secret-we-do-not-know-0123456789abcdefgh")
    assert auth.decode_token(t, _no_secret())["sub"].startswith("1111")
    auth.decode_token(t, _no_secret())
    assert len(calls) == 1 and calls[0][0].endswith("/auth/v1/user")        # second call served from cache


def test_auth_server_rejection_and_mismatch(monkeypatch):
    auth._seen.clear()
    monkeypatch.setattr(auth.httpx, "get", lambda url, headers, timeout: _R(401, {}))
    with pytest.raises(jwt.InvalidTokenError):
        auth.decode_token(tok(), _no_secret())
    monkeypatch.setattr(auth.httpx, "get", lambda url, headers, timeout: _R(200, {"id": "someone-else", "aud": "authenticated"}))
    with pytest.raises(jwt.InvalidTokenError):
        auth.decode_token(tok(), _no_secret())
