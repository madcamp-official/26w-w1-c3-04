// 학생이나 학부모를 그룹에 넣는 일. 초대 코드로 참여할 때와 학부모가 동의했을 때 함께 쓴다.
import { renewCode } from './codes.js';
import { notify } from '../home/notifications.js';

export const linkChild = (tx, parentId, studentId) => tx.query(
  'INSERT INTO parent_children (parent_id, student_id) VALUES ($1, $2) ON CONFLICT DO NOTHING',
  [parentId, studentId],
);

// group은 { id, name, subject, teacher_id }, user는 { id, name, role }
export async function joinGroup(tx, group, user) {
  const joined = await tx.query(
    `INSERT INTO group_members (group_id, user_id) VALUES ($1, $2)
     ON CONFLICT (group_id, user_id) DO UPDATE SET revoked_at = NULL, joined_at = now()
     WHERE group_members.revoked_at IS NOT NULL`,
    [group.id, user.id],
  );
  if (!joined.rowCount) return; // 이미 참여한 사람
  // 학생이 새로 들어오면 그 학생의 학부모 코드를 만든다.
  if (user.role === 'student') {
    await renewCode(tx, group, user.id);
    // 아직 마감 전인 과제는 새로 온 학생도 받는다.
    await tx.query(
      `INSERT INTO submissions (homework_id, student_id)
       SELECT id, $2 FROM homeworks WHERE group_id = $1 AND deleted_at IS NULL AND due_at > now()
       ON CONFLICT DO NOTHING`,
      [group.id, user.id],
    );
  }
  await notify(tx, [group.teacher_id], {
    type: 'group', title: `${user.name} ${user.role === 'student' ? '학생이' : '학부모가'} ${group.name}에 참여했어요`, link: '/groups',
  });
}
