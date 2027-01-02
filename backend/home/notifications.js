// 알림을 보내고 보여 주는 파일.
import express from 'express';
import { requireRole } from '../account/auth.js';
import { readId } from '../common/input.js';

// 사람마다 한 줄씩 알림을 남긴다. 프로필에서 그 알림을 끈 사람은 뺀다.
// 예: await notify(tx, [학생 번호], { type: 'homework', title: '새 과제가 올라왔어요', link: '/homework' })
export async function notify(db, userIds, { type, title, body = null, link = null }) {
  if (!userIds.length) return;
  await db.query(
    `INSERT INTO notifications (user_id, type, title, body, link)
     SELECT id, $2, left($3, 100), left($4, 300), $5 FROM users
     WHERE id = ANY($1::bigint[]) AND CASE $2
       WHEN 'schedule' THEN notify_schedule WHEN 'homework' THEN notify_homework
       WHEN 'feedback' THEN notify_feedback ELSE true END`,
    [userIds, type, title, body, link],
  );
}

// 마감이 지났는데 내지 않은 학생이 있으면 교사에게 과제마다 한 번 알린다.
// 따로 시계를 돌리지 않고, 교사가 화면을 열 때(/api/me) 확인한다.
export function tellLateHomeworks(db) {
  return async (req, res, next) => {
    if (req.user?.role !== 'teacher') return next();
    // 알릴 것이 있는 날은 드물어서, 있는지만 먼저 가볍게 확인한다.
    const { rowCount } = await db.query(
      `SELECT 1 FROM homeworks h JOIN class_groups g ON g.id = h.group_id
       WHERE g.teacher_id = $1 AND g.status = 'active'
         AND h.deleted_at IS NULL AND h.due_at <= now() AND h.late_told_at IS NULL LIMIT 1`,
      [req.user.id],
    );
    if (!rowCount) return next();
    await db.transaction(async (tx) => {
      const { rows } = await tx.query(
        `UPDATE homeworks h SET late_told_at = now() FROM class_groups g
         WHERE g.id = h.group_id AND g.teacher_id = $1 AND g.status = 'active'
           AND h.deleted_at IS NULL AND h.due_at <= now() AND h.late_told_at IS NULL
         RETURNING h.id, h.title, g.name, (
           SELECT count(*)::int FROM submissions s JOIN group_members m ON m.group_id = g.id AND m.user_id = s.student_id AND m.revoked_at IS NULL
           WHERE s.homework_id = h.id AND s.status IN ('todo', 'redo')) AS late`,
        [req.user.id],
      );
      for (const homework of rows.filter((row) => row.late)) {
        await notify(tx, [req.user.id], {
          type: 'homework', title: `마감이 지났는데 학생 ${homework.late}명이 과제를 안 냈어요`,
          body: `${homework.name}, ${homework.title}`, link: `/homework-detail?id=${homework.id}`,
        });
      }
    });
    next();
  };
}

export function notificationRoutes({ db }) {
  const router = express.Router();
  router.use(requireRole('teacher', 'student', 'parent'));

  router.get('/', async (req, res) => {
    const { rows } = await db.query(
      `SELECT id, type, title, body, link, read_at IS NULL AS unread, created_at AS "createdAt",
         -- Google에서 지운 수업을 아직 정하지 않았으면 그 수업 번호. 알림에서 바로 휴강하거나 다시 추가할 수 있다
         CASE WHEN link LIKE '%&recheck=1' THEN (
           SELECT l.id FROM google_events ge JOIN lessons l ON l.id = ge.lesson_id
           WHERE ge.user_id = $1 AND ge.deleted_at IS NOT NULL AND l.status <> 'canceled'
             AND link = '/lesson?id=' || l.id || '&recheck=1') END AS "recheckId",
         -- 아직 답하지 않은 학부모 동의 요청이면 그 학생
         CASE WHEN link LIKE '/home?consent=%' THEN (
           SELECT json_build_object('studentId', s.id::text, 'student', s.name, 'group', g.name)
           FROM consents c JOIN users s ON s.id = c.student_id JOIN class_groups g ON g.id = c.group_id
           WHERE c.parent_email = lower($2) AND c.approved_at IS NULL AND g.status = 'active'
             AND link = '/home?consent=' || c.student_id) END AS consent
       FROM notifications WHERE user_id = $1 ORDER BY created_at DESC, id DESC LIMIT 50`,
      [req.user.id, req.user.email],
    );
    res.json(rows);
  });

  // 화면에서 본 알림까지 읽은 것으로 한다. 그 사이에 새로 온 알림은 그대로 둔다.
  router.post('/read', async (req, res) => {
    await db.query('UPDATE notifications SET read_at = now() WHERE user_id = $1 AND id <= $2 AND read_at IS NULL', [
      req.user.id, readId(req.body?.lastId, '알림을 찾을 수 없어요.'),
    ]);
    res.json({ ok: true });
  });

  return router;
}
