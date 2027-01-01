// 서버를 켜는 파일. 실제 기능은 app.js에 있다.
import { app } from './app.js';

const port = process.env.PORT || 3000;

app.listen(port, (error) => {
  if (error) throw error;
  console.log(`TutorLog 서버가 켜졌어요: http://localhost:${port}`);
});
