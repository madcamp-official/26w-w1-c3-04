// 서버를 켜는 파일. 설정을 읽어 app.js에 넘겨 준다.
import { createApp } from './app.js';
import { createCipher } from './src/crypto.js';
import { createDb } from './src/db.js';
import { createCalendarClient, createGoogle } from './src/google.js';

const port = process.env.PORT || 3000;
const baseUrl = (process.env.BASE_URL || `http://localhost:${port}`).replace(/\/$/, '');

const google = createGoogle({
  clientId: process.env.GOOGLE_CLIENT_ID,
  clientSecret: process.env.GOOGLE_CLIENT_SECRET,
  baseUrl,
});
if (!google) console.log('Google 로그인 키가 없어서 로그인은 아직 안 돼요. docs/setup.md를 보세요.');

const cipher = createCipher(process.env.TOKEN_ENCRYPTION_KEY);
if (!cipher) console.log('TOKEN_ENCRYPTION_KEY가 없어서 Google 캘린더 동기화는 아직 안 돼요. docs/setup.md를 보세요.');

const calendarClient = createCalendarClient({ google });
const app = createApp({ db: createDb(), google, calendarClient, cipher, baseUrl });

app.listen(port, (error) => {
  if (error) throw error;
  console.log(`TutorLog 서버가 켜졌어요: ${baseUrl}`);
});
