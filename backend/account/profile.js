// 프로필 설정. 이름, 연락처, 사진, 알림 설정을 보고 바꾼다. 역할, 가입일, Google 계정은 바꿀 수 없다.
import express from 'express';
import { forgetUser, requireRole } from './auth.js';
import { UserError } from '../common/errors.js';
import { optionalText, text } from '../common/input.js';
import { CAN_SEE, dateSql } from '../schedule/schedule.js';

const readPhoto = express.raw({ type: 'application/octet-stream', limit: '5mb' });

// 파일의 첫 부분을 보고 진짜 사진인지 확인한다. 이름만 .jpg인 다른 파일은 받지 않는다.
function photoType(body) {
  if (!Buffer.isBuffer(body)) return null;
  if (body.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff]))) return 'image/jpeg';
  if (body.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'image/png';
  return null;
}

// 선생님 이름 아래에 보여 줄 출신 학교. 선생님이 적지 않았으면 비어 있다.
function schoolNote(teachers) {
  const notes = teachers.map(({ name, middle, high }) => {
    const schools = [middle, high].filter(Boolean).join(', ');
    return schools && `${teachers.length > 1 ? `${name}: ` : ''}${schools} 졸업`;
  });
  return notes.filter(Boolean).join(' / ');
}

// 역할마다 다르게 보여 주는 정보 세 가지. [제목, 내용, 작은 글씨(있을 때만)]
async function findInfo(db, { id, role }) {
  const mine = `class_groups g WHERE ${CAN_SEE}`;
  const sql = role === 'teacher'
    ? `SELECT (SELECT count(*) FROM ${mine}) || '개' AS a,
         (SELECT count(DISTINCT u.id) FROM group_members m JOIN users u ON u.id = m.user_id AND u.role = 'student'
            JOIN class_groups g ON g.id = m.group_id WHERE m.revoked_at IS NULL AND ${CAN_SEE}) || '명' AS b,
         (SELECT count(*) FROM lessons l JOIN class_groups g ON g.id = l.group_id WHERE ${CAN_SEE} AND l.status <> 'canceled'
            AND date_trunc('month', l.starts_at AT TIME ZONE 'Asia/Seoul') = date_trunc('month', now() AT TIME ZONE 'Asia/Seoul')) || '회' AS c`
    : `SELECT (SELECT string_agg(g.name, ', ' ORDER BY g.id) FROM ${mine}) AS groups,
         (SELECT coalesce(json_agg(json_build_object('name', t.name, 'middle', t.middle_school, 'high', t.high_school) ORDER BY t.id), '[]')
            FROM users t WHERE t.id IN (SELECT g.teacher_id FROM ${mine})) AS teachers,
         (SELECT string_agg(u.name, ', ' ORDER BY u.id) FROM parent_children pc
            JOIN users u ON u.id = CASE WHEN pc.parent_id = $1 THEN pc.student_id ELSE pc.parent_id END
            WHERE $1 IN (pc.parent_id, pc.student_id)) AS family`;
  const { rows: [row] } = await db.query(sql, [id]);
  const none = '아직 없어요';
  if (role === 'teacher') return [['수업 그룹', row.a], ['학생', row.b], ['이번 달 수업', row.c]];
  const note = schoolNote(row.teachers);
  const teachers = ['선생님', row.teachers.map((t) => t.name).join(', ') || none, ...(note ? [note] : [])];
  if (role === 'student') return [['수업 그룹', row.groups ?? none], teachers, ['연결된 학부모', row.family ?? none]];
  return [['자녀', row.family ?? none], ['수업 그룹', row.groups ?? none], teachers];
}

// 학생과 학부모에게 각 수업별로 보여 줄 정보 목록 (수업 이름, 일정, 장소, 선생님)
async function findClasses(db, { id, role }) {
  if (role === 'teacher') return [];
  const { rows } = await db.query(
    `SELECT g.id, g.name, g.subject, g.color, g.school_level AS "schoolLevel",
       json_build_object('name', t.name, 'middleSchool', t.middle_school, 'highSchool', t.high_school) AS teacher,
       (SELECT coalesce(json_agg(json_build_object(
                 'weekday', weekday, 'start', to_char(start_time, 'HH24:MI'), 'end', to_char(end_time, 'HH24:MI'))
               ORDER BY weekday, start_time), '[]')
          FROM group_times WHERE group_id = g.id) AS times,
       (SELECT json_build_object('type', type, 'name', name, 'address', address, 'onlineUrl', online_url)
          FROM places WHERE group_id = g.id AND is_default AND deleted_at IS NULL) AS place,
       CASE WHEN $2 = 'parent' THEN (
         SELECT coalesce(json_agg(u.name ORDER BY u.id), '[]')
         FROM parent_children pc
         JOIN group_members gm ON gm.user_id = pc.student_id AND gm.group_id = g.id AND gm.revoked_at IS NULL
         JOIN users u ON u.id = pc.student_id
         WHERE pc.parent_id = $1
       ) ELSE '[]'::json END AS students
     FROM class_groups g
     JOIN users t ON t.id = g.teacher_id
     WHERE ${CAN_SEE}
     ORDER BY g.id`,
    [id, role],
  );
  return rows;
}

async function findFamily(db, id) {
  const { rows: [row] } = await db.query(
    `SELECT string_agg(
       CASE WHEN u.role = 'student' AND u.school IS NOT NULL THEN u.name || ' (' || u.school || ')' ELSE u.name END,
       ', ' ORDER BY u.id) AS family
     FROM parent_children pc
     JOIN users u ON u.id = CASE WHEN pc.parent_id = $1 THEN pc.student_id ELSE pc.parent_id END
     WHERE $1 IN (pc.parent_id, pc.student_id)`,
    [id],
  );
  return row?.family ?? null;
}

export function profileRoutes({ db, baseUrl = '', google = null, cipher = null }) {
  const router = express.Router();
  const cookie = { httpOnly: true, sameSite: 'lax', secure: baseUrl.startsWith('https://'), path: '/' };
  router.use(requireRole('teacher', 'student', 'parent'));

  router.get('/', async (req, res) => {
    const isTeacher = req.user.role === 'teacher';
    const [{ rows: [user] }, info, classes, family] = await Promise.all([
      db.query(
        `SELECT name, role, email, phone, middle_school AS "middleSchool", high_school AS "highSchool", school, photo_url AS "photoUrl", ${dateSql('created_at')} AS "joinedDate",
                json_build_object('schedule', notify_schedule, 'homework', notify_homework, 'feedback', notify_feedback) AS notify
         FROM users WHERE id = $1`,
        [req.user.id],
      ),
      findInfo(db, req.user),
      isTeacher ? [] : findClasses(db, req.user),
      isTeacher ? null : findFamily(db, req.user.id),
    ]);
    // 학생에게는 피드백이 있다는 것도 알리지 않는다.
    if (user.role === 'student') delete user.notify.feedback;
    // 출신 학교는 교사에게만, 재학 학교는 학생에게만 있는 칸이다.
    if (user.role !== 'teacher') { delete user.middleSchool; delete user.highSchool; }
    if (user.role !== 'student') delete user.school;
    res.json({ ...user, info, ...(isTeacher ? {} : { family, classes }) });
  });

  router.put('/', async (req, res) => {
    const name = text(req.body?.name, '이름', 30);
    const phone = optionalText(req.body.phone, '연락처', 20);
    if (phone && !/^\+?[\d -]{8,20}$/.test(phone)) throw new UserError(400, '연락처는 숫자와 - 로 써 주세요.');
    const isTeacher = req.user.role === 'teacher';
    const isStudent = req.user.role === 'student';
    const middleSchool = isTeacher ? optionalText(req.body.middleSchool, '출신 중학교', 40) : null;
    const highSchool = isTeacher ? optionalText(req.body.highSchool, '출신 고등학교', 40) : null;
    const school = isStudent ? optionalText(req.body.school, '학교', 40) : null;
    await db.query('UPDATE users SET name = $2, phone = $3, middle_school = $4, high_school = $5, school = $6 WHERE id = $1', [
      req.user.id, name, phone, middleSchool, highSchool, school,
    ]);
    forgetUser(req.user.id);
    res.json({ ok: true });
  });

  // 알림 켜고 끄기. 보낸 것만 바뀐다. 예: { homework: false }
  router.put('/notify', async (req, res) => {
    const pick = (key) => (typeof req.body?.[key] === 'boolean' ? req.body[key] : null);
    await db.query(
      `UPDATE users SET notify_schedule = coalesce($2, notify_schedule), notify_homework = coalesce($3, notify_homework),
         notify_feedback = coalesce($4, notify_feedback) WHERE id = $1`,
      [req.user.id, pick('schedule'), pick('homework'), pick('feedback')],
    );
    res.json({ ok: true });
  });

  // 사진은 본인만 볼 수 있다.
  router.get('/photo', async (req, res) => {
    const { rows } = await db.query('SELECT type, content FROM profile_photos WHERE user_id = $1', [req.user.id]);
    if (!rows[0]) throw new UserError(404, '올린 사진이 없어요.');
    res.set({ 'content-type': rows[0].type, 'x-content-type-options': 'nosniff', 'cache-control': 'private, max-age=86400' });
    res.send(rows[0].content);
  });

  router.put('/photo', readPhoto, async (req, res) => {
    const type = photoType(req.body);
    if (!type) throw new UserError(400, 'JPG나 PNG 사진만 올릴 수 있어요.');
    const photoUrl = `/api/profile/photo?v=${Date.now()}`; // 주소가 바뀌어야 브라우저가 새 사진을 받는다
    await db.transaction(async (tx) => {
      await tx.query(
        `INSERT INTO profile_photos (user_id, type, content) VALUES ($1, $2, $3)
         ON CONFLICT (user_id) DO UPDATE SET type = excluded.type, content = excluded.content, updated_at = now()`,
        [req.user.id, type, req.body],
      );
      await tx.query('UPDATE users SET photo_url = $2 WHERE id = $1', [req.user.id, photoUrl]);
    });
    forgetUser(req.user.id);
    res.json({ photoUrl });
  });

  // 기본 이미지(이름 글자)로 바꾸기
  router.delete('/photo', async (req, res) => {
    await db.transaction(async (tx) => {
      await tx.query('DELETE FROM profile_photos WHERE user_id = $1', [req.user.id]);
      await tx.query('UPDATE users SET photo_url = NULL WHERE id = $1', [req.user.id]);
    });
    forgetUser(req.user.id);
    res.json({ ok: true });
  });

  // 회원 탈퇴. 계정과 연결된 모든 데이터를 함께 지우고 로그아웃한다.
  router.delete('/', async (req, res) => {
    const userId = req.user.id;
    let refreshToken = null;
    await db.transaction(async (tx) => {
      const { rows: [cal] } = await tx.query('SELECT refresh_token_enc FROM google_calendars WHERE user_id = $1', [userId]);
      if (cal?.refresh_token_enc && cipher) {
        try { refreshToken = cipher.decrypt(cal.refresh_token_enc); } catch { /* 복호화 실패해도 탈퇴 진행 */ }
      }
      const { rows: groupRows } = await tx.query('SELECT id FROM class_groups WHERE teacher_id = $1', [userId]);
      const groupIds = groupRows.map((row) => row.id);

      await tx.query(
        `DELETE FROM google_events
         WHERE user_id = $1 OR lesson_id IN (SELECT id FROM lessons WHERE group_id = ANY($2::bigint[]))`,
        [userId, groupIds],
      );
      await tx.query(
        `DELETE FROM files
         WHERE submission_id IN (
           SELECT id FROM submissions
           WHERE student_id = $1 OR homework_id IN (SELECT id FROM homeworks WHERE group_id = ANY($2::bigint[]))
         )
         OR homework_id IN (SELECT id FROM homeworks WHERE group_id = ANY($2::bigint[]))`,
        [userId, groupIds],
      );
      await tx.query(
        `DELETE FROM submissions
         WHERE student_id = $1 OR homework_id IN (SELECT id FROM homeworks WHERE group_id = ANY($2::bigint[]))`,
        [userId, groupIds],
      );
      await tx.query('DELETE FROM homeworks WHERE group_id = ANY($1::bigint[])', [groupIds]);
      await tx.query(
        `DELETE FROM feedback_requests
         WHERE parent_id = $1 OR student_id = $1 OR group_id = ANY($2::bigint[])
           OR feedback_id IN (SELECT id FROM feedbacks WHERE student_id = $1 OR group_id = ANY($2::bigint[]))`,
        [userId, groupIds],
      );
      await tx.query('DELETE FROM feedbacks WHERE student_id = $1 OR group_id = ANY($2::bigint[])', [userId, groupIds]);
      await tx.query(
        `DELETE FROM unit_progress
         WHERE student_id = $1 OR unit_id IN (SELECT id FROM units WHERE group_id = ANY($2::bigint[]))`,
        [userId, groupIds],
      );
      await tx.query('DELETE FROM units WHERE group_id = ANY($1::bigint[])', [groupIds]);
      await tx.query(
        `DELETE FROM change_answers
         WHERE student_id = $1 OR request_id IN (
           SELECT id FROM change_requests
           WHERE requester_id = $1 OR lesson_id IN (SELECT id FROM lessons WHERE group_id = ANY($2::bigint[]))
         )`,
        [userId, groupIds],
      );
      await tx.query(
        `DELETE FROM change_requests
         WHERE requester_id = $1
           OR lesson_id IN (SELECT id FROM lessons WHERE group_id = ANY($2::bigint[]))
           OR old_place_id IN (SELECT id FROM places WHERE group_id = ANY($2::bigint[]))
           OR new_place_id IN (SELECT id FROM places WHERE group_id = ANY($2::bigint[]))`,
        [userId, groupIds],
      );
      await tx.query('DELETE FROM lessons WHERE group_id = ANY($1::bigint[])', [groupIds]);
      await tx.query('DELETE FROM places WHERE group_id = ANY($1::bigint[])', [groupIds]);
      await tx.query('DELETE FROM consents WHERE student_id = $1 OR group_id = ANY($2::bigint[])', [userId, groupIds]);
      await tx.query('UPDATE consents SET parent_id = NULL WHERE parent_id = $1', [userId]);
      await tx.query('DELETE FROM invite_codes WHERE student_id = $1 OR group_id = ANY($2::bigint[])', [userId, groupIds]);
      await tx.query('DELETE FROM group_members WHERE user_id = $1 OR group_id = ANY($2::bigint[])', [userId, groupIds]);
      await tx.query('DELETE FROM class_groups WHERE id = ANY($1::bigint[])', [groupIds]);
      await tx.query('DELETE FROM parent_children WHERE parent_id = $1 OR student_id = $1', [userId]);
      await tx.query('DELETE FROM notifications WHERE user_id = $1', [userId]);
      await tx.query('DELETE FROM google_calendars WHERE user_id = $1', [userId]);
      await tx.query('DELETE FROM users WHERE id = $1', [userId]);
    });
    forgetUser(userId);
    if (refreshToken && google?.revokeToken) {
      await google.revokeToken(refreshToken).catch(() => {});
    }
    res.clearCookie('session', cookie);
    res.json({ ok: true });
  });

  return router;
}
