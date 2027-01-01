// 초대 코드를 만드는 파일. 예: MATH-7Q2K9F
import { randomInt } from 'node:crypto';

const PREFIX = { 수학: 'MATH', 영어: 'ENG', 국어: 'KOR', 과학: 'SCI', 사회: 'SOC' };
const LETTERS = '23456789ABCDEFGHJKMNPQRSTUVWXYZ'; // 헷갈리는 0, O, 1, I, L은 뺐다

function makeCode(subject) {
  const tail = Array.from({ length: 6 }, () => LETTERS[randomInt(LETTERS.length)]).join('');
  return `${PREFIX[subject] ?? 'CLASS'}-${tail}`;
}

// 쓰던 코드를 못 쓰게 하고 새 코드를 만든다. studentId가 있으면 그 학생의 학부모용 코드다.
export async function renewCode(tx, group, studentId = null) {
  await revokeCode(tx, group.id, studentId);
  const code = makeCode(group.subject);
  await tx.query('INSERT INTO invite_codes (group_id, role, student_id, code) VALUES ($1, $2, $3, $4)', [
    group.id, studentId ? 'parent' : 'student', studentId, code,
  ]);
  return code;
}

export async function revokeCode(tx, groupId, studentId = null) {
  await tx.query(
    `UPDATE invite_codes SET revoked_at = now()
     WHERE group_id = $1 AND student_id IS NOT DISTINCT FROM $2 AND revoked_at IS NULL`,
    [groupId, studentId],
  );
}
