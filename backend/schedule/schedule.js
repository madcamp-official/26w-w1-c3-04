// 수업과 변경 요청이 함께 쓰는 기능: 수업 찾기, 겹치는 시간 찾기, 장소 저장.
import { UserError } from '../common/errors.js';
import { parentIds, studentIds } from '../group/family.js';
import { notify } from '../home/notifications.js';

// 사용자($1)가 볼 수 있는 그룹(g)인지 확인하는 SQL
export const CAN_SEE = `g.status = 'active' AND (g.teacher_id = $1 OR EXISTS (
  SELECT 1 FROM group_members gm WHERE gm.group_id = g.id AND gm.user_id = $1 AND gm.revoked_at IS NULL))`;

// 저장된 시각을 한국 날짜와 시간으로 바꾸는 SQL
export const dateSql = (column) => `to_char(${column} AT TIME ZONE 'Asia/Seoul', 'YYYY-MM-DD')`;
export const timeSql = (column) => `to_char(${column} AT TIME ZONE 'Asia/Seoul', 'HH24:MI')`;

// 교사($1)가 Google 캘린더에서 지운 수업(l)인지 확인하는 SQL. 휴강할지 다시 추가할지 교사가 정해야 한다.
export const RECHECK = `(g.teacher_id = $1 AND l.status <> 'canceled' AND EXISTS (
  SELECT 1 FROM google_events ge WHERE ge.lesson_id = l.id AND ge.user_id = $1 AND ge.deleted_at IS NOT NULL))`;

const LESSONS = `
  SELECT l.id, l.group_id AS "groupId", g.name, g.color, l.status,
         ${dateSql('l.starts_at')} AS date, ${timeSql('l.starts_at')} AS start, ${timeSql('l.ends_at')} AS "end",
         l.starts_at <= now() AS started, l.ends_at <= now() AS ended,
         l.repeat_id IS NOT NULL AS repeats, l.shared_note AS "sharedNote",
         CASE WHEN p.id IS NOT NULL THEN
           json_build_object('type', p.type, 'name', p.name, 'address', p.address, 'lat', p.lat::float8, 'lng', p.lng::float8, 'guide', p.guide, 'onlineUrl', p.online_url) END AS place,
         EXISTS (SELECT 1 FROM change_requests r WHERE r.lesson_id = l.id AND r.status = 'pending') AS pending,
         ${RECHECK} AS recheck
  FROM lessons l
  JOIN class_groups g ON g.id = l.group_id
  LEFT JOIN places p ON p.id = l.place_id`;

// '2027-01-14' -> '1월 14일'
export const shortDate = (date) => `${Number(date.slice(5, 7))}월 ${Number(date.slice(8))}일`;

export async function listLessons(db, userId, from, to) {
  const { rows } = await db.query(
    `${LESSONS} WHERE ${CAN_SEE} AND l.starts_at >= $2 AND l.starts_at < $3 ORDER BY l.starts_at, l.id`,
    [userId, from, to],
  );
  return rows;
}

// 내가 볼 수 있는 수업 하나. 남의 수업이면 없는 수업과 똑같이 답한다.
export async function findLesson(db, userId, lessonId) {
  const { rows } = await db.query(`${LESSONS} WHERE ${CAN_SEE} AND l.id = $2`, [userId, lessonId]);
  if (!rows[0]) throw new UserError(404, '수업을 찾을 수 없어요.');
  return rows[0];
}

export async function findGroup(db, userId, groupId) {
  const { rows } = await db.query(
    `SELECT g.id, g.teacher_id FROM class_groups g WHERE ${CAN_SEE} AND g.id = $2`,
    [userId, groupId],
  );
  if (!rows[0]) throw new UserError(404, '그룹을 찾을 수 없어요.');
  return rows[0];
}

// 같은 선생님의 일정을 동시에 바꾸는 요청을 한 줄로 세운다. 일정을 바꾸는 작업은 이것부터 부른다.
export async function lockTeacher(tx, teacherId) {
  await tx.query('SELECT 1 FROM users WHERE id = $1 FOR NO KEY UPDATE', [teacherId]);
}

// 일정이 바뀌면 기다리던 변경 요청은 끝난 것으로 한다.
export async function closeRequests(tx, id, reason) {
  await tx.query(
    `UPDATE change_requests SET status = 'rejected', reject_reason = $2, decided_at = now()
     WHERE lesson_id = $1 AND status = 'pending'`,
    [id, reason],
  );
}

// 그룹의 학생과 학부모 모두에게 일정 알림을 보낸다.
export async function tellFamilies(tx, lesson, title) {
  await notify(tx, [...await studentIds(tx, lesson.groupId), ...await parentIds(tx, lesson.groupId)], {
    type: 'schedule', title, body: `${lesson.name} ${shortDate(lesson.date)} ${lesson.start} 수업`, link: `/lesson?id=${lesson.id}`,
  });
}

// 교사가 Google에서 지웠던 수업을 계속하기로 하면 부른다. 지운 일정과의 짝을 끊어서 다음에 새로 저장되게 한다.
export const keepLesson = (tx, id) => tx.query('DELETE FROM google_events WHERE lesson_id = $1 AND deleted_at IS NOT NULL', [id]);

// 그룹의 선생님과 학생들. 선생님이 맨 앞이다.
export async function findPeople(db, groupId) {
  const { rows } = await db.query(
    `SELECT u.id, u.name, u.role FROM class_groups g
     JOIN users u ON u.id = g.teacher_id OR (u.role = 'student' AND EXISTS (
       SELECT 1 FROM group_members m WHERE m.group_id = g.id AND m.user_id = u.id AND m.revoked_at IS NULL))
     WHERE g.id = $1 ORDER BY u.id <> g.teacher_id, u.id`,
    [groupId],
  );
  return rows;
}

// 사람마다 수업이 있는 시간. exceptId는 지금 옮기려는 수업이라 빼고 본다.
export async function findBusy(db, people, from, to, exceptId = null) {
  const { rows } = await db.query(
    `SELECT u.id AS "userId", l.starts_at AS start, l.ends_at AS "end"
     FROM unnest($1::bigint[]) AS u(id)
     JOIN class_groups g ON g.status = 'active' AND (g.teacher_id = u.id OR EXISTS (
       SELECT 1 FROM group_members m WHERE m.group_id = g.id AND m.user_id = u.id AND m.revoked_at IS NULL))
     JOIN lessons l ON l.group_id = g.id AND l.status <> 'canceled'
     WHERE l.starts_at < $3 AND l.ends_at > $2 AND l.id IS DISTINCT FROM $4
     ORDER BY l.starts_at`,
    [people.map((person) => person.id), from, to, exceptId],
  );
  return rows;
}

export const overlaps = (a, b) => a.start < b.end && b.start < a.end;

const koreanDate = new Intl.DateTimeFormat('ko-KR', {
  timeZone: 'Asia/Seoul', month: 'long', day: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
});

// 선생님이나 학생의 다른 수업과 겹치면 409로 답한다. 화면은 이것을 보고 그래도 진행할지 물어본다.
export async function checkConflict(tx, groupId, periods, exceptId) {
  const people = await findPeople(tx, groupId);
  const busy = await findBusy(tx, people, periods[0].start, periods.at(-1).end, exceptId);
  for (const period of periods) {
    const hit = busy.find((item) => overlaps(item, period));
    if (!hit) continue;
    const person = people.find((p) => p.id === hit.userId);
    const who = person.role === 'teacher' ? '선생님' : `${person.name} 학생`;
    throw new UserError(409, `${koreanDate.format(period.start)} 수업이 ${who}의 다른 수업과 겹쳐요.`, { conflict: true });
  }
}

// 그룹에 같은 장소가 있으면 그것을 쓰고, 없으면 새로 저장한다.
export async function findOrAddPlace(tx, groupId, place) {
  if (!place) return null;
  const values = [groupId, place.type, place.name, place.address ?? null, place.lat ?? null, place.lng ?? null, place.onlineUrl ?? null, place.guide ?? null];
  const found = await tx.query(
    `SELECT id FROM places WHERE group_id = $1 AND type = $2 AND name = $3 AND deleted_at IS NULL
       AND address IS NOT DISTINCT FROM $4 AND lat IS NOT DISTINCT FROM $5 AND lng IS NOT DISTINCT FROM $6
       AND online_url IS NOT DISTINCT FROM $7 AND guide IS NOT DISTINCT FROM $8
     ORDER BY is_default DESC, id LIMIT 1`,
    values,
  );
  if (found.rows[0]) return found.rows[0].id;
  const added = await tx.query(
    'INSERT INTO places (group_id, type, name, address, lat, lng, online_url, guide) VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING id',
    values,
  );
  return added.rows[0].id;
}
