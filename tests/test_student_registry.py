import sqlite3
import unittest
from contextlib import closing
from pathlib import Path
from urllib.parse import urlencode

import test_business_api as core
from auth_fixture import TEST_PASSWORD, login


class StudentRegistryTests(unittest.TestCase):
    setUp = core.BusinessApiTests.setUp
    stop_server = core.BusinessApiTests.stop_server
    request = core.BusinessApiTests.request
    state = core.BusinessApiTests.state
    create_session = core.BusinessApiTests.create_session

    def student(self, **fields):
        code, result = self.request("/api/students", {"first_name": "Élodie", "last_name": "Diallo", **fields})
        self.assertEqual(code, 201, result)
        return result

    def list_students(self, **query):
        code, result = self.request("/api/students?" + urlencode(query))
        self.assertEqual(code, 200, result)
        return result

    def test_metadata_identity_and_legacy_update(self):
        before = self.state()["students"][0]
        self.assertIsNone(before["student_code"])
        self.assertIsNone(before["archived_at"])
        row = self.student(student_code=" E-100 ", group_name=" Géo ", cohort="2026")
        self.assertEqual((row["student_code"], row["group_name"], row["cohort"]), ("E-100", "Géo", "2026"))
        self.assertEqual(self.request("/api/students", {"first_name": "Autre", "last_name": "Nom", "student_code": "e-100"})[0], 409)
        self.assertEqual(self.request("/api/students/update", {"id": row["id"], "first_name": "Élodie", "last_name": "Nouveau"})[0], 200)
        self.assertEqual(self.list_students(q="elodie geo", group_name="geo", cohort="2026")["entries"][0]["student_code"], "E-100")
        self.assertEqual(self.request("/api/students/update", {"id": row["id"], "first_name": "Élodie", "last_name": "Nouveau", "cohort": None})[0], 200)
        self.assertIsNone(self.list_students(q="e-100")["entries"][0]["cohort"])

    def test_search_keyset_and_filters_reject_invalid_queries(self):
        self.student(student_code="A-1")
        self.student(student_code="A-2")
        first = self.list_students(q="DIALLO", limit=1)
        self.assertEqual([row["student_code"] for row in first["entries"]], ["A-2"])
        self.student(student_code="A-3")
        second = self.list_students(q="diallo", limit=1, before=first["next_before"])
        self.assertEqual([row["student_code"] for row in second["entries"]], ["A-1"])
        self.assertIsNone(second["next_before"])
        self.assertEqual(self.list_students(q="%")["entries"], [])
        for query in ("limit=101", "before=0", "q=a&q=b", "status=unexpected"):
            self.assertEqual(self.request("/api/students?" + query)[0], 400)

    def test_archive_preserves_roster_and_places(self):
        student_id = self.student(student_code="H-1")["id"]
        exam = self.create_session()
        save = "/api/exams/registrations"
        roster = {"session_id": exam, "mode": "selected", "student_ids": [student_id]}
        self.assertEqual(self.request(save, roster)[0], 200)
        self.assertEqual(self.request("/api/allocate", {"session_id": exam})[0], 200)
        previous_seats = self.state()["assignments"]
        self.assertEqual(self.request("/api/students/archive", {"id": student_id}), (200, {"changed": True}))
        self.assertEqual(self.request("/api/students/archive", {"id": student_id}), (200, {"changed": False}))
        self.assertEqual(self.list_students(q="H-1")["entries"], [])
        self.assertIsNotNone(self.list_students(status="archived", q="H-1")["entries"][0]["archived_at"])
        self.assertEqual(self.request(f"{save}?session_id={exam}")[1]["student_ids"], [student_id])
        self.assertEqual(self.state()["assignments"], previous_seats)
        self.assertEqual(self.request("/api/allocate", {"session_id": exam})[0], 409)
        self.assertEqual(self.state()["assignments"], previous_seats)
        second_exam = self.create_session(room_id=2)
        self.assertEqual(self.request(save, {**roster, "session_id": second_exam})[0], 409)
        self.assertEqual(self.request("/api/students/restore", {"id": student_id}), (200, {"changed": True}))
        self.assertEqual(self.request("/api/students/restore", {"id": student_id}), (200, {"changed": False}))
        actions = [entry["action"] for entry in self.request("/api/audit")[1]["entries"]]
        self.assertEqual(actions.count("student.archive"), 1)
        self.assertEqual(actions.count("student.restore"), 1)

    def test_no_register_or_allocate_archived_candidates(self):
        exam = self.create_session()
        student_id = self.state()["students"][0]["id"]
        self.assertEqual(self.request("/api/students/archive", {"id": student_id})[0], 200)
        self.assertEqual(self.request("/api/allocate", {"session_id": exam})[0], 200)
        self.assertNotIn(student_id, [seat["student_id"] for seat in self.state()["assignments"]])

    def test_partial_import_deduplicates_codes_and_keeps_homonyms(self):
        route = "/api/students/import"
        header = "Prénom;Nom;Matricule;Groupe;Promotion\n"
        repeated = "Élodie;Diallo;M-1;G1;2026\n"
        self.assertEqual(self.request(route, {"csv": header + repeated})[1]["imported"], 1)
        second = repeated.replace("M-1", "m-1") + "Élodie;Diallo;M-2;G2;2026\nÉlodie;Diallo;;G2;2026\n"
        self.assertEqual(self.request(route, {"csv": header + second})[1]["imported"], 2)
        self.assertEqual(self.request(route, {"csv": header + second}), (200, {"imported": 0, "already_imported": True}))
        before = self.list_students(q="Diallo")
        conflict = "Nouveau;Nom;M-9;;\nAutre;Identité;M-1;;\n"
        self.assertEqual(self.request(route, {"csv": header + conflict})[0], 409)
        self.assertEqual(self.list_students(q="Diallo"), before)
        self.assertEqual(self.list_students(q="M-9")["entries"], [])
        self.assertEqual(len(before["entries"]), 3)

    def test_registry_permissions_and_archive_audit_rollback(self):
        row = self.student()
        for role in ("auditor", "proctor"):
            name = "registry-" + role
            self.assertEqual(self.request("/api/auth/accounts", {"username": name, "role": role, "password": TEST_PASSWORD})[0], 201)
            original = self.opener
            try:
                self.opener = login(self.base, name)
                self.assertEqual(self.request("/api/students")[0], 403)
                self.assertEqual(self.request("/api/students/archive", {"id": row["id"]})[0], 403)
            finally:
                self.opener = original
        with closing(sqlite3.connect(Path(self.directory.name) / "examwatch.sqlite")) as db, db:
            db.execute("""CREATE TRIGGER reject_archive BEFORE INSERT ON business_audit
                       WHEN NEW.action = 'student.archive'
                       BEGIN SELECT RAISE(ABORT, 'audit failure'); END""")
        self.assertEqual(self.request("/api/students/archive", {"id": row["id"]})[0], 500)
        self.assertEqual(self.list_students(status="archived")["entries"], [])
