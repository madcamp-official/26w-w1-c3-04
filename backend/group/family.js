// 그룹 안에서 누가 누구의 기록을 볼 수 있는지 정하는 파일. 과제, 진도, 피드백이 함께 쓴다.

// 사용자($1)가 그룹(g)에 있는 학생의 기록을 볼 수 있는지 확인하는 SQL.
// 교사는 모든 학생, 학생은 본인, 학부모는 자녀만 본다. 내보낸 학생은 아무에게도 보이지 않는다.
export const canSeeStudent = (student) => `(
  (g.teacher_id = $1 OR ${student} = $1 OR EXISTS (
    SELECT 1 FROM parent_children pc WHERE pc.parent_id = $1 AND pc.student_id = ${student}))
  AND EXISTS (SELECT 1 FROM group_members sm
    WHERE sm.group_id = g.id AND sm.user_id = ${student} AND sm.revoked_at IS NULL))`;

// 그룹의 학생 번호
export async function studentIds(db, groupId) {
  const { rows } = await db.query(
    `SELECT u.id FROM group_members m JOIN users u ON u.id = m.user_id
     WHERE m.group_id = $1 AND m.revoked_at IS NULL AND u.role = 'student' ORDER BY u.id`,
    [groupId],
  );
  return rows.map((row) => row.id);
}

// 그룹에 참여한 학부모 번호. studentId를 주면 그 학생의 학부모만
export async function parentIds(db, groupId, studentId = null) {
  const { rows } = await db.query(
    `SELECT u.id FROM group_members m JOIN users u ON u.id = m.user_id
     WHERE m.group_id = $1 AND m.revoked_at IS NULL AND u.role = 'parent'
       AND ($2::bigint IS NULL OR EXISTS (
         SELECT 1 FROM parent_children pc WHERE pc.parent_id = u.id AND pc.student_id = $2))`,
    [groupId, studentId],
  );
  return rows.map((row) => row.id);
}
