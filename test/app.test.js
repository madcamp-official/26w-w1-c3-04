// npm test 로 실행한다. 가짜 Google과 연습용 데이터베이스로 실제 흐름을 확인한다.
// TEST_DATABASE_URL의 테이블은 전부 지우고 새로 만드니, 진짜 데이터베이스를 넣으면 안 된다.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createApp } from '../backend/app.js';
import { busyToEvents, formatGoogleEventForUi, lessonToGoogleEvent, parseGoogleEventPeriod, subtractInterval } from '../backend/schedule/calendar.js';
import { hasCalendarScopes } from '../backend/schedule/google.js';
import { createCipher } from '../backend/common/crypto.js';
import { createDb } from '../backend/common/db.js';
import { updateDb } from '../database/update.js';

const testUrl = process.env.TEST_DATABASE_URL;
if (testUrl && !new URL(testUrl).pathname.endsWith('_test')) {
  throw new Error('TEST_DATABASE_URL의 데이터베이스 이름은 _test로 끝나야 해요.');
}
const skip = testUrl ? false : 'TEST_DATABASE_URL이 없어서 건너뜀';

let server, url, db;

// 로그인 코드(code)를 그대로 Google 계정 번호로 쓰는 가짜 Google
const fakeCalendars = new Map(); // `${refreshToken}:${calendarId}` -> Map<eventId, event>
let fakeEventSeq = 0;

function fakeStore(refreshToken, calendarId = 'primary') {
  const key = `${refreshToken}:${calendarId}`;
  const store = fakeCalendars.get(key) ?? new Map();
  fakeCalendars.set(key, store);
  return store;
}

const google = {
  getLoginUrl: ({ state }) => `https://google.test/?state=${state}`,
  getProfile: async ({ code }) => {
    if (code === 'bad') throw new Error('가짜 오류');
    return { googleId: code, email: `${code}@example.com`, photoUrl: null };
  },
  getCalendarAuthUrl: ({ state }) => `https://google.test/calendar?state=${state}`,
  exchangeCalendarCode: async ({ code }) => ({ refreshToken: `refresh-${code}`, accessToken: `access-${code}` }),
  revokeToken: async () => {},
};

const calendarClient = {
  async createCalendar(refreshToken) {
    const id = `tutorlog-${refreshToken}-${++fakeEventSeq}`;
    fakeStore(refreshToken, id);
    return id;
  },
  async hasCalendar(refreshToken, calendarId) {
    return fakeCalendars.has(`${refreshToken}:${calendarId}`);
  },
  async createEvent(refreshToken, calendarId, body) {
    const store = fakeStore(refreshToken, calendarId);
    const id = `g-evt-${++fakeEventSeq}`;
    const saved = { id, etag: `"etag-${fakeEventSeq}-1"`, status: 'confirmed', ...body };
    store.set(id, saved);
    return saved;
  },
  async updateEvent(refreshToken, calendarId, eventId, body) {
    const store = fakeStore(refreshToken, calendarId);
    const prev = store.get(eventId) ?? { id: eventId };
    const saved = { ...prev, ...body, id: eventId, etag: `"etag-${eventId}-${Date.now()}-${++fakeEventSeq}"`, status: 'confirmed' };
    store.set(eventId, saved);
    return saved;
  },
  async deleteEvent(refreshToken, calendarId, eventId) {
    const store = fakeStore(refreshToken, calendarId);
    if (store.has(eventId)) store.set(eventId, { id: eventId, status: 'cancelled', etag: `"etag-del-${++fakeEventSeq}"` });
  },
  async listChanges(refreshToken, calendarId) {
    const store = fakeStore(refreshToken, calendarId);
    return { items: [...store.values()], nextSyncToken: `sync-${++fakeEventSeq}` };
  },
  async listRangeEvents(refreshToken, calendarId, { timeMin, timeMax }) {
    const store = fakeStore(refreshToken, calendarId);
    const min = new Date(timeMin);
    const max = new Date(timeMax);
    return [...store.values()].filter((ev) => {
      if (ev.status === 'cancelled') return false;
      const start = new Date(ev.start?.dateTime ?? `${ev.start?.date}T00:00:00+09:00`);
      return start >= min && start < max;
    });
  },
  async queryFreeBusy(refreshToken, { calendarId = 'primary', timeMin, timeMax }) {
    const events = await this.listRangeEvents(refreshToken, calendarId, { timeMin, timeMax });
    return events
      .filter((ev) => ev.start?.dateTime && ev.end?.dateTime)
      .map((ev) => ({ start: ev.start.dateTime, end: ev.end.dateTime }));
  },
};

const cipher = createCipher('0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef');

before(async () => {
  if (testUrl) {
    db = createDb(testUrl);
    await db.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public;');
    await db.query(await readFile(new URL('../database/schema.sql', import.meta.url), 'utf8'));
  }
  server = createApp({ db, google, calendarClient, cipher, baseUrl: 'http://localhost' }).listen(0);
  await new Promise((resolve) => server.once('listening', resolve));
  url = `http://localhost:${server.address().port}`;
});
after(async () => {
  server.close();
  await db?.end();
});

const cookieOf = (res, name) => res.headers.getSetCookie().find((c) => c.startsWith(`${name}=`))?.split(';')[0];

// Google 로그인을 끝까지 해 보고, 도착한 주소와 로그인 쿠키를 돌려준다.
async function signIn(account, role, mode = 'signup', name = account) {
  const start = await fetch(`${url}/auth/google?${new URLSearchParams({ mode, role, name })}`, { redirect: 'manual' });
  const state = new URL(start.headers.get('location')).searchParams.get('state');
  const end = await fetch(`${url}/auth/google/callback?state=${state}&code=${account}`, {
    redirect: 'manual', headers: { cookie: cookieOf(start, 'oauth') },
  });
  return { to: end.headers.get('location'), cookie: cookieOf(end, 'session') };
}

async function api(user, method, path, body) {
  const res = await fetch(`${url}/api${path}`, {
    method,
    headers: { ...(user && { cookie: user.cookie }), ...(body && { 'content-type': 'application/json' }) },
    body: body && JSON.stringify(body),
  });
  return { status: res.status, data: await res.json() };
}

// 수업을 저장하면 Google에는 답을 보낸 뒤에 이어서 저장한다. 그 일이 끝날 때까지 2초 안에서 기다린다.
async function soon(check) {
  for (let i = 0; i < 200 && !check(); i += 1) await new Promise((resolve) => setTimeout(resolve, 10));
  assert.ok(check(), `Google에 저장되지 않았어요: ${check}`);
}

const math = {
  name: '고2 수학', subject: '수학', schoolLevel: 'high', color: '#2563EB',
  times: [{ weekday: 2, start: '17:00', end: '18:30' }, { weekday: 4, start: '17:00', end: '18:30' }],
  place: { type: 'offline', name: '한빛 스터디카페 2층' },
};

test('화면이 열리고 없는 주소는 404로 답한다', async () => {
  assert.deepEqual(await (await fetch(`${url}/api/health`)).json(), { ok: true });
  assert.match(await (await fetch(url)).text(), /<h1>회원가입<\/h1>/);
  assert.match(await (await fetch(`${url}/login`)).text(), /<h1>로그인<\/h1>/);
  // Google 앱 공개에 필요한 두 화면은 로그인 없이 열리고, 첫 화면에서 갈 수 있어야 한다.
  const first = await (await fetch(url)).text();
  for (const [path, title] of [['/privacy', '개인정보처리방침'], ['/terms', '서비스 약관']]) {
    assert.ok(first.includes(`href="${path}"`));
    assert.ok((await (await fetch(url + path)).text()).includes(`<h1>${title}</h1>`));
  }
  assert.match(await (await fetch(`${url}/calendar`)).text(), /href="\/auth\/google\/calendar"/);
  assert.match(await (await fetch(`${url}/home`)).text(), /id="home-google-sync"/);
  assert.equal((await api(null, 'GET', '/calendar/status')).status, 401);
  assert.equal((await api(null, 'POST', '/calendar/sync')).status, 401);
  assert.equal((await fetch(`${url}/auth/google/calendar`, { redirect: 'manual' })).headers.get('location'), '/login');
});

test('배포한 서버는 CSS와 JavaScript를 버전이 붙은 주소로 주고 브라우저가 기억하게 한다', async () => {
  const deployed = createApp({ db: null, google, baseUrl: 'https://tutorlog.test' }).listen(0);
  await new Promise((resolve) => deployed.once('listening', resolve));
  const at = `http://localhost:${deployed.address().port}`;
  try {
    for (const page of ['/', '/login', '/calendar']) {
      const html = await (await fetch(at + page)).text();
      const files = [...html.matchAll(/(?:src|href)="(\/[^"]+\.(?:js|css|svg))"/g)].map((found) => found[1]);
      assert.ok(files.length >= 3);
      for (const file of files) {
        const res = await fetch(at + file);
        assert.equal(res.status, 200, file);
        assert.match(res.headers.get('cache-control'), /max-age=31536000, immutable/, file);
      }
    }
    // 예전 버전의 주소도 열리지만 기억하지는 않는다
    const old = await fetch(`${at}/v/old/common/common.js`);
    assert.equal(old.status, 200);
    assert.match(old.headers.get('cache-control'), /max-age=0/);
  } finally {
    deployed.close();
  }
  // 내 컴퓨터에서는 고친 것이 바로 보이도록 원래 주소를 쓴다
  assert.match(await (await fetch(`${url}/login`)).text(), /href="\/common\/style.css"/);
});

test('토큰 암호화와 Google 캘린더 변환 도우미가 올바르게 동작한다', () => {
  const c1 = createCipher('0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef');
  const c2 = createCipher('passphrase-key');
  const encA = c1.encrypt('my-refresh-token');
  const encB = c1.encrypt('my-refresh-token');
  assert.notEqual(encA, 'my-refresh-token');
  assert.notEqual(encA, encB);
  assert.equal(c1.decrypt(encA), 'my-refresh-token');
  assert.equal(c2.decrypt(c2.encrypt('hello')), 'hello');
  assert.throws(() => c1.decrypt(`${encA}tampered`));

  const ev = lessonToGoogleEvent({
    id: 42, groupName: '고2 수학', subject: '수학', status: 'scheduled',
    startsAt: '2090-01-10T17:00:00+09:00', endsAt: '2090-01-10T18:30:00+09:00',
    placeType: 'offline', placeName: '스터디카페', placeGuide: '2층', sharedNote: '미적분',
  });
  assert.equal(ev.summary, '[TutorLog] 고2 수학');
  assert.equal(ev.extendedProperties.private.tutorlogLessonId, '42');

  const period = parseGoogleEventPeriod(ev);
  assert.equal((period.end - period.start) / 60000, 90);
  assert.equal(parseGoogleEventPeriod({ start: { date: '2090-01-10' }, end: { date: '2090-01-11' } }), null);

  const uiTimed = formatGoogleEventForUi({
    id: 'g1', summary: '치과',
    start: { dateTime: '2090-01-10T14:00:00+09:00' },
    end: { dateTime: '2090-01-10T15:30:00+09:00' },
  });
  assert.deepEqual([uiTimed.date, uiTimed.start, uiTimed.end, uiTimed.allDay], ['2090-01-10', '14:00', '15:30', false]);

  const busy = subtractInterval(
    [{ userId: 1, start: new Date('2090-01-10T14:00:00+09:00'), end: new Date('2090-01-10T18:00:00+09:00') }],
    { start: new Date('2090-01-10T15:00:00+09:00'), end: new Date('2090-01-10T16:30:00+09:00') },
  );
  assert.equal(busy.length, 2);
  // 바쁜 시간은 제목 없이 "개인 일정"으로 보이고, 자정을 넘기면 날마다 나뉜다
  const blocks = busyToEvents([
    { start: '2090-01-10T05:00:00Z', end: '2090-01-10T06:00:00Z' },
    { start: '2090-01-11T22:00:00+09:00', end: '2090-01-13T00:00:00+09:00' },
  ]);
  assert.deepEqual(blocks.map((b) => [b.title, b.date, b.start, b.end, b.allDay]), [
    ['개인 일정', '2090-01-10', '14:00', '15:00', false],
    ['개인 일정', '2090-01-11', '22:00', '23:59', false],
    ['개인 일정', '2090-01-12', '00:00', '23:59', true],
  ]);
});

test('캘린더 권한을 모두 허용했는지 확인한다', () => {
  const scope = (...names) => names.map((name) => `https://www.googleapis.com/auth/${name}`).join(' ');
  assert.equal(hasCalendarScopes(scope('calendar.app.created', 'calendar.freebusy')), true);
  assert.equal(hasCalendarScopes(scope('calendar.freebusy')), false);
  assert.equal(hasCalendarScopes(scope('calendar.app.created')), false);
});

test('가입과 로그인', { skip }, async () => {
  assert.equal((await fetch(`${url}/nothing`)).status, 404);
  assert.equal((await signIn('new', 'teacher', 'login')).to, '/?error=not_joined');

  const teacher = await signIn('auth-teacher', 'teacher');
  assert.equal(teacher.to, '/home');
  assert.equal((await api(teacher, 'GET', '/me')).data.role, 'teacher');
  assert.equal((await signIn('auth-teacher', 'teacher', 'login')).to, '/home');
  assert.equal((await signIn('auth-teacher', 'student', 'login')).to, '/login?error=role_teacher');
  assert.equal((await signIn('auth-student', 'student')).to, '/invite');
  assert.equal((await signIn('bad', 'student')).to, '/?error=google');

  // 시작하지 않은 로그인은 받지 않는다
  const forged = await fetch(`${url}/auth/google/callback?state=x&code=auth-teacher`, { redirect: 'manual' });
  assert.equal(forged.headers.get('location'), '/login?error=google');

  // 누구인지를 잠깐 기억하더라도, 이름을 바꾸면 다음 요청부터 새 이름이다
  assert.equal((await api(teacher, 'PUT', '/profile', { name: '새 이름' })).status, 200);
  assert.equal((await api(teacher, 'GET', '/me')).data.name, '새 이름');

  await api(teacher, 'POST', '/logout');
  assert.equal((await api(teacher, 'GET', '/me')).status, 401);
});

test('초대 코드로 학생과 학부모가 참여한다', { skip }, async () => {
  const teacher = await signIn('t1', 'teacher', 'signup', '한지우');
  const student = await signIn('s1', 'student', 'signup', '김민수');
  const parent = await signIn('p1', 'parent', 'signup', '김현정');

  const made = await api(teacher, 'POST', '/groups', math);
  assert.equal(made.status, 201);
  assert.match(made.data.studentCode, /^MATH-/);
  const code = made.data.studentCode;

  assert.equal((await api(parent, 'GET', `/invites/${code}`)).status, 403);
  assert.equal((await api(student, 'GET', '/invites/MATH-000000')).status, 404);
  assert.equal((await api(student, 'GET', `/invites/${code.toLowerCase()}`)).data.teacher, '한지우');
  assert.equal((await api(student, 'POST', `/invites/${code}/join`)).status, 200);

  let [group] = (await api(teacher, 'GET', '/groups')).data;
  const parentCode = group.students[0].parentCode.code;
  assert.equal(group.students[0].parentJoined, false);

  // 같은 코드를 다시 넣어도 학부모 코드는 그대로다
  await api(student, 'POST', `/invites/${code}/join`);
  [group] = (await api(teacher, 'GET', '/groups')).data;
  assert.equal(group.students[0].parentCode.code, parentCode);

  assert.equal((await api(parent, 'GET', `/invites/${parentCode}`)).data.child, '김민수');
  assert.equal((await api(parent, 'POST', `/invites/${parentCode}/join`)).status, 200);
  [group] = (await api(teacher, 'GET', '/groups')).data;
  assert.equal(group.students[0].parentJoined, true);
  assert.equal((await signIn('p1', 'parent', 'login')).to, '/home');

  // 학생과 학부모는 초대 코드와 명단을 볼 수 없다
  for (const user of [student, parent]) {
    const [seen] = (await api(user, 'GET', '/groups')).data;
    assert.equal(seen.name, '고2 수학');
    assert.equal('studentCode' in seen || 'students' in seen, false);
  }

  // 내보내면 학부모도 함께 나가고 예전 코드는 못 쓴다
  assert.equal((await api(teacher, 'DELETE', `/groups/${group.id}/students/${group.students[0].id}`)).status, 200);
  assert.deepEqual((await api(student, 'GET', '/groups')).data, []);
  assert.deepEqual((await api(parent, 'GET', '/groups')).data, []);
  assert.equal((await api(student, 'GET', `/invites/${code}`)).status, 404);
  assert.equal((await api(parent, 'GET', `/invites/${parentCode}`)).status, 404);

  // 새 코드를 받으면 다시 들어올 수 있다
  const [after] = (await api(teacher, 'GET', '/groups')).data;
  assert.equal((await api(student, 'POST', `/invites/${after.studentCode.code}/join`)).status, 200);
});

test('초등학생 이하 그룹은 학부모가 동의해야 참여한다', { skip }, async () => {
  const teacher = await signIn('ct', 'teacher', 'signup', '한지우');
  const student = await signIn('cs', 'student', 'signup', '김하늘');
  const other = await signIn('co', 'parent');
  const { data } = await api(teacher, 'POST', '/groups', { ...math, name: '초등 국어', schoolLevel: 'elementary' });
  const invite = `/invites/${data.studentCode}`;
  const ask = (email) => api(student, 'POST', `${invite}/consent`, { email });

  assert.equal((await api(student, 'GET', invite)).data.needsConsent, true);
  assert.equal((await api(student, 'POST', `${invite}/join`)).status, 403);
  for (const wrong of ['', 'abc', 'cs@example.com']) assert.equal((await ask(wrong)).status, 400);

  // 학부모가 아직 가입하지 않았어도 요청할 수 있고, 가입하면 알림부터 본다
  assert.equal((await ask('CP@example.com')).status, 200);
  assert.equal((await api(student, 'GET', '/consents/mine')).data.waiting.email, 'cp@example.com');
  const parent = await signIn('cp', 'parent', 'signup', '김현정');
  assert.equal(parent.to, '/notifications');
  await ask('cp@example.com'); // 같은 요청은 알림을 또 보내지 않는다
  const notices = (await api(parent, 'GET', '/notifications')).data;
  assert.equal(notices.length, 1);
  const { studentId } = notices[0].consent;

  // 요청받은 학부모만, 체크한 다음에만 승인할 수 있다
  assert.equal((await api(other, 'POST', `/consents/${studentId}/approve`, { agreed: true })).status, 404);
  assert.equal((await api(student, 'POST', `/consents/${studentId}/approve`, { agreed: true })).status, 403);
  assert.equal((await api(parent, 'POST', `/consents/${studentId}/approve`, { agreed: false })).status, 400);
  assert.deepEqual((await api(student, 'GET', '/groups')).data, []);

  // 거절하면 참여하지 못하고, 다시 요청할 수 있다. 가입한 학부모에게는 바로 알림이 간다
  assert.equal((await api(parent, 'POST', `/consents/${studentId}/decline`)).status, 200);
  assert.equal((await api(student, 'GET', '/consents/mine')).data.waiting, null);
  await ask('cp@example.com');
  assert.equal((await api(parent, 'GET', '/notifications')).data.length, 2);
  assert.equal((await api(parent, 'POST', `/consents/${studentId}/approve`, { agreed: true })).status, 200);
  assert.equal((await api(parent, 'POST', `/consents/${studentId}/approve`, { agreed: true })).status, 404);

  const [group] = (await api(teacher, 'GET', '/groups')).data;
  assert.deepEqual(group.students.map((s) => [s.name, s.parentJoined]), [['김하늘', true]]);
  for (const user of [student, parent]) assert.equal((await api(user, 'GET', '/groups')).data[0].name, '초등 국어');

  // 한 번 동의받은 학생은 다음 초등학생 이하 그룹에 바로 참여한다
  const next = (await api(teacher, 'POST', '/groups', { ...math, schoolLevel: 'elementary' })).data;
  assert.equal((await api(student, 'GET', `/invites/${next.studentCode}`)).data.needsConsent, false);
  assert.equal((await api(student, 'POST', `/invites/${next.studentCode}/join`)).status, 200);
});

test('보관한 그룹은 모두에게 보관된 수업으로 보이고, 교사가 다시 추가한다', { skip }, async () => {
  const { teacher, student, parent, groupId } = await makeClass('arch');
  const other = await signIn('arch-other', 'teacher');
  const lesson = { groupId, date: '2030-01-08', start: '17:00', end: '18:30', place: null };
  assert.equal((await api(teacher, 'POST', '/lessons', lesson)).status, 201);
  const lessons = async (user) => (await api(user, 'GET', '/lessons?from=2030-01-07&to=2030-01-13')).data.length;

  assert.equal((await api(teacher, 'POST', `/groups/${groupId}/restore`)).status, 404); // 보관하지 않은 그룹
  await api(teacher, 'POST', `/groups/${groupId}/archive`);
  for (const user of [teacher, student, parent]) {
    assert.deepEqual((await api(user, 'GET', '/groups')).data, []);
    assert.equal(await lessons(user), 0);
    const [group] = (await api(user, 'GET', '/groups/archived')).data;
    assert.equal(group.name, math.name);
    assert.equal(group.students, user === teacher ? 1 : undefined);
  }
  assert.equal((await signIn('arch-s', 'student', 'login')).to, '/home'); // 보관된 수업을 볼 수 있게 홈으로
  assert.deepEqual((await api(other, 'GET', '/groups/archived')).data, []);
  assert.equal((await api(null, 'GET', '/groups/archived')).status, 401);

  assert.equal((await api(student, 'POST', `/groups/${groupId}/restore`)).status, 403);
  assert.equal((await api(other, 'POST', `/groups/${groupId}/restore`)).status, 404);
  assert.equal((await api(teacher, 'POST', `/groups/${groupId}/restore`)).status, 200);
  for (const user of [teacher, student, parent]) {
    assert.equal((await api(user, 'GET', '/groups')).data.length, 1);
    assert.equal(await lessons(user), 1);
    assert.deepEqual((await api(user, 'GET', '/groups/archived')).data, []);
  }
});

test('기간이 지난 코드와 너무 많은 시도를 막는다', { skip }, async () => {
  const teacher = await signIn('t2', 'teacher');
  const student = await signIn('s2', 'student');
  const { data } = await api(teacher, 'POST', '/groups', math);
  await db.query('UPDATE invite_codes SET expires_at = now() WHERE code = $1', [data.studentCode]);
  assert.equal((await api(student, 'GET', `/invites/${data.studentCode}`)).status, 410);

  const renewed = await api(teacher, 'POST', `/groups/${data.id}/codes`, {});
  assert.equal((await api(student, 'GET', `/invites/${renewed.data.code}`)).status, 200);

  for (let i = 0; i < 10; i++) await api(student, 'GET', '/invites/NOPE');
  assert.equal((await api(student, 'GET', `/invites/${renewed.data.code}`)).status, 429);
});

test('그룹은 만든 교사만 고칠 수 있다', { skip }, async () => {
  const teacher = await signIn('t3', 'teacher');
  const other = await signIn('t4', 'teacher');
  const student = await signIn('s3', 'student');
  const { data } = await api(teacher, 'POST', '/groups', math);

  assert.equal((await api(null, 'GET', '/groups')).status, 401);
  assert.equal((await api(student, 'POST', '/groups', math)).status, 403);
  assert.equal((await api(other, 'PUT', `/groups/${data.id}`, math)).status, 404);
  assert.equal((await api(other, 'POST', `/groups/${data.id}/archive`)).status, 404);
  assert.equal((await api(other, 'POST', `/groups/${data.id}/codes`, {})).status, 404);

  const wrong = [{ name: ' ' }, { color: 'red' }, { color: ['#DC2626'] }, { color: '#DC2626\n' }, { schoolLevel: undefined }, { schoolLevel: 'college' }, { times: [] }, { times: [{ weekday: 1, start: '18:00', end: '17:00' }] },
    { place: { type: 'online', name: '온라인', onlineUrl: 'javascript:alert(1)' } }];
  for (const change of wrong) assert.equal((await api(teacher, 'PUT', `/groups/${data.id}`, { ...math, ...change })).status, 400);

  const online = { type: 'online', name: '온라인', onlineUrl: 'https://example.com/class' };
  await api(teacher, 'PUT', `/groups/${data.id}`, { ...math, name: '중3 수학', schoolLevel: 'middle', color: '#a1b2c3', times: math.times.slice(1), place: online });
  const [group] = (await api(teacher, 'GET', '/groups')).data;
  assert.equal(group.name, '중3 수학');
  assert.equal(group.schoolLevel, 'middle');
  assert.equal(group.color, '#A1B2C3');
  assert.equal(group.times.length, 1);
  assert.deepEqual(group.place, { ...online, address: null, lat: null, lng: null });

  await api(teacher, 'POST', `/groups/${data.id}/archive`);
  assert.deepEqual((await api(teacher, 'GET', '/groups')).data, []);
  assert.equal((await api(student, 'GET', `/invites/${data.studentCode}`)).status, 404);
});

// 선생님, 학생, 학부모가 모두 참여한 그룹을 만든다.
async function makeClass(name) {
  const teacher = await signIn(`${name}-t`, 'teacher', 'signup', '한지우');
  const student = await signIn(`${name}-s`, 'student', 'signup', '김민수');
  const parent = await signIn(`${name}-p`, 'parent', 'signup', '김현정');
  const { data } = await api(teacher, 'POST', '/groups', math);
  await api(student, 'POST', `/invites/${data.studentCode}/join`);
  const [group] = (await api(teacher, 'GET', '/groups')).data;
  await api(parent, 'POST', `/invites/${group.students[0].parentCode.code}/join`);
  return { teacher, student, parent, groupId: data.id, studentCode: data.studentCode };
}

const cafe = { type: 'offline', name: '한빛 스터디카페 2층', guide: '4인실' };
// 언제 실행해도 미래가 되도록 2090년을 쓴다.
const lesson = (groupId, change) => ({ groupId, date: '2090-01-10', start: '17:00', end: '18:30', place: cafe, ...change });

test('수업을 등록하고 역할에 맞게 보여 준다', { skip }, async () => {
  const { teacher, student, parent, groupId } = await makeClass('les');
  const outsider = await signIn('les-x', 'student');

  assert.equal((await api(student, 'POST', '/lessons', lesson(groupId))).status, 403);
  for (const change of [{ date: '2090-02-30' }, { end: '17:10' }, { start: 'x' }, { weeks: 27 }, { weeks: 1.5 }]) {
    assert.equal((await api(teacher, 'POST', '/lessons', lesson(groupId, change))).status, 400);
  }
  const made = await api(teacher, 'POST', '/lessons', lesson(groupId, { weeks: 3 }));
  assert.equal(made.data.ids.length, 3);
  const [id] = made.data.ids;

  const range = '/lessons?from=2090-01-10&to=2090-01-31';
  const seen = (await api(student, 'GET', range)).data;
  assert.deepEqual(seen.map((l) => l.date), ['2090-01-10', '2090-01-17', '2090-01-24']);
  assert.equal(seen[0].start, '17:00');
  assert.deepEqual((await api(outsider, 'GET', range)).data, []);
  assert.equal((await api(outsider, 'GET', `/lessons/${id}`)).status, 404);
  assert.equal((await api(teacher, 'GET', '/lessons?from=2090-01-10&to=2091-01-10')).status, 400);

  // 비공개 메모는 교사만 본다
  await api(teacher, 'PUT', `/lessons/${id}/notes`, { sharedNote: '사인함수', memo: '부호 실수' });
  assert.equal((await api(teacher, 'GET', `/lessons/${id}`)).data.memo, '부호 실수');
  for (const user of [student, parent]) {
    const { data } = await api(user, 'GET', `/lessons/${id}`);
    assert.equal(data.sharedNote, '사인함수');
    assert.equal(JSON.stringify(data).includes('부호'), false);
    assert.equal((await api(user, 'PUT', `/lessons/${id}/notes`, {})).status, 403);
  }
  assert.equal((await api(student, 'GET', `/lessons/${made.data.ids[1]}`)).data.previous.note, '사인함수');

  // 휴강하면 남고, 지우면 사라진다
  await api(teacher, 'PUT', `/lessons/${id}/canceled`, { canceled: true });
  assert.equal((await api(student, 'GET', `/lessons/${id}`)).data.status, 'canceled');
  assert.equal((await api(teacher, 'PUT', `/lessons/${id}`, lesson(groupId))).status, 409);
  await api(teacher, 'DELETE', `/lessons/${made.data.ids[1]}?following=1`);
  assert.deepEqual((await api(student, 'GET', range)).data.map((l) => l.id), [id]);
});

test('겹치는 수업은 물어보고, 가능한 시간을 알려 준다', { skip }, async () => {
  const { teacher, student, groupId, studentCode } = await makeClass('busy');
  const other = await signIn('busy-t2', 'teacher');
  const friend = await signIn('busy-f', 'student', 'signup', '이서연');
  await api(friend, 'POST', `/invites/${studentCode}/join`);
  const otherGroup = (await api(other, 'POST', '/groups', math)).data;
  await api(friend, 'POST', `/invites/${otherGroup.studentCode}/join`);

  const { data } = await api(teacher, 'POST', '/lessons', lesson(groupId));
  const again = await api(teacher, 'POST', '/lessons', lesson(groupId, { start: '18:00', end: '19:00' }));
  assert.equal(again.status, 409);
  assert.equal(again.data.conflict, true);
  // 바로 이어지는 시간은 겹치는 것이 아니다. 반복 중 하나만 겹쳐도 알려 준다
  assert.equal((await api(teacher, 'POST', '/lessons', lesson(groupId, { start: '18:30', end: '19:30' }))).status, 201);
  assert.equal((await api(teacher, 'POST', '/lessons', lesson(groupId, { date: '2090-01-03', weeks: 2 }))).status, 409);

  // 학생이 다른 선생님과 하는 수업도 바쁜 시간이다
  await api(other, 'POST', '/lessons', lesson(otherGroup.id, { start: '10:00', end: '11:00' }));
  const path = `/lessons/availability?groupId=${groupId}&date=2090-01-10&minutes=90&lessonId=${data.ids[0]}`;
  const mine = (await api(teacher, 'GET', path)).data;
  assert.deepEqual(mine.people.map((p) => p.name), ['선생님', '김민수', '이서연']);
  assert.deepEqual(mine.people[2].busy[0], { start: '10:00', end: '11:00' });
  const starts = mine.slots.map((s) => s.start);
  assert.equal(starts.includes('11:00') && starts.includes('17:00'), true); // 옮기는 수업 자신은 빼고 본다
  assert.equal(starts.includes('09:00') || starts.includes('17:30'), false);
  // 다른 학생의 이름은 학생에게 보이지 않는다
  assert.deepEqual((await api(student, 'GET', path)).data.people.map((p) => p.name), ['선생님', '김민수', '다른 학생']);
  assert.equal((await api(other, 'GET', path)).status, 404);

  assert.equal((await api(teacher, 'POST', '/lessons', lesson(groupId, { start: '10:00', end: '11:00', force: true }))).status, 201);
});

test('일정 변경을 요청하고 승인하거나 거절한다', { skip }, async () => {
  const { teacher, student, parent, groupId } = await makeClass('req');
  const outsider = await signIn('req-x', 'teacher');
  const { ids } = (await api(teacher, 'POST', '/lessons', lesson(groupId, { weeks: 4 }))).data;
  const ask = (user, i, change) => api(user, 'POST', '/requests', {
    lessonId: ids[i], date: '2090-01-12', start: '16:00', end: '17:30', place: '시립도서관', reason: '학교 행사', ...change,
  });
  const see = async (user, i) => (await api(user, 'GET', `/lessons/${ids[i]}`)).data;

  assert.equal((await ask(outsider, 0)).status, 404);
  assert.equal((await ask(student, 0, { date: '2020-01-01' })).status, 400);
  assert.equal((await ask(student, 0, { date: '2090-01-10', start: '17:00', end: '18:30', place: cafe.name })).status, 400);
  const busy = await ask(student, 0, { date: '2090-01-17', start: '17:00', end: '18:30' });
  assert.equal(busy.status, 409);
  assert.equal(busy.data.conflict, undefined);

  // 요청만으로는 수업이 바뀌지 않는다
  const first = await ask(student, 0);
  assert.equal(first.status, 201);
  assert.equal((await ask(parent, 0)).status, 409);
  assert.equal((await see(parent, 0)).pending, true);
  assert.equal((await see(parent, 0)).date, '2090-01-10');

  let [request] = (await api(teacher, 'GET', '/requests')).data;
  assert.equal(request.who, '김민수 학생');
  assert.equal(request.new.place, '시립도서관');
  assert.equal((await api(parent, 'GET', '/requests')).data[0].mine, false);
  assert.deepEqual((await api(outsider, 'GET', '/requests')).data, []);
  assert.equal((await api(outsider, 'POST', `/requests/${request.id}/approve`)).status, 404);
  assert.equal((await api(student, 'POST', `/requests/${request.id}/approve`)).status, 403);
  assert.equal((await api(parent, 'POST', `/requests/${request.id}/cancel`)).status, 403);

  // 다른 시간을 골라 승인할 수 있고, 두 번 처리되지 않는다
  assert.equal((await api(teacher, 'POST', `/requests/${request.id}/approve`, { date: '2090-01-12', start: '19:00', end: '20:30' })).status, 200);
  assert.equal((await api(teacher, 'POST', `/requests/${request.id}/reject`)).status, 409);
  const moved = await see(student, 0);
  assert.deepEqual([moved.date, moved.start, moved.place.name, moved.pending], ['2090-01-12', '19:00', '시립도서관', false]);

  // 학부모의 요청을 거절하면 수업은 그대로다
  await ask(parent, 1);
  [request] = (await api(teacher, 'GET', '/requests')).data;
  assert.equal(request.who, '김민수 학부모');
  await api(teacher, 'POST', `/requests/${request.id}/reject`, { reason: '그날은 어려워요' });
  [request] = (await api(parent, 'GET', '/requests')).data;
  assert.deepEqual([request.status, request.rejectReason], ['rejected', '그날은 어려워요']);
  assert.equal((await see(parent, 1)).date, '2090-01-17');

  // 취소한 요청은 승인할 수 없고, 다시 요청할 수 있다
  const again = await ask(parent, 1);
  assert.equal((await api(parent, 'POST', `/requests/${again.data.id}/cancel`)).status, 200);
  assert.equal((await api(teacher, 'POST', `/requests/${again.data.id}/approve`)).status, 409);

  // 선생님이 직접 바꾸거나 휴강하면 기다리던 요청은 끝난다
  await ask(student, 2);
  await api(teacher, 'PUT', `/lessons/${ids[2]}/canceled`, { canceled: true });
  assert.equal((await see(student, 2)).pending, false);
  assert.equal((await ask(student, 2)).status, 409);
});

// 파일 하나를 올리고 번호를 돌려받는다.
async function upload(user, path, name, content = 'photo') {
  const res = await fetch(`${url}/api${path}?name=${encodeURIComponent(name)}`, {
    method: 'POST', headers: { cookie: user.cookie, 'content-type': 'application/octet-stream' }, body: content,
  });
  return { status: res.status, data: await res.json() };
}
const open = (user, id) => fetch(`${url}/api/files/${id}`, { headers: { cookie: user.cookie } });
const noticesOf = async (user) => (await api(user, 'GET', '/notifications')).data.map((n) => n.title);

test('과제를 내고, 제출하고, 확인한다', { skip }, async () => {
  const { teacher, student, parent, groupId, studentCode } = await makeClass('hw');
  const friend = await signIn('hw-f', 'student', 'signup', '이서연');
  const outsider = await signIn('hw-x', 'teacher');
  const homework = { groupId, title: '삼각함수 12문제', description: '84쪽', date: '2090-01-14', time: '17:00' };

  assert.equal((await api(student, 'POST', '/homeworks', homework)).status, 403);
  assert.equal((await api(outsider, 'POST', '/homeworks', homework)).status, 404);
  for (const change of [{ title: '' }, { date: '2020-01-01' }, { time: 'x' }]) {
    assert.equal((await api(teacher, 'POST', '/homeworks', { ...homework, ...change })).status, 400);
  }
  const { id } = (await api(teacher, 'POST', '/homeworks', homework)).data;
  assert.equal((await noticesOf(student))[0], '새 과제가 올라왔어요');
  assert.equal((await noticesOf(parent))[0], '새 과제가 올라왔어요');
  // 나중에 온 학생도 마감 전 과제를 받는다
  await api(friend, 'POST', `/invites/${studentCode}/join`);
  assert.equal((await api(teacher, 'GET', '/homeworks')).data[0].students.length, 2);

  const guide = await upload(teacher, `/homeworks/${id}/files`, '교재.pdf');
  assert.equal((await api(teacher, 'PUT', `/homeworks/${id}`, { ...homework, title: '12문제', fileIds: [guide.data.id] })).status, 200);
  assert.equal((await open(parent, guide.data.id)).status, 200);
  assert.equal((await open(outsider, guide.data.id)).status, 404);

  // 제출하기를 누르기 전에는 선생님에게 파일이 보이지 않는다
  const path = `/homeworks/${id}/submission`;
  const see = async (user) => (await api(user, 'GET', `/homeworks/${id}`)).data.students[0];
  assert.equal((await upload(student, `${path}/files`, 'bad.html')).status, 400);
  assert.equal((await upload(parent, `${path}/files`, 'a.jpg')).status, 403);
  assert.equal((await upload(student, `${path}/files`, 'big.jpg', Buffer.alloc(10 * 1024 * 1024 + 1))).status, 413);
  const first = (await upload(student, `${path}/files`, '숙제 1.jpg')).data.id;
  const second = (await upload(student, `${path}/files`, '숙제 2.jpg')).data.id;
  assert.deepEqual((await see(teacher)).files, []);
  assert.equal((await api(student, 'POST', path, { fileIds: [] })).status, 400);
  assert.equal((await api(student, 'POST', path, { fileIds: [guide.data.id] })).status, 404);
  assert.equal((await api(student, 'POST', path, { fileIds: [second], memo: '9번 확인 부탁드려요' })).status, 200);
  const sent = await see(teacher);
  assert.deepEqual([sent.status, sent.memo, sent.files], ['submitted', '9번 확인 부탁드려요', [{ id: second, name: '숙제 2.jpg', image: true }]]);
  assert.equal((await open(teacher, first)).status, 404); // 고르지 않은 파일은 지워진다
  const file = await open(parent, second);
  assert.equal(file.headers.get('content-type'), 'image/jpeg');
  assert.equal(await file.text(), 'photo');

  // 다른 학생은 친구의 제출물을 볼 수 없다
  assert.equal((await open(friend, second)).status, 404);
  assert.deepEqual((await api(friend, 'GET', `/homeworks/${id}`)).data.students.map((s) => s.name), ['이서연']);

  const review = `/homeworks/${id}/students/${sent.id}/review`;
  assert.equal((await api(student, 'POST', review, { status: 'confirmed' })).status, 403);
  assert.equal((await api(outsider, 'POST', review, { status: 'confirmed' })).status, 404);
  assert.equal((await api(teacher, 'POST', review, { status: 'redo' })).status, 400);
  await api(teacher, 'POST', review, { status: 'confirmed' });
  assert.equal((await noticesOf(student))[0], '선생님이 과제를 확인했어요');
  await api(teacher, 'POST', review, { status: 'redo', redoNote: '3번 다시' });
  assert.equal((await noticesOf(student)).includes('선생님이 과제를 확인했어요'), false);
  assert.equal((await see(student)).redoNote, '3번 다시');
  assert.equal((await noticesOf(student))[0], '보완할 과제가 있어요');
  await api(student, 'POST', path, { fileIds: [second], memo: '고쳤어요' });
  await api(teacher, 'POST', review, { status: 'confirmed' });
  assert.equal((await api(student, 'POST', path, { fileIds: [second] })).status, 409);
  assert.equal((await see(parent)).status, 'confirmed');

  await api(teacher, 'DELETE', `/homeworks/${id}`);
  assert.deepEqual((await api(student, 'GET', '/homeworks')).data, []);
  assert.equal((await open(student, second)).status, 404);
});

test('진도는 그룹 전체나 학생마다 표시한다', { skip }, async () => {
  const { teacher, student, parent, groupId, studentCode } = await makeClass('pro');
  const friend = await signIn('pro-f', 'student', 'signup', '이서연');
  const outsider = await signIn('pro-x', 'teacher');
  await api(friend, 'POST', `/invites/${studentCode}/join`);
  const save = (user, units) => api(user, 'PUT', `/progress/${groupId}/units`, { units });
  const see = async (user) => (await api(user, 'GET', '/progress')).data[0];

  assert.equal((await save(student, [{ title: '지수' }])).status, 403);
  assert.equal((await save(outsider, [{ title: '지수' }])).status, 404);
  assert.equal((await save(teacher, [{ title: ' ' }])).status, 400);
  await save(teacher, [{ title: '지수' }, { title: '로그' }, { title: '수열' }]);
  const [a, b, c] = (await see(teacher)).units;

  assert.equal((await api(student, 'PUT', `/progress/units/${a.id}`, { done: true })).status, 403);
  assert.equal((await api(outsider, 'PUT', `/progress/units/${a.id}`, { done: true })).status, 404);
  await api(teacher, 'PUT', `/progress/units/${a.id}`, { done: true });
  const me = (await see(student)).students[0].id;
  await api(teacher, 'PUT', `/progress/units/${b.id}`, { done: true, studentId: me });
  assert.deepEqual((await see(teacher)).students.map((s) => s.done.length), [2, 1]);
  assert.deepEqual((await see(parent)).students.map((s) => s.name), ['김민수']);
  await api(teacher, 'PUT', `/progress/units/${a.id}`, { done: false, studentId: me });

  // 순서와 이름을 바꿔도 완료 표시는 남고, 뺀 단원은 사라진다
  await save(teacher, [{ id: b.id, title: '로그함수' }, { id: a.id, title: '지수' }, { title: '극한' }]);
  const after = await see(student);
  assert.deepEqual(after.units.map((u) => u.title), ['로그함수', '지수', '극한']);
  assert.deepEqual(after.students[0].done, [b.id]);
  assert.equal(after.units.some((u) => u.id === c.id), false);
});

test('피드백은 학부모만 보고, 요청하면 교사에게 알림이 간다', { skip }, async () => {
  const { teacher, student, parent, groupId, studentCode } = await makeClass('fb');
  const outsider = await signIn('fb-x', 'teacher');
  const friend = await signIn('fb-f', 'student', 'signup', '이서연');
  const friendParent = await signIn('fb-fp', 'parent', 'signup', '이부모');
  await api(friend, 'POST', `/invites/${studentCode}/join`);
  const [group] = (await api(teacher, 'GET', '/groups')).data;
  await api(friendParent, 'POST', `/invites/${group.students[1].parentCode.code}/join`);
  const studentId = group.students[0].id;
  const target = { groupId, studentId };

  // 요청
  assert.equal((await api(student, 'POST', '/feedbacks/requests', target)).status, 403);
  assert.equal((await api(friendParent, 'POST', '/feedbacks/requests', target)).status, 404);
  assert.equal((await api(parent, 'POST', '/feedbacks/requests', target)).status, 201);
  assert.equal((await api(parent, 'POST', '/feedbacks/requests', target)).status, 409);
  assert.equal((await noticesOf(teacher))[0], '김현정 학부모가 피드백을 요청했어요');
  assert.equal((await api(teacher, 'GET', '/me')).data.unread, true);
  const [latest] = (await api(teacher, 'GET', '/notifications')).data;
  await api(teacher, 'POST', '/notifications/read', { lastId: latest.id });
  assert.equal((await api(teacher, 'GET', '/me')).data.unread, false);

  // 답
  const feedback = { ...target, title: '단원 시작', body: '주기를 잘 이해했어요.' };
  assert.equal((await api(outsider, 'POST', '/feedbacks', feedback)).status, 404);
  assert.equal((await api(parent, 'POST', '/feedbacks', feedback)).status, 403);
  const { id } = (await api(teacher, 'POST', '/feedbacks', feedback)).data;
  const seen = (await api(parent, 'GET', '/feedbacks')).data;
  assert.equal(seen.feedbacks[0].body, '주기를 잘 이해했어요.');
  assert.equal(seen.children[0].requested, false);
  assert.equal((await noticesOf(parent))[0], '새 피드백이 도착했어요');

  // 학생과 다른 학부모에게는 내용도 알림도 가지 않는다
  assert.equal((await api(student, 'GET', '/feedbacks')).status, 403);
  assert.equal((await noticesOf(student)).some((title) => title.includes('피드백')), false);
  assert.deepEqual((await api(friendParent, 'GET', '/feedbacks')).data.feedbacks, []);

  assert.equal((await api(outsider, 'PUT', `/feedbacks/${id}`, feedback)).status, 404);
  await api(teacher, 'PUT', `/feedbacks/${id}`, { ...feedback, title: '고친 제목' });
  assert.equal((await api(parent, 'GET', '/feedbacks')).data.feedbacks[0].title, '고친 제목');
  await api(teacher, 'DELETE', `/feedbacks/${id}`);
  assert.deepEqual((await api(parent, 'GET', '/feedbacks')).data.feedbacks, []);
});

test('예전 데이터베이스를 데이터 그대로 고친다', { skip }, async () => {
  // 마감이 지난 예전 과제로 알림이 한꺼번에 오지 않는지도 본다
  const before = await db.query('SELECT count(*) FROM files');
  await db.query('ALTER TABLE files DROP COLUMN content; UPDATE files SET storage_path = id::text; ALTER TABLE files ALTER COLUMN storage_path SET NOT NULL; ALTER TABLE homeworks DROP COLUMN late_told_at; ALTER TABLE google_events DROP COLUMN deleted_at; ALTER TABLE google_calendars DROP COLUMN calendar_selected; DROP TABLE profile_photos; DROP TABLE change_answers; DROP TABLE consents; ALTER TABLE class_groups DROP COLUMN school_level; ALTER TABLE users DROP COLUMN middle_school, DROP COLUMN high_school, DROP COLUMN school;');
  await db.query("UPDATE homeworks SET due_at = now() - interval '1 day'");
  await updateDb(db);
  await updateDb(db); // 두 번 실행해도 괜찮다
  const { rows } = await db.query(`SELECT is_nullable FROM information_schema.columns WHERE table_name = 'files' AND column_name IN ('content', 'storage_path')`);
  assert.deepEqual(rows.map((r) => r.is_nullable), ['YES', 'YES']);
  assert.deepEqual((await db.query('SELECT count(*) FROM files')).rows, before.rows);
  assert.equal((await db.query('SELECT 1 FROM homeworks WHERE late_told_at IS NULL')).rowCount, 0);
  const safe = await db.query("SELECT relrowsecurity AS on FROM pg_class WHERE relname = 'profile_photos'");
  assert.deepEqual(safe.rows, [{ on: true }]);
  const added = await db.query('SELECT count(*)::int AS groups, count(school_level)::int AS filled FROM class_groups');
  assert.ok(added.rows[0].groups > 0 && added.rows[0].filled === 0); // 예전 그룹은 남고 학교급만 비어 있다
});

// TutorLog가 이 사람의 Google에 만든 캘린더
async function myCalendar(code) {
  const { rows: [{ id }] } = await db.query('SELECT google_calendar_id AS id FROM users WHERE google_id = $1', [code]);
  return fakeStore(`refresh-${code}`, id);
}

async function connectCalendar(user, code) {
  const start = await fetch(`${url}/auth/google/calendar`, { redirect: 'manual', headers: { cookie: user.cookie } });
  const state = new URL(start.headers.get('location')).searchParams.get('state');
  const end = await fetch(`${url}/auth/google/callback?state=${state}&code=${code}`, {
    redirect: 'manual',
    headers: { cookie: `${user.cookie}; ${cookieOf(start, 'calendar_oauth')}` },
  });
  return end.headers.get('location');
}

test('Google 캘린더를 연결하고 양방향 동기화한다', { skip }, async () => {
  const { teacher, student, groupId } = await makeClass('gcal');
  assert.equal((await api(teacher, 'GET', '/calendar/status')).data.connected, false);
  // 연결하면 기본 캘린더가 아니라 새로 만든 TutorLog 캘린더에 동기화한다
  assert.equal(await connectCalendar(teacher, 'gcal-t'), '/calendar?calendar_synced=ok');
  assert.equal(await connectCalendar(student, 'gcal-s'), '/calendar?calendar_synced=ok');
  assert.equal((await api(teacher, 'GET', '/calendar/status')).data.status, 'connected');

  // 수업 등록 -> 교사와 학생의 TutorLog 캘린더에 자동 Push
  const { ids } = (await api(teacher, 'POST', '/lessons', lesson(groupId))).data;
  const teacherStore = await myCalendar('gcal-t');
  const teacherPrimary = fakeStore('refresh-gcal-t', 'primary');
  const studentStore = await myCalendar('gcal-s');
  await soon(() => teacherStore.size === 1 && studentStore.size === 1);
  assert.equal(teacherPrimary.size, 0);

  // 교사의 Google 캘린더에서 수업 시간을 옮긴 뒤 Pull -> TutorLog와 학생 Google 캘린더에 반영
  const [teacherEvent] = teacherStore.values();
  teacherStore.set(teacherEvent.id, {
    ...teacherEvent,
    etag: '"etag-moved-in-google"',
    start: { dateTime: '2090-01-10T19:00:00+09:00', timeZone: 'Asia/Seoul' },
    end: { dateTime: '2090-01-10T20:30:00+09:00', timeZone: 'Asia/Seoul' },
  });
  const synced = await api(teacher, 'POST', '/calendar/sync');
  assert.equal(synced.data.pulled, 1);
  const movedLesson = (await api(student, 'GET', `/lessons/${ids[0]}`)).data;
  assert.deepEqual([movedLesson.start, movedLesson.end], ['19:00', '20:30']);
  const [studentEvent] = studentStore.values();
  assert.equal(new Date(studentEvent.start.dateTime).getTime(), new Date('2090-01-10T19:00:00+09:00').getTime());

  // 개인 Google 일정: 기본 캘린더는 바쁜 시간만, TutorLog 캘린더에 직접 넣은 일정은 제목까지. 둘 다 가능 시간에 반영
  teacherPrimary.set('primary-only', {
    id: 'primary-only', status: 'confirmed', summary: '기본 캘린더 일정',
    start: { dateTime: '2090-01-10T11:00:00+09:00' },
    end: { dateTime: '2090-01-10T12:00:00+09:00' },
  });
  teacherStore.set('personal-1', {
    id: 'personal-1', status: 'confirmed', summary: '병원 예약',
    start: { dateTime: '2090-01-10T14:00:00+09:00' },
    end: { dateTime: '2090-01-10T15:00:00+09:00' },
  });
  const personal = (await api(teacher, 'GET', '/calendar/google-events?from=2090-01-10&to=2090-01-10')).data;
  assert.deepEqual(personal.map((e) => [e.title, e.start]), [['개인 일정', '11:00'], ['병원 예약', '14:00']]);
  const avail = (await api(teacher, 'GET', `/lessons/availability?groupId=${groupId}&date=2090-01-10&minutes=60`)).data;
  assert.equal(avail.slots.some((s) => s.start === '14:00'), false);
  assert.equal(avail.slots.some((s) => s.start === '11:00'), false);
  assert.equal(avail.slots.some((s) => s.start === '12:00'), true);

  // 수업 삭제 -> Google 캘린더에서도 삭제되고 연결 해제 가능
  assert.equal((await api(teacher, 'DELETE', `/lessons/${ids[0]}`)).status, 200);
  await soon(() => teacherStore.get(teacherEvent.id).status === 'cancelled');
  assert.equal((await api(teacher, 'DELETE', '/calendar/connection')).status, 200);
  assert.equal((await api(teacher, 'GET', '/calendar/status')).data.connected, false);
});

test('Google에서 지운 수업은 휴강할지 다시 추가할지 교사가 정한다', { skip }, async () => {
  const { teacher, student, parent, groupId } = await makeClass('del');
  await connectCalendar(teacher, 'del-t');
  await connectCalendar(student, 'del-s');
  const [a, b] = (await api(teacher, 'POST', '/lessons', lesson(groupId, { weeks: 2 }))).data.ids;
  const store = await myCalendar('del-t');
  const live = () => [...store.values()].filter((event) => event.status !== 'cancelled');
  await soon(() => live().length === 2);
  const remove = (id) => {
    const event = live().find((item) => item.extendedProperties.private.tutorlogLessonId === id);
    store.set(event.id, { id: event.id, status: 'cancelled', etag: `"gone-${id}"` });
  };
  const see = async (user, id) => (await api(user, 'GET', `/lessons/${id}`)).data;

  remove(a);
  remove(b);
  assert.equal((await api(teacher, 'POST', '/calendar/sync')).data.pulled, 2);
  assert.equal((await api(teacher, 'POST', '/calendar/sync')).data.pulled, 0); // 두 번 묻지 않는다
  assert.equal(live().length, 0); // 정하기 전에는 다시 저장하지 않는다
  assert.deepEqual([(await see(teacher, a)).status, (await see(teacher, a)).recheck, (await see(student, a)).recheck], ['scheduled', true, false]);
  const asked = (await api(teacher, 'GET', '/notifications')).data.filter((n) => n.recheckId);
  assert.deepEqual(asked.map((n) => n.recheckId).sort(), [a, b].sort());

  assert.equal((await api(student, 'POST', `/lessons/${a}/keep`)).status, 403);
  await api(teacher, 'POST', `/lessons/${a}/keep`);
  await soon(() => live().length === 1);
  assert.equal(live()[0].extendedProperties.private.tutorlogLessonId, a);
  await api(teacher, 'PUT', `/lessons/${b}/canceled`, { canceled: true });
  assert.equal(live().length, 1);
  assert.equal((await see(teacher, b)).recheck, false);
  assert.equal((await api(teacher, 'GET', '/notifications')).data.some((n) => n.recheckId), false);
  // 학생 캘린더에는 휴강으로 남고, 바쁜 시간으로 세지 않는다
  const studentStore = await myCalendar('del-s');
  const findOff = () => [...studentStore.values()].find((event) => event.summary.includes('휴강'));
  await soon(findOff);
  assert.equal(findOff().transparency, 'transparent');

  // Google에서 시간을 옮기면 학생과 학부모에게 알림이 간다
  const [event] = live();
  store.set(event.id, { ...event, etag: '"moved"', start: { dateTime: '2090-01-11T19:00:00+09:00' }, end: { dateTime: '2090-01-11T20:30:00+09:00' } });
  await api(teacher, 'POST', '/calendar/sync');
  assert.equal((await noticesOf(parent))[0], '수업이 1월 11일 19:00로 바뀌었어요');
  // 자정을 넘기는 시간은 수업으로 받지 않는다
  store.set(event.id, { ...event, etag: '"late"', start: { dateTime: '2090-01-11T23:00:00+09:00' }, end: { dateTime: '2090-01-12T01:00:00+09:00' } });
  await api(teacher, 'POST', '/calendar/sync');
  assert.equal((await see(teacher, a)).start, '19:00');

  // 연결을 끊었다가 다시 연결하거나 동시에 눌러도 같은 수업이 두 번 생기지 않는다
  await api(teacher, 'DELETE', '/calendar/connection');
  await connectCalendar(teacher, 'del-t');
  assert.equal(live().length, 1);
  await api(teacher, 'DELETE', `/lessons/${a}`);
  await api(teacher, 'POST', '/calendar/sync');
  store.clear();
  const made = api(teacher, 'POST', '/lessons', lesson(groupId, { date: '2090-02-10' }));
  await Promise.all([made, ...[1, 2, 3].map(() => api(teacher, 'POST', '/calendar/sync'))]);
  await api(teacher, 'POST', '/calendar/sync');
  assert.equal(live().length, 1);
});

test('Google이 느려도 수업 저장은 기다리지 않고, 저장하는 사이에 지운 수업은 Google에도 남지 않는다', { skip }, async () => {
  const { teacher, groupId } = await makeClass('slow');
  await connectCalendar(teacher, 'slow-t');
  const store = await myCalendar('slow-t');
  const { createEvent } = calendarClient;
  let started = 0;
  let open;
  const gate = new Promise((resolve) => { open = resolve; });
  calendarClient.createEvent = async (...args) => {
    started += 1;
    await gate; // 문을 열기 전에는 Google이 답하지 않는다
    return createEvent(...args);
  };
  try {
    const { status, data } = await api(teacher, 'POST', '/lessons', lesson(groupId, { weeks: 2 }));
    assert.equal(status, 201);
    await soon(() => started === 1);
    assert.equal((await api(teacher, 'DELETE', `/lessons/${data.ids[0]}`)).status, 200);
    open();
    await soon(() => store.size === 2 && [...store.values()].filter((event) => event.status === 'cancelled').length === 1);
    const [left] = [...store.values()].filter((event) => event.status !== 'cancelled');
    assert.equal(left.extendedProperties.private.tutorlogLessonId, data.ids[1]);
  } finally {
    open();
    calendarClient.createEvent = createEvent;
  }
});

test('예전에 기본 캘린더로 연결한 사람은 다시 연결하면 TutorLog 캘린더로 옮긴다', { skip }, async () => {
  const { teacher, groupId } = await makeClass('old');
  const date = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10); // 180일 안의 수업만 한꺼번에 옮긴다
  const [id] = (await api(teacher, 'POST', '/lessons', lesson(groupId, { date }))).data.ids;
  const primary = fakeStore('refresh-old-t', 'primary');
  primary.set('old-event', { id: 'old-event', status: 'confirmed', summary: '[TutorLog] 수업' });
  primary.set('mine', { id: 'mine', status: 'confirmed', summary: '내 일정' });
  await db.query(
    `INSERT INTO google_calendars (user_id, calendar_id, calendar_selected, refresh_token_enc)
     SELECT id, 'primary', true, $1 FROM users WHERE google_id = 'old-t'`, [cipher.encrypt('refresh-old-t')],
  );
  await db.query("INSERT INTO google_events (lesson_id, user_id, google_event_id) SELECT $1, id, 'old-event' FROM users WHERE google_id = 'old-t'", [id]);
  assert.equal((await api(teacher, 'GET', '/calendar/status')).data.status, 'reconnect_needed');
  assert.equal((await api(teacher, 'POST', '/calendar/sync')).status, 409);

  assert.equal(await connectCalendar(teacher, 'old-t'), '/calendar?calendar_synced=ok');
  assert.deepEqual([primary.get('old-event').status, primary.get('mine').status], ['cancelled', 'confirmed']);
  const first = await myCalendar('old-t');
  assert.equal(first.size, 1);

  // 끊었다가 다시 연결하면 같은 캘린더를 쓰고, Google에서 캘린더를 지웠으면 새로 만든다
  await api(teacher, 'DELETE', '/calendar/connection');
  await connectCalendar(teacher, 'old-t');
  assert.equal(await myCalendar('old-t'), first);
  for (const [key, store] of fakeCalendars) if (store === first) fakeCalendars.delete(key);
  await connectCalendar(teacher, 'old-t');
  const second = await myCalendar('old-t');
  assert.notEqual(second, first);
  assert.equal(second.size, 1);
});

test('가입하면서 캘린더를 연결하면 가입 다음 화면으로 돌아온다', { skip }, async () => {
  const start = await fetch(`${url}/auth/google?${new URLSearchParams({ mode: 'signup', role: 'student', name: '김하나', calendar: 'on' })}`, { redirect: 'manual' });
  const state = new URL(start.headers.get('location')).searchParams.get('state');
  const end = await fetch(`${url}/auth/google/callback?state=${state}&code=join-s`, { redirect: 'manual', headers: { cookie: cookieOf(start, 'oauth') } });
  assert.equal(end.headers.get('location'), '/auth/google/calendar?next=invite');
  const user = { cookie: cookieOf(end, 'session') };
  const ask = await fetch(`${url}/auth/google/calendar?next=invite`, { redirect: 'manual', headers: { cookie: user.cookie } });
  const back = await fetch(`${url}/auth/google/callback?state=${new URL(ask.headers.get('location')).searchParams.get('state')}&code=join-s`, {
    redirect: 'manual', headers: { cookie: `${user.cookie}; ${cookieOf(ask, 'calendar_oauth')}` },
  });
  assert.equal(back.headers.get('location'), '/invite');
  assert.equal((await api(user, 'GET', '/calendar/status')).data.connected, true);
});

test('프로필을 보고 이름, 연락처, 사진, 알림을 바꾼다', { skip }, async () => {
  const { teacher, student, parent, groupId } = await makeClass('pf');
  await api(teacher, 'POST', '/lessons', lesson(groupId));
  const see = async (user) => (await api(user, 'GET', '/profile')).data;
  assert.deepEqual((await see(teacher)).info, [['수업 그룹', '1개'], ['학생', '1명'], ['이번 달 수업', '0회']]);
  const studentProfile = await see(student);
  const parentProfile = await see(parent);
  assert.deepEqual(studentProfile.info, [['수업 그룹', '고2 수학'], ['선생님', '한지우'], ['연결된 학부모', '김현정']]);
  assert.equal(studentProfile.family, '김현정');
  assert.equal(studentProfile.classes.length, 1);
  assert.equal(studentProfile.classes[0].name, '고2 수학');
  assert.equal(studentProfile.classes[0].teacher.name, '한지우');
  assert.deepEqual(parentProfile.info, [['자녀', '김민수'], ['수업 그룹', '고2 수학'], ['선생님', '한지우']]);
  assert.equal(parentProfile.family, '김민수');
  assert.deepEqual(parentProfile.classes[0].students, ['김민수']);
  assert.equal('feedback' in studentProfile.notify, false);

  // 교사가 출신 학교를 적으면 학생과 학부모에게도 보인다. 다른 역할이 보낸 학교는 저장하지 않는다
  await api(teacher, 'PUT', '/profile', { name: '한지우', middleSchool: ' ', highSchool: '하늘빛고등학교' });
  assert.deepEqual([(await see(teacher)).middleSchool, (await see(teacher)).highSchool], [null, '하늘빛고등학교']);
  for (const user of [student, parent]) assert.deepEqual((await see(user)).info.find(([label]) => label === '선생님'), ['선생님', '한지우', '하늘빛고등학교 졸업']);
  await api(student, 'PUT', '/profile', { name: '김민수', highSchool: '몰래고등학교', school: '한빛고등학교' });
  assert.equal('highSchool' in (await see(student)), false);
  assert.equal((await see(student)).school, '한빛고등학교');
  assert.equal((await see(parent)).family, '김민수 (한빛고등학교)');
  assert.equal((await api(teacher, 'GET', '/groups')).data[0].students[0].school, '한빛고등학교');
  assert.equal((await db.query("SELECT 1 FROM users WHERE high_school = '몰래고등학교'")).rowCount, 0);

  assert.equal((await api(null, 'GET', '/profile')).status, 401);
  for (const wrong of [{ name: ' ' }, { name: '김', phone: '<b>' }]) assert.equal((await api(parent, 'PUT', '/profile', wrong)).status, 400);
  await api(parent, 'PUT', '/profile', { name: '김정현', phone: '010-0000-9012', role: 'teacher' });
  const changed = await see(parent);
  assert.deepEqual([changed.name, changed.phone, changed.role], ['김정현', '010-0000-9012', 'parent']);

  const photo = (user, body) => fetch(`${url}/api/profile/photo`, { method: 'PUT', headers: { cookie: user.cookie, 'content-type': 'application/octet-stream' }, body });
  const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1]);
  assert.equal((await photo(parent, '<script>')).status, 400);
  const big = await photo(parent, Buffer.alloc(5 * 1024 * 1024 + 1));
  assert.deepEqual([big.status, (await big.json()).error], [413, '파일은 하나에 5MB까지 올릴 수 있어요.']);
  const { photoUrl } = await (await photo(parent, png)).json();
  const mine = await fetch(`${url}${photoUrl}`, { headers: { cookie: parent.cookie } });
  assert.deepEqual([mine.headers.get('content-type'), Buffer.from(await mine.arrayBuffer())], ['image/png', png]);
  assert.equal((await api(student, 'GET', '/profile/photo')).status, 404);
  await api(parent, 'DELETE', '/profile/photo');
  assert.equal((await see(parent)).photoUrl, null);

  // 과제 알림을 끄면 과제 알림만 오지 않는다
  await api(parent, 'PUT', '/profile/notify', { homework: false });
  await api(teacher, 'POST', '/homeworks', { groupId, title: '과제', date: '2090-01-14', time: '17:00' });
  assert.equal((await noticesOf(parent)).includes('새 과제가 올라왔어요'), false);
  assert.equal((await noticesOf(student))[0], '새 과제가 올라왔어요');
});

test('마감이 지나면 교사에게 과제마다 한 번 알린다', { skip }, async () => {
  const { teacher, groupId } = await makeClass('late');
  const homework = { groupId, title: '12문제', date: '2090-01-14', time: '17:00' };
  const { id } = (await api(teacher, 'POST', '/homeworks', homework)).data;
  const count = async () => {
    await api(teacher, 'GET', '/me');
    return (await noticesOf(teacher)).filter((title) => title === '마감이 지났는데 학생 1명이 과제를 안 냈어요').length;
  };
  const pass = () => db.query("UPDATE homeworks SET due_at = now() - interval '1 minute' WHERE id = $1", [id]);
  assert.equal(await count(), 0);
  await pass();
  assert.deepEqual([await count(), await count()], [1, 1]);
  // 마감을 미루면 새 마감이 지났을 때 다시 알린다
  await api(teacher, 'PUT', `/homeworks/${id}`, homework);
  await pass();
  assert.equal(await count(), 2);
});

test('교사가 일정 변경을 제안하고 학생이 모두 동의하면 바뀐다', { skip }, async () => {
  const { teacher, student, parent, groupId, studentCode } = await makeClass('prop');
  const outsider = await signIn('prop-x', 'student');
  const [a, b] = (await api(teacher, 'POST', '/lessons', lesson(groupId, { weeks: 2 }))).data.ids;
  const offer = (lessonId, change) => api(teacher, 'POST', '/requests', { lessonId, date: '2090-01-11', start: '10:00', end: '11:30', place: cafe.name, ...change });
  const list = async (user) => (await api(user, 'GET', '/requests')).data;
  const answer = (user, id, kind, body) => api(user, 'POST', `/requests/${id}/${kind}`, body);

  const first = (await offer(a)).data.id;
  assert.equal((await noticesOf(student))[0], '선생님이 일정 변경을 제안했어요');
  assert.equal((await noticesOf(parent))[0], '선생님이 일정 변경을 제안했어요');
  assert.deepEqual([(await list(teacher))[0].canAnswer, (await list(student))[0].canAnswer, (await list(parent))[0].canAnswer], [false, true, true]);
  assert.equal((await answer(teacher, first, 'approve')).status, 403); // 내 제안에 내가 답할 수 없다
  assert.equal((await answer(outsider, first, 'approve')).status, 404);
  // 학생이 보낸 시간은 무시하고 제안한 시간으로 바뀐다
  assert.equal((await answer(student, first, 'approve', { date: '2090-03-01', start: '09:00', end: '10:00' })).data.done, true);
  const moved = (await api(parent, 'GET', `/lessons/${a}`)).data;
  assert.deepEqual([moved.date, moved.start], ['2090-01-11', '10:00']);
  assert.equal((await noticesOf(teacher))[0], '1월 10일 수업이 1월 11일 10:00로 바뀌었어요');
  assert.equal((await answer(parent, first, 'approve')).status, 409);

  // 학생이 둘이면 둘 다 동의해야 하고, 학부모가 자녀 대신 답할 수 있다
  const friend = await signIn('prop-f', 'student', 'signup', '이서연');
  await api(friend, 'POST', `/invites/${studentCode}/join`);
  const second = (await offer(b, { date: '2090-01-18' })).data.id;
  assert.equal((await answer(parent, second, 'approve')).data.done, false);
  assert.equal((await api(student, 'GET', `/lessons/${b}`)).data.date, '2090-01-17');
  assert.equal((await answer(student, second, 'approve')).status, 403); // 학부모가 이미 답했다
  assert.deepEqual([(await list(teacher))[0].agreed, (await list(teacher))[0].students], [1, 2]);
  assert.equal((await answer(friend, second, 'reject', { reason: '학원이 있어요' })).status, 200);
  assert.equal((await noticesOf(teacher))[0], '1월 17일 수업 변경 제안이 거절됐어요');
  const third = (await offer(b, { date: '2090-01-18' })).data.id;
  assert.equal((await answer(student, third, 'cancel')).status, 403);
  assert.equal((await answer(teacher, third, 'cancel')).status, 200);
  const fourth = (await offer(b, { date: '2090-01-18' })).data.id;
  const both = await Promise.all([answer(student, fourth, 'approve'), answer(friend, fourth, 'approve')]);
  assert.deepEqual(both.map((r) => r.data.done).sort(), [false, true]); // 동시에 동의해도 한 번만 바뀐다
  assert.equal((await api(friend, 'GET', `/lessons/${b}`)).data.date, '2090-01-18');
});

test('회원 탈퇴 시 계정과 연결된 데이터가 정리되고 세션이 만료된다', { skip }, async () => {
  const { teacher, student, parent, groupId } = await makeClass('bye');
  const [lessonId] = (await api(teacher, 'POST', '/lessons', lesson(groupId))).data.ids;
  await api(teacher, 'POST', '/homeworks', { groupId, title: '탈퇴 테스트 과제', date: '2090-01-14', time: '17:00' });
  await api(teacher, 'POST', '/progress/units', { groupId, titles: ['1단원'] });
  await api(parent, 'POST', '/feedbacks/request', { groupId, studentId: (await api(teacher, 'GET', '/groups')).data[0].students[0].id });
  await api(student, 'POST', '/requests', { lessonId, date: '2090-01-11', start: '10:00', end: '11:30', place: cafe.name });

  // 학생 탈퇴 → 세션 무효화 및 재가입 가능
  assert.equal((await api(student, 'DELETE', '/profile')).status, 200);
  assert.equal((await api(student, 'GET', '/me')).status, 401);
  assert.equal((await signIn('bye-s', 'student', 'signup', '재가입학생')).to, '/invite');

  // 학부모 탈퇴 → 세션 무효화
  assert.equal((await api(parent, 'DELETE', '/profile')).status, 200);
  assert.equal((await api(parent, 'GET', '/me')).status, 401);

  // 교사 탈퇴 → 수업 그룹과 하위 기록까지 함께 삭제
  assert.equal((await api(teacher, 'DELETE', '/profile')).status, 200);
  assert.equal((await api(teacher, 'GET', '/me')).status, 401);
  const left = await db.query('SELECT id FROM class_groups WHERE id = $1', [groupId]);
  assert.equal(left.rowCount, 0);
});
