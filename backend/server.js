// 서버를 켜는 파일. 설정을 읽어 app.js에 넘겨 준다.
import { createApp } from './app.js';
import { updateDb } from '../database/update.js';
import { createCipher } from './common/crypto.js';
import { createDb } from './common/db.js';
import { createCalendarClient, createGoogle } from './schedule/google.js';

const port = process.env.PORT || 3000;
const baseUrl = (process.env.BASE_URL || process.env.RENDER_EXTERNAL_URL || `http://localhost:${port}`).replace(/\/$/, '');

const google = createGoogle({
  clientId: process.env.GOOGLE_CLIENT_ID,
  clientSecret: process.env.GOOGLE_CLIENT_SECRET,
  baseUrl,
});
if (!google) console.log('Google 로그인 키가 없어서 로그인은 아직 안 돼요. docs/setup.md를 보세요.');

const db = createDb();
// 실패해도 서버는 켠다. 데이터베이스 주소가 틀렸으면 이유가 터미널에 나온다.
await updateDb(db).catch((error) => console.error('데이터베이스를 확인하지 못했어요:', error.message));

const tokenSecret = process.env.TOKEN_ENCRYPTION_KEY
  || (process.env.GOOGLE_CLIENT_SECRET ? `tutorlog-calendar:${process.env.GOOGLE_CLIENT_SECRET}` : null);
const cipher = createCipher(tokenSecret);
if (!process.env.TOKEN_ENCRYPTION_KEY && cipher) {
  console.log('TOKEN_ENCRYPTION_KEY가 없어 GOOGLE_CLIENT_SECRET 기반 키로 Google 캘린더 토큰을 암호화해요.');
}

const calendarClient = createCalendarClient({ google });
const kakaoMapKey = (process.env.KAKAO_MAP_APP_KEY || '').trim();
const app = createApp({ db, google, calendarClient, cipher, baseUrl, kakaoMapKey });

app.listen(port, (error) => {
  if (error) throw error;
  console.log(`TutorLog 서버가 켜졌어요: ${baseUrl}`);
});
