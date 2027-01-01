// 일정 변경 요청. 학생과 학부모가 보내고 교사가 승인하거나 거절한다.
import express from 'express';
import { requireRole } from './auth.js';
import { UserError } from './errors.js';
import { parentIds, studentIds } from './family.js';
import { optionalText, readId, readPeriod } from './input.js';
import { notify } from './notifications.js';
import { CAN_SEE, checkConflict, dateSql, findLesson, findOrAddPlace, keepLesson, lockTeacher, shortDate, timeSql } from './schedule.js';

const time = (prefix) => `json_build_object('date', ${dateSql(`r.${prefix}_starts_at`)},
  'start', ${timeSql(`r.${prefix}_starts_at`)}, 'end', ${timeSql(`r.${prefix}_ends_at`)},
  'place', ${prefix}_place.name)`;

// 교사는 자기 그룹의 모든 요청을, 학생과 학부모는 본인과 가족이 보낸 요청을 본다.
const REQUESTS = `
  SELECT r.id, r.lesson_id AS "lessonId", r.status, r.reason, r.reject_reason AS "rejectReason",
         r.requester_id = $1 AS mine, r.requester_id AS "requesterId", g.id AS "groupId", g.name, g.color,
         ${time('old')} AS "old", ${time('new')} AS "new",
         CASE WHEN u.role = 'parent' THEN coalesce((
           SELECT string_agg(c.name, ', ' ORDER BY c.id) FROM parent_children pc
           JOIN users c ON c.id = pc.student_id
           JOIN group_members m ON m.user_id = c.id AND m.group_id = g.id
           WHERE pc.parent_id = u.id), u.name) || ' 학부모' ELSE u.name || ' 학생' END AS who
  FROM change_requests r
  JOIN lessons l ON l.id = r.lesson_id
  JOIN class_groups g ON g.id = l.group_id
  JOIN users u ON u.id = r.requester_id
  LEFT JOIN places old_place ON old_place.id = r.old_place_id
  LEFT JOIN places new_place ON new_place.id = r.new_place_id
  WHERE ${CAN_SEE} AND (g.teacher_id = $1 OR r.requester_id = $1 OR EXISTS (
    SELECT 1 FROM parent_children pc
    WHERE (pc.parent_id, pc.student_id) IN (($1, r.requester_id), (r.requester_id, $1))))`;

// 처리를 기다리는 요청 하나를 찾는다.
async function findPending(tx, userId, id) {
  const { rows } = await tx.query(`${REQUESTS} AND r.id = $2`, [userId, id]);
  if (!rows[0]) throw new UserError(404, '요청을 찾을 수 없어요.');
  if (rows[0].status !== 'pending') throw new UserError(409, '이미 처리된 요청이에요.');
  return rows[0];
}

const requestId = (req) => readId(req.params.id, '요청을 찾을 수 없어요.');

export function requestRoutes({ db, calendarSync = null }) {
  const router = express.Router();
  const teacher = requireRole('teacher');
  const family = requireRole('student', 'parent');

  // 승인 대기가 먼저, 그다음은 최근 것부터
  router.get('/', requireRole('teacher', 'student', 'parent'), async (req, res) => {
    const { rows } = await db.query(
      `${REQUESTS} ORDER BY r.status = 'pending' DESC, CASE WHEN r.status = 'pending' THEN r.id END, r.id DESC LIMIT 50`,
      [req.user.id],
    );
    res.json(rows);
  });

  router.post('/', family, async (req, res) => {
    const period = readPeriod(req.body);
    const reason = optionalText(req.body.reason, '이유', 300);
    const placeName = optionalText(req.body.place, '장소', 80);
    if (period.start <= new Date()) throw new UserError(400, '지난 시간으로는 바꿀 수 없어요.');

    const id = await db.transaction(async (tx) => {
      const lessonId = readId(req.body.lessonId, '바꿀 수업을 골라 주세요.');
      const { rows } = await tx.query(
        'SELECT g.teacher_id FROM lessons l JOIN class_groups g ON g.id = l.group_id WHERE l.id = $1', [lessonId]);
      if (rows[0]) await lockTeacher(tx, rows[0].teacher_id);
      const lesson = await findLesson(tx, req.user.id, lessonId);
      if (lesson.status === 'canceled') throw new UserError(409, '휴강한 수업이에요.');
      if (lesson.started) throw new UserError(409, '이미 시작한 수업은 바꿀 수 없어요.');
      if (lesson.pending) throw new UserError(409, '이 수업에는 답을 기다리는 요청이 이미 있어요.');

      // 이름이 그대로면 원래 장소를 쓴다.
      let place = lesson.place;
      if (placeName !== (place?.name ?? null)) {
        const known = placeName && await tx.query(
          `SELECT type, name, online_url AS "onlineUrl", guide FROM places
           WHERE group_id = $1 AND name = $2 AND deleted_at IS NULL ORDER BY is_default DESC, id LIMIT 1`,
          [lesson.groupId, placeName]);
        place = placeName ? known.rows[0] ?? { type: 'offline', name: placeName, onlineUrl: null, guide: null } : null;
      }
      if (lesson.date === req.body.date && lesson.start === req.body.start && lesson.end === req.body.end
        && place?.name === lesson.place?.name) throw new UserError(400, '지금 일정과 똑같아요. 시간이나 장소를 바꿔 주세요.');
      try {
        await checkConflict(tx, lesson.groupId, [period], lesson.id);
      } catch (error) {
        // 학생과 학부모에게는 누가 바쁜지 알려 주지 않는다.
        if (error.extra?.conflict) throw new UserError(409, '다른 수업과 겹치는 시간이에요. 가능한 시간을 골라 주세요.');
        throw error;
      }

      const added = await tx.query(
        `INSERT INTO change_requests
           (lesson_id, requester_id, old_starts_at, old_ends_at, old_place_id, new_starts_at, new_ends_at, new_place_id, reason)
         SELECT id, $2, starts_at, ends_at, place_id, $3, $4, $5, $6 FROM lessons WHERE id = $1 RETURNING id`,
        [lesson.id, req.user.id, period.start, period.end, await findOrAddPlace(tx, lesson.groupId, place), reason],
      );
      await notify(tx, [rows[0].teacher_id], {
        type: 'schedule', title: `${req.user.name} ${req.user.role === 'student' ? '학생이' : '학부모가'} 일정 변경을 요청했어요`,
        body: `${lesson.name} ${shortDate(lesson.date)} ${lesson.start}에서 ${shortDate(req.body.date)} ${req.body.start}로`, link: '/requests',
      });
      return added.rows[0].id;
    });
    res.status(201).json({ id });
  });

  // 승인. 선생님이 고른 시간을 함께 보내면 그 시간으로 승인한다.
  router.post('/:id/approve', teacher, async (req, res) => {
    const approved = await db.transaction(async (tx) => {
      await lockTeacher(tx, req.user.id);
      const request = await findPending(tx, req.user.id, requestId(req));
      const period = readPeriod(req.body?.date ? req.body : request.new);
      if (period.start <= new Date()) throw new UserError(409, '이미 지난 시간이에요. 다른 시간을 골라 주세요.');
      if (req.body?.force !== true) await checkConflict(tx, request.groupId, [period], request.lessonId);
      await tx.query(
        `UPDATE change_requests SET status = 'approved', new_starts_at = $2, new_ends_at = $3, decided_at = now() WHERE id = $1`,
        [request.id, period.start, period.end],
      );
      await tx.query(
        `UPDATE lessons l SET starts_at = r.new_starts_at, ends_at = r.new_ends_at, place_id = r.new_place_id, updated_at = now()
         FROM change_requests r WHERE r.id = $1 AND l.id = r.lesson_id`,
        [request.id],
      );
      await keepLesson(tx, request.lessonId);
      const now = req.body?.date ? req.body : request.new;
      await notify(tx, [...await studentIds(tx, request.groupId), ...await parentIds(tx, request.groupId)], {
        type: 'schedule', title: `${shortDate(request.old.date)} 수업이 ${shortDate(now.date)} ${now.start}로 바뀌었어요`,
        body: `${request.name}, 선생님이 변경 요청을 승인했어요.`, link: `/lesson?id=${request.lessonId}`,
      });
      return { groupId: request.groupId, lessonId: request.lessonId };
    });
    await calendarSync?.pushLessonsForGroup(approved.groupId, [approved.lessonId]);
    res.json({ ok: true });
  });

  router.post('/:id/reject', teacher, async (req, res) => {
    const reason = optionalText(req.body?.reason, '거절 이유', 300);
    await db.transaction(async (tx) => {
      await lockTeacher(tx, req.user.id);
      const request = await findPending(tx, req.user.id, requestId(req));
      await tx.query(
        `UPDATE change_requests SET status = 'rejected', reject_reason = $2, decided_at = now() WHERE id = $1`,
        [request.id, reason],
      );
      await notify(tx, [request.requesterId], {
        type: 'schedule', title: `${shortDate(request.old.date)} 수업 변경 요청이 거절됐어요`, body: reason, link: '/request',
      });
    });
    res.json({ ok: true });
  });

  // 보낸 사람이 요청을 거둬들인다. 교사가 동시에 승인했으면 아무것도 바꾸지 않는다.
  router.post('/:id/cancel', family, async (req, res) => {
    const request = await findPending(db, req.user.id, requestId(req));
    if (!request.mine) throw new UserError(403, '내가 보낸 요청만 취소할 수 있어요.');
    const { rowCount } = await db.query(
      `UPDATE change_requests SET status = 'canceled', decided_at = now() WHERE id = $1 AND status = 'pending'`, [request.id]);
    if (!rowCount) throw new UserError(409, '이미 처리된 요청이에요.');
    res.json({ ok: true });
  });

  return router;
}
