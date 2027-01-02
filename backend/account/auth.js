// 가입, 로그인, 로그아웃과 "지금 누가 로그인했는지"를 다루는 파일.
import express from 'express';
import { createHash, randomBytes } from 'node:crypto';
import { tellWaiting } from './consents.js';
import { UserError } from '../common/errors.js';

const ROLES = { teacher: '교사', student: '학생', parent: '학부모' };
const SESSION_DAYS = 14;
const DAY = 24 * 60 * 60 * 1000;

const randomText = () => randomBytes(32).toString('base64url');
const hash = (text) => createHash('sha256').update(text).digest('hex');

function readCookie(req, name) {
  for (const part of (req.headers.cookie ?? '').split(';')) {
    const [key, value] = part.trim().split('=');
    if (key === name) {
      try { return decodeURIComponent(value); } catch { return undefined; }
    }
  }
}

// 화면 하나가 요청을 여러 개 보내도 누구인지는 데이터베이스에 한 번만 묻는다. 30초 동안 기억한다.
const KEEP = 30 * 1000;
const known = new Map(); // 쿠키의 해시 -> { user: 찾는 중이거나 찾은 사람, id }

function findUser(db, tokenHash) {
  const saved = known.get(tokenHash);
  if (saved) return saved.user;
  const entry = { id: null };
  const forget = () => { if (known.get(tokenHash) === entry) known.delete(tokenHash); };
  entry.user = db.query(
    `SELECT u.id, u.name, u.role, u.email, u.photo_url
     FROM sessions s JOIN users u ON u.id = s.user_id
     WHERE s.token_hash = $1 AND s.expires_at > now()`,
    [tokenHash],
  ).then(({ rows }) => {
    if (rows[0]) entry.id = rows[0].id;
    else forget();
    return rows[0];
  }).catch((error) => { forget(); throw error; });
  known.set(tokenHash, entry);
  setTimeout(forget, KEEP).unref();
  return entry.user;
}

// 이름이나 사진을 바꾸거나 탈퇴하면 부른다. 다음 요청 때 데이터베이스에서 새로 찾는다.
export function forgetUser(userId) {
  for (const [tokenHash, { id }] of known) if (id === null || id === userId) known.delete(tokenHash);
}

// 모든 요청에서 쿠키를 보고 req.user를 채운다. 로그인하지 않았으면 비어 있다.
export function loadUser(db) {
  return async (req, res, next) => {
    const token = readCookie(req, 'session');
    if (token) req.user = await findUser(db, hash(token));
    next();
  };
}

// 정해진 역할만 쓸 수 있게 막는다. 예: requireRole('teacher')
export function requireRole(...roles) {
  return (req, res, next) => {
    if (!req.user) throw new UserError(401, '먼저 로그인해 주세요.');
    if (!roles.includes(req.user.role)) throw new UserError(403, '이 기능을 쓸 수 없는 역할이에요.');
    next();
  };
}

export function authRoutes({ db, google, baseUrl }) {
  const router = express.Router();
  // JavaScript로 읽을 수 없고, 다른 사이트가 보낸 요청에는 붙지 않는 쿠키
  const cookie = { httpOnly: true, sameSite: 'lax', secure: baseUrl.startsWith('https://'), path: '/' };

  // 1. Google 버튼을 누르면 Google 로그인 화면으로 보낸다.
  router.get('/auth/google', (req, res) => {
    const mode = req.query.mode === 'signup' ? 'signup' : 'login';
    const page = mode === 'signup' ? '/' : '/login';
    const role = Object.hasOwn(ROLES, req.query.role) ? req.query.role : null;
    const name = String(req.query.name ?? '').trim();

    if (!google) return res.redirect(`${page}?error=not_ready`);
    if (!role || (mode === 'signup' && (!name || name.length > 30))) return res.redirect(`${page}?error=input`);

    const state = randomText();
    const nonce = randomText();
    res.cookie('oauth', JSON.stringify({ state, nonce, mode, role, name, calendar: mode === 'signup' && req.query.calendar === 'on' }), { ...cookie, maxAge: 10 * 60 * 1000 });
    res.redirect(google.getLoginUrl({ state, nonce }));
  });

  // 2. Google에서 로그인을 마치면 이 주소로 돌아온다.
  router.get('/auth/google/callback', async (req, res) => {
    let saved = {};
    try { saved = JSON.parse(readCookie(req, 'oauth')) ?? {}; } catch { /* 쿠키가 없거나 깨짐 */ }
    res.clearCookie('oauth', cookie);
    const page = saved.mode === 'signup' ? '/' : '/login';

    // 내가 시작한 로그인이 맞는지 확인한다.
    if (!saved.state || saved.state !== req.query.state || typeof req.query.code !== 'string') {
      return res.redirect(`${page}?error=google`);
    }

    let profile;
    try {
      profile = await google.getProfile({ code: req.query.code, nonce: saved.nonce });
    } catch (error) {
      console.error('Google 로그인 실패:', error.message);
      return res.redirect(`${page}?error=google`);
    }

    const find = () => db.query('SELECT id, role, email FROM users WHERE google_id = $1', [profile.googleId]);
    let user = (await find()).rows[0];
    const isNew = !user;

    if (!user) {
      if (saved.mode !== 'signup') return res.redirect('/?error=not_joined');
      const added = await db.query(
        `INSERT INTO users (google_id, email, name, role, photo_url) VALUES ($1, $2, $3, $4, $5)
         ON CONFLICT DO NOTHING RETURNING id, role, email`,
        [profile.googleId, profile.email, saved.name, saved.role, profile.photoUrl],
      );
      user = added.rows[0] ?? (await find()).rows[0];
      if (!user) return res.redirect('/?error=email_used');
    }
    // 이미 가입한 계정은 가입할 때 고른 역할로만 들어올 수 있다.
    if (user.role !== saved.role) return res.redirect(`/login?error=role_${user.role}`);

    const token = randomText();
    await db.query('DELETE FROM sessions WHERE expires_at < now()');
    await db.query('INSERT INTO sessions (token_hash, user_id, expires_at) VALUES ($1, $2, $3)', [
      hash(token), user.id, new Date(Date.now() + SESSION_DAYS * DAY),
    ]);
    res.cookie('session', token, { ...cookie, maxAge: SESSION_DAYS * DAY });

    // 학생과 학부모는 참여한 그룹이 없으면 초대 코드부터 넣는다. 보관된 그룹만 있으면 홈에서 볼 수 있다.
    const joined = await db.query('SELECT 1 FROM group_members WHERE user_id = $1 AND revoked_at IS NULL LIMIT 1', [user.id]);
    // 자녀의 동의 요청이 와 있는 학부모는 코드 대신 알림부터 본다.
    const waiting = await tellWaiting(db, user, isNew);
    const next = user.role === 'teacher' || joined.rowCount ? 'home' : waiting ? 'notifications' : 'invite';
    res.redirect(isNew && saved.calendar ? `/auth/google/calendar?next=${next}` : `/${next}`);
  });

  router.get('/api/me', requireRole('teacher', 'student', 'parent'), async (req, res) => {
    const { id, name, role, email, photo_url: photoUrl } = req.user;
    const { rows } = await db.query('SELECT 1 FROM notifications WHERE user_id = $1 AND read_at IS NULL LIMIT 1', [id]);
    res.json({ name, role, email, photoUrl, unread: rows.length > 0 });
  });

  router.post('/api/logout', async (req, res) => {
    const token = readCookie(req, 'session');
    if (token) {
      await db.query('DELETE FROM sessions WHERE token_hash = $1', [hash(token)]);
      known.delete(hash(token));
    }
    res.clearCookie('session', cookie);
    res.json({ ok: true });
  });

  return router;
}
