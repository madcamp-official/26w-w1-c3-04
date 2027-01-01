// 이미 만든 데이터베이스를 새 코드에 맞게 고친다. 서버를 켤 때 자동으로 실행된다.
// 저장된 데이터는 지우지 않고, 이미 고쳤으면 아무것도 하지 않는다.
export async function updateDb(db) {
  const { rows } = await db.query(
    `SELECT to_regclass('public.files') IS NOT NULL AS ready, EXISTS (
       SELECT 1 FROM information_schema.columns
       WHERE table_schema = 'public' AND table_name = 'files' AND column_name = 'content') AS done`,
  );
  if (!rows[0].ready || rows[0].done) return;
  await db.query(`
    ALTER TABLE files ADD COLUMN IF NOT EXISTS content bytea;
    ALTER TABLE files ALTER COLUMN storage_path DROP NOT NULL;`);
  console.log('데이터베이스에 과제 파일을 저장할 자리를 만들었어요.');
}
