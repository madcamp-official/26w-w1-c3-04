// 과제. 교사가 내고 확인하며, 학생이 제출한다. 학부모는 보기만 한다.
import express from 'express';
import { requireRole } from '../account/auth.js';
import { UserError } from '../common/errors.js';
import { canSeeStudent, parentIds, studentIds } from '../group/family.js';
import { addFile, fileJson, keepFiles, readFileBody } from './files.js';
import { koreaTime, optionalText, readDate, readId, text, TIME } from '../common/input.js';
import { notify } from '../home/notifications.js';
import { CAN_SEE, dateSql, findGroup, timeSql } from '../schedule/schedule.js';

// 과제 한 줄과 그 과제를 받은 학생들. 학생과 학부모에게는 본인과 자녀만 들어 있다.
const HOMEWORKS = `
  SELECT h.id, h.title, h.description, g.id AS "groupId", g.name, g.color, g.teacher_id = $1 AS mine,
         ${dateSql('h.due_at')} AS date, ${timeSql('h.due_at')} AS time, h.due_at <= now() AS past,
         coalesce(json_agg(json_build_object(
           'id', u.id::text, 'name', u.name, 'status', s.status, 'redoNote', s.redo_note, 'memo', s.student_memo,
           'submissionId', s.id::text, 'submittedDate', ${dateSql('s.submitted_at')}, 'submittedTime', ${timeSql('s.submitted_at')})
           ORDER BY u.id) FILTER (WHERE s.id IS NOT NULL), '[]') AS students
  FROM homeworks h
  JOIN class_groups g ON g.id = h.group_id
  LEFT JOIN submissions s ON s.homework_id = h.id AND ${canSeeStudent('s.student_id')}
  LEFT JOIN users u ON u.id = s.student_id
  WHERE ${CAN_SEE} AND h.deleted_at IS NULL`;
const GROUP_BY = 'GROUP BY h.id, g.id HAVING g.teacher_id = $1 OR count(s.id) > 0';

async function findHomework(db, userId, id) {
  const { rows } = await db.query(`${HOMEWORKS} AND h.id = $2 ${GROUP_BY}`, [userId, id]);
  if (!rows[0]) throw new UserError(404, '과제를 찾을 수 없어요.');
  return rows[0];
}

const CONFIRMED = '선생님이 과제를 확인했어요'; // 확인 완료 알림의 제목

const homeworkId = (req) => readId(req.params.id, '과제를 찾을 수 없어요.');

function readHomework(body) {
  const title = text(body?.title, '과제 이름', 80);
  const description = optionalText(body.description, '설명', 2000);
  const date = readDate(body.date);
  if (!TIME.test(body.time)) throw new UserError(400, '마감 시간을 확인해 주세요.');
  return { title, description, due: koreaTime(date, body.time) };
}

// 학생이 자기 제출물을 바꾸기 전에 부른다. FOR UPDATE는 교사의 확인과 동시에 일어나지 않게 줄을 세운다.
async function lockSubmission(tx, homework, studentId) {
  const { rows } = await tx.query(
    'SELECT id, status, submitted_at FROM submissions WHERE homework_id = $1 AND student_id = $2 FOR UPDATE',
    [homework.id, studentId],
  );
  if (!rows[0]) throw new UserError(404, '과제를 찾을 수 없어요.');
  if (rows[0].status === 'confirmed') throw new UserError(409, '선생님이 이미 확인을 마친 과제예요.');
  return rows[0];
}

export function homeworkRoutes({ db }) {
  const router = express.Router();
  const teacher = requireRole('teacher');
  const student = requireRole('student');
  const anyone = requireRole('teacher', 'student', 'parent');

  router.get('/', anyone, async (req, res) => {
    const { rows } = await db.query(`${HOMEWORKS} ${GROUP_BY} ORDER BY h.due_at DESC, h.id DESC LIMIT 200`, [req.user.id]);
    res.json(rows);
  });

  router.get('/:id', anyone, async (req, res) => {
    const homework = await findHomework(db, req.user.id, homeworkId(req));
    // 제출하기를 누르기 전에 올리던 파일(created_at이 더 늦음)은 보여 주지 않는다.
    const { rows: files } = await db.query(
      `SELECT f.id, f.file_name, f.submission_id FROM files f LEFT JOIN submissions s ON s.id = f.submission_id
       WHERE f.homework_id = $1 OR (f.submission_id = ANY($2::bigint[]) AND f.created_at <= s.submitted_at)
       ORDER BY f.id`,
      [homework.id, homework.students.map((s) => s.submissionId)],
    );
    const filesOf = (submissionId) => files.filter((f) => f.submission_id === submissionId).map(fileJson);
    res.json({
      ...homework,
      files: filesOf(null),
      students: homework.students.map((s) => ({ ...s, files: filesOf(s.submissionId) })),
    });
  });

  // 과제 내기. 그룹의 학생 수만큼 제출 칸을 만든다.
  router.post('/', teacher, async (req, res) => {
    const input = readHomework(req.body);
    if (input.due <= new Date()) throw new UserError(400, '마감은 지금보다 뒤로 정해 주세요.');
    const id = await db.transaction(async (tx) => {
      const group = await findGroup(tx, req.user.id, readId(req.body.groupId, '그룹을 골라 주세요.'));
      // 지금 참여하는 학생이 빠지지 않게 그룹을 잠근다 (invites.js의 참여하기와 순서를 세운다)
      await tx.query('SELECT 1 FROM class_groups WHERE id = $1 FOR UPDATE', [group.id]);
      const { rows } = await tx.query(
        'INSERT INTO homeworks (group_id, title, description, due_at) VALUES ($1, $2, $3, $4) RETURNING id',
        [group.id, input.title, input.description, input.due],
      );
      const students = await studentIds(tx, group.id);
      await tx.query('INSERT INTO submissions (homework_id, student_id) SELECT $1, unnest($2::bigint[])', [rows[0].id, students]);
      await notify(tx, [...students, ...await parentIds(tx, group.id)], {
        type: 'homework', title: '새 과제가 올라왔어요', link: '/homework',
        body: `${input.title}, ${Number(req.body.date.slice(5, 7))}월 ${Number(req.body.date.slice(8))}일까지`,
      });
      return rows[0].id;
    });
    res.status(201).json({ id });
  });

  // 과제 고치기. fileIds는 남길 참고 파일이다.
  router.put('/:id', teacher, async (req, res) => {
    const input = readHomework(req.body);
    await db.transaction(async (tx) => {
      const homework = await findHomework(tx, req.user.id, homeworkId(req));
      await tx.query('UPDATE homeworks SET title = $2, description = $3, due_at = $4, late_told_at = CASE WHEN $4 > now() THEN NULL ELSE late_told_at END WHERE id = $1', [
        homework.id, input.title, input.description, input.due,
      ]);
      await keepFiles(tx, 'homework_id', homework.id, req.body.fileIds ?? []);
    });
    res.json({ ok: true });
  });

  router.delete('/:id', teacher, async (req, res) => {
    const homework = await findHomework(db, req.user.id, homeworkId(req));
    await db.query('UPDATE homeworks SET deleted_at = now() WHERE id = $1', [homework.id]);
    res.json({ ok: true });
  });

  // 참고 파일 올리기 (교사). 파일 이름은 주소 뒤에 ?name= 으로 보낸다.
  router.post('/:id/files', teacher, readFileBody, async (req, res) => {
    const id = await db.transaction(async (tx) => {
      const homework = await findHomework(tx, req.user.id, homeworkId(req));
      await tx.query('SELECT 1 FROM homeworks WHERE id = $1 FOR UPDATE', [homework.id]);
      const { rows } = await tx.query('SELECT count(*)::int AS count FROM files WHERE homework_id = $1', [homework.id]);
      if (rows[0].count >= 10) throw new UserError(409, '파일이 너무 많아요. 필요 없는 파일을 지우고 저장한 뒤 다시 올려 주세요.');
      return addFile(tx, req, { homeworkId: homework.id });
    });
    res.status(201).json({ id });
  });

  // 제출할 파일 올리기 (학생). 제출하기를 눌러야 선생님에게 보인다.
  router.post('/:id/submission/files', student, readFileBody, async (req, res) => {
    const id = await db.transaction(async (tx) => {
      const submission = await lockSubmission(tx, await findHomework(tx, req.user.id, homeworkId(req)), req.user.id);
      // 올리기만 하고 제출하지 않은 파일이 쌓이지 않게 최근 9개만 남긴다
      await tx.query(
        `DELETE FROM files WHERE id IN (
           SELECT id FROM files WHERE submission_id = $1 AND ($2::timestamptz IS NULL OR created_at > $2)
           ORDER BY id DESC OFFSET 9)`,
        [submission.id, submission.submitted_at],
      );
      return addFile(tx, req, { submissionId: submission.id });
    });
    res.status(201).json({ id });
  });

  // 제출하기, 다시 제출하기
  router.post('/:id/submission', student, async (req, res) => {
    const memo = optionalText(req.body?.memo, '남길 말', 1000);
    await db.transaction(async (tx) => {
      const homework = await findHomework(tx, req.user.id, homeworkId(req));
      const submission = await lockSubmission(tx, homework, req.user.id);
      const count = await keepFiles(tx, 'submission_id', submission.id, req.body?.fileIds ?? []);
      if (!count && !memo) throw new UserError(400, '파일을 올리거나 선생님께 남길 말을 써 주세요.');
      await tx.query(
        `UPDATE submissions SET status = 'submitted', student_memo = $2, submitted_at = clock_timestamp() WHERE id = $1`,
        [submission.id, memo],
      );
      const group = await findGroup(tx, req.user.id, homework.groupId);
      await notify(tx, [group.teacher_id], {
        type: 'homework', title: `${req.user.name} 학생이 과제를 제출했어요`,
        body: `${homework.title}${count ? `, 파일 ${count}개` : ''}`, link: `/submission?id=${homework.id}&student=${req.user.id}`,
      });
    });
    res.json({ ok: true });
  });

  // 확인 완료(confirmed) 또는 보완 요청(redo). 종이로 낸 과제는 제출 전에도 확인 완료할 수 있다.
  router.post('/:id/students/:studentId/review', teacher, async (req, res) => {
    const status = req.body?.status;
    if (!['confirmed', 'redo'].includes(status)) throw new UserError(400, '확인 완료나 보완 요청 중 하나를 골라 주세요.');
    const note = status === 'redo' ? text(req.body.redoNote, '다시 할 내용', 1000) : null;
    await db.transaction(async (tx) => {
      const homework = await findHomework(tx, req.user.id, homeworkId(req));
      const target = homework.students.find((s) => s.id === req.params.studentId);
      if (!target) throw new UserError(404, '이 과제를 받은 학생이 아니에요.');
      await tx.query('UPDATE submissions SET status = $2, redo_note = $3, reviewed_at = now() WHERE id = $1', [
        target.submissionId, status, note,
      ]);
      // 확인 완료를 눌렀다가 보완을 요청하면, 앞서 보낸 "확인했어요" 알림은 지우고 보완 알림만 남긴다.
      if (status === 'redo') {
        await tx.query("DELETE FROM notifications WHERE user_id = $1 AND type = 'homework' AND link = $2 AND title = $3", [
          target.id, `/submit?id=${homework.id}`, CONFIRMED,
        ]);
      }
      await notify(tx, [target.id], {
        type: 'homework', link: `/submit?id=${homework.id}`,
        title: status === 'redo' ? '보완할 과제가 있어요' : CONFIRMED,
        body: note ? `${homework.title}: ${note}` : homework.title,
      });
    });
    res.json({ ok: true });
  });

  return router;
}
