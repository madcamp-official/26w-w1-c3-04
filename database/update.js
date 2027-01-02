// 이미 만든 데이터베이스를 새 코드에 맞게 고친다. 서버를 켤 때 자동으로 실행된다.
// 저장된 데이터는 지우지 않고, 이미 고쳤으면 아무것도 하지 않는다.
const hasColumn = (table, column) => `EXISTS (SELECT 1 FROM information_schema.columns
  WHERE table_schema = 'public' AND table_name = '${table}' AND column_name = '${column}')`;

// [이미 고쳤는지 확인하는 SQL, 고치는 SQL, 고친 뒤 남길 말]
const UPDATES = [
  [hasColumn('files', 'content'), `
    ALTER TABLE files ADD COLUMN IF NOT EXISTS content bytea;
    ALTER TABLE files ALTER COLUMN storage_path DROP NOT NULL;`,
  '과제 파일을 저장할 자리를 만들었어요.'],
  // 이미 마감이 지난 과제는 알린 것으로 해서, 예전 과제의 알림이 한꺼번에 오지 않게 한다.
  [hasColumn('homeworks', 'late_told_at'), `
    ALTER TABLE homeworks ADD COLUMN IF NOT EXISTS late_told_at timestamptz;
    UPDATE homeworks SET late_told_at = now() WHERE due_at <= now();`,
  '과제 마감 알림에 쓸 칸을 만들었어요.'],
  [hasColumn('google_events', 'deleted_at'),
    'ALTER TABLE google_events ADD COLUMN IF NOT EXISTS deleted_at timestamptz;',
    'Google 캘린더에서 지운 수업을 표시할 칸을 만들었어요.'],
  [hasColumn('google_calendars', 'calendar_selected'), `
    ALTER TABLE google_calendars ADD COLUMN IF NOT EXISTS calendar_selected boolean NOT NULL DEFAULT true;
    ALTER TABLE google_calendars ALTER COLUMN calendar_selected SET DEFAULT false;`,
  'Google 캘린더 대상 선택 여부를 저장할 칸을 만들었어요.'],
  ["to_regclass('public.profile_photos') IS NOT NULL", `
    CREATE TABLE IF NOT EXISTS profile_photos (
      user_id    bigint PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
      type       text NOT NULL CHECK (type IN ('image/jpeg','image/png')),
      content    bytea NOT NULL,
      updated_at timestamptz NOT NULL DEFAULT now()
    );
    ALTER TABLE profile_photos ENABLE ROW LEVEL SECURITY;`,
  '프로필 사진을 저장할 자리를 만들었어요.'],
  ["to_regclass('public.change_answers') IS NOT NULL", `
    CREATE TABLE IF NOT EXISTS change_answers (
      request_id bigint NOT NULL REFERENCES change_requests(id) ON DELETE CASCADE,
      student_id bigint NOT NULL REFERENCES users(id), -- 학부모가 대신 답하면 그 자녀
      created_at timestamptz NOT NULL DEFAULT now(),
      PRIMARY KEY (request_id, student_id)
    );
    ALTER TABLE change_answers ENABLE ROW LEVEL SECURITY;`,
  '선생님의 일정 제안에 답할 자리를 만들었어요.'],
  // 예전 그룹은 비워 두고, 교사가 그룹을 편집할 때 고른다.
  [hasColumn('class_groups', 'school_level'), `
    ALTER TABLE class_groups ADD COLUMN IF NOT EXISTS school_level text
      CHECK (school_level IN ('elementary','middle','high'));`,
  '수업 그룹의 학교급을 저장할 칸을 만들었어요.'],
  [hasColumn('users', 'high_school'), `
    ALTER TABLE users ADD COLUMN IF NOT EXISTS middle_school varchar(40);
    ALTER TABLE users ADD COLUMN IF NOT EXISTS high_school varchar(40);`,
  '교사의 출신 학교를 저장할 칸을 만들었어요.'],
  [hasColumn('users', 'school'),
    'ALTER TABLE users ADD COLUMN IF NOT EXISTS school varchar(40);',
  '학생의 학교를 저장할 칸을 만들었어요.'],
  [hasColumn('users', 'google_calendar_id'),
    'ALTER TABLE users ADD COLUMN IF NOT EXISTS google_calendar_id text;',
  'TutorLog 전용 Google 캘린더를 기억할 칸을 만들었어요.'],
  ["to_regclass('public.consents') IS NOT NULL", `
    CREATE TABLE IF NOT EXISTS consents (
      student_id   bigint PRIMARY KEY REFERENCES users(id),
      group_id     bigint NOT NULL REFERENCES class_groups(id),
      parent_email text NOT NULL,                      -- 학생이 적은 학부모의 Google 이메일 (소문자)
      parent_id    bigint REFERENCES users(id),        -- 동의한 학부모
      requested_at timestamptz NOT NULL DEFAULT now(),
      approved_at  timestamptz                         -- 비어 있으면 아직 기다리는 중
    );
    ALTER TABLE consents ENABLE ROW LEVEL SECURITY;`,
  '학부모 동의를 저장할 자리를 만들었어요.'],
];

export async function updateDb(db) {
  const { rows } = await db.query("SELECT to_regclass('public.google_events') IS NOT NULL AS ready");
  if (!rows[0].ready) return; // 아직 npm run db:setup 을 하지 않았다
  for (const [check, sql, message] of UPDATES) {
    const { rows: [{ done }] } = await db.query(`SELECT ${check} AS done`);
    if (done) continue;
    await db.query(sql); // 여러 줄도 한 묶음으로 처리되어, 실패하면 전부 취소된다
    console.log(`데이터베이스: ${message}`);
  }
}
