// 데이터베이스(PostgreSQL)와 연결하는 파일.
import pg from 'pg';

export function createDb(url = process.env.DATABASE_URL) {
  if (!url) throw new Error('.env 파일에 DATABASE_URL을 채워 주세요. 방법은 docs/setup.md에 있어요.');

  const isLocal = ['localhost', '127.0.0.1'].includes(new URL(url).hostname);
  const pool = new pg.Pool({
    connectionString: url,
    max: 5,
    // 연결을 새로 여는 데는 시간이 걸린다. 3개는 계속 열어 두고, 나머지는 1분 동안 안 쓰면 닫는다.
    // 더 늘리지 않는 이유: Supabase 무료의 연결은 15개쯤이고, 배포 서버와 팀원 컴퓨터가 나눠 쓴다.
    min: 3,
    idleTimeoutMillis: 60 * 1000,
    keepAlive: true,
    // Supabase와 주고받는 내용을 암호화한다. 인증서가 진짜인지까지는 확인하지 않는다.
    ssl: isLocal ? false : { rejectUnauthorized: false },
  });
  // 쉬고 있던 연결이 끊겨도 서버가 꺼지지 않게 한다. 다음 요청 때 새로 연결된다.
  pool.on('error', (error) => console.error('DB 연결이 끊겼어요:', error.message));

  return {
    query: (sql, values) => pool.query(sql, values),
    end: () => pool.end(),

    // 여러 작업을 한 묶음으로 처리한다. 하나라도 실패하면 전부 취소한다.
    async transaction(work) {
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        const result = await work(client);
        await client.query('COMMIT');
        return result;
      } catch (error) {
        await client.query('ROLLBACK').catch(() => {});
        throw error;
      } finally {
        client.release();
      }
    },
  };
}
