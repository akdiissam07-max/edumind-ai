"""Restore a live SQLite snapshot and the paired MFA key in isolated directories."""
from contextlib import closing, contextmanager
import base64
import hmac
import json
import os
from pathlib import Path
import secrets
import shutil
import socket
import sqlite3
import subprocess
import tempfile
import time
import unittest
import urllib.error
import urllib.request

from auth_fixture import login, provision

ROOT = Path(__file__).resolve().parents[1]
DB_NAME = "examwatch.sqlite"
KEY_NAME = "auth-mfa.key"


@contextmanager
def server(directory):
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        port = sock.getsockname()[1]
    environment = {**os.environ, "PORT": str(port), "EXAMWATCH_DATA_DIR": str(directory)}
    base = f"http://127.0.0.1:{port}"
    process = subprocess.Popen(
        ["node", "server.js"], cwd=ROOT, env=environment,
        stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
    )
    try:
        for _ in range(100):
            if process.poll() is not None:
                raise RuntimeError("Le serveur temporaire a quitté.")
            try:
                with urllib.request.urlopen(base, timeout=1):
                    break
            except OSError:
                time.sleep(0.05)
        else:
            raise RuntimeError("Le serveur n'a pas démarré.")
        yield base
    finally:
        if process.poll() is None:
            process.terminate()
            process.wait(timeout=10)


def api(base, opener, route, body=None):
    request = urllib.request.Request(
        base + route, data=None if body is None else json.dumps(body).encode(),
        headers={"Content-Type": "application/json", "Origin": base},
    )
    with opener.open(request, timeout=10) as response:
        return json.load(response)


def otp(secret, step):
    hashed = hmac.digest(base64.b32decode(secret), step.to_bytes(8, "big"), "sha1")
    offset = hashed[-1] & 15
    return f"{(int.from_bytes(hashed[offset:offset+4], 'big') & 0x7fffffff) % 10**6:06d}"


class BackupRestoreTests(unittest.TestCase):
    def test_live_snapshot_restores_business_data_and_mfa_without_old_sessions(self):
        with tempfile.TemporaryDirectory(prefix="edumind-restore-") as temporary:
            source, database_backup, key_backup, restored = (
                Path(temporary) / name for name in ("source", "snapshot", "protected-key", "restore")
            )
            for folder in (source, database_backup, key_backup, restored):
                folder.mkdir()
            secret = provision(ROOT, {**os.environ, "EXAMWATCH_DATA_DIR": str(source)})
            with server(source) as original:
                step = int(time.time()) // 30
                original_code = otp(secret, step)
                initial = login(original, otp=original_code)
                api(original, initial, "/api/rooms", {"name": "Sauvegarde témoin", "capacity": 40})
                api(original, initial, "/api/sessions", {
                    "room_id": 1, "subject": "Examen témoin",
                    "start": "2027-02-15T09:00:00Z", "end": "2027-02-15T10:00:00Z",
                })
                session = api(original, initial, "/api/state")["sessions"][0]["id"]
                api(original, initial, "/api/allocate", {"session_id": session})
                before = api(original, initial, "/api/state")
                previous_audit = api(original, initial, "/api/audit")
                with closing(sqlite3.connect((source / DB_NAME).as_uri() + "?mode=ro", uri=True)) as live:
                    with closing(sqlite3.connect(database_backup / DB_NAME)) as snapshot:
                        live.backup(snapshot)
                        self.assertEqual(snapshot.execute("PRAGMA integrity_check").fetchone(), ("ok",))
                        self.assertEqual(snapshot.execute("SELECT COUNT(*) FROM auth_sessions").fetchone(), (1,))
                shutil.copyfile(source / KEY_NAME, key_backup / KEY_NAME)
                api(original, initial, "/api/rooms", {"name": "Après sauvegarde", "capacity": 20})

            # Invalidate snapshot sessions before making the restored database available.
            shutil.copyfile(database_backup / DB_NAME, restored / DB_NAME)
            with closing(sqlite3.connect(restored / DB_NAME)) as db:
                db.execute("PRAGMA foreign_keys=ON")
                with db:
                    db.execute("DELETE FROM auth_sessions")
                self.assertEqual(db.execute("PRAGMA integrity_check").fetchone(), ("ok",))
                self.assertEqual(db.execute("PRAGMA foreign_key_check").fetchall(), [])
                self.assertEqual(db.execute("SELECT COUNT(*) FROM auth_mfa_sessions").fetchone(), (0,))
            copied_key = restored / KEY_NAME
            copied_key.write_bytes(secrets.token_bytes(32))
            with server(restored) as target:
                fresh_step = max(step + 1, int(time.time()) // 30)
                code = otp(secret, fresh_step)
                with self.assertRaises(urllib.error.HTTPError) as wrong_key:
                    login(target, otp=code)
                self.assertEqual(wrong_key.exception.code, 401)
                with self.assertRaises(urllib.error.HTTPError) as stale_cookie:
                    api(target, initial, "/api/state")
                self.assertEqual(stale_cookie.exception.code, 401)
                shutil.copyfile(key_backup / KEY_NAME, copied_key)
                with self.assertRaises(urllib.error.HTTPError) as replay:
                    login(target, otp=original_code)
                self.assertEqual(replay.exception.code, 401)
                restored_opener = login(target, otp=code)
                self.assertEqual(api(target, restored_opener, "/api/state"), before)
                self.assertGreater(len(before["assignments"]), 0)
                self.assertEqual(api(target, restored_opener, "/api/audit"), previous_audit)
                self.assertEqual((source / KEY_NAME).read_bytes(), copied_key.read_bytes())


if __name__ == "__main__":
    unittest.main()
