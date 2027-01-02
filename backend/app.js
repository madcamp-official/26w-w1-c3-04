// 어떤 주소로 요청이 오면 무엇을 보내 줄지 정하는 파일.
import express from 'express';
import path from 'node:path';
import { authRoutes, loadUser } from './account/auth.js';
import { calendarRoutes, createCalendarSync } from './schedule/calendar.js';
import { UserError } from './common/errors.js';
import { feedbackRoutes } from './study/feedbacks.js';
import { fileRoutes } from './study/files.js';
import { groupRoutes } from './group/groups.js';
import { homeworkRoutes } from './study/homeworks.js';
import { consentRoutes } from './account/consents.js';
import { inviteRoutes } from './account/invites.js';
import { lessonRoutes } from './schedule/lessons.js';
import { notificationRoutes, tellLateHomeworks } from './home/notifications.js';
import { profileRoutes } from './account/profile.js';
import { progressRoutes } from './study/progress.js';
import { requestRoutes } from './schedule/requests.js';

const frontend = path.join(import.meta.dirname, '../frontend');
const PAGES = ['account', 'home', 'group', 'schedule', 'study']; // 화면(HTML)이 들어 있는 폴더

export function createApp({ db, google, calendarClient = null, cipher = null, baseUrl, kakaoMapKey = '' }) {
  const app = express();
  app.use(express.json());

  // 화면의 주소에는 폴더 이름이 들어가지 않는다. /login 은 frontend/account/login.html 을 뜻한다.
  for (const page of PAGES) app.use(express.static(path.join(frontend, page), { extensions: ['html'] }));
  // 화면이 쓰는 나머지 파일은 폴더 이름까지 적는다. 예: /common/style.css
  app.use(express.static(frontend, { index: false, redirect: false }));

  // 서버가 살아 있는지 확인하는 주소
  app.get('/api/health', (req, res) => {
    res.json({ ok: true });
  });

  // 화면에서 쓰는 공개 설정 (카카오맵 JavaScript 키 등)
  app.get('/api/config', (req, res) => {
    res.json({ kakaoMapKey: kakaoMapKey || null });
  });

  const calendarSync = createCalendarSync({ db, google, calendarClient, cipher });

  app.use(loadUser(db));
  app.use(calendarRoutes({ db, google, calendarClient, cipher, baseUrl, calendarSync }));
  app.use('/api/me', tellLateHomeworks(db));
  app.use(authRoutes({ db, google, baseUrl }));
  app.use('/api/groups', groupRoutes({ db }));
  app.use('/api/invites', inviteRoutes({ db }));
  app.use('/api/consents', consentRoutes({ db }));
  app.use('/api/lessons', lessonRoutes({ db, calendarSync }));
  app.use('/api/requests', requestRoutes({ db, calendarSync }));
  app.use('/api/homeworks', homeworkRoutes({ db }));
  app.use('/api/files', fileRoutes({ db }));
  app.use('/api/progress', progressRoutes({ db }));
  app.use('/api/feedbacks', feedbackRoutes({ db }));
  app.use('/api/profile', profileRoutes({ db, baseUrl, google, cipher }));
  app.use('/api/notifications', notificationRoutes({ db }));

  // 위에서 처리하지 못한 주소
  app.use('/api', (req, res) => {
    res.status(404).json({ error: '없는 API 주소예요.' });
  });
  app.use((req, res) => {
    res.status(404).sendFile(path.join(frontend, 'common/404.html'));
  });

  // 오류가 나면 여기로 온다. 4로 시작하는 번호는 요청이 잘못된 것, 500은 서버 문제다.
  app.use((error, req, res, next) => {
    if (res.headersSent) return next(error);
    const status = error instanceof UserError || (error.status >= 400 && error.status < 500) ? error.status : 500;
    if (status === 500) console.error(error);
    const message = status === 413 ? `파일은 하나에 ${error.limit === 5 * 1024 * 1024 ? 5 : 10}MB까지 올릴 수 있어요.` : error instanceof UserError ? error.message : status === 500 ? '잠시 문제가 생겼어요. 다시 시도해 주세요.' : '요청이 올바르지 않아요.';
    res.status(status).json({ error: message, ...(error instanceof UserError && error.extra) });
  });
  return app;
}
