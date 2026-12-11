'use strict';

const { PublicHttpError } = require('./http-errors');

const transitions = new Map([
  ['scheduled', ['in_progress', 'cancelled']],
  ['in_progress', ['completed']],
  ['completed', []],
  ['cancelled', []],
]);

function requireId(value, label) {
  if (!Number.isSafeInteger(value) || value < 1) throw new PublicHttpError(400, label + ' invalide.');
  return value;
}

function validatedDate(value) {
  if (typeof value !== 'string' || !Number.isFinite(Date.parse(value))) {
    throw new PublicHttpError(400, 'Créneau invalide.');
  }
  return new Date(value).toISOString();
}

function initializeStatus(db) {
  db.exec('BEGIN IMMEDIATE');
  try {
    const statusExists = db.prepare('PRAGMA table_info(sessions)').all().some(column => column.name === 'status');
    if (!statusExists) {
      db.exec(`
        ALTER TABLE sessions ADD COLUMN status TEXT NOT NULL DEFAULT 'scheduled'
          CHECK(status IN ('scheduled','in_progress','completed','cancelled'))
      `);
    }
    db.exec('COMMIT');
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}

function createExamOperations(db, resolveSubject) {
  initializeStatus(db);

  function getExam(sessionId) {
    const exam = db.prepare('SELECT * FROM sessions WHERE id=?').get(requireId(sessionId, 'Examen'));
    if (!exam) throw new PublicHttpError(404, 'Examen introuvable.');
    return exam;
  }

  function roomCapacity(roomId) {
    const room = db.prepare('SELECT capacity FROM rooms WHERE id=?').get(requireId(roomId, 'Identifiant de salle'));
    if (!room) throw new PublicHttpError(404, 'Salle introuvable.');
    return room.capacity;
  }

  function assertEditable(sessionId) {
    const exam = getExam(sessionId);
    if (!['scheduled', 'in_progress'].includes(exam.status)) {
      throw new PublicHttpError(409, 'L’examen est terminé ou annulé.');
    }
    return exam;
  }

  function roomConflict(roomId, end, start, excludeId = 0) {
    return Boolean(db.prepare(`
      SELECT 1 FROM sessions
      WHERE room_id=? AND id<>? AND status<>'cancelled' AND start<? AND end>?
      LIMIT 1
    `).get(roomId, excludeId, end, start));
  }

  function distinctPeopleConflict(examId, end, start) {
    return db.prepare(`
      WITH current_students AS (
        SELECT student_id FROM exam_registrations WHERE session_id=?
        UNION
        SELECT student_id FROM assignments WHERE session_id=?
      ), conflicting_exams AS (
        SELECT id FROM sessions WHERE id<>? AND status<>'cancelled' AND start<? AND end>?
      ), conflicting_students AS (
        SELECT student_id FROM exam_registrations WHERE session_id IN conflicting_exams
        UNION
        SELECT student_id FROM assignments WHERE session_id IN conflicting_exams
      )
      SELECT 1 FROM current_students JOIN conflicting_students USING (student_id) LIMIT 1
    `).get(examId, examId, examId, end, start);
  }

  function supervisorsConflict(examId, end, start) {
    return db.prepare(`
      SELECT 1
      FROM auth_exam_assignments current
      JOIN auth_exam_assignments other ON other.account_id=current.account_id
      JOIN sessions e ON other.session_id=e.id
      WHERE current.session_id=? AND e.id<>? AND e.status<>'cancelled' AND e.start<? AND e.end>?
      LIMIT 1
    `).get(examId, examId, end, start);
  }

  function assignedCapacity(examId) {
    return db.prepare(`
      SELECT MAX(
        (SELECT COUNT(*) FROM exam_registrations WHERE session_id=?),
        (SELECT COALESCE(MAX(seat),0) FROM assignments WHERE session_id=?)
      ) AS required
    `).get(examId, examId).required;
  }

  function update(body) {
    const exam = getExam(body.session_id);
    if (exam.status !== 'scheduled') {
      throw new PublicHttpError(409, 'Seul un examen programmé peut être modifié.');
    }
    const nextRoom = Object.hasOwn(body, 'room_id') ? body.room_id : exam.room_id;
    const changesBinding = Object.hasOwn(body, 'subject_id') && body.subject_id !== exam.subject_id;
    const editsFreeText = !body.subject_id && Object.hasOwn(body, 'subject');
    const { subject, subject_id } = changesBinding || editsFreeText
      ? resolveSubject(body.subject_id, Object.hasOwn(body, 'subject') ? body.subject : exam.subject)
      : exam;
    const start = Object.hasOwn(body, 'start') ? validatedDate(body.start) : exam.start;
    const end = Object.hasOwn(body, 'end') ? validatedDate(body.end) : exam.end;
    if (start >= end) throw new PublicHttpError(400, 'Créneau invalide.');
    const datesChanged = start !== exam.start || end !== exam.end;
    const roomChanged = nextRoom !== exam.room_id;
    if (!roomChanged && !datesChanged && subject === exam.subject && subject_id === exam.subject_id) return null;
    const capacity = roomCapacity(nextRoom);
    if ((roomChanged || datesChanged) && roomConflict(nextRoom, end, start, exam.id)) {
      throw new PublicHttpError(409, 'La salle est déjà réservée sur ce créneau.');
    }
    if (roomChanged && assignedCapacity(exam.id) > capacity) {
      throw new PublicHttpError(409, 'La salle est trop petite pour les inscriptions ou le plan de places.');
    }
    if (datesChanged) {
      if (distinctPeopleConflict(exam.id, end, start)) {
        throw new PublicHttpError(409, 'Un étudiant est inscrit ou affecté à un autre examen sur ce créneau.');
      }
      if (supervisorsConflict(exam.id, end, start)) {
        throw new PublicHttpError(409, 'Un surveillant est déjà affecté à un autre examen sur ce créneau.');
      }
    }
    db.prepare('UPDATE sessions SET room_id=?,subject=?,subject_id=?,start=?,end=? WHERE id=?')
      .run(nextRoom, subject, subject_id, start, end, exam.id);
    return { id: exam.id, sessionId: exam.id };
  }

  function transition(body) {
    const exam = getExam(body.session_id);
    if (!transitions.has(body.status)) throw new PublicHttpError(400, 'État d’examen invalide.');
    if (exam.status === body.status) return null;
    if (!transitions.get(exam.status).includes(body.status)) {
      throw new PublicHttpError(409, 'Transition d’examen interdite.');
    }
    db.prepare('UPDATE sessions SET status=? WHERE id=?').run(body.status, exam.id);
    return { id: exam.id, sessionId: exam.id };
  }

  function seat(body) {
    const exam = assertEditable(body.session_id);
    const studentId = requireId(body.student_id, 'Identifiant étudiant');
    const seatNumber = requireId(body.seat, 'Place');
    if (seatNumber > roomCapacity(exam.room_id)) throw new PublicHttpError(400, 'La place dépasse la capacité de la salle.');
    const student = db.prepare('SELECT archived_at FROM students WHERE id=?').get(studentId);
    if (!student) throw new PublicHttpError(404, 'Étudiant introuvable.');
    if (student.archived_at) throw new PublicHttpError(409, 'Un étudiant archivé ne peut pas recevoir de nouvelle place.');
    const ineligible = db.prepare(`
      SELECT 1 FROM exam_registration_lists
      WHERE session_id=? AND NOT EXISTS (
        SELECT 1 FROM exam_registrations WHERE session_id=? AND student_id=?
      )
    `).get(exam.id, exam.id, studentId);
    if (ineligible) throw new PublicHttpError(409, 'Cet étudiant ne figure pas dans la liste des inscrits.');
    if (db.prepare('SELECT 1 FROM assignments WHERE session_id=? AND seat=? AND student_id<>?')
      .get(exam.id, seatNumber, studentId)) {
      throw new PublicHttpError(409, 'Cette place est déjà occupée.');
    }
    const conflict = db.prepare(`
      WITH conflicting_exams AS (
        SELECT id FROM sessions WHERE id<>? AND status<>'cancelled' AND start<? AND end>?
      )
      SELECT 1 FROM assignments WHERE session_id IN conflicting_exams AND student_id=?
      UNION ALL
      SELECT 1 FROM exam_registrations WHERE session_id IN conflicting_exams AND student_id=?
      LIMIT 1
    `).get(exam.id, exam.end, exam.start, studentId, studentId);
    if (conflict) throw new PublicHttpError(409, 'Cet étudiant est inscrit ou affecté à un autre examen sur ce créneau.');
    const write = db.prepare(`
      INSERT INTO assignments(session_id,student_id,seat) VALUES(?,?,?)
      ON CONFLICT(session_id,student_id) DO UPDATE SET seat=excluded.seat
        WHERE assignments.seat<>excluded.seat
    `).run(exam.id, studentId, seatNumber);
    return write.changes ? { id: exam.id, sessionId: exam.id } : null;
  }

  function verifySupervisor(sessionId, accountId) {
    const exam = assertEditable(sessionId);
    const id = requireId(accountId, 'Identifiant du surveillant');
    const supervisor = db.prepare(`
      SELECT a.role, COALESCE(s.enabled,1) AS enabled
      FROM auth_accounts a LEFT JOIN auth_account_state s ON s.account_id=a.id
      WHERE a.id=?
    `).get(id);
    if (supervisor?.role !== 'proctor') throw new PublicHttpError(404, 'Surveillant introuvable.');
    if (!supervisor.enabled) throw new PublicHttpError(409, 'Ce surveillant est désactivé.');
    if (db.prepare(`
      SELECT 1 FROM auth_exam_assignments a JOIN sessions e ON e.id=a.session_id
      WHERE a.account_id=? AND e.id<>? AND e.status<>'cancelled' AND e.start<? AND e.end>?
      LIMIT 1
    `).get(id, exam.id, exam.end, exam.start)) {
      throw new PublicHttpError(409, 'Ce surveillant est déjà affecté à un examen sur ce créneau.');
    }
  }

  return { update, transition, seat, verifySupervisor, roomConflict, assertEditable };
}

module.exports = { createExamOperations };
