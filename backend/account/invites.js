// 학생과 학부모가 초대 코드를 확인하고 그룹에 참여하는 파일.
import express from 'express';
import { requireRole } from './auth.js';
import { renewCode } from '../group/codes.js';
import { UserError } from '../common/errors.js';
import { notify } from '../home/notifications.js';

const MAX_MISSES = 10;
const WAIT = 10 * 60 * 1000;

export function inviteRoutes({ db }) {
  const router = express.Router();
  const misses = new Map(); // 코드를 마구 넣어 보는 것을 막으려고 틀린 횟수를 센다

  async function findInvite(tx, req) {
    const now = Date.now();
    for (const [id, entry] of misses) if (entry.until < now) misses.delete(id);
    const miss = misses.get(req.user.id);
    if (miss?.count >= MAX_MISSES) throw new UserError(429, '코드를 여러 번 틀렸어요. 10분 뒤에 다시 시도해 주세요.');

    // FOR UPDATE OF g: 교사가 그룹을 고치는 일과 겹치지 않게 순서를 세운다.
    const { rows } = await tx.query(
      `SELECT i.role, i.student_id, i.expires_at <= now() AS expired,
              g.id, g.name, g.teacher_id, g.subject, g.color, t.name AS teacher, c.name AS child
       FROM invite_codes i
       JOIN class_groups g ON g.id = i.group_id
       JOIN users t ON t.id = g.teacher_id
       LEFT JOIN users c ON c.id = i.student_id
       WHERE i.code = $1 AND i.revoked_at IS NULL AND g.status = 'active'
       FOR UPDATE OF g, i`,
      [req.params.code.trim().toUpperCase()],
    );
    const invite = rows[0];
    if (!invite) {
      misses.set(req.user.id, { count: (miss?.count ?? 0) + 1, until: now + WAIT });
      throw new UserError(404, '없는 코드예요. 다시 확인해 주세요.');
    }
    if (invite.role !== req.user.role) {
      throw new UserError(403, invite.role === 'student' ? '학생용 코드예요. 학부모 코드를 넣어 주세요.' : '학부모용 코드예요. 학생 코드를 넣어 주세요.');
    }
    if (invite.expired) throw new UserError(410, '기간이 지난 코드예요. 선생님에게 새 코드를 받아 주세요.');
    return invite;
  }

  // 참여하기 전에 어떤 수업인지 보여 준다.
  router.get('/:code', requireRole('student', 'parent'), async (req, res) => {
    const invite = await findInvite(db, req);
    const { rows: times } = await db.query(
      `SELECT weekday, to_char(start_time, 'HH24:MI') AS start, to_char(end_time, 'HH24:MI') AS "end"
       FROM group_times WHERE group_id = $1 ORDER BY weekday, start_time`,
      [invite.id],
    );
    res.json({ name: invite.name, color: invite.color, teacher: invite.teacher, child: invite.child, times });
  });

  router.post('/:code/join', requireRole('student', 'parent'), async (req, res) => {
    await db.transaction(async (tx) => {
      const invite = await findInvite(tx, req);
      if (invite.role === 'parent') {
        await tx.query('INSERT INTO parent_children (parent_id, student_id) VALUES ($1, $2) ON CONFLICT DO NOTHING', [
          req.user.id, invite.student_id,
        ]);
      }
      const joined = await tx.query(
        `INSERT INTO group_members (group_id, user_id) VALUES ($1, $2)
         ON CONFLICT (group_id, user_id) DO UPDATE SET revoked_at = NULL, joined_at = now()
         WHERE group_members.revoked_at IS NOT NULL`,
        [invite.id, req.user.id],
      );
      // 학생이 새로 들어오면 그 학생의 학부모 코드를 만든다.
      if (invite.role === 'student' && joined.rowCount) {
        await renewCode(tx, invite, req.user.id);
        // 아직 마감 전인 과제는 새로 온 학생도 받는다.
        await tx.query(
          `INSERT INTO submissions (homework_id, student_id)
           SELECT id, $2 FROM homeworks WHERE group_id = $1 AND deleted_at IS NULL AND due_at > now()
           ON CONFLICT DO NOTHING`,
          [invite.id, req.user.id],
        );
      }
      if (joined.rowCount) {
        await notify(tx, [invite.teacher_id], {
          type: 'group', title: `${req.user.name} ${invite.role === 'student' ? '학생이' : '학부모가'} ${invite.name}에 참여했어요`, link: '/groups',
        });
      }
    });
    res.json({ ok: true });
  });

  return router;
}
