// npm run db:setup 으로 실행한다. 빈 데이터베이스에 테이블을 만든다.
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { createDb } from '../backend/common/db.js';

const db = createDb();
const { rows } = await db.query(`SELECT to_regclass('public.users') IS NOT NULL AS exists`);

if (rows[0].exists) {
  console.log('테이블이 이미 있어서 아무것도 바꾸지 않았어요.');
} else {
  const schema = await readFile(path.join(import.meta.dirname, 'schema.sql'), 'utf8');
  await db.transaction((tx) => tx.query(schema)); // 중간에 실패하면 전부 없던 일이 된다
  console.log('테이블을 모두 만들었어요.');
}
await db.end();
