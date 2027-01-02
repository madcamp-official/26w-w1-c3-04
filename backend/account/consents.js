// 초등학생 이하 그룹에 참여하는 학생의 학부모 동의를 다루는 파일.
// 순서: 학생이 코드를 넣고 학부모의 이메일을 적음 -> 그 이메일의 학부모에게 알림 -> 학부모가 승인하면 둘 다 그룹에 참여
import express from 'express';
import { requireRole } from './auth.js';
import { UserError } from '../common/errors.js';
import { readId, text } from '../common/input.js';
import { joinGroup, linkChild } from '../group/join.js';
import { notify } from '../home/notifications.js';

// 이 그룹에 들어가려면 학부모 동의를 먼저 받아야 하는지. 한 번 동의를 받은 학생은 다시 받지 않는다.
export async function needsConsent(db, group, user) {
  if (user.role !== 'student' || group.school_level !== 'elementary') return false;
  const { rowCount } = await db.query(
    `SELECT 1 FROM consents WHERE student_id = $1 AND approved_at IS NOT NULL
     UNION ALL SELECT 1 FROM group_members WHERE user_id = $1 AND group_id = $2 AND revoked_at IS NULL`,
    [user.id, group.id],
  );
  return rowCount === 0;
}

const tellParent = (tx, parentId, { student_id: studentId, student, group, teacher }) => notify(tx, [parentId], {
  type: 'group', title: `${student} 학생이 학부모 동의를 기다려요`, body: `${teacher} 선생님의 ${group} 수업`, link: `/home?consent=${studentId}`,
});

// 학생이 동의를 요청한다. 아직 가입하지 않은 이메일이면 가입할 때 알린다 (tellWaiting).
export async function requestConsent(tx, group, student, body) {
  const email = text(body?.email, '학부모 이메일', 200).toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new UserError(400, '이메일을 확인해 주세요.');
  if (email === student.email.toLowerCase()) throw new UserError(400, '내 이메일 말고 학부모의 이메일을 넣어 주세요.');
  const saved = await tx.query(
    `INSERT INTO consents (student_id, group_id, parent_email) VALUES ($1, $2, $3)
     ON CONFLICT (student_id) DO UPDATE SET group_id = excluded.group_id, parent_email = excluded.parent_email, requested_at = now()
     WHERE consents.approved_at IS NULL AND (consents.group_id, consents.parent_email) <> (excluded.group_id, excluded.parent_email)`,
    [student.id, group.id, email],
  );
  if (!saved.rowCount) return; // 같은 요청을 또 누르면 알림을 다시 보내지 않는다
  // 가입한 학부모인지 학생에게 알려 주지 않는다. 남의 이메일이 가입했는지 알아보는 데 쓰일 수 있다.
  const { rows } = await tx.query("SELECT id FROM users WHERE lower(email) = $1 AND role = 'parent'", [email]);
  if (rows[0]) await tellParent(tx, rows[0].id, { student_id: student.id, student: student.name, group: group.name, teacher: group.teacher });
}

// 사용자에게 온 요청 가운데 아직 답하지 않은 것
async function findWaiting(tx, user, studentId = null) {
  const { rows } = await tx.query(
    `SELECT c.student_id, s.name AS student, g.id AS group_id, g.name AS group, g.subject, g.teacher_id, t.name AS teacher
     FROM consents c JOIN users s ON s.id = c.student_id JOIN class_groups g ON g.id = c.group_id JOIN users t ON t.id = g.teacher_id
     WHERE c.parent_email = lower($1) AND c.approved_at IS NULL AND g.status = 'active' AND ($2::bigint IS NULL OR c.student_id = $2)
     FOR UPDATE OF g, c`,
    [user.email, studentId],
  );
  return rows;
}

// 학부모가 가입하면, 먼저 와 있던 요청을 알림으로 보여 준다. 기다리는 요청이 있으면 true
export async function tellWaiting(db, user, isNew) {
  if (user.role !== 'parent') return false;
  return db.transaction(async (tx) => {
    const waiting = await findWaiting(tx, user);
    if (isNew) for (const consent of waiting) await tellParent(tx, user.id, consent);
    return waiting.length > 0;
  });
}

export function consentRoutes({ db }) {
  const router = express.Router();

  // 학생: 내가 보낸 요청이 아직 기다리는 중인지
  router.get('/mine', requireRole('student'), async (req, res) => {
    const { rows } = await db.query(
      `SELECT g.name AS group, t.name AS teacher, c.parent_email AS email
       FROM consents c JOIN class_groups g ON g.id = c.group_id JOIN users t ON t.id = g.teacher_id
       WHERE c.student_id = $1 AND c.approved_at IS NULL AND g.status = 'active'`,
      [req.user.id],
    );
    res.json({ waiting: rows[0] ?? null });
  });

  router.delete('/mine', requireRole('student'), async (req, res) => {
    await db.query('DELETE FROM consents WHERE student_id = $1 AND approved_at IS NULL', [req.user.id]);
    res.json({ ok: true });
  });

  async function findOne(tx, req) {
    const missing = '이미 처리했거나 취소된 요청이에요.';
    const [consent] = await findWaiting(tx, req.user, readId(req.params.studentId, missing));
    if (!consent) throw new UserError(404, missing);
    return consent;
  }

  // 학부모: 동의하면 자녀로 연결하고, 자녀와 함께 그룹에 참여한다.
  router.post('/:studentId/approve', requireRole('parent'), async (req, res) => {
    if (req.body?.agreed !== true) throw new UserError(400, '동의 내용을 확인하고 체크해 주세요.');
    await db.transaction(async (tx) => {
      const consent = await findOne(tx, req);
      const group = { id: consent.group_id, name: consent.group, subject: consent.subject, teacher_id: consent.teacher_id };
      await tx.query('UPDATE consents SET approved_at = now(), parent_id = $2 WHERE student_id = $1', [consent.student_id, req.user.id]);
      await linkChild(tx, req.user.id, consent.student_id);
      await joinGroup(tx, group, { id: consent.student_id, name: consent.student, role: 'student' });
      await joinGroup(tx, group, req.user);
      await notify(tx, [consent.student_id], { type: 'group', title: `학부모가 동의해서 ${consent.group}에 참여했어요`, link: '/home' });
    });
    res.json({ ok: true });
  });

  router.post('/:studentId/decline', requireRole('parent'), async (req, res) => {
    await db.transaction(async (tx) => {
      const consent = await findOne(tx, req);
      await tx.query('DELETE FROM consents WHERE student_id = $1', [consent.student_id]);
      await notify(tx, [consent.student_id], { type: 'group', title: '학부모가 동의하지 않았어요', body: `${consent.group} 수업`, link: '/invite' });
    });
    res.json({ ok: true });
  });

  return router;
}
