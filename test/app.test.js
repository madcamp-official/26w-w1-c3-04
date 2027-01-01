// npm test 로 실행한다. 서버를 잠깐 켜서 주소마다 알맞은 답이 오는지 확인한다.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { app } from '../app.js';

let server;
let url;

before(async () => {
  server = app.listen(0); // 0은 비어 있는 번호를 알아서 쓰라는 뜻
  await new Promise((resolve) => server.once('listening', resolve));
  url = `http://localhost:${server.address().port}`;
});
after(() => server.close());

test('서버 상태를 알려 준다', async () => {
  const res = await fetch(`${url}/api/health`);
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { ok: true });
});

test('회원가입과 로그인 화면이 열린다', async () => {
  assert.match(await (await fetch(url)).text(), /<h1>회원가입<\/h1>/);
  assert.match(await (await fetch(`${url}/login`)).text(), /<h1>로그인<\/h1>/);
});

test('없는 주소는 404로 답한다', async () => {
  const page = await fetch(`${url}/nothing`);
  assert.equal(page.status, 404);
  assert.match(await page.text(), /없는 페이지예요/);

  const api = await fetch(`${url}/api/nothing`);
  assert.equal(api.status, 404);
  assert.equal(typeof (await api.json()).error, 'string');
});
