// 어떤 주소로 요청이 오면 무엇을 보내 줄지 정하는 파일.
import express from 'express';
import path from 'node:path';

export const app = express();
const publicDir = path.join(import.meta.dirname, 'public');

app.use(express.json());

// public 폴더의 파일을 그대로 보여 준다. /login 은 public/login.html 을 뜻한다.
app.use(express.static(publicDir, { extensions: ['html'] }));

// 서버가 살아 있는지 확인하는 주소
app.get('/api/health', (req, res) => {
  res.json({ ok: true });
});

// 위에서 처리하지 못한 주소
app.use('/api', (req, res) => {
  res.status(404).json({ error: '없는 API 주소예요.' });
});
app.use((req, res) => {
  res.status(404).sendFile(path.join(publicDir, '404.html'));
});
