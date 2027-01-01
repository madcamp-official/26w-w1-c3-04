// npm test 로 실행한다. 가짜 Google과 연습용 데이터베이스로 실제 흐름을 확인한다.
// TEST_DATABASE_URL의 테이블은 전부 지우고 새로 만드니, 진짜 데이터베이스를 넣으면 안 된다.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createApp } from '../app.js';
import { formatGoogleEventForUi, lessonToGoogleEvent, parseGoogleEventPeriod, subtractInterval } from '../src/calendar.js';
import { createCipher } from '../src/crypto.js';
import { createDb } from '../src/db.js';
import { updateDb } from '../db/update.js';

const testUrl = process.env.TEST_DATABASE_URL;
if (testUrl && !new URL(testUrl).pathname.endsWith('_test')) {
  throw new Error('TEST_DATABASE_URL의 데이터베이스 이름은 _test로 끝나야 해요.');
}
const skip = testUrl ? false : 'TEST_DATABASE_URL이 없어서 건너뜀';

let server, url, db;

// 로그인 코드(code)를 그대로 Google 계정 번호로 쓰는 가짜 Google
const fakeCalendars = new Map(); // refreshToken -> Map<eventId, event>
let fakeEventSeq = 0;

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
  async listCalendars() {
    return [{ id: 'primary', summary: '기본 캘린더 (기본)', primary: true }];
  },
  async createEvent(refreshToken, _calendarId, body) {
    const store = fakeCalendars.get(refreshToken) ?? new Map();
    fakeCalendars.set(refreshToken, store);
    const id = `g-evt-${++fakeEventSeq}`;
    const saved = { id, etag: `"etag-${fakeEventSeq}-1"`, status: 'confirmed', ...body };
    store.set(id, saved);
    return saved;
  },
  async updateEvent(refreshToken, _calendarId, eventId, body) {
    const store = fakeCalendars.get(refreshToken) ?? new Map();
    const prev = store.get(eventId) ?? { id: eventId };
    const saved = { ...prev, ...body, id: eventId, etag: `"etag-${eventId}-${Date.now()}-${++fakeEventSeq}"`, status: 'confirmed' };
    store.set(eventId, saved);
    return saved;
  },
  async deleteEvent(refreshToken, _calendarId, eventId) {
    const store = fakeCalendars.get(refreshToken);
    if (store?.has(eventId)) store.set(eventId, { id: eventId, status: 'cancelled', etag: `"etag-del-${++fakeEventSeq}"` });
  },
  async listChanges(refreshToken) {
    const store = fakeCalendars.get(refreshToken) ?? new Map();
    return { items: [...store.values()], nextSyncToken: `sync-${++fakeEventSeq}` };
  },
  async listRangeEvents(refreshToken, _calendarId, { timeMin, timeMax }) {
    const store = fakeCalendars.get(refreshToken) ?? new Map();
    const min = new Date(timeMin);
    const max = new Date(timeMax);
    return [...store.values()].filter((ev) => {
      if (ev.status === 'cancelled') return false;
      const start = new Date(ev.start?.dateTime ?? `${ev.start?.date}T00:00:00+09:00`);
      return start >= min && start < max;
    });
  },
  async queryFreeBusy(refreshToken, { timeMin, timeMax }) {
    const events = await this.listRangeEvents(refreshToken, 'primary', { timeMin, timeMax });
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
    await db.query(await readFile(new URL('../db/schema.sql', import.meta.url), 'utf8'));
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

const math = {
  name: '고2 수학', subject: '수학', color: '#2563EB',
  times: [{ weekday: 2, start: '17:00', end: '18:30' }, { weekday: 4, start: '17:00', end: '18:30' }],
  place: { type: 'offline', name: '한빛 스터디카페 2층' },
};

test('화면이 열리고 없는 주소는 404로 답한다', async () => {
  assert.deepEqual(await (await fetch(`${url}/api/health`)).json(), { ok: true });
  assert.match(await (await fetch(url)).text(), /<h1>회원가입<\/h1>/);
  assert.match(await (await fetch(`${url}/login`)).text(), /<h1>로그인<\/h1>/);
  assert.match(await (await fetch(`${url}/calendar`)).text(), /href="\/auth\/google\/calendar"/);
  assert.match(await (await fetch(`${url}/home`)).text(), /id="home-google-sync"/);
  assert.equal((await api(null, 'GET', '/calendar/status')).status, 401);
  assert.equal((await api(null, 'POST', '/calendar/sync')).status, 401);
  assert.equal((await fetch(`${url}/auth/google/calendar`, { redirect: 'manual' })).headers.get('location'), '/login');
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

  const wrong = [{ name: ' ' }, { color: 'red' }, { times: [] }, { times: [{ weekday: 1, start: '18:00', end: '17:00' }] },
    { place: { type: 'online', name: '온라인', onlineUrl: 'javascript:alert(1)' } }];
  for (const change of wrong) assert.equal((await api(teacher, 'PUT', `/groups/${data.id}`, { ...math, ...change })).status, 400);

  const online = { type: 'online', name: '온라인', onlineUrl: 'https://example.com/class' };
  await api(teacher, 'PUT', `/groups/${data.id}`, { ...math, name: '고3 수학', times: math.times.slice(1), place: online });
  const [group] = (await api(teacher, 'GET', '/groups')).data;
  assert.equal(group.name, '고3 수학');
  assert.equal(group.times.length, 1);
  assert.deepEqual(group.place, online);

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

  assert.equal((await ask(teacher, 0)).status, 403);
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
  assert.equal(await connectCalendar(teacher, 'gcal-t'), '/calendar?calendar_synced=ok');
  assert.equal(await connectCalendar(student, 'gcal-s'), '/calendar?calendar_synced=ok');
  assert.equal((await api(teacher, 'GET', '/calendar/status')).data.connected, true);

  // 수업 등록 -> 교사와 학생 Google 캘린더에 자동 Push
  const { ids } = (await api(teacher, 'POST', '/lessons', lesson(groupId))).data;
  const teacherStore = fakeCalendars.get('refresh-gcal-t');
  const studentStore = fakeCalendars.get('refresh-gcal-s');
  assert.equal(teacherStore.size, 1);
  assert.equal(studentStore.size, 1);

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

  // 개인 Google 일정 추가 -> 달력 API와 가능 시간(availability)에 반영
  teacherStore.set('personal-1', {
    id: 'personal-1', status: 'confirmed', summary: '병원 예약',
    start: { dateTime: '2090-01-10T14:00:00+09:00' },
    end: { dateTime: '2090-01-10T15:00:00+09:00' },
  });
  const personal = (await api(teacher, 'GET', '/calendar/google-events?from=2090-01-10&to=2090-01-10')).data;
  assert.deepEqual(personal.map((e) => e.title), ['병원 예약']);
  const avail = (await api(teacher, 'GET', `/lessons/availability?groupId=${groupId}&date=2090-01-10&minutes=60`)).data;
  assert.equal(avail.slots.some((s) => s.start === '14:00'), false);

  // 수업 삭제 -> Google 캘린더에서도 삭제되고 연결 해제 가능
  assert.equal((await api(teacher, 'DELETE', `/lessons/${ids[0]}`)).status, 200);
  assert.equal(teacherStore.get(teacherEvent.id).status, 'cancelled');
  assert.equal((await api(teacher, 'DELETE', '/calendar/connection')).status, 200);
  assert.equal((await api(teacher, 'GET', '/calendar/status')).data.connected, false);
});
