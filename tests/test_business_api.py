
import json
import os
import socket
import subprocess
import tempfile
import time
import unittest
import urllib.request
import urllib.error
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]


class BusinessApiTests(unittest.TestCase):

    def setUp(self):
        self.directory = tempfile.TemporaryDirectory()
        self.addCleanup(self.directory.cleanup)

        with socket.socket() as sock:
            sock.bind(("127.0.0.1", 0))
            self.port = sock.getsockname()[1]

        self.base = f"http://127.0.0.1:{self.port}"

        env = {
            **os.environ,
            "PORT": str(self.port),
            "EXAMWATCH_DATA_DIR": self.directory.name,
            "EXAMWATCH_ML_DATA": str(
                Path(self.directory.name) / "ml"
            ),
        }

        self.process = subprocess.Popen(
            ["node", "server.js"],
            cwd=ROOT,
            env=env,
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
        )

        self.addCleanup(self.stop_server)

        for _ in range(100):
            if self.process.poll() is not None:
                self.fail("Le serveur de test a quitte")

            try:
                status, state = self.request("/api/state")
                if status == 200:
                    return
            except OSError:
                time.sleep(0.1)

        self.fail("Serveur de test inaccessible")

    def stop_server(self):
        if self.process.poll() is None:
            self.process.terminate()
            try:
                self.process.wait(timeout=10)
            except subprocess.TimeoutExpired:
                self.process.kill()
                self.process.wait()

    def request(self, route, body=None, headers=None):
        data = None

        if body is not None:
            data = (
                body if isinstance(body, bytes)
                else json.dumps(body).encode("utf-8")
            )

        req = urllib.request.Request(
            self.base + route,
            data=data,
            headers={
                "Content-Type": "application/json",
                **(headers or {}),
            },
        )

        try:
            with urllib.request.urlopen(req, timeout=10) as res:
                return res.status, json.load(res)
        except urllib.error.HTTPError as error:
            return error.code, json.load(error)

    def state(self):
        status, result = self.request("/api/state")
        self.assertEqual(status, 200)
        return result

    def create_session(self, room_id=1):
        status, result = self.request(
            "/api/sessions",
            {
                "room_id": room_id,
                "subject": "Informatique",
                "start": "2026-12-20T08:00:00Z",
                "end": "2026-12-20T10:00:00Z",
            },
        )
        self.assertEqual(status, 200, result)
        return self.state()["sessions"][-1]["id"]

    def test_create_room(self):
        status, _ = self.request(
            "/api/rooms",
            {"name": "Test A", "capacity": 40},
        )
        self.assertEqual(status, 200)
        self.assertTrue(
            any(r["name"] == "Test A"
                for r in self.state()["rooms"])
        )

    def test_negative_capacity(self):
        before = self.state()["rooms"]
        status, _ = self.request(
            "/api/rooms",
            {"name": "Invalid", "capacity": -5},
        )
        self.assertEqual(status, 400)
        self.assertEqual(self.state()["rooms"], before)

    def test_duplicate_room(self):
        status, _ = self.request(
            "/api/rooms",
            {"name": "Atlas", "capacity": 30},
        )
        self.assertEqual(status, 400)

    def test_create_session(self):
        session_id = self.create_session()
        self.assertGreater(session_id, 0)

    def test_overlapping_sessions(self):
        self.create_session()

        status, _ = self.request(
            "/api/sessions",
            {
                "room_id": 1,
                "subject": "Math",
                "start": "2026-12-20T09:00:00Z",
                "end": "2026-12-20T11:00:00Z",
            },
        )
        self.assertEqual(status, 400)
        self.assertEqual(len(self.state()["sessions"]), 1)

    def test_adjacent_sessions(self):
        self.create_session()

        status, _ = self.request(
            "/api/sessions",
            {
                "room_id": 1,
                "subject": "Math",
                "start": "2026-12-20T10:00:00Z",
                "end": "2026-12-20T12:00:00Z",
            },
        )
        self.assertEqual(status, 200)
        self.assertEqual(len(self.state()["sessions"]), 2)

    def test_insufficient_capacity(self):
        session_id = self.create_session(room_id=2)

        status, _ = self.request(
            "/api/allocate",
            {"session_id": session_id},
        )
        self.assertEqual(status, 400)
        self.assertEqual(self.state()["assignments"], [])

    def test_allocation_without_duplicates(self):
        session_id = self.create_session()

        for _ in range(2):
            status, _ = self.request(
                "/api/allocate",
                {"session_id": session_id},
            )
            self.assertEqual(status, 200)

        assignments = self.state()["assignments"]
        self.assertEqual(len(assignments), 28)
        self.assertEqual(
            len({a["seat"] for a in assignments}), 28
        )
        self.assertEqual(
            len({a["student_id"] for a in assignments}), 28
        )

    def test_simulate_event(self):
        session_id = self.create_session()

        status, _ = self.request(
            "/api/simulate",
            {"session_id": session_id},
        )
        self.assertEqual(status, 200)
        event = self.state()["events"][-1]
        self.assertEqual(event["source"], "simulation")
        self.assertEqual(event["status"], "À vérifier")

    def test_human_review(self):
        session_id = self.create_session()
        self.request(
            "/api/simulate",
            {"session_id": session_id},
        )
        event_id = self.state()["events"][-1]["id"]

        status, _ = self.request(
            "/api/review",
            {"id": event_id, "status": "Écartée"},
        )
        self.assertEqual(status, 200)
        self.assertEqual(
            self.state()["events"][-1]["status"],
            "Écartée",
        )

    def test_review_nonexistent_event(self):
        status, _ = self.request(
            "/api/review",
            {"id": 999999, "status": "Écartée"},
        )
        self.assertIn(status, (400, 404))

    def test_invalid_json(self):
        status, _ = self.request(
            "/api/rooms", b'{"invalid":'
        )
        self.assertEqual(status, 400)

    def test_unknown_route(self):
        status, _ = self.request("/api/unknown")
        self.assertEqual(status, 404)

    def test_sql_parameterization(self):
        name = "Test ' OR '1'='1"
        status, _ = self.request(
            "/api/rooms",
            {"name": name, "capacity": 30},
        )
        self.assertEqual(status, 200)
        rooms = self.state()["rooms"]
        self.assertEqual(len(rooms), 4)
        self.assertTrue(any(r["name"] == name for r in rooms))

    def test_oversized_request(self):
        status, _ = self.request(
            "/api/rooms",
            {"name": "A" * 33000, "capacity": 30},
        )
        self.assertEqual(status, 400)

    def test_foreign_origin(self):
        status, _ = self.request(
            "/api/rooms",
            {"name": "Origin test", "capacity": 30},
            headers={"Origin": "https://example.invalid"},
        )
        self.assertEqual(status, 400)


if __name__ == "__main__":
    unittest.main(verbosity=2)
