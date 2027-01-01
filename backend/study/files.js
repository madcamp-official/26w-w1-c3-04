// 과제의 참고 파일과 제출 파일. 파일 내용은 데이터베이스의 files 표에 저장한다.
import express from 'express';
import { requireRole } from '../account/auth.js';
import { UserError } from '../common/errors.js';
import { canSeeStudent } from '../group/family.js';
import { readId, text } from '../common/input.js';
import { CAN_SEE } from '../schedule/schedule.js';

export const MAX_FILES = 5;

// 브라우저에서 바로 열어도 되는 파일과 그 종류. 나머지는 내려받게 한다.
const VIEWABLE = {
  jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp', gif: 'image/gif', pdf: 'application/pdf',
};
const ALLOWED = [...Object.keys(VIEWABLE), 'heic', 'hwp', 'hwpx', 'doc', 'docx'];
const extension = (name) => name.split('.').pop().toLowerCase();

// 파일 하나를 글자로 바꾸지 않고 그대로 받는다. 10MB까지
export const readFileBody = express.raw({ type: 'application/octet-stream', limit: '10mb' });

// 파일을 저장하고 번호를 돌려준다. owner는 { homeworkId } 또는 { submissionId }
export async function addFile(tx, req, { homeworkId = null, submissionId = null }) {
  const name = text(req.query.name, '파일 이름', 255);
  if (!ALLOWED.includes(extension(name))) throw new UserError(400, '사진, PDF, 한글, 워드 파일만 올릴 수 있어요.');
  if (!Buffer.isBuffer(req.body) || !req.body.length) throw new UserError(400, '빈 파일은 올릴 수 없어요.');
  const { rows } = await tx.query(
    `INSERT INTO files (homework_id, submission_id, file_name, content, size_bytes, created_at)
     VALUES ($1, $2, $3, $4, $5, clock_timestamp()) RETURNING id`,
    [homeworkId, submissionId, name, req.body, req.body.length],
  );
  return rows[0].id;
}

// 저장할 때 고른 파일만 남기고 나머지는 지운다. column은 'homework_id' 또는 'submission_id'
export async function keepFiles(tx, column, ownerId, fileIds) {
  if (!Array.isArray(fileIds)) throw new UserError(400, '파일을 확인해 주세요.');
  const ids = [...new Set(fileIds.map((id) => readId(id, '파일을 찾을 수 없어요.')))];
  if (ids.length > MAX_FILES) throw new UserError(400, `파일은 ${MAX_FILES}개까지 올릴 수 있어요.`);
  const { rowCount } = await tx.query(`SELECT 1 FROM files WHERE ${column} = $1 AND id = ANY($2::bigint[])`, [ownerId, ids]);
  if (rowCount !== ids.length) throw new UserError(404, '파일을 찾을 수 없어요. 다시 올려 주세요.');
  await tx.query(`DELETE FROM files WHERE ${column} = $1 AND id <> ALL($2::bigint[])`, [ownerId, ids]);
  return ids.length;
}

export const fileJson = (file) => ({ id: file.id, name: file.file_name, image: VIEWABLE[extension(file.file_name)]?.startsWith('image/') ?? false });

export function fileRoutes({ db }) {
  const router = express.Router();

  // 참고 파일은 그 과제를 받은 사람, 제출 파일은 교사와 본인과 학부모만 볼 수 있다.
  router.get('/:id', requireRole('teacher', 'student', 'parent'), async (req, res) => {
    const { rows } = await db.query(
      `SELECT f.file_name, f.content
       FROM files f
       LEFT JOIN submissions s ON s.id = f.submission_id
       JOIN homeworks h ON h.id = coalesce(f.homework_id, s.homework_id) AND h.deleted_at IS NULL
       JOIN class_groups g ON g.id = h.group_id
       WHERE ${CAN_SEE} AND f.id = $2 AND f.content IS NOT NULL
         AND CASE WHEN s.id IS NOT NULL THEN ${canSeeStudent('s.student_id')}
           ELSE g.teacher_id = $1 OR EXISTS (
             SELECT 1 FROM submissions mine WHERE mine.homework_id = h.id AND ${canSeeStudent('mine.student_id')}) END`,
      [req.user.id, readId(req.params.id, '파일을 찾을 수 없어요.')],
    );
    const file = rows[0];
    if (!file) throw new UserError(404, '파일을 찾을 수 없어요.');
    const type = VIEWABLE[extension(file.file_name)];
    res.set({
      'content-type': type ?? 'application/octet-stream',
      'content-disposition': `${type ? 'inline' : 'attachment'}; filename*=UTF-8''${encodeURIComponent(file.file_name).replace(/['()*]/g, (c) => `%${c.charCodeAt(0).toString(16)}`)}`,
      'x-content-type-options': 'nosniff', // 브라우저가 파일 종류를 마음대로 짐작하지 못하게 한다
      'cache-control': 'private, max-age=3600',
    });
    res.send(file.content);
  });

  return router;
}
