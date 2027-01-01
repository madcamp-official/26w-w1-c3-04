// 진도. 교사가 단원을 만들고 완료 표시를 한다. 학생과 학부모는 보기만 한다.
import express from 'express';
import { requireRole } from '../account/auth.js';
import { UserError } from '../common/errors.js';
import { canSeeStudent, studentIds } from '../group/family.js';
import { readId, text } from '../common/input.js';
import { CAN_SEE, findGroup } from '../schedule/schedule.js';

const MAX_UNITS = 100;

export function progressRoutes({ db }) {
  const router = express.Router();
  const teacher = requireRole('teacher');

  // 그룹마다 단원 목록과, 학생마다 끝낸 단원 번호(done)를 준다.
  router.get('/', requireRole('teacher', 'student', 'parent'), async (req, res) => {
    const { rows } = await db.query(
      `SELECT g.id AS "groupId", g.name, g.color,
         (SELECT coalesce(json_agg(json_build_object('id', id::text, 'title', title) ORDER BY position, id), '[]')
            FROM units WHERE group_id = g.id) AS units,
         (SELECT coalesce(json_agg(json_build_object('id', u.id::text, 'name', u.name, 'done', (
                   SELECT coalesce(json_agg(p.unit_id::text), '[]') FROM unit_progress p JOIN units n ON n.id = p.unit_id
                   WHERE n.group_id = g.id AND p.student_id = u.id AND p.status = 'done')) ORDER BY u.id), '[]')
            FROM users u WHERE u.role = 'student' AND ${canSeeStudent('u.id')}) AS students
       FROM class_groups g WHERE ${CAN_SEE} ORDER BY g.id`,
      [req.user.id],
    );
    res.json(rows);
  });

  // 단원 목록을 통째로 저장한다. 번호(id)가 있으면 이름과 순서만 바꾸고, 없으면 새로 만들고, 빠진 단원은 지운다.
  router.put('/:groupId/units', teacher, async (req, res) => {
    const input = req.body?.units;
    if (!Array.isArray(input)) throw new UserError(400, '단원 목록을 확인해 주세요.');
    if (input.length > MAX_UNITS) throw new UserError(400, `단원은 ${MAX_UNITS}개까지 만들 수 있어요.`);
    const units = input.map((unit) => ({
      id: unit?.id ? readId(unit.id, '단원을 찾을 수 없어요.') : null, title: text(unit?.title, '단원 이름', 60),
    }));
    await db.transaction(async (tx) => {
      const group = await findGroup(tx, req.user.id, readId(req.params.groupId, '그룹을 찾을 수 없어요.'));
      await tx.query('SELECT 1 FROM class_groups WHERE id = $1 FOR UPDATE', [group.id]);
      const ids = units.filter((unit) => unit.id).map((unit) => unit.id);
      await tx.query('DELETE FROM units WHERE group_id = $1 AND id <> ALL($2::bigint[])', [group.id, ids]);
      for (const [position, unit] of units.entries()) {
        const { rowCount } = unit.id
          ? await tx.query('UPDATE units SET title = $3, position = $4 WHERE id = $2 AND group_id = $1', [group.id, unit.id, unit.title, position + 1])
          : await tx.query('INSERT INTO units (group_id, title, position) VALUES ($1, $2, $3)', [group.id, unit.title, position + 1]);
        if (!rowCount) throw new UserError(404, '단원을 찾을 수 없어요. 화면을 새로 고쳐 주세요.');
      }
    });
    res.json({ ok: true });
  });

  // 단원 완료 표시. studentId가 없으면 그룹의 모든 학생에게 표시한다.
  router.put('/units/:unitId', teacher, async (req, res) => {
    const unitId = readId(req.params.unitId, '단원을 찾을 수 없어요.');
    await db.transaction(async (tx) => {
      const { rows } = await tx.query('SELECT group_id FROM units WHERE id = $1 FOR KEY SHARE', [unitId]);
      if (!rows[0]) throw new UserError(404, '단원을 찾을 수 없어요.');
      const group = await findGroup(tx, req.user.id, rows[0].group_id);
      let students = await studentIds(tx, group.id);
      if (req.body?.studentId) students = students.filter((id) => id === req.body.studentId);
      if (!students.length) throw new UserError(409, '그룹에 참여한 학생이 없어요. 먼저 학생을 초대해 주세요.');
      const done = req.body?.done === true;
      await tx.query(
        `INSERT INTO unit_progress (unit_id, student_id, status, completed_at)
         SELECT $1, unnest($2::bigint[]), $3, CASE WHEN $3 = 'done' THEN now() END
         ON CONFLICT (unit_id, student_id) DO UPDATE SET status = excluded.status, completed_at = excluded.completed_at
         WHERE unit_progress.status <> excluded.status`,
        [unitId, students, done ? 'done' : 'todo'],
      );
    });
    res.json({ ok: true });
  });

  return router;
}
