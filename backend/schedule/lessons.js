// 수업을 보고, 등록하고, 바꾸는 파일. 등록하고 바꾸는 것은 교사만 할 수 있다.
import express from 'express';
import { randomUUID } from 'node:crypto';
import { requireRole } from '../account/auth.js';
import { UserError } from '../common/errors.js';
import { koreaTime, optionalText, readDate, readId, readPeriod, readPlace } from '../common/input.js';
import {
  checkConflict, closeRequests, findBusy, findGroup, findLesson, findOrAddPlace, findPeople, keepLesson, listLessons, lockTeacher,
  overlaps, shortDate, tellFamilies,
} from './schedule.js';

const MINUTE = 60 * 1000;
const DAY = 24 * 60 * MINUTE;
const MAX_WEEKS = 26;
const OPEN = '09:00'; // 가능한 시간은 9시부터 22시 사이에서 찾는다
const CLOSE = '22:00';

const lessonId = (req) => readId(req.params.id, '수업을 찾을 수 없어요.');

const toTime = (date) => date.toLocaleTimeString('en-GB', { timeZone: 'Asia/Seoul', hour: '2-digit', minute: '2-digit' });

export function lessonRoutes({ db, calendarSync = null }) {
  const router = express.Router();
  const teacher = requireRole('teacher');
  const anyone = requireRole('teacher', 'student', 'parent');

  // 기간 안의 수업. 예: /api/lessons?from=2027-01-11&to=2027-01-17
  router.get('/', anyone, async (req, res) => {
    const from = koreaTime(readDate(req.query.from), '00:00');
    const to = new Date(koreaTime(readDate(req.query.to), '00:00').getTime() + DAY);
    if (to <= from || to - from > 70 * DAY) throw new UserError(400, '기간은 70일까지 볼 수 있어요.');
    res.json(await listLessons(db, req.user.id, from, to));
  });

  // 하루 동안 누가 언제 바쁜지와, 모두 가능한 시간
  router.get('/availability', anyone, async (req, res) => {
    const groupId = readId(req.query.groupId, '그룹을 찾을 수 없어요.');
    const date = readDate(req.query.date);
    const minutes = Number(req.query.minutes);
    if (!Number.isInteger(minutes) || minutes < 30 || minutes > 720) throw new UserError(400, '수업은 30분 이상, 12시간 이하여야 해요.');
    const movingId = req.query.lessonId ? readId(req.query.lessonId, '수업을 찾을 수 없어요.') : null;
    // 서로 기다릴 필요가 없는 것은 한꺼번에 찾는다. 볼 수 없는 그룹이면 findGroup이 여기서 막는다.
    const [group, moving, people] = await Promise.all([
      findGroup(db, req.user.id, groupId),
      movingId ? findLesson(db, req.user.id, movingId) : null,
      findPeople(db, groupId),
    ]);
    if (moving && moving.groupId !== group.id) throw new UserError(404, '수업을 찾을 수 없어요.');

    const open = koreaTime(date, OPEN);
    const close = koreaTime(date, CLOSE);
    const [lessonBusy, externalBusy, children] = await Promise.all([
      findBusy(db, people, open, close, moving?.id),
      calendarSync ? calendarSync.findExternalBusy(people, open, close, moving) : [],
      req.user.role === 'teacher' ? null : db.query('SELECT student_id FROM parent_children WHERE parent_id = $1', [req.user.id]),
    ]);
    const busy = [...lessonBusy, ...externalBusy];

    const slots = [];
    for (let start = open.getTime(); start + minutes * MINUTE <= close.getTime(); start += 30 * MINUTE) {
      const slot = { start: new Date(start), end: new Date(start + minutes * MINUTE) };
      if (start > Date.now() && !busy.some((item) => overlaps(item, slot))) slots.push(slot);
    }

    // 학생과 학부모에게는 다른 학생의 이름을 알려 주지 않는다.
    let named = new Set(people.map((p) => p.id));
    if (children) {
      named = new Set([group.teacher_id, req.user.id, ...children.rows.map((row) => row.student_id)]);
    }
    const lines = new Map();
    for (const person of people) {
      const name = person.role === 'teacher' ? '선생님' : named.has(person.id) ? person.name : '다른 학생';
      const line = lines.get(name) ?? { name, busy: [] };
      const mine = busy.filter((item) => item.userId === person.id);
      line.busy.push(...mine.map((item) => ({
        start: toTime(item.start < open ? open : item.start), end: toTime(item.end > close ? close : item.end),
      })));
      // 이름이 같은 학생이 있어도 선생님 화면에서는 따로 보여 준다
      lines.set(name === '다른 학생' ? name : person.id, line);
    }
    res.json({
      open: OPEN, close: CLOSE, people: [...lines.values()],
      slots: slots.map((slot) => ({ start: toTime(slot.start), end: toTime(slot.end) })),
    });
  });

  // 수업 상세. 비공개 메모는 교사에게만 준다.
  router.get('/:id', anyone, async (req, res) => {
    const lesson = await findLesson(db, req.user.id, lessonId(req));
    const { rows } = await db.query(
      `SELECT
         (SELECT json_build_object('date', to_char(b.starts_at AT TIME ZONE 'Asia/Seoul', 'YYYY-MM-DD'), 'note', b.shared_note)
            FROM lessons b WHERE b.group_id = l.group_id AND b.starts_at < l.starts_at
             AND b.shared_note IS NOT NULL AND b.status <> 'canceled'
            ORDER BY b.starts_at DESC LIMIT 1) AS previous
       FROM lessons l WHERE l.id = $1`,
      [lesson.id],
    );
    const detail = { ...lesson, sharedNote: lesson.sharedNote ?? '', previous: rows[0]?.previous ?? null };
    if (req.user.role === 'teacher') {
      const memo = await db.query('SELECT memo FROM lesson_private_memos WHERE lesson_id = $1', [lesson.id]);
      detail.memo = memo.rows[0]?.memo ?? '';
      detail.students = (await findPeople(db, lesson.groupId)).filter((p) => p.role === 'student').map((p) => p.name);
    }
    res.json(detail);
  });

  // 수업 등록. weeks가 8이면 같은 요일에 8번 만든다.
  router.post('/', teacher, async (req, res) => {
    const first = readPeriod(req.body);
    const place = readPlace(req.body.place);
    const weeks = req.body.weeks ?? 1;
    if (!Number.isInteger(weeks) || weeks < 1 || weeks > MAX_WEEKS) throw new UserError(400, `반복은 ${MAX_WEEKS}주까지 할 수 있어요.`);
    const periods = Array.from({ length: weeks }, (_, i) => ({
      start: new Date(first.start.getTime() + i * 7 * DAY), end: new Date(first.end.getTime() + i * 7 * DAY),
    }));

    const { groupId, ids } = await db.transaction(async (tx) => {
      await lockTeacher(tx, req.user.id);
      const group = await findGroup(tx, req.user.id, readId(req.body.groupId, '그룹을 골라 주세요.'));
      if (req.body.force !== true) await checkConflict(tx, group.id, periods);
      const placeId = await findOrAddPlace(tx, group.id, place);
      const { rows } = await tx.query(
        `INSERT INTO lessons (group_id, place_id, repeat_id, starts_at, ends_at)
         SELECT $1, $2, $3, * FROM unnest($4::timestamptz[], $5::timestamptz[]) RETURNING id`,
        [group.id, placeId, weeks > 1 ? randomUUID() : null, periods.map((p) => p.start), periods.map((p) => p.end)],
      );
      return { groupId: group.id, ids: rows.map((row) => row.id) };
    });
    calendarSync?.pushLessonsForGroup(groupId, ids); // Google에는 답을 보낸 뒤에 이어서 저장한다
    res.status(201).json({ ids });
  });

  // 아래는 모두 "내 수업을 찾아서 바꾸기"라서 같은 순서로 처리한다.
  const change = (work, afterCommit = null) => async (req, res) => {
    const result = await db.transaction(async (tx) => {
      await lockTeacher(tx, req.user.id);
      const lesson = await findLesson(tx, req.user.id, lessonId(req));
      return { lesson, extra: await work(tx, lesson, req) };
    });
    afterCommit?.(result.lesson, result.extra); // Google 저장은 기다리지 않는다. 오류는 calendar.js가 처리한다
    res.json({ ok: true });
  };

  const syncLesson = (lesson) => calendarSync?.pushLessonsForGroup(lesson.groupId, [lesson.id]);

  // 이 수업 하나의 시간과 장소 바꾸기
  router.put('/:id', teacher, change(async (tx, lesson, req) => {
    if (lesson.status === 'canceled') throw new UserError(409, '휴강한 수업이에요. 먼저 휴강을 취소해 주세요.');
    const period = readPeriod(req.body);
    const place = readPlace(req.body.place);
    if (req.body.force !== true) await checkConflict(tx, lesson.groupId, [period], lesson.id);
    await tx.query('UPDATE lessons SET starts_at = $2, ends_at = $3, place_id = $4, updated_at = now() WHERE id = $1', [
      lesson.id, period.start, period.end, await findOrAddPlace(tx, lesson.groupId, place),
    ]);
    await closeRequests(tx, lesson.id, '선생님이 일정을 직접 바꿨어요.');
    await keepLesson(tx, lesson.id);
    await tellFamilies(tx, lesson, `수업이 ${shortDate(req.body.date)} ${req.body.start}로 바뀌었어요`);
  }, syncLesson));

  // 수업 내용(모두 봄)과 비공개 메모(교사만 봄) 저장
  router.put('/:id/notes', teacher, change(async (tx, lesson, req) => {
    const sharedNote = optionalText(req.body?.sharedNote, '수업 내용', 1000);
    const memo = optionalText(req.body?.memo, '비공개 메모', 2000);
    await tx.query('UPDATE lessons SET shared_note = $2, updated_at = now() WHERE id = $1', [lesson.id, sharedNote]);
    if (memo) {
      await tx.query(
        `INSERT INTO lesson_private_memos (lesson_id, memo) VALUES ($1, $2)
         ON CONFLICT (lesson_id) DO UPDATE SET memo = excluded.memo, updated_at = now()`,
        [lesson.id, memo],
      );
    } else {
      await tx.query('DELETE FROM lesson_private_memos WHERE lesson_id = $1', [lesson.id]);
    }
  }, syncLesson));

  // 휴강과 휴강 취소. 휴강한 수업은 캘린더에 "휴강"으로 남는다.
  router.put('/:id/canceled', teacher, change(async (tx, lesson, req) => {
    const canceled = req.body?.canceled === true;
    if (canceled === (lesson.status === 'canceled')) return;
    if (canceled) await closeRequests(tx, lesson.id, '휴강한 수업이에요.');
    else if (req.body.force !== true) await checkConflict(tx, lesson.groupId, [readPeriod(lesson)], lesson.id);
    await tx.query('UPDATE lessons SET status = $2, updated_at = now() WHERE id = $1', [lesson.id, canceled ? 'canceled' : 'scheduled']);
    if (!canceled) await keepLesson(tx, lesson.id);
    await tellFamilies(tx, lesson, canceled ? '수업이 휴강됐어요' : '휴강했던 수업을 다시 해요');
  }, syncLesson));

  // Google 캘린더에서 지운 수업을 그대로 하기로 한다. Google 캘린더에 다시 저장된다.
  router.post('/:id/keep', teacher, change((tx, lesson) => keepLesson(tx, lesson.id), syncLesson));

  // 잘못 등록한 수업 지우기. ?following=1 이면 함께 반복으로 만든 이후 수업도 지운다.
  router.delete('/:id', teacher, change(async (tx, lesson, req) => {
    const { rows } = await tx.query(
      `SELECT l.id FROM lessons l JOIN lessons this ON this.id = $1
       WHERE l.id = this.id OR ($2 AND l.repeat_id = this.repeat_id AND l.starts_at >= this.starts_at)`,
      [lesson.id, req.query.following === '1'],
    );
    const ids = rows.map((row) => row.id);
    const { rows: googleMapped } = await tx.query(
      'SELECT user_id AS "userId", google_event_id AS "googleEventId" FROM google_events WHERE lesson_id = ANY($1)',
      [ids],
    );
    try {
      await tx.query('DELETE FROM google_events WHERE lesson_id = ANY($1)', [ids]);
      await tx.query('DELETE FROM change_requests WHERE lesson_id = ANY($1)', [ids]);
      await tx.query('DELETE FROM lessons WHERE id = ANY($1)', [ids]);
    } catch (error) {
      // 23503: 다른 표가 이 수업을 쓰고 있다
      if (error.code === '23503') throw new UserError(409, '과제나 피드백이 연결된 수업은 지울 수 없어요. 휴강으로 바꿔 주세요.');
      throw error;
    }
    return googleMapped;
  }, (_, googleMapped) => calendarSync?.deleteMappedEvents(googleMapped)));

  return router;
}
