// Google Calendar 연결과 양방향 동기화(TutorLog <-> Google Calendar)를 담당하는 파일.
import express from 'express';
import { randomBytes } from 'node:crypto';
import { requireRole } from '../account/auth.js';
import { UserError } from '../common/errors.js';
import { GoogleApiError } from './google.js';
import { koreaTime, readDate } from '../common/input.js';
import { notify } from '../home/notifications.js';
import { CAN_SEE, closeRequests, findLesson, lockTeacher, shortDate, tellFamilies } from './schedule.js';

const MINUTE = 60 * 1000;
const DAY = 24 * 60 * MINUTE;
const SYNC_PAST_DAYS = 30;
const SYNC_FUTURE_DAYS = 180;

// 가입하면서 캘린더를 연결한 뒤에 갈 화면
const NEXT = { home: '/home', invite: '/invite', notifications: '/notifications' };

const randomText = () => randomBytes(32).toString('base64url');

function readCookie(req, name) {
  for (const part of (req.headers.cookie ?? '').split(';')) {
    const [key, value] = part.trim().split('=');
    if (key === name) {
      try { return decodeURIComponent(value); } catch { return undefined; }
    }
  }
}

const kstParts = (date) => {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Seoul',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(date);
  const get = (type) => parts.find((p) => p.type === type)?.value;
  return {
    date: `${get('year')}-${get('month')}-${get('day')}`,
    time: `${get('hour')}:${get('minute')}`,
  };
};

// TutorLog 수업 1건을 Google Calendar 이벤트 JSON으로 바꾼다.
export function lessonToGoogleEvent(lesson) {
  const titlePrefix = '[TutorLog] ';
  const canceledSuffix = lesson.status === 'canceled' ? ' (휴강)' : '';
  const summary = `${titlePrefix}${lesson.groupName}${canceledSuffix}`;

  const placeText = lesson.placeName
    ? (lesson.placeType === 'online' && lesson.onlineUrl ? `${lesson.placeName} (${lesson.onlineUrl})` : lesson.placeName)
    : '';
  const lines = [
    `과목: ${lesson.subject}`,
    lesson.placeGuide ? `장소 안내: ${lesson.placeGuide}` : null,
    lesson.sharedNote ? `수업 내용: ${lesson.sharedNote}` : null,
    lesson.status === 'canceled' ? '상태: 휴강' : null,
    `TutorLog 수업 #${lesson.id}`,
  ].filter(Boolean);

  return {
    status: 'confirmed', // 지웠던 일정을 다시 저장하면 되살아난다
    transparency: lesson.status === 'canceled' ? 'transparent' : 'opaque', // 휴강한 시간은 바쁨으로 세지 않는다
    summary,
    location: placeText, // 빈 글자를 보내야 지운 장소가 Google에서도 지워진다
    description: lines.join('\n'),
    start: { dateTime: new Date(lesson.startsAt).toISOString(), timeZone: 'Asia/Seoul' },
    end: { dateTime: new Date(lesson.endsAt).toISOString(), timeZone: 'Asia/Seoul' },
    extendedProperties: {
      private: {
        tutorlogLessonId: String(lesson.id),
      },
    },
  };
}

// Google 이벤트의 시작·종료 시각을 검증해 Date 쌍으로 바꾼다. 종일 일정이거나 30분~12시간 밖이면 null.
export function parseGoogleEventPeriod(event) {
  const startIso = event?.start?.dateTime;
  const endIso = event?.end?.dateTime;
  if (!startIso || !endIso) return null;
  const start = new Date(startIso);
  const end = new Date(endIso);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) return null;
  const minutes = (end - start) / MINUTE;
  if (minutes < 30 || minutes > 720) return null;
  return { start, end };
}

// 같은 날 안에서 끝나는 시간만 수업으로 쓸 수 있다.
const sameDay = ({ start, end }) => kstParts(start).date === kstParts(end).date;

// 특정 구간(subtract)을 제외하고 바쁜 시간 목록을 정리한다. (수업 이동 시 자기 자신의 Google 일정과 겹치지 않게)
export function subtractInterval(ranges, exclude) {
  if (!exclude) return ranges;
  const result = [];
  for (const range of ranges) {
    if (range.end <= exclude.start || range.start >= exclude.end) {
      result.push(range);
      continue;
    }
    if (range.start < exclude.start) result.push({ ...range, end: exclude.start });
    if (range.end > exclude.end) result.push({ ...range, start: exclude.end });
  }
  return result;
}

// Google Calendar 이벤트를 TutorLog 달력에 표시할 형태로 변환한다.
export function formatGoogleEventForUi(event) {
  const isAllDay = Boolean(event?.start?.date && !event?.start?.dateTime);
  if (isAllDay) {
    return {
      id: event.id,
      title: event.summary || '(제목 없음)',
      date: event.start.date,
      start: '09:00',
      end: '09:30',
      allDay: true,
      location: event.location ?? '',
      htmlLink: event.htmlLink ?? null,
    };
  }
  const start = new Date(event?.start?.dateTime);
  const end = new Date(event?.end?.dateTime);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || end <= start) return null;
  const s = kstParts(start);
  const e = kstParts(end);
  return {
    id: event.id,
    title: event.summary || '(제목 없음)',
    date: s.date,
    start: s.time,
    end: s.date === e.date ? e.time : '23:59',
    allDay: false,
    location: event.location ?? '',
    htmlLink: event.htmlLink ?? null,
  };
}

// 기본 캘린더의 바쁜 시간을 달력에 그릴 블록으로 바꾼다. 제목은 읽을 수 없어서 "개인 일정"으로만 보여 준다.
// 자정을 넘기면 날마다 한 블록씩 나눈다.
export function busyToEvents(ranges) {
  const events = [];
  for (const range of ranges) {
    const end = new Date(range.end);
    let start = new Date(range.start);
    while (start < end) {
      const from = kstParts(start);
      const midnight = new Date(koreaTime(from.date, '00:00').getTime() + DAY);
      const last = end >= midnight;
      events.push({
        id: `busy-${start.toISOString()}`,
        title: '개인 일정',
        date: from.date,
        start: from.time,
        end: last ? '23:59' : kstParts(end).time,
        allDay: last && from.time === '00:00',
        location: '',
        htmlLink: null,
      });
      start = midnight;
    }
  }
  return events;
}

export function createCalendarSync({ db, google, calendarClient, cipher }) {
  // 한 사람의 동기화가 동시에 두 번 돌면 같은 수업이 두 번 저장된다. 사람마다 한 줄로 세운다.
  const lines = new Map();
  function inLine(userId, work) {
    const key = String(userId);
    const turn = (lines.get(key) ?? Promise.resolve()).then(work);
    const settled = turn.catch(() => {}).then(() => { if (lines.get(key) === settled) lines.delete(key); });
    lines.set(key, settled);
    return turn;
  }

  const isConfigured = () => Boolean(google && calendarClient && cipher);

  async function markReconnectNeeded(userId) {
    await db.query("UPDATE google_calendars SET status = 'reconnect_needed' WHERE user_id = $1", [userId]);
  }

  // 수업은 TutorLog가 만든 캘린더(users.google_calendar_id)에만 저장한다.
  // 예전 방식으로 기본 캘린더 등에 연결한 사람은 다시 연결해야 한다.
  async function getConnection(userId) {
    const { rows } = await db.query(
      `SELECT gc.user_id AS "userId", gc.calendar_id AS "calendarId", gc.refresh_token_enc AS "refreshTokenEnc",
              CASE WHEN gc.calendar_id = u.google_calendar_id THEN gc.status ELSE 'reconnect_needed' END AS status,
              gc.push_enabled AS "pushEnabled", gc.pull_enabled AS "pullEnabled",
              gc.sync_token AS "syncToken", gc.last_synced_at AS "lastSyncedAt"
       FROM google_calendars gc JOIN users u ON u.id = gc.user_id WHERE gc.user_id = $1`,
      [userId],
    );
    return rows[0] ?? null;
  }

  function decryptToken(conn) {
    return cipher.decrypt(conn.refreshTokenEnc);
  }

  async function withConnection(userId, work) {
    if (!isConfigured()) return null;
    const conn = await getConnection(userId);
    if (!conn || conn.status !== 'connected') return null;
    let refreshToken;
    try {
      refreshToken = decryptToken(conn);
    } catch {
      await markReconnectNeeded(userId);
      throw new UserError(409, '저장된 Google 캘린더 인증 정보를 읽지 못했어요. 다시 연결해 주세요.');
    }
    try {
      return await work(conn, refreshToken);
    } catch (error) {
      if (error instanceof GoogleApiError && error.reconnect) {
        await markReconnectNeeded(userId);
        throw new UserError(409, 'Google 캘린더 인증이 만료되었어요. 다시 연결해 주세요.');
      }
      if (error instanceof GoogleApiError && error.status === 404) {
        await markReconnectNeeded(userId);
        throw new UserError(409, 'Google에서 TutorLog 캘린더를 찾지 못했어요. 다시 연결하면 새로 만들어요.');
      }
      throw error;
    }
  }

  // 예전 방식으로 기본 캘린더 등에 저장한 수업을 지운다. 새 캘린더에 다시 저장하므로 같은 수업이 두 번 보이지 않게 한다.
  async function removeOldEvents(old) {
    const { rows } = await db.query(
      'SELECT google_event_id AS id FROM google_events WHERE user_id = $1 AND deleted_at IS NULL', [old.userId],
    );
    try {
      const token = decryptToken(old);
      for (let i = 0; i < rows.length; i += 5) {
        await Promise.all(rows.slice(i, i + 5).map(({ id }) => calendarClient.deleteEvent(token, old.calendarId, id)));
      }
    } catch (error) {
      console.error(`예전 Google 일정 정리 실패(user=${old.userId}):`, error.message); // 남은 일정은 사용자가 직접 지울 수 있다
    }
  }

  // Google 계정을 연결한다. 전에 만든 TutorLog 캘린더가 있으면 다시 쓰고, 없으면 새로 만든다.
  function connect(userId, tokenEnc) {
    return inLine(userId, async () => {
      const token = cipher.decrypt(tokenEnc);
      const old = await getConnection(userId);
      const { rows: [{ mine }] } = await db.query('SELECT google_calendar_id AS mine FROM users WHERE id = $1', [userId]);
      const calendarId = mine && await calendarClient.hasCalendar(token, mine) ? mine : await calendarClient.createCalendar(token);
      if (old && old.calendarId !== mine) await removeOldEvents(old);
      await db.transaction(async (tx) => {
        if (old?.calendarId !== calendarId) await tx.query('DELETE FROM google_events WHERE user_id = $1', [userId]);
        await tx.query('UPDATE users SET google_calendar_id = $2 WHERE id = $1', [userId, calendarId]);
        await tx.query(
          `INSERT INTO google_calendars (user_id, calendar_id, calendar_selected, refresh_token_enc)
           VALUES ($1, $2, true, $3)
           ON CONFLICT (user_id)
           DO UPDATE SET calendar_id = excluded.calendar_id, calendar_selected = true,
             refresh_token_enc = excluded.refresh_token_enc, status = 'connected', sync_token = NULL`,
          [userId, calendarId, tokenEnc],
        );
      });
    });
  }

  async function loadLessonsForPush(userId, lessonIds = null) {
    const baseQuery = `
      SELECT l.id, l.group_id AS "groupId", g.name AS "groupName", g.subject,
             l.starts_at AS "startsAt", l.ends_at AS "endsAt", l.status,
             l.shared_note AS "sharedNote", l.updated_at AS "updatedAt",
             p.type AS "placeType", p.name AS "placeName", p.guide AS "placeGuide", p.online_url AS "onlineUrl",
             ge.google_event_id AS "googleEventId", ge.etag, ge.synced_at AS "syncedAt", ge.deleted_at AS "deletedAt"
      FROM lessons l
      JOIN class_groups g ON g.id = l.group_id
      LEFT JOIN places p ON p.id = l.place_id
      LEFT JOIN google_events ge ON ge.lesson_id = l.id AND ge.user_id = $1
      WHERE ${CAN_SEE}`;

    if (lessonIds?.length) {
      const { rows } = await db.query(`${baseQuery} AND l.id = ANY($2::bigint[]) ORDER BY l.starts_at`, [userId, lessonIds]);
      return rows;
    }
    const from = new Date(Date.now() - SYNC_PAST_DAYS * DAY);
    const to = new Date(Date.now() + SYNC_FUTURE_DAYS * DAY);
    const { rows } = await db.query(`${baseQuery} AND l.starts_at >= $2 AND l.starts_at <= $3 ORDER BY l.starts_at`, [userId, from, to]);
    return rows;
  }

  // TutorLog -> Google Calendar (Push)
  function pushLessonsForUser(userId, { lessonIds = null, forceUpdate = false } = {}) {
    return inLine(userId, () => withConnection(userId, async (conn, refreshToken) => {
      if (!conn.pushEnabled) return 0;
      const lessons = await loadLessonsForPush(userId, lessonIds);
      let count = 0;

      for (const lesson of lessons) {
        if (lesson.deletedAt) continue; // 교사가 휴강할지 다시 추가할지 아직 정하지 않았다
        if (!lesson.googleEventId && lesson.status === 'canceled') continue;
        const needsUpdate = !lesson.googleEventId
          || forceUpdate
          || !lesson.syncedAt
          || new Date(lesson.updatedAt) > new Date(lesson.syncedAt);
        if (!needsUpdate) continue;

        const body = lessonToGoogleEvent(lesson);
        let saved;
        if (lesson.googleEventId) {
          try {
            saved = await calendarClient.updateEvent(refreshToken, conn.calendarId, lesson.googleEventId, body);
          } catch (error) {
            if (error instanceof GoogleApiError && (error.status === 404 || error.status === 410)) {
              saved = await calendarClient.createEvent(refreshToken, conn.calendarId, body);
            } else {
              throw error;
            }
          }
        } else {
          saved = await calendarClient.createEvent(refreshToken, conn.calendarId, body);
        }

        if (saved?.id) {
          try {
            await db.query(
              `INSERT INTO google_events (lesson_id, user_id, google_event_id, etag, synced_at)
               VALUES ($1, $2, $3, $4, now())
               ON CONFLICT (lesson_id, user_id)
               DO UPDATE SET google_event_id = excluded.google_event_id, etag = excluded.etag, synced_at = now()`,
              [lesson.id, userId, saved.id, saved.etag ?? null],
            );
          } catch (error) {
            // 23503: Google에 저장하는 사이에 선생님이 수업을 지웠다. 방금 만든 일정도 지운다
            if (error.code !== '23503') throw error;
            await calendarClient.deleteEvent(refreshToken, conn.calendarId, saved.id);
            continue;
          }
          count += 1;
        }
      }

      await db.query('UPDATE google_calendars SET last_synced_at = now() WHERE user_id = $1', [userId]);
      return count;
    }));
  }

  // 그룹에 속한 모든 연결 사용자(선생님 + 학생 + 학부모)에게 수업을 Push한다.
  // 수업은 이미 저장했으므로, Google에 문제가 있어도 오류를 내지 않는다. 다음 동기화 때 다시 시도한다.
  async function pushLessonsForGroup(groupId, lessonIds, { excludeUserId = null } = {}) {
    if (!isConfigured() || !lessonIds?.length) return;
    try {
      await pushToMembers(groupId, lessonIds, excludeUserId);
    } catch (error) {
      console.error('Google 캘린더 Push 실패:', error.message);
    }
  }

  async function pushToMembers(groupId, lessonIds, excludeUserId) {
    const { rows } = await db.query(
      `SELECT DISTINCT gc.user_id AS id
       FROM google_calendars gc
       JOIN users u ON u.id = gc.user_id AND u.google_calendar_id = gc.calendar_id
       JOIN class_groups g ON g.id = $1
       WHERE gc.status = 'connected' AND gc.push_enabled = true
         AND (gc.user_id = g.teacher_id OR EXISTS (
           SELECT 1 FROM group_members gm
           WHERE gm.group_id = g.id AND gm.user_id = gc.user_id AND gm.revoked_at IS NULL))`,
      [groupId],
    );
    await Promise.all(rows.map(async (row) => {
      if (excludeUserId && String(row.id) === String(excludeUserId)) return;
      try {
        await pushLessonsForUser(row.id, { lessonIds, forceUpdate: true });
      } catch (error) {
        console.error(`Google 캘린더 Push 실패(user=${row.id}):`, error.message);
      }
    }));
  }

  // TutorLog에서 삭제된 수업을 연결된 사용자들의 Google 캘린더에서도 지운다.
  async function deleteMappedEvents(entries) {
    if (!isConfigured() || !entries?.length) return;
    const byUser = new Map();
    for (const entry of entries) {
      const list = byUser.get(entry.userId) ?? [];
      list.push(entry.googleEventId);
      byUser.set(entry.userId, list);
    }
    for (const [userId, eventIds] of byUser) {
      try {
        await inLine(userId, () => withConnection(userId, async (conn, refreshToken) => {
          if (!conn.pushEnabled) return;
          for (const eventId of eventIds) {
            await calendarClient.deleteEvent(refreshToken, conn.calendarId, eventId);
          }
        }));
      } catch (error) {
        console.error(`Google 캘린더 삭제 동기화 실패(user=${userId}):`, error.message);
      }
    }
  }

  // 연결을 끊었다가 다시 연결하면 예전에 저장한 일정이 Google에 남아 있다. 새로 만들지 않고 그 일정과 다시 짝을 짓는다.
  async function adoptEvent(userId, item) {
    const lessonId = item.extendedProperties?.private?.tutorlogLessonId;
    if (item.status === 'cancelled' || !/^\d{1,18}$/.test(lessonId ?? '')) return;
    await db.query(
      `INSERT INTO google_events (lesson_id, user_id, google_event_id, synced_at)
       SELECT l.id, $1, $3, to_timestamp(0) FROM lessons l JOIN class_groups g ON g.id = l.group_id
       WHERE ${CAN_SEE} AND l.id = $2
       ON CONFLICT DO NOTHING`,
      [userId, lessonId, item.id],
    );
  }

  // Google Calendar -> TutorLog (Pull)
  function pullLessonsForUser(userId, role) {
    return inLine(userId, () => withConnection(userId, async (conn, refreshToken) => {
      if (!conn.pullEnabled) return { pulled: 0, propagated: [] };

      const windowRange = () => ({
        timeMin: new Date(Date.now() - SYNC_PAST_DAYS * DAY).toISOString(),
        timeMax: new Date(Date.now() + SYNC_FUTURE_DAYS * DAY).toISOString(),
      });

      let result;
      try {
        result = await calendarClient.listChanges(
          refreshToken,
          conn.calendarId,
          conn.syncToken ? { syncToken: conn.syncToken } : windowRange(),
        );
      } catch (error) {
        if (error instanceof GoogleApiError && error.status === 410) {
          await db.query('UPDATE google_calendars SET sync_token = NULL WHERE user_id = $1', [userId]);
          result = await calendarClient.listChanges(refreshToken, conn.calendarId, windowRange());
        } else {
          throw error;
        }
      }

      const { rows: mappedRows } = await db.query(
        `SELECT ge.lesson_id AS "lessonId", ge.google_event_id AS "googleEventId", ge.etag,
                l.group_id AS "groupId", l.starts_at AS "startsAt", l.ends_at AS "endsAt", l.status,
                ge.deleted_at AS "deletedAt", l.ends_at <= now() AS ended, g.teacher_id AS "teacherId"
         FROM google_events ge
         JOIN lessons l ON l.id = ge.lesson_id
         JOIN class_groups g ON g.id = l.group_id
         WHERE ge.user_id = $1 AND g.status = 'active'`,
        [userId],
      );
      const byEventId = new Map(mappedRows.map((row) => [row.googleEventId, row]));

      let pulled = 0;
      const propagated = [];

      for (const item of result.items) {
        const mapped = byEventId.get(item.id);
        if (!mapped) {
          await adoptEvent(userId, item);
          continue;
        }
        // 내가 방금 보낸 etag와 같으면 되돌아온 변경이므로 무시한다.
        if (item.etag && mapped.etag && item.etag === mapped.etag) continue;

        // 수업 일정 변경 권한은 해당 그룹의 교사에게만 있다.
        const canModifyLesson = role === 'teacher' && String(mapped.teacherId) === String(userId);
        if (!canModifyLesson) continue;

        if (item.status === 'cancelled') {
          // 자동으로 휴강하지 않는다. 실수로 지웠을 수 있어서 교사에게 다시 물어본다.
          if (mapped.status !== 'canceled' && !mapped.deletedAt && !mapped.ended) {
            await db.transaction(async (tx) => {
              await tx.query('UPDATE google_events SET deleted_at = now() WHERE lesson_id = $1 AND user_id = $2', [mapped.lessonId, userId]);
              const lesson = await findLesson(tx, userId, mapped.lessonId);
              await notify(tx, [userId], {
                type: 'schedule', title: 'Google 캘린더에서 지운 수업이 있어요. 휴강할까요?',
                body: `${lesson.name} ${shortDate(lesson.date)} ${lesson.start} 수업`, link: `/lesson?id=${lesson.id}&recheck=1`,
              });
            });
            pulled += 1;
          }
          continue;
        }

        // 지웠던 일정을 Google에서 되살렸으면 재확인도 끝난다.
        if (mapped.deletedAt) {
          await db.query('UPDATE google_events SET deleted_at = NULL WHERE lesson_id = $1 AND user_id = $2', [mapped.lessonId, userId]);
        }
        const period = parseGoogleEventPeriod(item);
        if (!period || !sameDay(period) || mapped.status === 'canceled') continue;
        const oldStart = new Date(mapped.startsAt).getTime();
        const oldEnd = new Date(mapped.endsAt).getTime();
        if (period.start.getTime() === oldStart && period.end.getTime() === oldEnd) {
          if (item.etag) {
            await db.query(
              'UPDATE google_events SET etag = $3, synced_at = now() WHERE lesson_id = $1 AND user_id = $2',
              [mapped.lessonId, userId, item.etag],
            );
          }
          continue;
        }

        await db.transaction(async (tx) => {
          await lockTeacher(tx, userId);
          const before = await findLesson(tx, userId, mapped.lessonId);
          await tx.query(
            'UPDATE lessons SET starts_at = $2, ends_at = $3, updated_at = now() WHERE id = $1',
            [mapped.lessonId, period.start, period.end],
          );
          await closeRequests(tx, mapped.lessonId, 'Google 캘린더에서 수업 시간이 변경되었어요.');
          const lesson = await findLesson(tx, userId, mapped.lessonId);
          await tellFamilies(tx, before, `수업이 ${shortDate(lesson.date)} ${lesson.start}로 바뀌었어요`);
          await tx.query(
            'UPDATE google_events SET etag = $3, synced_at = now() WHERE lesson_id = $1 AND user_id = $2',
            [mapped.lessonId, userId, item.etag ?? null],
          );
        });
        pulled += 1;
        propagated.push({ groupId: mapped.groupId, lessonId: mapped.lessonId });
      }

      await db.query(
        'UPDATE google_calendars SET sync_token = COALESCE($2, sync_token), last_synced_at = now() WHERE user_id = $1',
        [userId, result.nextSyncToken],
      );

      for (const change of propagated) {
        await pushLessonsForGroup(change.groupId, [change.lessonId], { excludeUserId: userId });
      }

      return { pulled, propagated };
    }));
  }

  // 수동/초기 양방향 동기화: 먼저 Google 변경을 가져오고(Pull), 이어서 TutorLog 수업을 올린다(Push).
  async function syncUser(userId, role) {
    if (!isConfigured()) throw new UserError(503, 'Google 캘린더 설정(.env)이 아직 완료되지 않았어요.');
    const conn = await getConnection(userId);
    if (!conn) throw new UserError(400, '먼저 Google 캘린더를 연결해 주세요.');
    if (conn.status !== 'connected') throw new UserError(409, 'Google 캘린더 인증이 만료되었어요. 다시 연결해 주세요.');

    const pullResult = await pullLessonsForUser(userId, role);
    const pushed = await pushLessonsForUser(userId);
    const updated = await getConnection(userId);
    return {
      pulled: pullResult?.pulled ?? 0,
      pushed: pushed ?? 0,
      lastSyncedAt: updated?.lastSyncedAt ?? null,
    };
  }

  // 달력 화면에 함께 표시할 내 Google 일정. 기본 캘린더는 바쁜 시간만, TutorLog 캘린더는 수업이 아닌 일정을 보여 준다.
  async function listGoogleEventsForRange(userId, from, to) {
    if (!isConfigured()) return [];
    try {
      const result = await withConnection(userId, async (conn, refreshToken) => {
        const range = { timeMin: from.toISOString(), timeMax: to.toISOString() };
        const [events, busy, { rows }] = await Promise.all([
          calendarClient.listRangeEvents(refreshToken, conn.calendarId, range),
          calendarClient.queryFreeBusy(refreshToken, range),
          db.query('SELECT google_event_id FROM google_events WHERE user_id = $1', [userId]),
        ]);
        const mappedIds = new Set(rows.map((r) => r.google_event_id));
        return [
          ...busyToEvents(busy),
          ...events
            .filter((item) => !mappedIds.has(item.id) && !item?.extendedProperties?.private?.tutorlogLessonId)
            .map(formatGoogleEventForUi)
            .filter(Boolean),
        ];
      });
      return result ?? [];
    } catch (error) {
      console.error(`Google 일정 조회 실패(user=${userId}):`, error.message);
      return [];
    }
  }

  // 일정 조율(가능 시간 계산)에 연결된 사용자들의 Google 바쁜 시간을 합친다.
  async function findExternalBusy(people, from, to, movingLesson = null) {
    if (!isConfigured() || !people?.length) return [];
    const userIds = people.map((p) => p.id);
    const { rows: connections } = await db.query(
      `SELECT gc.user_id AS "userId", gc.calendar_id AS "calendarId", gc.refresh_token_enc AS "refreshTokenEnc"
       FROM google_calendars gc JOIN users u ON u.id = gc.user_id AND u.google_calendar_id = gc.calendar_id
       WHERE gc.user_id = ANY($1::bigint[]) AND gc.status = 'connected' AND gc.pull_enabled = true`,
      [userIds],
    );
    if (!connections.length) return [];

    const movingExclude = movingLesson
      ? { start: koreaTime(movingLesson.date, movingLesson.start), end: koreaTime(movingLesson.date, movingLesson.end) }
      : null;

    const found = await Promise.all(connections.map(async (conn) => {
      try {
        const refreshToken = cipher.decrypt(conn.refreshTokenEnc);
        const range = { timeMin: from.toISOString(), timeMax: to.toISOString() };
        const [personal, tutorLog] = (await Promise.all([
          calendarClient.queryFreeBusy(refreshToken, range),
          calendarClient.queryFreeBusy(refreshToken, { ...range, calendarId: conn.calendarId }),
        ])).map((ranges) => ranges
          .map((r) => ({ userId: conn.userId, start: new Date(r.start), end: new Date(r.end) }))
          .filter((r) => !Number.isNaN(r.start.getTime()) && !Number.isNaN(r.end.getTime()) && r.end > r.start));
        // 옮기려는 수업은 TutorLog 캘린더에만 있다
        return [...personal, ...subtractInterval(tutorLog, movingExclude)];
      } catch (error) {
        if (error instanceof GoogleApiError && error.reconnect) await markReconnectNeeded(conn.userId);
        console.error(`Google freeBusy 조회 실패(user=${conn.userId}):`, error.message);
        return [];
      }
    }));
    return found.flat();
  }

  return {
    isConfigured,
    getConnection,
    connect,
    pushLessonsForUser,
    pushLessonsForGroup,
    deleteMappedEvents,
    pullLessonsForUser,
    syncUser,
    listGoogleEventsForRange,
    findExternalBusy,
  };
}

export function calendarRoutes({ db, google, calendarClient, cipher, baseUrl, calendarSync }) {
  const router = express.Router();
  const anyone = requireRole('teacher', 'student', 'parent');
  const cookie = { httpOnly: true, sameSite: 'lax', secure: baseUrl.startsWith('https://'), path: '/' };

  // 1. Google Calendar 권한 요청 시작
  router.get('/auth/google/calendar', (req, res) => {
    if (!req.user) return res.redirect('/login');
    const next = Object.hasOwn(NEXT, req.query.next ?? '') ? req.query.next : null;
    if (!calendarSync.isConfigured()) return res.redirect(next ? NEXT[next] : '/calendar?calendar_error=not_ready');
    const state = `cal_${randomText()}`;
    res.cookie('calendar_oauth', JSON.stringify({ state, userId: req.user.id, next }), { ...cookie, maxAge: 10 * 60 * 1000 });
    res.redirect(google.getCalendarAuthUrl({ state, loginHint: req.user.email }));
  });

  // 2. Google Calendar 권한 동의 후 돌아오는 처리 (기존 /auth/google/callback 을 공유)
  const handleCalendarCallback = async (req, res) => {
    if (!req.user) return res.redirect('/login');
    let saved = {};
    try { saved = JSON.parse(readCookie(req, 'calendar_oauth')) ?? {}; } catch { /* 무시 */ }
    res.clearCookie('calendar_oauth', cookie);
    // 가입하면서 연결했으면 결과와 상관없이 가입 다음 화면으로 간다. 연결 상태는 캘린더 화면에서 볼 수 있다.
    const leave = (to) => res.redirect(Object.hasOwn(NEXT, saved.next ?? '') ? NEXT[saved.next] : to);

    if (!saved.state || saved.state !== req.query.state || String(saved.userId) !== String(req.user.id) || typeof req.query.code !== 'string') {
      return leave('/calendar?calendar_error=oauth');
    }

    try {
      const { refreshToken, allowed = true } = await google.exchangeCalendarCode({ code: req.query.code });
      if (!allowed) return leave('/calendar?calendar_error=scope');
      const existing = await calendarSync.getConnection(req.user.id);
      const tokenEnc = refreshToken ? cipher.encrypt(refreshToken) : existing?.refreshTokenEnc;
      if (!tokenEnc) return leave('/calendar?calendar_error=no_token');

      await calendarSync.connect(req.user.id, tokenEnc);

      try {
        await calendarSync.syncUser(req.user.id, req.user.role);
      } catch (error) {
        console.error('초기 캘린더 동기화 실패:', error.message);
        return leave('/calendar?calendar_synced=connected_only');
      }
      leave('/calendar?calendar_synced=ok');
    } catch (error) {
      console.error('Google 캘린더 연결 실패:', error.message);
      leave('/calendar?calendar_error=oauth');
    }
  };

  router.get('/auth/google/callback', (req, res, next) => {
    if (!String(req.query.state ?? '').startsWith('cal_')) return next();
    return handleCalendarCallback(req, res);
  });
  router.get('/auth/google/calendar/callback', handleCalendarCallback);

  // 연결 상태
  router.get('/api/calendar/status', anyone, async (req, res) => {
    const configured = calendarSync.isConfigured();
    const conn = await calendarSync.getConnection(req.user.id);
    if (!conn) {
      return res.json({ configured, connected: false, status: 'disconnected' });
    }
    res.json({
      configured,
      connected: true,
      status: conn.status,
      pushEnabled: conn.pushEnabled,
      pullEnabled: conn.pullEnabled,
      lastSyncedAt: conn.lastSyncedAt,
    });
  });

  // 동기화 설정 변경 (자동 내보내기 / 가져오기)
  router.put('/api/calendar/settings', anyone, async (req, res) => {
    const conn = await calendarSync.getConnection(req.user.id);
    if (!conn) throw new UserError(400, '먼저 Google 캘린더를 연결해 주세요.');
    const pushEnabled = typeof req.body?.pushEnabled === 'boolean' ? req.body.pushEnabled : conn.pushEnabled;
    const pullEnabled = typeof req.body?.pullEnabled === 'boolean' ? req.body.pullEnabled : conn.pullEnabled;
    await db.query(
      'UPDATE google_calendars SET push_enabled = $2, pull_enabled = $3 WHERE user_id = $1',
      [req.user.id, pushEnabled, pullEnabled],
    );
    res.json({ ok: true, pushEnabled, pullEnabled });
  });

  // 지금 양방향 동기화 실행
  router.post('/api/calendar/sync', anyone, async (req, res) => {
    try {
      res.json({ ok: true, ...await calendarSync.syncUser(req.user.id, req.user.role) });
    } catch (error) {
      if (!(error instanceof GoogleApiError)) throw error;
      console.error('Google 캘린더 동기화 실패:', error.message);
      throw new UserError(502, error.code === 'accessNotConfigured'
        ? 'Google Cloud에서 Google Calendar API를 사용으로 바꿔 주세요. 방법은 docs/setup.md에 있어요.'
        : 'Google 캘린더와 동기화하지 못했어요. 잠시 뒤에 다시 눌러 주세요.');
    }
  });

  // 기간 안의 개인 Google Calendar 일정 (TutorLog 수업과 겹치지 않는 항목)
  router.get('/api/calendar/google-events', anyone, async (req, res) => {
    const from = koreaTime(readDate(req.query.from), '00:00');
    const to = new Date(koreaTime(readDate(req.query.to), '00:00').getTime() + DAY);
    if (to <= from || to - from > 70 * DAY) throw new UserError(400, '기간은 70일까지 볼 수 있어요.');
    const events = await calendarSync.listGoogleEventsForRange(req.user.id, from, to);
    res.json(events);
  });

  // Google Calendar 연결 해제
  router.delete('/api/calendar/connection', anyone, async (req, res) => {
    const conn = await calendarSync.getConnection(req.user.id);
    if (conn && calendarSync.isConfigured()) {
      try {
        await google.revokeToken(cipher.decrypt(conn.refreshTokenEnc));
      } catch {
        // 토큰 취소 실패는 무시하고 로컬 연결을 정리한다.
      }
    }
    await db.transaction(async (tx) => {
      await tx.query('DELETE FROM google_events WHERE user_id = $1', [req.user.id]);
      await tx.query('DELETE FROM google_calendars WHERE user_id = $1', [req.user.id]);
    });
    res.json({ ok: true });
  });

  return router;
}
