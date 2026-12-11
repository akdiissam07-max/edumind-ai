import csv
import io
import sqlite3
from contextlib import closing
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
from auth_fixture import login, provision, fixture_otp, TEST_PASSWORD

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

        secret = provision(ROOT, env)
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
                self.opener = login(self.base, otp=fixture_otp(secret))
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
                "Origin": self.base,
                **(headers or {}),
            },
        )

        try:
            with self.opener.open(req, timeout=10) as res:
                return res.status, json.load(res)
        except urllib.error.HTTPError as error:
            return error.code, json.load(error)

    def test_catalog_links_exam_and_preserves_historical_label(self):
        status, subject = self.request("/api/subjects", {"name": "Analyse"})
        self.assertEqual(status, 201)
        subject_id = subject["id"]
        room_id = self.state()["rooms"][0]["id"]
        booking = {"room_id": room_id, "subject_id": subject_id,
                   "start": "2035-02-01T10:00:00Z", "end": "2035-02-01T12:00:00Z"}
        self.assertEqual(self.request("/api/sessions", booking)[0], 200)
        exam = next(row for row in self.state()["sessions"] if row["subject"] == "Analyse")
        self.assertEqual(exam["subject_id"], subject_id)
        self.assertEqual(self.request("/api/subjects/update", {"id": subject_id, "name": "Analyse avancée"})[0], 200)
        self.assertEqual(self.request("/api/subjects/archive", {"id": subject_id})[0], 200)
        self.assertEqual(self.request("/api/subjects")[1]["subjects"], [])
        self.assertEqual(self.request("/api/exams/update", {
            "session_id": exam["id"], "subject_id": subject_id, "end": "2035-02-01T13:00:00Z",
        })[0], 200)
        self.assertEqual(next(row for row in self.state()["sessions"] if row["id"] == exam["id"])["subject"], "Analyse")
        booking.update({"start": "2035-02-02T10:00:00Z", "end": "2035-02-02T12:00:00Z"})
        self.assertEqual(self.request("/api/sessions", booking)[0], 409)
        status, journal = self.request("/api/audit?resource_type=subject")
        self.assertEqual(status, 200)
        self.assertIn("subject.archive", json.dumps(journal))

    def test_cv_review_is_scoped_and_audited(self):
        session = self.create_session()
        other = self.create_session(room_id=2)
        with closing(sqlite3.connect(Path(self.directory.name) / "examwatch.sqlite")) as connection:
            with connection:
                observation = connection.execute("""
                    INSERT INTO cv_observations(session_id,capture_id,batch_id,track_id,label,start,end,
                                                samples,confidence,box,recorded_at)
                    VALUES(?, 'fixture', 'fixture', 1, 'phone', 0, 1, 2, .8, '[0,0,1,1]', '2030-01-01')
                    RETURNING id
                """, (session,)).fetchone()[0]
        status, proctor = self.request("/api/auth/accounts", {
            "username": "cv-proctor", "role": "proctor", "password": TEST_PASSWORD,
        })
        self.assertEqual(status, 201)
        self.assertEqual(self.request("/api/auth/assign", {
            "session_id": session, "account_id": proctor["id"],
        })[0], 200)
        admin = self.opener
        self.opener = login(self.base, "cv-proctor")
        self.assertEqual(self.request("/api/subjects")[0], 403)
        self.assertEqual(self.request(f"/api/cv/observations?session_id={other}")[0], 403)
        self.assertEqual(self.request("/api/cv/jobs?id=unknown")[0], 404)
        supplied = {"session_id": session, "observation_id": observation,
                    "status": "Écartée", "comment": "Objet autorisé pendant cet examen"}
        self.assertEqual(self.request("/api/cv/review", {**supplied, "session_id": other})[0], 403)
        self.assertEqual(self.request("/api/cv/review", {**supplied, "status": "Sanction"})[0], 400)
        self.assertEqual(self.request("/api/cv/review", supplied)[0], 200)
        response = self.request(f"/api/cv/observations?session_id={session}")[1]
        self.assertEqual(response["observations"][0]["status"], "Écartée")
        self.assertEqual(response["observations"][0]["last_comment"], supplied["comment"])
        self.opener = admin
        status, journal = self.request("/api/audit?resource_type=cv_observation")
        self.assertEqual(status, 200)
        self.assertIn("cv.review", json.dumps(journal))
        self.assertNotIn(supplied["comment"], json.dumps(journal))

    def test_configured_cv_worker_analyzes_png_through_http(self):
        if not os.environ.get("EXAMWATCH_CV_MODEL") or not os.environ.get("EXAMWATCH_CV_PYTHON"):
            self.skipTest("Modèle CV et Python de vision isolé requis pour la recette locale.")
        import base64
        import struct
        import uuid
        import zlib

        def chunk(tag, data):
            return struct.pack(">I", len(data)) + tag + data + struct.pack(">I", zlib.crc32(tag + data))

        width, height = 160, 120
        raw = (bytes(1) + bytes([150, 100, 45]) * width) * height
        png = bytes([137, 80, 78, 71, 13, 10, 26, 10]) + chunk(b"IHDR", struct.pack(">IIBBBBB", width, height, 8, 2, 0, 0, 0))
        png += chunk(b"IDAT", zlib.compress(raw)) + chunk(b"IEND", b"")
        image = "data:image/png;base64," + base64.b64encode(png).decode("ascii")
        session = self.create_session()
        capture = {"session_id": session, "capture_id": str(uuid.uuid4()),
                   "frames": [{"time": 0, "image": image}, {"time": 1, "image": image}]}
        self.assertEqual(self.request("/api/cv/status")[1], {"configured": True})
        status, job = self.request("/api/cv/jobs", capture)
        self.assertEqual(status, 202)
        for _ in range(150):
            _, job = self.request("/api/cv/jobs?id=" + job["id"])
            if job["status"] in ("completed", "failed", "cancelled"):
                break
            time.sleep(.1)
        self.assertEqual(job["status"], "completed", job)
        self.assertEqual(job["result"]["sample_count"], 2)
        expected = os.environ.get("EXAMWATCH_CV_EXPECTED", os.environ.get("EXAMWATCH_CV_DEVICE", "cpu"))
        if expected != "auto":
            self.assertEqual(job["result"]["configured_target"], expected)
        if os.environ.get("EXAMWATCH_CV_EXPECTED") == "cpu":
            self.assertTrue(job["result"]["fallback_reason"])
        self.assertNotIn("data:image", json.dumps(job))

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
        self.assertEqual(status, 413)

    def test_foreign_origin(self):
        status, _ = self.request(
            "/api/rooms",
            {"name": "Origin test", "capacity": 30},
            headers={"Origin": "https://example.invalid"},
        )
        self.assertEqual(status, 400)

    def restart_server(self):
        self.stop_server()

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

        for _ in range(100):
            if self.process.poll() is not None:
                self.fail("Le serveur a quitte au redemarrage")

            try:
                status, _ = self.request("/api/state")
                if status == 200:
                    return
            except OSError:
                pass

            time.sleep(0.1)

        self.fail("Redemarrage du serveur impossible")

    def test_unauthenticated_api_state(self):
        with self.assertRaises(urllib.error.HTTPError) as denied:
            urllib.request.urlopen(self.base + "/api/state", timeout=5)
        self.assertEqual(denied.exception.code, 401)

    def test_proctor_resource_scope(self):
        first = self.create_session()
        second = self.create_session(room_id=2)
        status, created = self.request("/api/auth/accounts", {
            "username": "fixture-proctor", "role": "proctor", "password": TEST_PASSWORD,
        })
        self.assertEqual(status, 201, created)
        self.assertEqual(self.request("/api/auth/assign", {
            "session_id": first, "account_id": created["id"],
        })[0], 200)
        self.assertEqual(self.request("/api/simulate", {"session_id": second})[0], 200)
        foreign_event = self.state()["events"][-1]["id"]
        self.opener = login(self.base, "fixture-proctor")
        self.assertEqual([s["id"] for s in self.state()["sessions"]], [first])
        self.assertEqual(self.state()["events"], [])
        self.assertEqual(self.request("/api/simulate", {"session_id": first})[0], 200)
        self.assertEqual(self.request("/api/simulate", {"session_id": second})[0], 403)
        self.assertEqual(self.request("/api/review", {"id": foreign_event, "status": "Écartée"})[0], 403)
        self.assertEqual(self.request("/api/auth/logout", {})[0], 200)
        self.assertEqual(self.request("/api/state")[0], 401)

    def test_student_csv_import_is_atomic_audited_and_idempotent(self):
        route = "/api/students/import"
        before = self.state()["students"]
        rejected = "Prénom;Nom\r\nLina;Première\r\n;Incomplet\r\n"
        self.assertEqual(self.request(route, {"csv": rejected})[0], 400)
        self.assertEqual(self.request(route, {"csv": 'Prénom;Nom\n"non fermé;Nom'})[0], 400)
        self.assertEqual(self.request(route, {"csv": "Prénom;Email\nLina;example.invalid"})[0], 400)
        too_many = "Prénom;Nom\n" + "Lina;Exemple\n" * 501
        self.assertEqual(self.request(route, {"csv": too_many})[0], 400)
        self.assertEqual(self.request(route, {"csv": "x" * 131073})[0], 413)
        self.assertEqual(self.state()["students"], before)

        valid = '\ufeffNom;Prénom\r\n"Double; ""Nom""";Lina\r\nMartin;Élodie\r\n'
        database = Path(self.directory.name) / "examwatch.sqlite"
        with closing(sqlite3.connect(database)) as db, db:
            db.executescript(
                "CREATE TRIGGER block_test_import BEFORE INSERT ON business_audit "
                "WHEN NEW.action='student.import' BEGIN SELECT RAISE(ABORT, 'test'); END;"
            )
        self.assertEqual(self.request(route, {"csv": valid})[0], 500)
        self.assertEqual(self.state()["students"], before)
        with closing(sqlite3.connect(database)) as db, db:
            db.execute("DROP TRIGGER block_test_import")
        status, result = self.request(route, {"csv": valid})
        self.assertEqual(status, 201, result)
        self.assertEqual(result["imported"], 2)
        repeat = 'prenom,nom\nÉlodie,Martin\nLina,"Double; ""Nom"""\n'
        status, result = self.request(route, {"csv": repeat})
        self.assertEqual((status, result), (200, {"imported": 0, "already_imported": True}))
        new_students = self.state()["students"][len(before):]
        self.assertEqual([(row["first_name"], row["last_name"]) for row in new_students],
                         [("Lina", 'Double; "Nom"'), ("Élodie", "Martin")])
        entries = self.request("/api/audit")[1]["entries"]
        self.assertEqual([entry["action"] for entry in entries], ["student.import"])
        self.assertNotIn("Martin", json.dumps(entries, ensure_ascii=False))
        self.assertEqual(self.request("/api/auth/accounts", {
            "username": "import-auditor", "role": "auditor", "password": TEST_PASSWORD,
        })[0], 201)
        self.opener = login(self.base, "import-auditor")
        self.assertEqual(self.request(route, {"csv": valid})[0], 403)

    def test_exam_edit_lifecycle_and_manual_seats(self):
        first = self.create_session()
        second = self.create_session(room_id=2)
        student, another = [row["id"] for row in self.state()["students"][:2]]
        update = "/api/exams/update"
        transition = "/api/exams/transition"
        manual = "/api/exams/seat"
        self.assertEqual(self.request(update, {"session_id": first, "subject": "Révisé"})[0], 200)
        self.assertEqual(self.request(update, {"session_id": first, "room_id": 2})[0], 409)
        self.assertEqual(self.request("/api/exams/registrations", {
            "session_id": first, "mode": "selected", "student_ids": [student, another],
        })[0], 200)
        self.assertEqual(self.request(manual, {"session_id": first, "student_id": student, "seat": 3})[0], 200)
        self.assertEqual(self.request(manual, {"session_id": first, "student_id": another, "seat": 3})[0], 409)
        self.assertEqual(self.request(manual, {"session_id": first, "student_id": another, "seat": 31})[0], 400)
        self.assertEqual(self.request(manual, {"session_id": second, "student_id": student, "seat": 1})[0], 409)
        self.assertEqual(self.request(transition, {"session_id": first, "status": "completed"})[0], 409)
        self.assertEqual(self.request(transition, {"session_id": first, "status": "in_progress"})[0], 200)
        self.assertEqual(self.request(update, {"session_id": first, "subject": "Trop tard"})[0], 409)
        self.assertEqual(self.request(transition, {"session_id": first, "status": "completed"})[0], 200)
        self.assertEqual(self.request(manual, {"session_id": first, "student_id": student, "seat": 4})[0], 409)
        state = self.state()
        self.assertEqual(state["sessions"][0]["status"], "completed")
        self.assertEqual(state["sessions"][0]["subject"], "Révisé")
        self.assertEqual(state["assignments"][0]["seat"], 3)

    def test_exam_supervisor_conflict_and_cancelled_room_availability(self):
        first = self.create_session()
        second = self.create_session(room_id=2)
        status, proctor = self.request("/api/auth/accounts", {
            "username": "calendar-proctor", "role": "proctor", "password": TEST_PASSWORD,
        })
        self.assertEqual(status, 201)
        assignment = {"session_id": first, "account_id": proctor["id"]}
        self.assertEqual(self.request("/api/auth/assign", assignment)[0], 200)
        self.assertEqual(self.request("/api/auth/assign", {**assignment, "session_id": second})[0], 409)
        self.assertEqual(self.request("/api/exams/transition", {"session_id": first, "status": "cancelled"})[0], 200)
        self.assertEqual(self.request("/api/auth/assign", {**assignment, "session_id": second})[0], 200)
        self.create_session()
        entries = self.request("/api/audit")[1]["entries"]
        self.assertIn("exam.transition", [entry["action"] for entry in entries])

    def test_students_and_exam_registrations(self):
        first = self.create_session()
        second = self.create_session(room_id=2)
        route = f"/api/exams/registrations?session_id={first}"
        self.assertEqual(self.request(route), (200, {"mode": "all", "student_ids": []}))
        status, student = self.request("/api/students", {
            "first_name": " Lina ", "last_name": "Fixture",
        })
        self.assertEqual(status, 201, student)
        student_id = student["id"]
        self.assertEqual(student["first_name"], "Lina")
        self.assertEqual(self.request("/api/students/update", {
            "id": student_id, "first_name": "Lina", "last_name": "Modifiée",
        })[0], 200)
        self.assertEqual(self.request("/api/allocate", {"session_id": first})[0], 200)
        save = "/api/exams/registrations"
        roster = {"session_id": first, "mode": "selected", "student_ids": [student_id]}
        self.assertEqual(self.request(save, roster)[0], 200)
        self.assertEqual(self.request(route)[1], {"mode": "selected", "student_ids": [student_id]})
        self.assertEqual(self.request(save, {**roster, "student_ids": [student_id, 99999]})[0], 400)
        self.assertEqual(self.request(route)[1]["student_ids"], [student_id])
        self.assertEqual(self.request(save, {**roster, "student_ids": [student_id, student_id]})[0], 400)
        self.assertEqual(self.request("/api/allocate", {"session_id": first})[0], 200)
        self.assertEqual(self.state()["assignments"], [{"session_id": first, "student_id": student_id, "seat": 1}])
        with self.opener.open(self.base + f"/api/attendance.csv?session_id={first}", timeout=5) as response:
            self.assertEqual(len(list(csv.DictReader(io.StringIO(response.read().decode("utf-8-sig")), delimiter=";"))), 1)
        self.assertEqual(self.request("/api/students/delete", {"id": student_id})[0], 409)
        self.assertEqual(self.request(f"/api/exams/registrations?session_id={second}")[1]["mode"], "all")
        self.assertEqual(self.request(save, {**roster, "student_ids": []})[0], 200)
        self.assertEqual(self.request("/api/allocate", {"session_id": first})[0], 200)
        self.assertEqual(self.state()["assignments"], [])
        self.assertEqual(self.request("/api/students/delete", {"id": student_id})[0], 200)
        self.assertEqual(self.request("/api/students/delete", {"id": student_id})[0], 404)
        entries = self.request("/api/audit")[1]["entries"]
        self.assertIn("exam.registrations", [entry["action"] for entry in entries])
        self.assertNotIn("Modifiée", json.dumps(entries, ensure_ascii=False))
        self.assertEqual(self.request("/api/auth/accounts", {
            "username": "registration-proctor", "role": "proctor", "password": TEST_PASSWORD,
        })[0], 201)
        self.opener = login(self.base, "registration-proctor")
        self.assertEqual(self.request(route)[0], 403)
        self.assertEqual(self.request("/api/students", {"first_name": "A", "last_name": "B"})[0], 403)

    def test_registration_capacity_and_overlapping_exams_are_atomic(self):
        first = self.create_session()
        second = self.create_session(room_id=2)
        status, _ = self.request("/api/sessions", {
            "room_id": 1, "subject": "Examen contigu", "registration_mode": "selected",
            "start": "2026-12-20T10:00:00Z", "end": "2026-12-20T12:00:00Z",
        })
        self.assertEqual(status, 200)
        state = self.state()
        third = state["sessions"][-1]["id"]
        students = [entry["id"] for entry in state["students"]]
        route = "/api/exams/registrations"
        self.assertEqual(self.request(f"{route}?session_id={third}")[1], {"mode": "selected", "student_ids": []})

        def register(session, ids):
            return self.request(route, {"session_id": session, "mode": "selected", "student_ids": ids})[0]

        self.assertEqual(register(first, students[:1]), 200)
        self.assertEqual(register(second, students[-1:]), 200)
        self.assertEqual(self.request("/api/allocate", {"session_id": second})[0], 200)
        previous = self.state()["assignments"]
        self.assertEqual(register(second, students[:1]), 409)
        self.assertEqual(register(second, students), 409)
        self.assertEqual(self.state()["assignments"], previous)
        self.assertEqual(self.request(f"{route}?session_id={second}")[1]["student_ids"], students[-1:])
        self.assertEqual(register(third, students[:1]), 200)
        dynamic = self.create_session(room_id=3)
        self.assertEqual(self.request("/api/allocate", {"session_id": dynamic})[0], 409)
        self.assertEqual(self.state()["assignments"], previous)

    def test_attendance_csv_only_contains_the_selected_exam(self):
        first = self.create_session()
        second = self.create_session(room_id=2)
        route = f"/api/attendance.csv?session_id={first}"
        with self.assertRaises(urllib.error.HTTPError) as denied:
            urllib.request.urlopen(self.base + route, timeout=5)
        self.assertEqual(denied.exception.code, 401)
        self.assertEqual(self.request("/api/attendance.csv?session_id=1&session_id=2")[0], 400)
        self.assertEqual(self.request("/api/attendance.csv?session_id=999999")[0], 404)
        self.assertEqual(self.request("/api/allocate", {"session_id": first})[0], 200)
        state = self.state()
        ordered = sorted(state["assignments"], key=lambda row: row["seat"])
        student_id = ordered[0]["student_id"]
        with closing(sqlite3.connect(Path(self.directory.name) / "examwatch.sqlite")) as db, db:
            db.execute("UPDATE students SET first_name=?, last_name=? WHERE id=?",
                       ('Élodie; "Test"\nsuite', '-Exemple', student_id))

        def download(path):
            with self.opener.open(self.base + path, timeout=5) as response:
                self.assertEqual(response.headers.get_content_type(), "text/csv")
                self.assertEqual(response.headers["Cache-Control"], "no-store")
                self.assertIn("attachment", response.headers["Content-Disposition"])
                raw = response.read()
            self.assertTrue(raw.startswith(b"\xef\xbb\xbf"))
            return list(csv.DictReader(io.StringIO(raw.decode("utf-8-sig")), delimiter=";"))

        rows = download(route)
        self.assertEqual([int(row["Place"]) for row in rows], [row["seat"] for row in ordered])
        self.assertEqual(rows[0], {"Place": str(ordered[0]["seat"]), "Nom": "'-Exemple",
                                  "Prénom": 'Élodie; "Test"\nsuite', "Présence": ""})
        self.assertEqual(download(f"/api/attendance.csv?session_id={second}"), [])
        admin = self.opener
        for role in ("proctor", "auditor"):
            name = "attendance-" + role
            self.opener = admin
            status, created = self.request("/api/auth/accounts", {
                "username": name, "role": role, "password": TEST_PASSWORD,
            })
            self.assertEqual(status, 201, created)
            if role == "proctor":
                self.assertEqual(self.request("/api/auth/assign", {
                    "session_id": first, "account_id": created["id"],
                })[0], 200)
            self.opener = login(self.base, name)
            if role == "proctor":
                self.assertEqual(download(route), rows)
                self.assertEqual(self.request(f"/api/attendance.csv?session_id={second}")[0], 403)
            else:
                self.assertEqual(self.request(route)[0], 403)

    def test_admin_mfa_required_through_http(self):
        with self.assertRaises(urllib.error.HTTPError) as denied:
            login(self.base)
        self.assertEqual(denied.exception.code, 401)

    def test_superadmin_revokes_another_account(self):
        username = "fixture-auditor"
        status, account = self.request("/api/auth/accounts", {
            "username": username, "role": "auditor", "password": TEST_PASSWORD,
        })
        self.assertEqual(status, 201, account)
        superadmin = self.opener
        self.opener = login(self.base, username)
        session_one = self.opener
        session_two = login(self.base, username)
        self.assertEqual(self.request("/api/auth/revoke-sessions", {"account_id": 1})[0], 403)
        self.opener = superadmin
        self.assertEqual(self.request("/api/auth/revoke-sessions", {"account_id": account["id"]})[0], 200)
        for session in (session_one, session_two):
            self.opener = session
            self.assertEqual(self.request("/api/state")[0], 401)

    def test_offline_recovery_revokes_and_replaces_password(self):
        username = "recoverable-user"
        status, _ = self.request("/api/auth/accounts", {
            "username": username, "role": "auditor", "password": TEST_PASSWORD,
        })
        self.assertEqual(status, 201)
        self.opener = login(self.base, username)
        replacement = TEST_PASSWORD + " recovered"
        subprocess.run(
            ["node", "auth-admin.js", "--recover-password", username],
            input=replacement.encode(), cwd=ROOT,
            env={**os.environ, "EXAMWATCH_DATA_DIR": self.directory.name},
            capture_output=True, check=True,
        )
        self.assertEqual(self.request("/api/state")[0], 401)
        with self.assertRaises(urllib.error.HTTPError) as denied:
            login(self.base, username)
        self.assertEqual(denied.exception.code, 401)
        self.opener = login(self.base, username, replacement)
        self.assertEqual(self.request("/api/auth/me")[1]["username"], username)

    def test_business_audit_attribution_pagination_and_access(self):
        self.assertEqual(self.request("/api/rooms", {"name": "Salle privée", "capacity": 40})[0], 200)
        session_id = self.create_session()
        self.assertEqual(self.request("/api/allocate", {"session_id": session_id})[0], 200)
        self.assertEqual(self.request("/api/simulate", {"session_id": session_id})[0], 200)
        event_id = self.state()["events"][-1]["id"]
        self.assertEqual(self.request("/api/review", {"id": event_id, "status": "Écartée"})[0], 200)
        status, first = self.request("/api/audit?limit=2")
        self.assertEqual(status, 200, first)
        self.assertEqual([e["action"] for e in first["entries"]], ["event.review", "event.simulate"])
        self.assertEqual(first["entries"][0]["actor_id"], 1)
        self.assertEqual(first["entries"][0]["resource_id"], event_id)
        self.assertNotIn("Salle privée", json.dumps(first, ensure_ascii=False))
        _, second = self.request(f"/api/audit?before={first['next_before']}&limit=10")
        self.assertEqual([e["action"] for e in second["entries"]],
                         ["exam.allocate", "exam.book", "room.create"])
        self.assertIsNone(second["next_before"])
        self.assertEqual(self.request("/api/audit?limit=101")[0], 400)
        for role, expected in (("auditor", 200), ("proctor", 403), ("exam_manager", 403)):
            username = "journal-" + role
            self.assertEqual(self.request("/api/auth/accounts", {
                "username": username, "role": role, "password": TEST_PASSWORD,
            })[0], 201)
            admin = self.opener
            try:
                self.opener = login(self.base, username)
                self.assertEqual(self.request("/api/audit")[0], expected)
            finally:
                self.opener = admin

    def test_business_audit_delete_and_assignment_are_recorded_once(self):
        status, proctor = self.request("/api/auth/accounts", {
            "username": "audit-proctor", "role": "proctor", "password": TEST_PASSWORD,
        })
        self.assertEqual(status, 201)
        session = self.create_session()
        assignment = {"session_id": session, "account_id": proctor["id"]}
        for _ in range(2):
            self.assertEqual(self.request("/api/auth/assign", assignment)[0], 200)
        for _ in range(2):
            self.assertEqual(self.request("/api/rooms/delete", {"id": 2})[0], 200)
        entries = self.request("/api/audit")[1]["entries"]
        self.assertEqual([row["action"] for row in entries],
                         ["room.delete", "exam.assign_proctor", "exam.book"])
        self.assertEqual(entries[0]["resource_id"], 2)
        self.assertEqual(entries[1]["related_account_id"], proctor["id"])
        self.assertEqual(entries[1]["resource_id"], session)
        with self.seed_database() as db, db:
            with self.assertRaises(sqlite3.IntegrityError):
                db.execute("DELETE FROM business_audit")
        self.assertEqual(self.request("/api/audit")[1]["entries"], entries)

    def test_business_audit_failure_rolls_back_mutation(self):
        status, before = self.request("/api/audit")
        self.assertEqual(status, 200, before)
        with self.seed_database() as db, db:
            db.execute("""
                CREATE TRIGGER test_fail_business_audit
                BEFORE INSERT ON business_audit
                WHEN NEW.action='room.create'
                BEGIN SELECT RAISE(ABORT, 'TEST_BUSINESS_AUDIT_FAILURE'); END
            """)
        status, _ = self.request("/api/rooms", {"name": "Rollback témoin", "capacity": 40})
        self.assertGreaterEqual(status, 400)
        self.assertFalse(any(r["name"] == "Rollback témoin" for r in self.state()["rooms"]))
        self.assertEqual(self.request("/api/audit")[1], before)
        self.assertGreaterEqual(self.request("/api/rooms", {"name": "", "capacity": 0})[0], 400)
        self.assertEqual(self.request("/api/audit")[1], before)

    def test_manage_account_revokes_sessions_and_protects_last_superadmin(self):
        username = "lifecycle-auditor"
        _, user = self.request("/api/auth/accounts", {
            "username": username, "role": "auditor", "password": TEST_PASSWORD,
        })
        root = self.opener
        previous = login(self.base, username)
        self.opener = previous
        self.assertEqual(self.request("/api/auth/accounts")[0], 403)
        self.assertEqual(self.request("/api/auth/accounts/update", {"account_id": 1, "enabled": False})[0], 403)
        self.opener = root
        status, account_list = self.request("/api/auth/accounts")
        self.assertEqual(status, 200)
        self.assertEqual(set(account_list["accounts"][0]), {"id", "username", "role", "enabled", "mfa_enrolled"})
        self.assertEqual(self.request("/api/auth/accounts/update", {"account_id": 1, "enabled": False})[0], 409)
        self.assertEqual(self.request("/api/auth/accounts/update", {
            "account_id": user["id"], "role": "exam_manager",
        })[0], 200)
        self.opener = previous
        self.assertEqual(self.request("/api/auth/me")[0], 401)
        previous = login(self.base, username)
        self.opener = root
        self.assertEqual(self.request("/api/auth/accounts/update", {
            "account_id": user["id"], "enabled": False,
        })[0], 200)
        with self.assertRaises(urllib.error.HTTPError) as denied:
            login(self.base, username)
        self.assertEqual(denied.exception.code, 401)
        self.opener = previous
        self.assertEqual(self.request("/api/auth/me")[0], 401)
        self.opener = root
        self.assertEqual(self.request("/api/auth/accounts/update", {
            "account_id": user["id"], "enabled": True, "role": "admin",
        })[0], 200)
        with self.assertRaises(urllib.error.HTTPError) as missing_mfa:
            login(self.base, username)
        self.assertEqual(missing_mfa.exception.code, 401)

    def test_change_password_requires_current_secret_and_revokes_every_session(self):
        username = "password-user"
        self.assertEqual(self.request("/api/auth/accounts", {
            "username": username, "role": "auditor", "password": TEST_PASSWORD,
        })[0], 201)
        self.opener = login(self.base, username)
        other = login(self.base, username)
        new = TEST_PASSWORD + " changé"
        self.assertEqual(self.request("/api/auth/password", {
            "current_password": "incorrect", "new_password": new,
        })[0], 403)
        self.assertEqual(self.request("/api/auth/me")[0], 200)
        self.assertEqual(self.request("/api/auth/password", {
            "current_password": TEST_PASSWORD, "new_password": new,
        })[0], 200)
        self.opener = other
        self.assertEqual(self.request("/api/auth/me")[0], 401)
        self.opener = login(self.base, username, new)
        self.assertEqual(self.request("/api/auth/me")[0], 200)

    def test_persistent_login_budget_twice_after_restart(self):
        if int(time.time()) % 60 > 50:
            time.sleep(60 - int(time.time()) % 60 + 0.1)
        with self.seed_database() as db, db:
            db.execute(
                "INSERT INTO auth_login_attempts VALUES (?, 'fixture-limit', 30)",
                (int(time.time()) // 60,),
            )
        for attempt in range(2):
            with self.assertRaises(urllib.error.HTTPError) as refused:
                login(self.base, "nonexistent-test-user")
            self.assertEqual(refused.exception.code, 429)
            self.assertGreater(int(refused.exception.headers["Retry-After"]), 0)
            if attempt == 0:
                self.restart_server()

    def test_account_change_rolls_back_if_security_audit_fails(self):
        _, user = self.request("/api/auth/accounts", {
            "username": "rollback-user", "role": "auditor", "password": TEST_PASSWORD,
        })
        session = login(self.base, "rollback-user")
        with self.seed_database() as db, db:
            db.execute("""
                CREATE TRIGGER reject_account_audit BEFORE INSERT ON auth_audit
                WHEN NEW.action LIKE 'account.permissions_changed:%'
                BEGIN SELECT RAISE(ABORT, 'TEST_ACCOUNT_AUDIT_FAILURE'); END
            """)
        status, _ = self.request("/api/auth/accounts/update", {
            "account_id": user["id"], "enabled": False,
        })
        self.assertGreaterEqual(status, 400)
        self.opener = session
        self.assertEqual(self.request("/api/auth/me")[1]["role"], "auditor")

    def seed_database(self):
        return closing(sqlite3.connect(Path(self.directory.name) / "examwatch.sqlite"))

    def test_seed_legacy_database_migration(self):
        self.stop_server()
        with self.seed_database() as db, db:
            db.execute("DELETE FROM app_metadata")
            db.execute("DELETE FROM rooms")
            db.execute("UPDATE students SET first_name='Conservé' WHERE id=1")
        self.restart_server()
        self.assertEqual(self.state()["rooms"], [])
        self.assertEqual(len(self.state()["students"]), 28)
        self.assertEqual(self.state()["students"][0]["first_name"], "Conservé")
        with self.seed_database() as db:
            self.assertEqual(db.execute("SELECT value FROM app_metadata WHERE key='demo_seed_initialized'").fetchone(), ("1",))

    def test_seed_empty_legacy_database_remains_empty(self):
        self.stop_server()
        with self.seed_database() as db, db:
            db.execute("DROP TABLE app_metadata")
            db.execute("DELETE FROM rooms")
            db.execute("DELETE FROM students")
        self.restart_server()
        self.assertEqual(self.state()["rooms"], [])
        self.assertEqual(self.state()["students"], [])

    def seed_process(self, directory, args=(), port=0):
        process = subprocess.Popen(
            ["node", *args, "server.js"], cwd=ROOT,
            env={**os.environ, "PORT": str(port), "EXAMWATCH_DATA_DIR": str(directory)},
            stdout=subprocess.DEVNULL, stderr=subprocess.PIPE,
        )
        def cleanup():
            if process.poll() is None:
                process.terminate()
            process.communicate(timeout=10)
            process.stderr.close()
        self.addCleanup(cleanup)
        return process

    def test_seed_transaction_rollback(self):
        directory = Path(self.directory.name) / "rollback"
        directory.mkdir()
        preload = directory / "fail.cjs"
        preload.write_text(
            "const p=require('node:sqlite').DatabaseSync.prototype;"
            "const prepare=p.prepare;"
            "p.prepare=function(sql){"
            "if(sql.startsWith('INSERT INTO students'))throw Error('seed failure injected');"
            "return prepare.call(this,sql);};",
            encoding="utf-8",
        )
        process = self.seed_process(directory, ("--require", str(preload)))
        _, stderr = process.communicate(timeout=10)
        self.assertNotEqual(process.returncode, 0)
        self.assertIn(b"seed failure injected", stderr)
        with closing(sqlite3.connect(directory / "examwatch.sqlite")) as db:
            tables = {row[0] for row in db.execute("SELECT name FROM sqlite_master WHERE type='table'")}
            for table in {"rooms", "students", "app_metadata"} & tables:
                self.assertEqual(db.execute(f"SELECT COUNT(*) FROM {table}").fetchone(), (0,))
        retry = self.seed_process(directory)
        self.wait_for_seed(directory, [retry])

    def wait_for_seed(self, directory, processes):
        for _ in range(100):
            for process in processes:
                if process.poll() is not None:
                    self.fail(process.stderr.read().decode("utf-8", errors="replace"))
            try:
                with closing(sqlite3.connect(directory / "examwatch.sqlite", timeout=0.1)) as db:
                    counts = [db.execute(f"SELECT COUNT(*) FROM {t}").fetchone()[0]
                              for t in ("rooms", "students", "app_metadata")]
                if counts == [3, 28, 1]:
                    return
            except sqlite3.OperationalError:
                pass
            time.sleep(0.05)
        self.fail("Initialisation attendue : 3 salles, 28 étudiants, 1 marqueur")

    def test_seed_concurrent_start(self):
        directory = Path(self.directory.name) / "concurrent"
        processes = [self.seed_process(directory) for _ in range(2)]
        self.wait_for_seed(directory, processes)
        self.assertTrue(all(p.poll() is None for p in processes))

    def test_seed_initial_state(self):
        state = self.state()

        self.assertEqual(len(state["rooms"]), 3)
        self.assertEqual(len(state["students"]), 28)

    def test_seed_normal_restart(self):
        before = self.state()

        self.restart_server()

        after = self.state()

        self.assertEqual(
            after["students"], before["students"]
        )
        self.assertEqual(
            after["rooms"], before["rooms"]
        )

    def test_seed_no_duplicate_students(self):
        before = self.state()

        for room in before["rooms"]:
            status, result = self.request(
                "/api/rooms/delete",
                {"id": room["id"]},
            )
            self.assertEqual(status, 200, result)

        self.assertEqual(self.state()["rooms"], [])

        self.restart_server()

        after = self.state()

        self.assertEqual(
            len(after["students"]),
            len(before["students"]),
            "Students duplicated after restart",
        )

    def test_seed_preserves_deleted_rooms(self):
        before = self.state()

        for room in before["rooms"]:
            status, result = self.request(
                "/api/rooms/delete",
                {"id": room["id"]},
            )
            self.assertEqual(status, 200, result)

        self.restart_server()

        self.assertEqual(
            self.state()["rooms"],
            [],
            "Deleted rooms recreated after restart",
        )
if __name__ == "__main__":
    unittest.main(verbosity=2)
