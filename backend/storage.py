"""
AURA Persistence Layer — SQLite (default zero-config local/LAN) & PostgreSQL (via DATABASE_URL).

Stores:
  - users & oauth_accounts (Email/Password + Google OAuth 2.0)
  - sessions & 6-digit single-use LAN device link codes
  - listening_history (deduplicated cloud play log + aggregate stats)
  - user_library (synced playlists, preferences, custom LRC & offsets)
"""

from __future__ import annotations

import json
import os
import sqlite3
import tempfile
import threading
import time
import uuid
from pathlib import Path
from typing import Any, Callable, Dict, List, Optional, Sequence, Tuple

from backend.auth import (
    DEVICE_CODE_TTL_SECONDS,
    SESSION_TTL_SECONDS,
    generate_device_code,
    generate_session_token,
    hash_session_token,
    normalize_email,
    sanitize_display_name,
)


def _now_sec() -> float:
    return time.time()


def _now_ms() -> int:
    return int(time.time() * 1000)


def _is_dir_writable(target_dir: Path) -> bool:
    """Probe whether target_dir can be created and written to on this filesystem."""
    try:
        target_dir.mkdir(parents=True, exist_ok=True)
        fd, probe_path = tempfile.mkstemp(dir=str(target_dir), prefix=".aura_probe_")
        os.close(fd)
        os.unlink(probe_path)
        return True
    except OSError:
        return False


def resolve_default_data_dir(base_dir: Optional[Path] = None) -> Path:
    """Return a writable data directory, falling back to temp storage on serverless/read-only hosts."""
    env_dir = os.environ.get("AURA_DATA_DIR", "").strip()
    if env_dir:
        return Path(env_dir)

    is_serverless = bool(
        os.environ.get("VERCEL")
        or os.environ.get("VERCEL_ENV")
        or os.environ.get("AWS_LAMBDA_FUNCTION_NAME")
        or os.environ.get("NOW_REGION")
    )
    if not is_serverless:
        repo_root = base_dir if base_dir is not None else Path(__file__).resolve().parent.parent
        local_dir = repo_root / "data"
        if _is_dir_writable(local_dir):
            return local_dir

    return Path(tempfile.gettempdir()) / "aura_data"


class AuraStore:
    """Thread-safe unified database store supporting SQLite (default) and PostgreSQL."""

    def __init__(
        self,
        db_url: Optional[str] = None,
        db_path: Optional[Path] = None,
    ) -> None:
        raw_url = (db_url if db_url is not None else os.environ.get("DATABASE_URL", "")).strip()
        self.is_postgres = raw_url.startswith("postgres://") or raw_url.startswith("postgresql://")
        self.db_url = raw_url

        if db_path is not None:
            self.db_path: Optional[Path] = Path(db_path)
        else:
            env_path = os.environ.get("AURA_DB_PATH", "").strip()
            self.db_path = Path(env_path) if env_path else (resolve_default_data_dir() / "aura_music.db")

        self._lock = threading.RLock()
        self._conn: Any = None
        self._psycopg: Any = None

    def _open_sqlite(self, target_path: Path) -> sqlite3.Connection:
        path_str = str(target_path)
        if path_str != ":memory:":
            target_path.parent.mkdir(parents=True, exist_ok=True)
        conn = sqlite3.connect(path_str, check_same_thread=False, timeout=15.0)
        conn.row_factory = sqlite3.Row
        conn.execute("PRAGMA foreign_keys = ON;")
        if path_str != ":memory:":
            try:
                conn.execute("PRAGMA journal_mode = WAL;")
                conn.execute("PRAGMA synchronous = NORMAL;")
            except sqlite3.Error:
                pass
        return conn

    def _connect(self) -> Any:
        if self._conn is not None:
            if self.is_postgres and getattr(self._conn, "closed", False):
                self._conn = None
            else:
                return self._conn

        if self.is_postgres:
            import psycopg  # Optional production dependency

            self._psycopg = psycopg
            conn = psycopg.connect(self.db_url, autocommit=False)
            self._conn = conn
            return conn

        assert self.db_path is not None
        candidates: List[Path] = [self.db_path]
        if str(self.db_path) != ":memory:":
            tmp_fallback = Path(tempfile.gettempdir()) / "aura_data" / "aura_music.db"
            if tmp_fallback != self.db_path:
                candidates.append(tmp_fallback)
            candidates.append(Path(":memory:"))

        last_exc: Optional[Exception] = None
        for candidate in candidates:
            try:
                conn = self._open_sqlite(candidate)
                self.db_path = candidate
                self._conn = conn
                return conn
            except (OSError, sqlite3.Error) as exc:
                last_exc = exc
                continue

        assert last_exc is not None
        raise last_exc

    def _adapt_sql(self, sql: str) -> str:
        return sql.replace("?", "%s") if self.is_postgres else sql

    def _rollback_quietly(self, conn: Any, exc: Optional[Exception] = None) -> None:
        try:
            conn.rollback()
        except Exception:
            pass
        if self.is_postgres and (
            getattr(conn, "closed", False)
            or (exc is not None and exc.__class__.__name__ in ("OperationalError", "InterfaceError"))
        ):
            try:
                conn.close()
            except Exception:
                pass
            self._conn = None

    def _row_to_dict(self, cur: Any, row: Any) -> Optional[Dict[str, Any]]:
        if row is None:
            return None
        if isinstance(row, dict):
            return dict(row)
        if isinstance(row, sqlite3.Row):
            return {k: row[k] for k in row.keys()}
        cols = [d[0] for d in cur.description]
        return {cols[i]: row[i] for i in range(len(cols))}

    def _run_query(self, sql: str, params: Sequence[Any], extractor: Callable[[Any], Any]) -> Any:
        with self._lock:
            conn = self._connect()
            cur = conn.cursor()
            try:
                cur.execute(self._adapt_sql(sql), params)
                result = extractor(cur)
                conn.commit()
                return result
            except Exception as exc:
                self._rollback_quietly(conn, exc)
                raise
            finally:
                cur.close()

    def _exec_fetchall(self, sql: str, params: Sequence[Any] = ()) -> List[Dict[str, Any]]:
        def _extract_all(cur: Any) -> List[Dict[str, Any]]:
            rows = cur.fetchall()
            cols = [d[0] for d in (cur.description or [])]
            out: List[Dict[str, Any]] = []
            for row in rows:
                if isinstance(row, sqlite3.Row):
                    out.append({k: row[k] for k in row.keys()})
                elif isinstance(row, dict):
                    out.append(dict(row))
                else:
                    out.append({cols[i]: row[i] for i in range(len(cols))})
            return out

        return self._run_query(sql, params, _extract_all)

    def _exec_fetchone(self, sql: str, params: Sequence[Any] = ()) -> Optional[Dict[str, Any]]:
        return self._run_query(sql, params, lambda cur: self._row_to_dict(cur, cur.fetchone()))

    def _exec_run(self, sql: str, params: Sequence[Any] = ()) -> int:
        return self._run_query(sql, params, lambda cur: cur.rowcount if cur.rowcount is not None else 0)

    def init_schema(self) -> None:
        id_pk = "BIGSERIAL PRIMARY KEY" if self.is_postgres else "INTEGER PRIMARY KEY AUTOINCREMENT"
        statements = [
            """
            CREATE TABLE IF NOT EXISTS users (
                id TEXT PRIMARY KEY,
                email TEXT UNIQUE,
                display_name TEXT NOT NULL,
                avatar_url TEXT NOT NULL DEFAULT '',
                password_hash TEXT NOT NULL DEFAULT '',
                created_at BIGINT NOT NULL
            )
            """,
            """
            CREATE TABLE IF NOT EXISTS oauth_accounts (
                provider TEXT NOT NULL,
                provider_sub TEXT NOT NULL,
                user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
                email TEXT NOT NULL DEFAULT '',
                created_at BIGINT NOT NULL,
                PRIMARY KEY (provider, provider_sub)
            )
            """,
            """
            CREATE TABLE IF NOT EXISTS sessions (
                token_hash TEXT PRIMARY KEY,
                user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
                device_label TEXT NOT NULL DEFAULT 'Web Browser',
                created_at BIGINT NOT NULL,
                expires_at BIGINT NOT NULL,
                last_seen_at BIGINT NOT NULL
            )
            """,
            """
            CREATE TABLE IF NOT EXISTS device_link_codes (
                code TEXT PRIMARY KEY,
                user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
                expires_at BIGINT NOT NULL
            )
            """,
            f"""
            CREATE TABLE IF NOT EXISTS listening_history (
                id {id_pk},
                user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
                video_id TEXT NOT NULL,
                title TEXT NOT NULL,
                artist TEXT NOT NULL DEFAULT '',
                album TEXT NOT NULL DEFAULT '',
                thumbnail TEXT NOT NULL DEFAULT '',
                duration_sec INTEGER NOT NULL DEFAULT 0,
                listen_seconds DOUBLE PRECISION NOT NULL DEFAULT 0,
                sound_mode TEXT NOT NULL DEFAULT 'normal',
                played_at BIGINT NOT NULL
            )
            """,
            "CREATE INDEX IF NOT EXISTS idx_history_user_time ON listening_history (user_id, played_at DESC)",
            """
            CREATE TABLE IF NOT EXISTS user_library (
                user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
                state_json TEXT NOT NULL,
                updated_at BIGINT NOT NULL
            )
            """,
        ]
        with self._lock:
            conn = self._connect()
            cur = conn.cursor()
            try:
                for stmt in statements:
                    cur.execute(stmt)
                conn.commit()
            except Exception:
                conn.rollback()
                raise
            finally:
                cur.close()

    def close(self) -> None:
        with self._lock:
            if self._conn is not None:
                try:
                    self._conn.close()
                except Exception:
                    pass
                self._conn = None

    # ─────────── Users & Authentication ───────────

    def get_user_profile(self, user_id: str) -> Optional[Dict[str, Any]]:
        row = self._exec_fetchone(
            "SELECT id, email, display_name, avatar_url, password_hash, created_at FROM users WHERE id = ?",
            (user_id,),
        )
        if not row:
            return None
        oauth_row = self._exec_fetchone(
            "SELECT provider FROM oauth_accounts WHERE user_id = ? AND provider = 'google'",
            (user_id,),
        )
        return {
            "id": row["id"],
            "email": row["email"] or "",
            "displayName": row["display_name"],
            "avatarUrl": row["avatar_url"] or "",
            "hasGoogle": bool(oauth_row),
            "hasPassword": bool(row["password_hash"]),
            "createdAt": int(row["created_at"]),
        }

    def create_email_user(self, email: str, password_hash: str, display_name: str) -> Dict[str, Any]:
        norm_email = normalize_email(email)
        name = sanitize_display_name(display_name, fallback=norm_email.split("@")[0])
        existing = self._exec_fetchone("SELECT id FROM users WHERE email = ?", (norm_email,))
        if existing:
            raise ValueError("An account with this email already exists.")

        user_id = uuid.uuid4().hex
        now_ms = _now_ms()
        self._exec_run(
            "INSERT INTO users (id, email, display_name, avatar_url, password_hash, created_at) VALUES (?, ?, ?, '', ?, ?)",
            (user_id, norm_email, name, password_hash, now_ms),
        )
        profile = self.get_user_profile(user_id)
        assert profile is not None
        return profile

    def authenticate_email_user(
        self,
        email: str,
        password: str,
        verify_fn: Callable[[str, str], bool],
    ) -> Optional[Dict[str, Any]]:
        norm_email = normalize_email(email)
        row = self._exec_fetchone(
            "SELECT id, password_hash FROM users WHERE email = ?",
            (norm_email,),
        )
        if not row or not row.get("password_hash"):
            return None
        if not verify_fn(password, row["password_hash"]):
            return None
        return self.get_user_profile(row["id"])

    def upsert_google_user(
        self,
        *,
        sub: str,
        email: str,
        email_verified: bool,
        display_name: str,
        avatar_url: str,
    ) -> Dict[str, Any]:
        norm_email = normalize_email(email)
        safe_name = sanitize_display_name(display_name, fallback=(norm_email.split("@")[0] if norm_email else "AURA Listener"))
        safe_avatar = (avatar_url or "").strip()[:500]
        now_ms = _now_ms()

        with self._lock:
            conn = self._connect()
            cur = conn.cursor()
            try:
                cur.execute(
                    self._adapt_sql("SELECT user_id FROM oauth_accounts WHERE provider = 'google' AND provider_sub = ?"),
                    (sub,),
                )
                oauth_row = self._row_to_dict(cur, cur.fetchone())
                user_id: Optional[str] = oauth_row["user_id"] if oauth_row else None

                if user_id is None and norm_email and email_verified:
                    cur.execute(self._adapt_sql("SELECT id FROM users WHERE email = ?"), (norm_email,))
                    existing = self._row_to_dict(cur, cur.fetchone())
                    if existing:
                        user_id = existing["id"]

                if user_id is None:
                    user_id = uuid.uuid4().hex
                    cur.execute(
                        self._adapt_sql(
                            "INSERT INTO users (id, email, display_name, avatar_url, password_hash, created_at) "
                            "VALUES (?, ?, ?, ?, '', ?)"
                        ),
                        (user_id, norm_email or None, safe_name, safe_avatar, now_ms),
                    )
                else:
                    cur.execute(
                        self._adapt_sql(
                            "UPDATE users SET display_name = CASE WHEN display_name = '' THEN ? ELSE display_name END, "
                            "avatar_url = CASE WHEN ? != '' THEN ? ELSE avatar_url END WHERE id = ?"
                        ),
                        (safe_name, safe_avatar, safe_avatar, user_id),
                    )

                if oauth_row is None:
                    cur.execute(
                        self._adapt_sql(
                            "INSERT INTO oauth_accounts (provider, provider_sub, user_id, email, created_at) "
                            "VALUES ('google', ?, ?, ?, ?)"
                        ),
                        (sub, user_id, norm_email, now_ms),
                    )
                conn.commit()
            except Exception:
                conn.rollback()
                raise
            finally:
                cur.close()

        profile = self.get_user_profile(user_id)
        assert profile is not None
        return profile

    # ─────────── Sessions & Device Link Codes ───────────

    def create_session(
        self,
        user_id: str,
        device_label: str = "Web Browser",
        ttl_sec: int = SESSION_TTL_SECONDS,
    ) -> str:
        raw_token, token_hash = generate_session_token()
        now_sec = int(_now_sec())
        expires_at = now_sec + max(60, int(ttl_sec))
        label = (device_label or "Web Browser").strip()[:80]
        with self._lock:
            conn = self._connect()
            cur = conn.cursor()
            try:
                cur.execute(self._adapt_sql("DELETE FROM sessions WHERE expires_at < ?"), (now_sec,))
                cur.execute(
                    self._adapt_sql(
                        "INSERT INTO sessions (token_hash, user_id, device_label, created_at, expires_at, last_seen_at) "
                        "VALUES (?, ?, ?, ?, ?, ?)"
                    ),
                    (token_hash, user_id, label, now_sec, expires_at, now_sec),
                )
                conn.commit()
            except Exception:
                conn.rollback()
                raise
            finally:
                cur.close()
        return raw_token

    def get_user_by_session(self, raw_token: str) -> Optional[Dict[str, Any]]:
        if not raw_token:
            return None
        token_hash = hash_session_token(raw_token)
        now_sec = int(_now_sec())
        row = self._exec_fetchone(
            "SELECT user_id, expires_at, last_seen_at FROM sessions WHERE token_hash = ?",
            (token_hash,),
        )
        if not row:
            return None
        if int(row["expires_at"]) <= now_sec:
            self._exec_run("DELETE FROM sessions WHERE token_hash = ?", (token_hash,))
            return None
        if now_sec - int(row["last_seen_at"]) > 300:
            self._exec_run(
                "UPDATE sessions SET last_seen_at = ? WHERE token_hash = ?",
                (now_sec, token_hash),
            )
        return self.get_user_profile(row["user_id"])

    def revoke_session(self, raw_token: str) -> None:
        if not raw_token:
            return
        self._exec_run("DELETE FROM sessions WHERE token_hash = ?", (hash_session_token(raw_token),))

    def revoke_all_user_sessions(self, user_id: str) -> int:
        return self._exec_run("DELETE FROM sessions WHERE user_id = ?", (user_id,))

    def create_device_link_code(
        self,
        user_id: str,
        ttl_sec: int = DEVICE_CODE_TTL_SECONDS,
    ) -> Tuple[str, int]:
        now_sec = int(_now_sec())
        expires_at = now_sec + max(30, int(ttl_sec))
        with self._lock:
            conn = self._connect()
            cur = conn.cursor()
            try:
                cur.execute(self._adapt_sql("DELETE FROM device_link_codes WHERE expires_at < ? OR user_id = ?"), (now_sec, user_id))
                code = generate_device_code()
                for _ in range(5):
                    cur.execute(self._adapt_sql("SELECT code FROM device_link_codes WHERE code = ?"), (code,))
                    if cur.fetchone() is None:
                        break
                    code = generate_device_code()
                cur.execute(
                    self._adapt_sql("INSERT INTO device_link_codes (code, user_id, expires_at) VALUES (?, ?, ?)"),
                    (code, user_id, expires_at),
                )
                conn.commit()
                return code, int(ttl_sec)
            except Exception:
                conn.rollback()
                raise
            finally:
                cur.close()

    def claim_device_link_code(
        self,
        code: str,
        device_label: str = "Linked Device",
    ) -> Optional[Tuple[Dict[str, Any], str]]:
        norm = "".join(ch for ch in (code or "") if ch.isdigit())
        if len(norm) != 6:
            return None
        now_sec = int(_now_sec())
        with self._lock:
            conn = self._connect()
            cur = conn.cursor()
            try:
                cur.execute(
                    self._adapt_sql("SELECT user_id, expires_at FROM device_link_codes WHERE code = ?"),
                    (norm,),
                )
                row = self._row_to_dict(cur, cur.fetchone())
                if not row:
                    conn.rollback()
                    return None
                cur.execute(self._adapt_sql("DELETE FROM device_link_codes WHERE code = ?"), (norm,))
                conn.commit()
            except Exception:
                conn.rollback()
                raise
            finally:
                cur.close()

        if int(row["expires_at"]) <= now_sec:
            return None
        user = self.get_user_profile(row["user_id"])
        if not user:
            return None
        raw_token = self.create_session(user["id"], device_label=device_label)
        return user, raw_token

    # ─────────── Listening History ───────────

    def _format_history_row(self, row: Dict[str, Any]) -> Dict[str, Any]:
        return {
            "id": int(row["id"]),
            "videoId": row["video_id"],
            "title": row["title"],
            "artist": row["artist"] or "",
            "album": row["album"] or "",
            "thumbnail": row["thumbnail"] or f"https://i.ytimg.com/vi/{row['video_id']}/hqdefault.jpg",
            "duration": int(row["duration_sec"] or 0),
            "listenSeconds": round(float(row["listen_seconds"] or 0), 1),
            "soundMode": row["sound_mode"] or "normal",
            "playedAt": int(row["played_at"]),
        }

    def record_history_play(
        self,
        user_id: str,
        entry: Dict[str, Any],
        dedupe_window_ms: int = 90_000,
    ) -> Dict[str, Any]:
        video_id = str(entry.get("videoId") or "").strip()
        title = str(entry.get("title") or "Unknown Track").strip()[:200]
        artist = str(entry.get("artist") or "").strip()[:200]
        album = str(entry.get("album") or "").strip()[:160]
        thumbnail = str(entry.get("thumbnail") or "").strip()[:500]
        duration_sec = max(0, int(entry.get("duration") or 0))
        listen_seconds = max(0.0, float(entry.get("listenSeconds") or 0.0))
        sound_mode = str(entry.get("soundMode") or "normal").strip()[:32]
        played_at = int(entry.get("playedAt") or _now_ms())

        with self._lock:
            conn = self._connect()
            cur = conn.cursor()
            try:
                cur.execute(
                    self._adapt_sql(
                        "SELECT id, video_id, played_at, listen_seconds FROM listening_history "
                        "WHERE user_id = ? ORDER BY played_at DESC LIMIT 1"
                    ),
                    (user_id,),
                )
                latest = self._row_to_dict(cur, cur.fetchone())
                if (
                    latest
                    and latest["video_id"] == video_id
                    and abs(played_at - int(latest["played_at"])) <= dedupe_window_ms
                ):
                    merged_listen = max(float(latest["listen_seconds"] or 0), listen_seconds)
                    cur.execute(
                        self._adapt_sql(
                            "UPDATE listening_history SET played_at = ?, listen_seconds = ?, sound_mode = ?, "
                            "title = ?, artist = ?, thumbnail = ?, duration_sec = ? WHERE id = ?"
                        ),
                        (played_at, merged_listen, sound_mode, title, artist, thumbnail, duration_sec, latest["id"]),
                    )
                    target_id = int(latest["id"])
                else:
                    if self.is_postgres:
                        cur.execute(
                            self._adapt_sql(
                                "INSERT INTO listening_history "
                                "(user_id, video_id, title, artist, album, thumbnail, duration_sec, listen_seconds, sound_mode, played_at) "
                                "VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING id"
                            ),
                            (user_id, video_id, title, artist, album, thumbnail, duration_sec, listen_seconds, sound_mode, played_at),
                        )
                        target_id = int(cur.fetchone()[0])
                    else:
                        cur.execute(
                            "INSERT INTO listening_history "
                            "(user_id, video_id, title, artist, album, thumbnail, duration_sec, listen_seconds, sound_mode, played_at) "
                            "VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
                            (user_id, video_id, title, artist, album, thumbnail, duration_sec, listen_seconds, sound_mode, played_at),
                        )
                        target_id = int(cur.lastrowid)

                cur.execute(self._adapt_sql("SELECT * FROM listening_history WHERE id = ?"), (target_id,))
                saved = self._row_to_dict(cur, cur.fetchone())
                conn.commit()
                assert saved is not None
                return self._format_history_row(saved)
            except Exception:
                conn.rollback()
                raise
            finally:
                cur.close()

    def import_history_batch(self, user_id: str, entries: List[Dict[str, Any]]) -> int:
        """Import guest play history entries cleanly while avoiding duplicates."""
        if not entries:
            return 0
        existing_rows = self._exec_fetchall(
            "SELECT video_id, played_at FROM listening_history WHERE user_id = ?",
            (user_id,),
        )
        seen_buckets = {(r["video_id"], int(r["played_at"]) // 90_000) for r in existing_rows}

        inserted = 0
        with self._lock:
            conn = self._connect()
            cur = conn.cursor()
            try:
                for raw in entries[:100]:
                    vid = str(raw.get("videoId") or "").strip()
                    if not vid:
                        continue
                    played_at = int(raw.get("playedAt") or raw.get("timestamp") or _now_ms())
                    bucket = (vid, played_at // 90_000)
                    if bucket in seen_buckets:
                        continue
                    seen_buckets.add(bucket)
                    title = str(raw.get("title") or "Unknown Track").strip()[:200]
                    artist = str(raw.get("artist") or "").strip()[:200]
                    album = str(raw.get("album") or "").strip()[:160]
                    thumb = str(raw.get("thumbnail") or "").strip()[:500]
                    dur = max(0, int(raw.get("duration") or 0))
                    listen_sec = max(0.0, float(raw.get("listenSeconds") or min(dur, 30) or 20))
                    mode = str(raw.get("soundMode") or "normal").strip()[:32]
                    cur.execute(
                        self._adapt_sql(
                            "INSERT INTO listening_history "
                            "(user_id, video_id, title, artist, album, thumbnail, duration_sec, listen_seconds, sound_mode, played_at) "
                            "VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)"
                        ),
                        (user_id, vid, title, artist, album, thumb, dur, listen_sec, mode, played_at),
                    )
                    inserted += 1
                conn.commit()
                return inserted
            except Exception:
                conn.rollback()
                raise
            finally:
                cur.close()

    def get_history(
        self,
        user_id: str,
        *,
        limit: int = 60,
        offset: int = 0,
        query: str = "",
    ) -> Dict[str, Any]:
        lim = max(1, min(200, int(limit)))
        off = max(0, int(offset))
        q_norm = (query or "").strip().lower()

        if q_norm:
            like = f"%{q_norm}%"
            rows = self._exec_fetchall(
                "SELECT * FROM listening_history "
                "WHERE user_id = ? AND (LOWER(title) LIKE ? OR LOWER(artist) LIKE ?) "
                "ORDER BY played_at DESC LIMIT ? OFFSET ?",
                (user_id, like, like, lim, off),
            )
            count_row = self._exec_fetchone(
                "SELECT COUNT(*) AS cnt FROM listening_history "
                "WHERE user_id = ? AND (LOWER(title) LIKE ? OR LOWER(artist) LIKE ?)",
                (user_id, like, like),
            )
        else:
            rows = self._exec_fetchall(
                "SELECT * FROM listening_history WHERE user_id = ? ORDER BY played_at DESC LIMIT ? OFFSET ?",
                (user_id, lim, off),
            )
            count_row = self._exec_fetchone(
                "SELECT COUNT(*) AS cnt FROM listening_history WHERE user_id = ?",
                (user_id,),
            )

        total_matching = int((count_row or {}).get("cnt") or 0)
        stats = self.get_history_stats(user_id)
        return {
            "items": [self._format_history_row(r) for r in rows],
            "total": total_matching,
            "hasMore": (off + len(rows)) < total_matching,
            "stats": stats,
        }

    def get_history_stats(self, user_id: str) -> Dict[str, Any]:
        agg = self._exec_fetchone(
            "SELECT COUNT(*) AS total_plays, "
            "COUNT(DISTINCT video_id) AS unique_tracks, "
            "COALESCE(SUM(CASE WHEN listen_seconds > 0 THEN listen_seconds ELSE CASE WHEN duration_sec > 0 THEN duration_sec * 0.65 ELSE 30 END END), 0) AS total_seconds "
            "FROM listening_history WHERE user_id = ?",
            (user_id,),
        )
        rows = self._exec_fetchall(
            "SELECT artist, sound_mode FROM listening_history WHERE user_id = ? ORDER BY played_at DESC LIMIT 400",
            (user_id,),
        )
        artist_counts: Dict[str, int] = {}
        mode_counts: Dict[str, int] = {}
        for r in rows:
            raw_a = (r.get("artist") or "").strip()
            if raw_a and raw_a != "YouTube Artist":
                primary = raw_a.split(",")[0].split("&")[0].strip()
                if primary:
                    artist_counts[primary] = artist_counts.get(primary, 0) + 1
            mode = (r.get("sound_mode") or "normal").strip()
            mode_counts[mode] = mode_counts.get(mode, 0) + 1

        top_artists = [
            {"name": k, "count": v}
            for k, v in sorted(artist_counts.items(), key=lambda item: item[1], reverse=True)[:5]
        ]
        top_sound_mode = (
            max(mode_counts.items(), key=lambda item: item[1])[0] if mode_counts else "normal"
        )
        return {
            "totalPlays": int((agg or {}).get("total_plays") or 0),
            "uniqueTracks": int((agg or {}).get("unique_tracks") or 0),
            "totalSeconds": int(round(float((agg or {}).get("total_seconds") or 0))),
            "topArtists": top_artists,
            "topSoundMode": top_sound_mode,
        }

    def delete_history_entry(self, user_id: str, entry_id: int) -> bool:
        deleted = self._exec_run(
            "DELETE FROM listening_history WHERE id = ? AND user_id = ?",
            (int(entry_id), user_id),
        )
        return deleted > 0

    def clear_history(self, user_id: str) -> int:
        return self._exec_run("DELETE FROM listening_history WHERE user_id = ?", (user_id,))

    # ─────────── Cloud Library Sync ───────────

    def get_library_state(self, user_id: str) -> Dict[str, Any]:
        row = self._exec_fetchone(
            "SELECT state_json, updated_at FROM user_library WHERE user_id = ?",
            (user_id,),
        )
        if not row:
            return {"state": None, "updatedAt": 0}
        try:
            state = json.loads(row["state_json"])
        except Exception:
            state = None
        return {"state": state if isinstance(state, dict) else None, "updatedAt": int(row["updated_at"])}

    def save_library_state(self, user_id: str, state: Dict[str, Any]) -> int:
        now_ms = _now_ms()
        serialized = json.dumps(state, separators=(",", ":"))
        if len(serialized.encode("utf-8")) > 2_000_000:
            raise ValueError("Library payload exceeds 2 MB limit.")

        if self.is_postgres:
            sql = (
                "INSERT INTO user_library (user_id, state_json, updated_at) VALUES (?, ?, ?) "
                "ON CONFLICT (user_id) DO UPDATE SET state_json = EXCLUDED.state_json, updated_at = EXCLUDED.updated_at"
            )
            self._exec_run(sql, (user_id, serialized, now_ms))
        else:
            sql = (
                "INSERT INTO user_library (user_id, state_json, updated_at) VALUES (?, ?, ?) "
                "ON CONFLICT(user_id) DO UPDATE SET state_json = excluded.state_json, updated_at = excluded.updated_at"
            )
            self._exec_run(sql, (user_id, serialized, now_ms))
        return now_ms
