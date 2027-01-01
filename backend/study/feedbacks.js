// 피드백. 교사가 쓰고 학부모만 읽는다. 학생은 이 파일의 어떤 주소도 쓸 수 없다.
import express from 'express';
import { requireRole } from '../account/auth.js';
import { UserError } from '../common/errors.js';
import { canSeeStudent, parentIds } from '../group/family.js';
import { readId, text } from '../common/input.js';
import { notify } from '../home/notifications.js';
import { CAN_SEE, dateSql } from '../schedule/schedule.js';

// 교사의 학생, 또는 학부모의 자녀 중에서 한 명을 찾는다.
async function findChild(db, userId, body) {
  const { rows } = await db.query(
    `SELECT u.id, u.name, g.id AS "groupId", g.name AS group, g.teacher_id AS "teacherId"
     FROM class_groups g JOIN users u ON u.role = 'student' AND ${canSeeStudent('u.id')}
     WHERE ${CAN_SEE} AND g.id = $2 AND u.id = $3`,
    [userId, readId(body?.groupId, '그룹을 찾을 수 없어요.'), readId(body?.studentId, '학생을 찾을 수 없어요.')],
  );
  if (!rows[0]) throw new UserError(404, '학생을 찾을 수 없어요.');
  return rows[0];
}

const readFeedback = (body) => ({ title: text(body?.title, '제목', 80), body: text(body?.body, '내용', 2000) });

async function findMine(db, req) {
  const { rows } = await db.query(
    `SELECT f.id FROM feedbacks f JOIN class_groups g ON g.id = f.group_id
     WHERE f.id = $1 AND g.teacher_id = $2 AND g.status = 'active' AND f.deleted_at IS NULL`,
    [readId(req.params.id, '피드백을 찾을 수 없어요.'), req.user.id],
  );
  if (!rows[0]) throw new UserError(404, '피드백을 찾을 수 없어요.');
  return rows[0].id;
}

export function feedbackRoutes({ db }) {
  const router = express.Router();
  const teacher = requireRole('teacher');
  const parent = requireRole('parent');

  // feedbacks: 보낸(받은) 피드백. children: 학생마다 답을 기다리는 요청이 있는지, 마지막 수업 뒤에 피드백을 썼는지
  router.get('/', requireRole('teacher', 'parent'), async (req, res) => {
    const { rows: feedbacks } = await db.query(
      `SELECT f.id, f.title, f.body, ${dateSql('f.created_at')} AS date, f.edited_at IS NOT NULL AS edited,
              g.id AS "groupId", g.name AS group, g.color, u.id AS "studentId", u.name AS student
       FROM feedbacks f JOIN class_groups g ON g.id = f.group_id JOIN users u ON u.id = f.student_id
       WHERE ${CAN_SEE} AND ${canSeeStudent('u.id')} AND f.deleted_at IS NULL
       ORDER BY f.created_at DESC, f.id DESC LIMIT 100`,
      [req.user.id],
    );
    const { rows: children } = await db.query(
      `SELECT g.id AS "groupId", g.name AS group, u.id AS "studentId", u.name AS student,
              ${dateSql('last.starts_at')} AS "lessonDate",
              EXISTS (SELECT 1 FROM feedbacks f WHERE f.group_id = g.id AND f.student_id = u.id
                AND f.deleted_at IS NULL AND f.created_at >= last.starts_at) AS written,
              EXISTS (SELECT 1 FROM feedback_requests r WHERE r.group_id = g.id AND r.student_id = u.id
                AND r.feedback_id IS NULL AND (r.parent_id = $1 OR g.teacher_id = $1)) AS requested,
              EXISTS (SELECT 1 FROM parent_children pc JOIN group_members pm ON pm.user_id = pc.parent_id
                WHERE pc.student_id = u.id AND pm.group_id = g.id AND pm.revoked_at IS NULL) AS "parentJoined"
       FROM class_groups g JOIN users u ON u.role = 'student' AND ${canSeeStudent('u.id')}
       LEFT JOIN LATERAL (SELECT starts_at FROM lessons l
         WHERE l.group_id = g.id AND l.status <> 'canceled' AND l.ends_at <= now() ORDER BY l.starts_at DESC LIMIT 1) last ON true
       WHERE ${CAN_SEE} ORDER BY g.id, u.id`,
      [req.user.id],
    );
    res.json({ feedbacks, children });
  });

  // 피드백 보내기. 기다리던 요청에는 이 피드백을 답으로 연결한다.
  router.post('/', teacher, async (req, res) => {
    const input = readFeedback(req.body);
    const id = await db.transaction(async (tx) => {
      const child = await findChild(tx, req.user.id, req.body);
      const { rows } = await tx.query(
        'INSERT INTO feedbacks (group_id, student_id, title, body) VALUES ($1, $2, $3, $4) RETURNING id',
        [child.groupId, child.id, input.title, input.body],
      );
      await tx.query(
        'UPDATE feedback_requests SET feedback_id = $3 WHERE group_id = $1 AND student_id = $2 AND feedback_id IS NULL',
        [child.groupId, child.id, rows[0].id],
      );
      await notify(tx, await parentIds(tx, child.groupId, child.id), {
        type: 'feedback', title: '새 피드백이 도착했어요', body: `${child.name} 학생, ${input.title}`, link: '/feedback',
      });
      return rows[0].id;
    });
    res.status(201).json({ id });
  });

  router.put('/:id', teacher, async (req, res) => {
    const input = readFeedback(req.body);
    await db.query('UPDATE feedbacks SET title = $2, body = $3, edited_at = now() WHERE id = $1', [
      await findMine(db, req), input.title, input.body,
    ]);
    res.json({ ok: true });
  });

  router.delete('/:id', teacher, async (req, res) => {
    await db.query('UPDATE feedbacks SET deleted_at = now() WHERE id = $1', [await findMine(db, req)]);
    res.json({ ok: true });
  });

  // 피드백 요청 (학부모). 답을 받기 전에는 한 번만 보낼 수 있다.
  router.post('/requests', parent, async (req, res) => {
    await db.transaction(async (tx) => {
      const child = await findChild(tx, req.user.id, req.body);
      await tx.query('SELECT 1 FROM users WHERE id = $1 FOR UPDATE', [req.user.id]); // 버튼을 빨리 두 번 눌러도 하나만
      const { rowCount } = await tx.query(
        `INSERT INTO feedback_requests (group_id, parent_id, student_id) SELECT $1, $2, $3
         WHERE NOT EXISTS (SELECT 1 FROM feedback_requests
           WHERE group_id = $1 AND parent_id = $2 AND student_id = $3 AND feedback_id IS NULL)`,
        [child.groupId, req.user.id, child.id],
      );
      if (!rowCount) throw new UserError(409, '이미 요청했어요. 선생님의 답을 기다려 주세요.');
      await notify(tx, [child.teacherId], {
        type: 'feedback', title: `${req.user.name} 학부모가 피드백을 요청했어요`, body: `${child.group} ${child.name} 학생`,
        link: `/feedback?groupId=${child.groupId}&studentId=${child.id}`,
      });
    });
    res.status(201).json({ ok: true });
  });

  return router;
}
