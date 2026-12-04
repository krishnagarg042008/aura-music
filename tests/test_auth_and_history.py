import os
import tempfile
import time
import unittest
from pathlib import Path
from unittest.mock import AsyncMock, MagicMock, patch
from urllib.parse import parse_qs, urlparse

from fastapi.testclient import TestClient

import backend.main as main_mod
from backend.auth import (
    OAUTH_TX_COOKIE_NAME,
    SESSION_COOKIE_NAME,
    build_google_pkce_auth_url,
    hash_password,
    resolve_signing_secret,
    sign_payload,
    unsign_payload,
    verify_password,
)
from backend.main import app, configure_store
from backend.storage import AuraStore, resolve_default_data_dir


class TestAuthPrimitives(unittest.TestCase):
    def test_scrypt_password_hashing_and_signing(self):
        pw_hash = hash_password("AuraSpatial2026!")
        self.assertTrue(pw_hash.startswith("scrypt$v1$"))
        self.assertTrue(verify_password("AuraSpatial2026!", pw_hash))
        self.assertFalse(verify_password("WrongPassword!", pw_hash))
        self.assertFalse(verify_password("", pw_hash))

        secret = b"test_secret_32_bytes_minimum_key!"
        tok = sign_payload({"state": "abc", "iat": time.time()}, secret)
        self.assertEqual(unsign_payload(tok, secret, 60)["state"], "abc")
        self.assertIsNone(unsign_payload(tok + "tamper", secret, 60))

        expired = sign_payload({"state": "abc", "iat": time.time() - 500}, secret)
        self.assertIsNone(unsign_payload(expired, secret, 60))

    def test_pkce_google_auth_url_contains_s256(self):
        url = build_google_pkce_auth_url(
            client_id="cid-123",
            redirect_uri="http://localhost:8000/api/auth/google/callback",
            state="st-xyz",
            code_verifier="verifier-xyz",
        )
        parsed = urlparse(url)
        qs = parse_qs(parsed.query)
        self.assertEqual(parsed.netloc, "accounts.google.com")
        self.assertEqual(qs["client_id"], ["cid-123"])
        self.assertEqual(qs["code_challenge_method"], ["S256"])
        self.assertEqual(qs["state"], ["st-xyz"])


class TestAuthHistoryAndSyncEndpoints(unittest.TestCase):
    def setUp(self):
        self.test_store = AuraStore(db_path=Path(":memory:"))
        configure_store(self.test_store)
        self.client = TestClient(app)

    def tearDown(self):
        self.test_store.close()

    def test_guest_me_and_protected_endpoints_require_auth(self):
        me = self.client.get("/api/auth/me")
        self.assertEqual(me.status_code, 200)
        self.assertFalse(me.json()["authenticated"])

        self.assertEqual(self.client.get("/api/history").status_code, 401)
        self.assertEqual(self.client.get("/api/user/library").status_code, 401)

    def test_register_login_logout_history_stats_and_library_sync(self):
        # Register new user
        reg = self.client.post(
            "/api/auth/register",
            json={"email": "Listener@Example.com", "password": "StrongPassword123", "displayName": "Krishna"},
        )
        self.assertEqual(reg.status_code, 201)
        user = reg.json()["user"]
        self.assertEqual(user["email"], "listener@example.com")
        self.assertEqual(user["displayName"], "Krishna")
        self.assertIn(SESSION_COOKIE_NAME, reg.cookies)

        # Duplicate email rejected
        dup = self.client.post(
            "/api/auth/register",
            json={"email": "listener@example.com", "password": "StrongPassword123", "displayName": "Other"},
        )
        self.assertEqual(dup.status_code, 409)

        # Record plays & verify 90s replay dedupe + stats
        t0 = int(time.time() * 1000)
        r1 = self.client.post(
            "/api/history",
            json={
                "videoId": "dQw4w9WgXcQ",
                "title": "Midnight Drive",
                "artist": "Synth Artist, Guest",
                "duration": 210,
                "listenSeconds": 18,
                "soundMode": "lofi",
                "playedAt": t0,
            },
        )
        self.assertEqual(r1.status_code, 200)
        entry_id = r1.json()["entry"]["id"]

        # Same videoId within 90s updates listenSeconds in place instead of creating duplicate row
        r2 = self.client.post(
            "/api/history",
            json={
                "videoId": "dQw4w9WgXcQ",
                "title": "Midnight Drive",
                "artist": "Synth Artist, Guest",
                "duration": 210,
                "listenSeconds": 95,
                "soundMode": "slowed",
                "playedAt": t0 + 30_000,
            },
        )
        self.assertEqual(r2.status_code, 200)
        self.assertEqual(r2.json()["entry"]["id"], entry_id)
        self.assertEqual(r2.json()["entry"]["listenSeconds"], 95.0)

        # Distinct track imported in batch
        imp = self.client.post(
            "/api/history/import",
            json={
                "entries": [
                    {
                        "videoId": "BddP6PYo2gs",
                        "title": "Kesariya",
                        "artist": "Arijit Singh",
                        "duration": 268,
                        "playedAt": t0 - 200_000,
                    }
                ]
            },
        )
        self.assertEqual(imp.status_code, 200)
        self.assertEqual(imp.json()["imported"], 1)

        hist = self.client.get("/api/history").json()
        self.assertEqual(hist["total"], 2)
        self.assertEqual(hist["stats"]["totalPlays"], 2)
        self.assertEqual(hist["stats"]["uniqueTracks"], 2)
        self.assertEqual(hist["stats"]["topSoundMode"], "slowed")

        # Search filter works
        filtered = self.client.get("/api/history", params={"q": "kesariya"}).json()
        self.assertEqual(filtered["total"], 1)
        self.assertEqual(filtered["items"][0]["videoId"], "BddP6PYo2gs")

        # Library cloud sync saves and strips unrecognized keys
        put_lib = self.client.put(
            "/api/user/library",
            json={
                "state": {
                    "playlists": [{"id": "favorites", "name": "Favorites", "tracks": [{"videoId": "BddP6PYo2gs"}]}],
                    "prefs": {"volume": 0.72, "themeSkin": "pastel"},
                    "evilInjectedKey": "ignore_me",
                }
            },
        )
        self.assertEqual(put_lib.status_code, 200)
        got_lib = self.client.get("/api/user/library").json()
        self.assertEqual(got_lib["state"]["prefs"]["themeSkin"], "pastel")
        self.assertNotIn("evilInjectedKey", got_lib["state"])

        # Delete entry & logout
        self.assertEqual(self.client.delete(f"/api/history/{entry_id}").status_code, 200)
        self.assertEqual(self.client.delete(f"/api/history/{entry_id}").status_code, 404)

        self.assertEqual(self.client.post("/api/auth/logout").status_code, 200)
        self.assertFalse(self.client.get("/api/auth/me").json()["authenticated"])

        # Login with bad & good password
        self.assertEqual(
            self.client.post("/api/auth/login", json={"email": "listener@example.com", "password": "wrong"}).status_code,
            401,
        )
        ok_login = self.client.post(
            "/api/auth/login",
            json={"email": "listener@example.com", "password": "StrongPassword123"},
        )
        self.assertEqual(ok_login.status_code, 200)
        self.assertTrue(self.client.get("/api/auth/me").json()["authenticated"])

    def test_device_link_code_is_single_use(self):
        self.client.post(
            "/api/auth/register",
            json={"email": "host@example.com", "password": "Password1234", "displayName": "Host"},
        )
        code_resp = self.client.post("/api/auth/device-code")
        self.assertEqual(code_resp.status_code, 200)
        code = code_resp.json()["code"]
        self.assertEqual(len(code), 6)

        phone_client = TestClient(app)
        claim = phone_client.post("/api/auth/device-claim", json={"code": code})
        self.assertEqual(claim.status_code, 200)
        self.assertEqual(claim.json()["user"]["email"], "host@example.com")
        self.assertTrue(phone_client.get("/api/auth/me").json()["authenticated"])

        # Second claim of same single-use code fails
        reuse = TestClient(app).post("/api/auth/device-claim", json={"code": code})
        self.assertEqual(reuse.status_code, 400)

    def test_google_oauth_pkce_flow_and_state_validation(self):
        with patch.dict(
            os.environ,
            {
                "GOOGLE_CLIENT_ID": "google-cid",
                "GOOGLE_CLIENT_SECRET": "google-secret",
                "GOOGLE_REDIRECT_URI": "http://localhost:8000/api/auth/google/callback",
            },
        ):
            prov = self.client.get("/api/auth/providers").json()
            self.assertTrue(prov["google"])

            start = self.client.get("/api/auth/google", follow_redirects=False)
            self.assertEqual(start.status_code, 302)
            self.assertIn(OAUTH_TX_COOKIE_NAME, start.cookies)
            loc = start.headers["location"]
            state = parse_qs(urlparse(loc).query)["state"][0]

            # Tampered state on an isolated client is rejected without touching valid session flow
            bad_client = TestClient(app)
            bad_cb = bad_client.get(
                "/api/auth/google/callback",
                params={"code": "authcode", "state": "wrong"},
                cookies={OAUTH_TX_COOKIE_NAME: start.cookies[OAUTH_TX_COOKIE_NAME]},
                follow_redirects=False,
            )
            self.assertEqual(bad_cb.status_code, 302)
            self.assertIn("auth_error=invalid_state", bad_cb.headers["location"])

            # Valid state exchanges code & signs user in
            tok_resp = MagicMock(status_code=200)
            tok_resp.json.return_value = {"access_token": "tok-abc"}
            info_resp = MagicMock(status_code=200)
            info_resp.json.return_value = {
                "sub": "google-sub-999",
                "email": "guser@gmail.com",
                "email_verified": True,
                "name": "Aura User",
                "picture": "https://lh3.googleusercontent.com/a/photo",
            }
            mock_http = MagicMock()
            mock_http.post = AsyncMock(return_value=tok_resp)
            mock_http.get = AsyncMock(return_value=info_resp)

            with patch("backend.main.get_http_client", return_value=mock_http):
                good_cb = self.client.get(
                    "/api/auth/google/callback",
                    params={"code": "validcode", "state": state},
                    follow_redirects=False,
                )
            self.assertEqual(good_cb.status_code, 302)
            self.assertEqual(good_cb.headers["location"], "/?auth=google")
            self.assertIn(SESSION_COOKIE_NAME, good_cb.cookies)

            me = self.client.get("/api/auth/me").json()
            self.assertTrue(me["authenticated"])
            self.assertEqual(me["user"]["email"], "guser@gmail.com")
            self.assertTrue(me["user"]["hasGoogle"])
            self.assertFalse(me["user"]["hasPassword"])


class TestServerlessReadOnlyResilience(unittest.TestCase):
    def test_resolve_default_data_dir_falls_back_on_vercel_and_readonly(self):
        with tempfile.TemporaryDirectory() as tmp:
            base = Path(tmp)
            with patch.dict(os.environ, {"VERCEL": "1"}, clear=False):
                os.environ.pop("AURA_DATA_DIR", None)
                resolved = resolve_default_data_dir(base_dir=base)
                self.assertEqual(resolved, Path(tempfile.gettempdir()) / "aura_data")

            if hasattr(os, "geteuid") and os.geteuid() != 0:
                ro_base = base / "readonly_repo"
                ro_base.mkdir()
                os.chmod(ro_base, 0o555)
                try:
                    env_clean = {k: v for k, v in os.environ.items() if k not in ("VERCEL", "VERCEL_ENV", "AURA_DATA_DIR")}
                    with patch.dict(os.environ, env_clean, clear=True):
                        resolved_ro = resolve_default_data_dir(base_dir=ro_base)
                        self.assertEqual(resolved_ro, Path(tempfile.gettempdir()) / "aura_data")
                finally:
                    os.chmod(ro_base, 0o755)

    def test_app_boots_and_serves_auth_when_db_path_is_readonly(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            ro_task = root / "ro_task"
            ro_task.mkdir()
            temp_fallback_dir = root / "tmp_dir"
            temp_fallback_dir.mkdir()
            prev_store = main_mod.store
            prev_init = main_mod._store_initialized
            fallback_store = None

            if hasattr(os, "geteuid") and os.geteuid() != 0:
                os.chmod(ro_task, 0o555)
            try:
                with patch("backend.storage.tempfile.gettempdir", return_value=str(temp_fallback_dir)):
                    fallback_store = AuraStore(db_path=ro_task / "data" / "aura_music.db")
                    configure_store(fallback_store)
                    with TestClient(app) as client:
                        home = client.get("/")
                        self.assertEqual(home.status_code, 200)
                        me = client.get("/api/auth/me")
                        self.assertEqual(me.status_code, 200)
                        self.assertFalse(me.json()["authenticated"])
                        reg = client.post(
                            "/api/auth/register",
                            json={
                                "email": "serverless@example.com",
                                "password": "StrongPassword123",
                                "displayName": "Vercel User",
                            },
                        )
                        self.assertEqual(reg.status_code, 201)
                self.assertEqual(len(resolve_signing_secret(ro_task / "data")), 32)
            finally:
                if fallback_store is not None:
                    fallback_store.close()
                if hasattr(os, "geteuid") and os.geteuid() != 0:
                    os.chmod(ro_task, 0o755)
                main_mod.store = prev_store
                main_mod._store_initialized = prev_init

    def test_lifespan_survives_deferred_db_init_failure(self):
        with patch("backend.main.get_store", side_effect=RuntimeError("DB temporarily offline")):
            with TestClient(app) as client:
                self.assertEqual(client.get("/health").status_code, 200)
                self.assertEqual(client.get("/").status_code, 200)


if __name__ == "__main__":
    unittest.main()
