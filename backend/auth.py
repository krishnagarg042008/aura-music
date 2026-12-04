"""
AURA Authentication & Security Primitives — stdlib scrypt password hashing,
cryptographic session tokens, HMAC-signed OAuth state cookies, and PKCE helpers.
"""

from __future__ import annotations

import base64
import hashlib
import hmac
import json
import os
import re
import secrets
import time
from pathlib import Path
from typing import Any, Dict, Optional, Tuple
from urllib.parse import urlencode

EMAIL_RE = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")
SESSION_COOKIE_NAME = "aura_session"
OAUTH_TX_COOKIE_NAME = "aura_oauth_tx"
SESSION_TTL_SECONDS = 30 * 24 * 3600  # 30 days
OAUTH_TX_TTL_SECONDS = 600  # 10 minutes
DEVICE_CODE_TTL_SECONDS = 300  # 5 minutes

GOOGLE_AUTH_URL = "https://accounts.google.com/o/oauth2/v2/auth"
GOOGLE_TOKEN_URL = "https://oauth2.googleapis.com/token"
GOOGLE_USERINFO_URL = "https://openidconnect.googleapis.com/v1/userinfo"


def normalize_email(email: str) -> str:
    return (email or "").strip().lower()


def validate_email(email: str) -> str:
    norm = normalize_email(email)
    if not norm or len(norm) > 254 or not EMAIL_RE.fullmatch(norm):
        raise ValueError("Please enter a valid email address.")
    return norm


def validate_password(password: str) -> str:
    if not isinstance(password, str) or len(password) < 8:
        raise ValueError("Password must be at least 8 characters long.")
    if len(password) > 128:
        raise ValueError("Password must be 128 characters or fewer.")
    return password


def sanitize_display_name(name: str, fallback: str = "Listener") -> str:
    cleaned = re.sub(r"\s+", " ", (name or "").strip())
    return (cleaned[:60] if cleaned else fallback)


def hash_password(password: str) -> str:
    salt = os.urandom(16)
    digest = hashlib.scrypt(password.encode("utf-8"), salt=salt, n=16384, r=8, p=1, dklen=32)
    return f"scrypt$v1${salt.hex()}${digest.hex()}"


def verify_password(password: str, encoded_hash: str) -> bool:
    if not password or not encoded_hash or "$" not in encoded_hash:
        return False
    try:
        parts = encoded_hash.split("$")
        if len(parts) != 4 or parts[0] != "scrypt" or parts[1] != "v1":
            return False
        salt = bytes.fromhex(parts[2])
        expected = bytes.fromhex(parts[3])
        actual = hashlib.scrypt(password.encode("utf-8"), salt=salt, n=16384, r=8, p=1, dklen=len(expected))
        return hmac.compare_digest(actual, expected)
    except Exception:
        return False


def generate_session_token() -> Tuple[str, str]:
    """Return (raw_token, sha256_hex_hash)."""
    raw = secrets.token_urlsafe(32)
    return raw, hash_session_token(raw)


def hash_session_token(raw_token: str) -> str:
    return hashlib.sha256((raw_token or "").encode("utf-8")).hexdigest()


def generate_device_code() -> str:
    """Return a zero-padded 6-digit pairing code."""
    return f"{secrets.randbelow(1_000_000):06d}"


def resolve_signing_secret(data_dir: Path) -> bytes:
    env_secret = os.environ.get("AURA_SESSION_SECRET", "").strip()
    if env_secret:
        return hashlib.sha256(env_secret.encode("utf-8")).digest()
    secret_file = data_dir / ".session_secret"
    try:
        if secret_file.is_file():
            stored = secret_file.read_text(encoding="utf-8").strip()
            if len(stored) >= 32:
                return bytes.fromhex(stored) if re.fullmatch(r"[0-9a-f]+", stored) else stored.encode("utf-8")
        data_dir.mkdir(parents=True, exist_ok=True)
        generated = secrets.token_hex(32)
        secret_file.write_text(generated, encoding="utf-8")
        try:
            os.chmod(secret_file, 0o600)
        except OSError:
            pass
        return bytes.fromhex(generated)
    except OSError:
        return secrets.token_bytes(32)


def sign_payload(payload: Dict[str, Any], secret: bytes) -> str:
    raw = json.dumps(payload, separators=(",", ":"), sort_keys=True).encode("utf-8")
    b64 = base64.urlsafe_b64encode(raw).decode("ascii").rstrip("=")
    sig = hmac.new(secret, b64.encode("ascii"), hashlib.sha256).digest()
    sig_b64 = base64.urlsafe_b64encode(sig).decode("ascii").rstrip("=")
    return f"{b64}.{sig_b64}"


def unsign_payload(token: str, secret: bytes, max_age_sec: int) -> Optional[Dict[str, Any]]:
    if not token or "." not in token:
        return None
    try:
        b64, sig_b64 = token.split(".", 1)
        expected_sig = hmac.new(secret, b64.encode("ascii"), hashlib.sha256).digest()
        expected_b64 = base64.urlsafe_b64encode(expected_sig).decode("ascii").rstrip("=")
        if not hmac.compare_digest(sig_b64, expected_b64):
            return None
        padded = b64 + "=" * (-len(b64) % 4)
        data = json.loads(base64.urlsafe_b64decode(padded).decode("utf-8"))
        if not isinstance(data, dict):
            return None
        iat = float(data.get("iat", 0))
        if max_age_sec > 0 and (time.time() - iat) > max_age_sec:
            return None
        return data
    except Exception:
        return None


def get_google_oauth_config() -> Tuple[str, str, str]:
    cid = os.environ.get("GOOGLE_CLIENT_ID", "").strip()
    csec = os.environ.get("GOOGLE_CLIENT_SECRET", "").strip()
    redir = os.environ.get("GOOGLE_REDIRECT_URI", "").strip()
    return cid, csec, redir


def build_google_pkce_auth_url(
    *,
    client_id: str,
    redirect_uri: str,
    state: str,
    code_verifier: str,
) -> str:
    digest = hashlib.sha256(code_verifier.encode("ascii")).digest()
    challenge = base64.urlsafe_b64encode(digest).decode("ascii").rstrip("=")
    params = {
        "client_id": client_id,
        "redirect_uri": redirect_uri,
        "response_type": "code",
        "scope": "openid email profile",
        "state": state,
        "code_challenge": challenge,
        "code_challenge_method": "S256",
        "prompt": "select_account",
    }
    return f"{GOOGLE_AUTH_URL}?{urlencode(params)}"
