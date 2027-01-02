// 화면 파일(HTML, CSS, JavaScript)을 보내 주는 파일.
// 배포한 서버에서는 브라우저가 한 번 받은 CSS와 JavaScript를 다시 묻지 않고 바로 쓰게 해서 화면이 빨리 바뀐다.
import express from 'express';
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';

const PAGES = ['account', 'home', 'group', 'schedule', 'study']; // 화면(HTML)이 들어 있는 폴더

// 파일 내용으로 만든 버전 번호. 파일을 하나라도 고치면 번호가 달라진다.
function readVersion(folder) {
  const hash = createHash('sha256');
  const files = readdirSync(folder, { recursive: true, withFileTypes: true }).filter((file) => file.isFile())
    .map((file) => path.join(file.parentPath, file.name)).sort();
  for (const file of files) hash.update(path.relative(folder, file)).update(readFileSync(file));
  return hash.digest('hex').slice(0, 10);
}

// keep: 브라우저가 파일을 기억하게 할지. 내 컴퓨터에서 개발할 때는 고친 것이 바로 보이도록 끈다.
export function pageRoutes(frontend, { keep }) {
  const router = express.Router();

  if (keep) {
    const version = readVersion(frontend);
    // HTML 속의 /common/style.css 를 /v/버전/common/style.css 로 바꿔 보낸다.
    // 새로 배포하면 버전이 달라져 주소가 바뀌므로, 브라우저가 예전 파일을 쓰는 일은 없다.
    for (const page of PAGES) {
      for (const file of readdirSync(path.join(frontend, page)).filter((name) => name.endsWith('.html'))) {
        const html = readFileSync(path.join(frontend, page, file), 'utf8')
          .replace(/(src|href)="\/((?:common|account|home|group|schedule|study)\/)/g, `$1="/v/${version}/$2`);
        const name = file.slice(0, -'.html'.length);
        router.get(name === 'index' ? '/' : `/${name}`, (req, res) => {
          res.set('cache-control', 'public, max-age=0').type('html').send(html);
        });
      }
    }
    router.use(`/v/${version}`, express.static(frontend, { index: false, redirect: false, immutable: true, maxAge: '1y' }));
    // 새로 배포하는 사이에 예전 주소로 물어보면 지금 파일을 주되, 기억하지는 않게 한다.
    router.use('/v/:old', express.static(frontend, { index: false, redirect: false }));
  }

  // 화면의 주소에는 폴더 이름이 들어가지 않는다. /login 은 frontend/account/login.html 을 뜻한다.
  for (const page of PAGES) router.use(express.static(path.join(frontend, page), { extensions: ['html'] }));
  // 화면이 쓰는 나머지 파일은 폴더 이름까지 적는다. 예: /common/style.css
  router.use(express.static(frontend, { index: false, redirect: false }));
  return router;
}
