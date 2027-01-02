// 수업 그룹을 보고, 만들고, 고치는 파일. 만들고 고치는 것은 교사만 할 수 있다.
import express from 'express';
import { requireRole } from '../account/auth.js';
import { renewCode, revokeCode } from './codes.js';
import { UserError } from '../common/errors.js';
import { readPlace, text, TIME } from '../common/input.js';

const COLOR = /^#[0-9A-F]{6}$/i; // #2563EB
const SCHOOL_LEVELS = ['elementary', 'middle', 'high']; // 초등학생 이하, 중학생, 고등학생

// 화면에서 보낸 값이 올바른지 확인하고, 필요한 값만 골라 돌려준다.
function readGroup(body) {
  const { color, schoolLevel, times } = body ?? {};

  const group = {
    name: text(body?.name, '그룹 이름', 40),
    subject: text(body?.subject, '과목', 20),
    color: String(color).toUpperCase(),
    schoolLevel,
    times: [],
    place: readPlace(body?.place, '기본 장소'),
  };
  if (!SCHOOL_LEVELS.includes(schoolLevel)) throw new UserError(400, '학교급을 골라 주세요.');
  if (typeof color !== 'string' || !COLOR.test(color)) throw new UserError(400, '색을 골라 주세요.');

  if (!Array.isArray(times) || times.length === 0) throw new UserError(400, '수업 시간을 하나 이상 넣어 주세요.');
  if (times.length > 14) throw new UserError(400, '수업 시간은 14개까지 넣을 수 있어요.');
  for (const time of times) {
    const { weekday, start, end } = time ?? {};
    if (!Number.isInteger(weekday) || weekday < 1 || weekday > 7 || !TIME.test(start) || !TIME.test(end)) {
      throw new UserError(400, '수업 요일과 시간을 확인해 주세요.');
    }
    if (start >= end) throw new UserError(400, '끝나는 시간은 시작 시간보다 늦어야 해요.');
    group.times.push({ weekday, start, end });
  }
  return group;
}

async function saveTimes(tx, groupId, times) {
  await tx.query('DELETE FROM group_times WHERE group_id = $1', [groupId]);
  for (const time of times) {
    await tx.query('INSERT INTO group_times (group_id, weekday, start_time, end_time) VALUES ($1, $2, $3, $4)', [
      groupId, time.weekday, time.start, time.end,
    ]);
  }
}

// 기본 장소가 바뀌면 새로 추가한다. 지난 수업의 장소 기록은 그대로 남는다.
async function savePlace(tx, groupId, place) {
  const { rows } = await tx.query(
    'SELECT type, name, address, lat::float8 AS lat, lng::float8 AS lng, online_url FROM places WHERE group_id = $1 AND is_default AND deleted_at IS NULL',
    [groupId],
  );
  const old = rows[0];
  if (old && place && old.type === place.type && old.name === place.name
    && old.address === place.address && old.lat === place.lat && old.lng === place.lng
    && old.online_url === place.onlineUrl) return;
  await tx.query('UPDATE places SET is_default = false WHERE group_id = $1 AND is_default', [groupId]);
  if (place) {
    await tx.query(
      'INSERT INTO places (group_id, type, name, address, lat, lng, online_url, is_default) VALUES ($1, $2, $3, $4, $5, $6, $7, true)',
      [groupId, place.type, place.name, place.address, place.lat, place.lng, place.onlineUrl],
    );
  }
}

// 내 그룹이 맞는지 확인한다. 남의 그룹이면 없는 그룹과 똑같이 답한다.
// FOR UPDATE는 같은 그룹을 동시에 고치는 요청을 한 줄로 세운다.
async function findMyGroup(tx, req, status = 'active') {
  const missing = new UserError(404, '그룹을 찾을 수 없어요.');
  if (!/^\d{1,18}$/.test(req.params.id)) throw missing;
  const { rows } = await tx.query(
    `SELECT id, subject FROM class_groups WHERE id = $1 AND teacher_id = $2 AND status = $3 FOR UPDATE`,
    [req.params.id, req.user.id, status],
  );
  if (!rows[0]) throw missing;
  return rows[0];
}

async function findStudent(tx, groupId, studentId) {
  const missing = new UserError(404, '이 그룹의 학생이 아니에요.');
  if (!/^\d{1,18}$/.test(String(studentId))) throw missing;
  const { rows } = await tx.query(
    `SELECT u.id FROM group_members m JOIN users u ON u.id = m.user_id
     WHERE m.group_id = $1 AND u.id = $2 AND u.role = 'student' AND m.revoked_at IS NULL`,
    [groupId, studentId],
  );
  if (!rows[0]) throw missing;
  return rows[0].id;
}

// 내가 볼 수 있는 그룹 목록. 학생 명단과 초대 코드는 교사에게만 준다.
async function listGroups(db, user) {
  const { rows: groups } = await db.query(
    `SELECT g.id, g.name, g.subject, g.color, g.school_level AS "schoolLevel", t.name AS teacher,
       (SELECT coalesce(json_agg(json_build_object(
                 'weekday', weekday, 'start', to_char(start_time, 'HH24:MI'), 'end', to_char(end_time, 'HH24:MI'))
               ORDER BY weekday, start_time), '[]')
          FROM group_times WHERE group_id = g.id) AS times,
       (SELECT json_build_object('type', type, 'name', name, 'address', address, 'lat', lat::float8, 'lng', lng::float8, 'onlineUrl', online_url)
          FROM places WHERE group_id = g.id AND is_default AND deleted_at IS NULL) AS place
     FROM class_groups g JOIN users t ON t.id = g.teacher_id
     WHERE g.status = 'active' AND (g.teacher_id = $1 OR EXISTS (
       SELECT 1 FROM group_members WHERE group_id = g.id AND user_id = $1 AND revoked_at IS NULL))
     ORDER BY g.id`,
    [user.id],
  );
  if (user.role !== 'teacher') return groups;

  const ids = groups.map((group) => group.id);
  const [{ rows: students }, { rows: codes }] = await Promise.all([db.query(
    `SELECT m.group_id, u.id, u.name, u.school, EXISTS (
         SELECT 1 FROM parent_children pc
         JOIN group_members pm ON pm.user_id = pc.parent_id AND pm.group_id = m.group_id AND pm.revoked_at IS NULL
         WHERE pc.student_id = u.id) AS parent_joined
     FROM group_members m JOIN users u ON u.id = m.user_id
     WHERE m.group_id = ANY($1) AND u.role = 'student' AND m.revoked_at IS NULL
     ORDER BY m.joined_at, u.id`,
    [ids],
  ), db.query(
    `SELECT group_id, student_id, code, expires_at <= now() AS expired
     FROM invite_codes WHERE group_id = ANY($1) AND revoked_at IS NULL`,
    [ids],
  )]);
  const codeOf = (groupId, studentId) => {
    const found = codes.find((c) => c.group_id === groupId && c.student_id === studentId);
    return found ? { code: found.code, expired: found.expired } : null;
  };
  return groups.map((group) => ({
    ...group,
    studentCode: codeOf(group.id, null),
    students: students.filter((s) => s.group_id === group.id).map((s) => ({
      id: s.id, name: s.name, school: s.school, parentJoined: s.parent_joined, parentCode: codeOf(group.id, s.id),
    })),
  }));
}

// 보관된 그룹 목록. 교사는 자기가 보관한 그룹, 학생과 학부모는 참여했던 그룹을 본다.
async function listArchived(db, user) {
  const { rows } = await db.query(
    `SELECT g.id, g.name, g.color, t.name AS teacher,
       (SELECT count(*)::int FROM group_members m JOIN users u ON u.id = m.user_id
          WHERE m.group_id = g.id AND u.role = 'student' AND m.revoked_at IS NULL) AS students
     FROM class_groups g JOIN users t ON t.id = g.teacher_id
     WHERE g.status = 'archived' AND (g.teacher_id = $1 OR EXISTS (
       SELECT 1 FROM group_members WHERE group_id = g.id AND user_id = $1 AND revoked_at IS NULL))
     ORDER BY g.id`,
    [user.id],
  );
  if (user.role === 'teacher') return rows;
  return rows.map(({ students, ...group }) => group); // 학생 수는 교사에게만 준다
}

export function groupRoutes({ db }) {
  const router = express.Router();
  const teacher = requireRole('teacher');

  router.get('/', requireRole('teacher', 'student', 'parent'), async (req, res) => {
    res.json(await listGroups(db, req.user));
  });

  router.get('/archived', requireRole('teacher', 'student', 'parent'), async (req, res) => {
    res.json(await listArchived(db, req.user));
  });

  router.post('/', teacher, async (req, res) => {
    const input = readGroup(req.body);
    const result = await db.transaction(async (tx) => {
      const { rows } = await tx.query(
        'INSERT INTO class_groups (teacher_id, name, subject, color, school_level) VALUES ($1, $2, $3, $4, $5) RETURNING id, subject',
        [req.user.id, input.name, input.subject, input.color, input.schoolLevel],
      );
      await saveTimes(tx, rows[0].id, input.times);
      await savePlace(tx, rows[0].id, input.place);
      return { id: rows[0].id, studentCode: await renewCode(tx, rows[0]) };
    });
    res.status(201).json(result);
  });

  router.put('/:id', teacher, async (req, res) => {
    const input = readGroup(req.body);
    await db.transaction(async (tx) => {
      const group = await findMyGroup(tx, req);
      await tx.query('UPDATE class_groups SET name = $2, subject = $3, color = $4, school_level = $5 WHERE id = $1', [
        group.id, input.name, input.subject, input.color, input.schoolLevel,
      ]);
      await saveTimes(tx, group.id, input.times);
      await savePlace(tx, group.id, input.place);
    });
    res.json({ ok: true });
  });

  // 그룹 보관: 목록에서 숨기고 기록은 남긴다.
  router.post('/:id/archive', teacher, async (req, res) => {
    await db.transaction(async (tx) => {
      const group = await findMyGroup(tx, req);
      await tx.query(`UPDATE class_groups SET status = 'archived' WHERE id = $1`, [group.id]);
    });
    res.json({ ok: true });
  });

  // 보관된 그룹을 다시 추가한다. 학생, 수업, 과제 기록이 보관하기 전 그대로 돌아온다.
  router.post('/:id/restore', teacher, async (req, res) => {
    await db.transaction(async (tx) => {
      const group = await findMyGroup(tx, req, 'archived');
      await tx.query(`UPDATE class_groups SET status = 'active' WHERE id = $1`, [group.id]);
    });
    res.json({ ok: true });
  });

  // 새 초대 코드. studentId를 보내면 그 학생의 학부모용 코드를 바꾼다.
  router.post('/:id/codes', teacher, async (req, res) => {
    const code = await db.transaction(async (tx) => {
      const group = await findMyGroup(tx, req);
      const studentId = req.body?.studentId ? await findStudent(tx, group.id, req.body.studentId) : null;
      return renewCode(tx, group, studentId);
    });
    res.status(201).json({ code });
  });

  // 학생 내보내기. 이 그룹에 다른 자녀가 없는 학부모도 함께 나간다.
  router.delete('/:id/students/:studentId', teacher, async (req, res) => {
    await db.transaction(async (tx) => {
      const group = await findMyGroup(tx, req);
      const studentId = await findStudent(tx, group.id, req.params.studentId);
      await tx.query('UPDATE group_members SET revoked_at = now() WHERE group_id = $1 AND user_id = $2', [
        group.id, studentId,
      ]);
      await tx.query(
        `UPDATE group_members m SET revoked_at = now()
         WHERE m.group_id = $1 AND m.revoked_at IS NULL
           AND m.user_id IN (SELECT parent_id FROM parent_children WHERE student_id = $2)
           AND NOT EXISTS (
             SELECT 1 FROM parent_children pc
             JOIN group_members child ON child.user_id = pc.student_id
             WHERE pc.parent_id = m.user_id AND child.group_id = m.group_id AND child.revoked_at IS NULL)`,
        [group.id, studentId],
      );
      await revokeCode(tx, group.id, studentId);
      await renewCode(tx, group); // 내보낸 학생이 예전 코드로 다시 들어오지 못하게 한다
    });
    res.json({ ok: true });
  });

  return router;
}
