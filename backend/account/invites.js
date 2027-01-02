// 학생과 학부모가 초대 코드를 확인하고 그룹에 참여하는 파일.
import express from 'express';
import { requireRole } from './auth.js';
import { needsConsent, requestConsent } from './consents.js';
import { UserError } from '../common/errors.js';
import { joinGroup, linkChild } from '../group/join.js';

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
              g.id, g.name, g.teacher_id, g.subject, g.color, g.school_level, t.name AS teacher, c.name AS child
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
    res.json({ name: invite.name, color: invite.color, teacher: invite.teacher, child: invite.child, times, needsConsent: await needsConsent(db, invite, req.user) });
  });

  router.post('/:code/join', requireRole('student', 'parent'), async (req, res) => {
    await db.transaction(async (tx) => {
      const invite = await findInvite(tx, req);
      if (await needsConsent(tx, invite, req.user)) throw new UserError(403, '초등학생 이하 수업은 학부모 동의를 먼저 받아야 해요.');
      if (invite.role === 'parent') await linkChild(tx, req.user.id, invite.student_id);
      await joinGroup(tx, invite, req.user);
    });
    res.json({ ok: true });
  });

  // 초등학생 이하 그룹: 참여하는 대신 학부모에게 동의를 요청한다.
  router.post('/:code/consent', requireRole('student'), async (req, res) => {
    await db.transaction(async (tx) => {
      const invite = await findInvite(tx, req);
      if (!await needsConsent(tx, invite, req.user)) throw new UserError(409, '동의가 필요 없는 수업이에요. 바로 참여해 주세요.');
      await requestConsent(tx, invite, req.user, req.body);
    });
    res.json({ ok: true });
  });

  return router;
}
