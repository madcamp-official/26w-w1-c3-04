// 서버를 켜는 파일. 설정을 읽어 app.js에 넘겨 준다.
import { createApp } from './app.js';
import { updateDb } from './db/update.js';
import { createDb } from './src/db.js';
import { createGoogle } from './src/google.js';

const port = process.env.PORT || 3000;
const baseUrl = (process.env.BASE_URL || `http://localhost:${port}`).replace(/\/$/, '');

const google = createGoogle({
  clientId: process.env.GOOGLE_CLIENT_ID,
  clientSecret: process.env.GOOGLE_CLIENT_SECRET,
  baseUrl,
});
if (!google) console.log('Google 로그인 키가 없어서 로그인은 아직 안 돼요. docs/setup.md를 보세요.');

const db = createDb();
// 실패해도 서버는 켠다. 데이터베이스 주소가 틀렸으면 이유가 터미널에 나온다.
await updateDb(db).catch((error) => console.error('데이터베이스를 확인하지 못했어요:', error.message));

const app = createApp({ db, google, baseUrl });

app.listen(port, (error) => {
  if (error) throw error;
  console.log(`TutorLog 서버가 켜졌어요: ${baseUrl}`);
});
