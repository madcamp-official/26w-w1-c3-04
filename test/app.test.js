// npm test 로 실행한다. 가짜 Google과 연습용 데이터베이스로 실제 흐름을 확인한다.
// TEST_DATABASE_URL의 테이블은 전부 지우고 새로 만드니, 진짜 데이터베이스를 넣으면 안 된다.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createApp } from '../app.js';
import { createDb } from '../src/db.js';

const testUrl = process.env.TEST_DATABASE_URL;
if (testUrl && !new URL(testUrl).pathname.endsWith('_test')) {
  throw new Error('TEST_DATABASE_URL의 데이터베이스 이름은 _test로 끝나야 해요.');
}
const skip = testUrl ? false : 'TEST_DATABASE_URL이 없어서 건너뜀';

let server, url, db;

// 로그인 코드(code)를 그대로 Google 계정 번호로 쓰는 가짜 Google
const google = {
  getLoginUrl: ({ state }) => `https://google.test/?state=${state}`,
  getProfile: async ({ code }) => {
    if (code === 'bad') throw new Error('가짜 오류');
    return { googleId: code, email: `${code}@example.com`, photoUrl: null };
  },
};

before(async () => {
  if (testUrl) {
    db = createDb(testUrl);
    await db.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public;');
    await db.query(await readFile(new URL('../db/schema.sql', import.meta.url), 'utf8'));
  }
  server = createApp({ db, google, baseUrl: 'http://localhost' }).listen(0);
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
