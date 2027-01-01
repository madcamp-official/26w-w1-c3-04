// 알림을 보내고 보여 주는 파일.
import express from 'express';
import { requireRole } from './auth.js';
import { readId } from './input.js';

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

export function notificationRoutes({ db }) {
  const router = express.Router();
  router.use(requireRole('teacher', 'student', 'parent'));

  router.get('/', async (req, res) => {
    const { rows } = await db.query(
      `SELECT id, type, title, body, link, read_at IS NULL AS unread, created_at AS "createdAt"
       FROM notifications WHERE user_id = $1 ORDER BY created_at DESC, id DESC LIMIT 50`,
      [req.user.id],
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
