-- TutorLog DB 스키마 초안 v0.1 (2027-01-01) · PostgreSQL
-- 시각은 모두 timestamptz로 저장하고, 화면에서 Asia/Seoul로 바꿔 보여 준다.
-- 삭제 표시(deleted_at, revoked_at)가 비어 있으면 현재 쓰는 데이터다.

-- ===== 1단계: 로그인, 그룹, 일정 =====

-- 사용자 (교사, 학생, 학부모)
CREATE TABLE users (
  id              bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  google_id       text NOT NULL UNIQUE,            -- Google이 주는 고유 번호 (비밀번호는 저장하지 않음)
  email           text NOT NULL UNIQUE,
  name            varchar(30) NOT NULL,
  role            text NOT NULL CHECK (role IN ('teacher','student','parent')),
  phone           varchar(20),
  middle_school   varchar(40),                     -- 교사의 출신 학교 (선택)
  high_school     varchar(40),
  school          varchar(40),                     -- 학생의 학교 (선택)
  photo_url       text,
  google_calendar_id text,                         -- TutorLog가 이 사람의 Google에 만든 캘린더. 연결을 끊어도 남겨 두고 다시 쓴다
  notify_schedule boolean NOT NULL DEFAULT true,   -- 프로필의 알림 설정
  notify_homework boolean NOT NULL DEFAULT true,
  notify_feedback boolean NOT NULL DEFAULT true,
  created_at      timestamptz NOT NULL DEFAULT now() -- 가입일
);

-- 로그인 상태. 브라우저 쿠키에는 원래 값을, 여기에는 해시한 값만 저장한다
CREATE TABLE sessions (
  token_hash text PRIMARY KEY,
  user_id    bigint NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- 직접 올린 프로필 사진
CREATE TABLE profile_photos (
  user_id    bigint PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  type       text NOT NULL CHECK (type IN ('image/jpeg','image/png')),
  content    bytea NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- 학부모와 자녀 연결
CREATE TABLE parent_children (
  parent_id  bigint NOT NULL REFERENCES users(id),
  student_id bigint NOT NULL REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (parent_id, student_id),
  CHECK (parent_id <> student_id)
);

-- 수업 그룹
CREATE TABLE class_groups (
  id         bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  teacher_id bigint NOT NULL REFERENCES users(id),
  name       varchar(40) NOT NULL,                 -- 고2 수학
  subject    varchar(20) NOT NULL,                 -- 수학
  school_level text CHECK (school_level IN ('elementary','middle','high')), -- 초등학생 이하, 중학생, 고등학생. 예전 그룹은 비어 있다
  color      char(7) NOT NULL,                     -- #2563EB
  status     text NOT NULL DEFAULT 'active' CHECK (status IN ('active','archived')),
  created_at timestamptz NOT NULL DEFAULT now()
);

-- 그룹에 참여한 학생과 학부모
CREATE TABLE group_members (
  group_id   bigint NOT NULL REFERENCES class_groups(id),
  user_id    bigint NOT NULL REFERENCES users(id),
  joined_at  timestamptz NOT NULL DEFAULT now(),
  revoked_at timestamptz,                          -- 내보낸 시각
  PRIMARY KEY (group_id, user_id)
);

-- 초대 코드
CREATE TABLE invite_codes (
  id         bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  group_id   bigint NOT NULL REFERENCES class_groups(id),
  role       text NOT NULL CHECK (role IN ('student','parent')),
  student_id bigint REFERENCES users(id),          -- 학부모 코드일 때 연결할 자녀
  code       varchar(20) NOT NULL UNIQUE,          -- MATH-7Q2K
  expires_at timestamptz NOT NULL DEFAULT now() + interval '7 days',
  revoked_at timestamptz,                          -- '새 코드'를 눌러 못 쓰게 된 시각
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK ((role = 'parent') = (student_id IS NOT NULL))
);
-- 쓸 수 있는 코드는 학생용은 그룹당 하나, 학부모용은 그룹의 자녀당 하나
CREATE UNIQUE INDEX one_student_code ON invite_codes(group_id) WHERE role = 'student' AND revoked_at IS NULL;
CREATE UNIQUE INDEX one_parent_code ON invite_codes(group_id, student_id) WHERE role = 'parent' AND revoked_at IS NULL;

-- 초등학생 이하 그룹에 참여하는 학생의 학부모 동의 (학생마다 한 줄)
CREATE TABLE consents (
  student_id   bigint PRIMARY KEY REFERENCES users(id),
  group_id     bigint NOT NULL REFERENCES class_groups(id),
  parent_email text NOT NULL,                      -- 학생이 적은 학부모의 Google 이메일 (소문자)
  parent_id    bigint REFERENCES users(id),        -- 동의한 학부모
  requested_at timestamptz NOT NULL DEFAULT now(),
  approved_at  timestamptz                         -- 비어 있으면 아직 기다리는 중
);

-- 그룹의 정규 수업 시간 (요일마다 한 줄)
CREATE TABLE group_times (
  id         bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  group_id   bigint NOT NULL REFERENCES class_groups(id) ON DELETE CASCADE,
  weekday    smallint NOT NULL CHECK (weekday BETWEEN 1 AND 7), -- 1 월요일 ~ 7 일요일
  start_time time NOT NULL,
  end_time   time NOT NULL,
  CHECK (end_time > start_time)
);

-- 수업 장소
CREATE TABLE places (
  id         bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  group_id   bigint NOT NULL REFERENCES class_groups(id),
  type       text NOT NULL CHECK (type IN ('offline','online')),
  name       varchar(80) NOT NULL,                 -- 한빛 스터디카페 2층
  address    text,
  lat        numeric(9,6),                         -- 지도 위도
  lng        numeric(9,6),                         -- 지도 경도
  guide      varchar(200),                         -- 찾아오는 길
  online_url text,
  is_default boolean NOT NULL DEFAULT false,       -- 그룹의 기본 장소
  deleted_at timestamptz,
  CHECK (type <> 'online' OR online_url ~ '^https?://')
);
CREATE UNIQUE INDEX one_default_place ON places(group_id) WHERE is_default AND deleted_at IS NULL;

-- 수업 1회
CREATE TABLE lessons (
  id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  group_id    bigint NOT NULL REFERENCES class_groups(id),
  place_id    bigint REFERENCES places(id),
  repeat_id   uuid,                                -- 매주 반복으로 함께 만든 수업은 같은 값
  starts_at   timestamptz NOT NULL,
  ends_at     timestamptz NOT NULL,
  status      text NOT NULL DEFAULT 'scheduled'
              CHECK (status IN ('scheduled','done','canceled','needs_review')),
  shared_note varchar(1000),                       -- 수업 내용 (학생과 학부모에게 보임)
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now(),
  CHECK (ends_at > starts_at)
);
CREATE INDEX lessons_by_group_time ON lessons(group_id, starts_at);

-- 비공개 메모 (선생님만). 실수로 함께 보내지 않도록 표를 나눔
CREATE TABLE lesson_private_memos (
  lesson_id  bigint PRIMARY KEY REFERENCES lessons(id) ON DELETE CASCADE,
  memo       varchar(2000) NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- 일정 변경 요청 (학생, 학부모)
CREATE TABLE change_requests (
  id            bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  lesson_id     bigint NOT NULL REFERENCES lessons(id),
  requester_id  bigint NOT NULL REFERENCES users(id),
  old_starts_at timestamptz NOT NULL,              -- 요청할 때의 원래 일정
  old_ends_at   timestamptz NOT NULL,
  old_place_id  bigint REFERENCES places(id),
  new_starts_at timestamptz NOT NULL,              -- 바꾸고 싶은 일정
  new_ends_at   timestamptz NOT NULL,
  new_place_id  bigint REFERENCES places(id),
  reason        varchar(300),
  status        text NOT NULL DEFAULT 'pending'
                CHECK (status IN ('pending','approved','rejected','canceled')),
  reject_reason varchar(300),
  decided_at    timestamptz,
  created_at    timestamptz NOT NULL DEFAULT now(),
  CHECK (new_ends_at >= new_starts_at + interval '30 minutes')
);
CREATE UNIQUE INDEX one_pending_request ON change_requests(lesson_id) WHERE status = 'pending';

-- 선생님이 제안한 일정에 동의한 학생. 그룹의 학생이 모두 동의하면 일정이 바뀐다
CREATE TABLE change_answers (
  request_id bigint NOT NULL REFERENCES change_requests(id) ON DELETE CASCADE,
  student_id bigint NOT NULL REFERENCES users(id), -- 학부모가 대신 답하면 그 자녀
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (request_id, student_id)
);

-- ===== 2단계: 과제, 진도, 피드백, 알림 =====

-- 과제
CREATE TABLE homeworks (
  id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  group_id    bigint NOT NULL REFERENCES class_groups(id),
  lesson_id   bigint REFERENCES lessons(id),       -- 수업 상세에서 만들었을 때
  title       varchar(80) NOT NULL,
  description varchar(2000),
  due_at      timestamptz NOT NULL,
  created_at  timestamptz NOT NULL DEFAULT now(),
  deleted_at  timestamptz,
  late_told_at timestamptz                         -- 마감이 지났다고 선생님에게 알린 시각
);

-- 학생별 제출 (과제를 만들 때 학생 수만큼 생김)
CREATE TABLE submissions (
  id           bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  homework_id  bigint NOT NULL REFERENCES homeworks(id),
  student_id   bigint NOT NULL REFERENCES users(id),
  status       text NOT NULL DEFAULT 'todo'
               CHECK (status IN ('todo','submitted','redo','confirmed')), -- 미완료, 제출 완료, 보완 필요, 확인 완료
  student_memo varchar(1000),
  redo_note    varchar(1000),                      -- 다시 할 내용
  submitted_at timestamptz,
  reviewed_at  timestamptz,
  UNIQUE (homework_id, student_id)
);

-- 첨부 파일
CREATE TABLE files (
  id            bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  homework_id   bigint REFERENCES homeworks(id),   -- 선생님의 참고 파일
  submission_id bigint REFERENCES submissions(id), -- 학생의 제출 파일
  file_name     varchar(255) NOT NULL,
  content       bytea,                             -- 파일 내용
  storage_path  text,                              -- 나중에 파일을 다른 저장소로 옮기면 그 위치
  size_bytes    integer NOT NULL CHECK (size_bytes BETWEEN 1 AND 10485760), -- 10MB
  created_at    timestamptz NOT NULL DEFAULT now(),
  CHECK (num_nonnulls(homework_id, submission_id) = 1)
);

-- 진도 단원
CREATE TABLE units (
  id         bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  group_id   bigint NOT NULL REFERENCES class_groups(id),
  title      varchar(60) NOT NULL,
  position   integer NOT NULL,                     -- 순서
  created_at timestamptz NOT NULL DEFAULT now()
);

-- 학생별 단원 완료
CREATE TABLE unit_progress (
  unit_id      bigint NOT NULL REFERENCES units(id) ON DELETE CASCADE,
  student_id   bigint NOT NULL REFERENCES users(id),
  status       text NOT NULL DEFAULT 'todo' CHECK (status IN ('todo','doing','done')),
  completed_at timestamptz,
  PRIMARY KEY (unit_id, student_id)
);

-- 피드백 (학부모에게만)
CREATE TABLE feedbacks (
  id         bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  group_id   bigint NOT NULL REFERENCES class_groups(id),
  student_id bigint NOT NULL REFERENCES users(id), -- 이 학생의 학부모에게 보임
  lesson_id  bigint REFERENCES lessons(id),        -- 어느 수업의 피드백인지
  title      varchar(80) NOT NULL,
  body       varchar(2000) NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  edited_at  timestamptz,
  deleted_at timestamptz
);

-- 피드백 요청 (학부모)
CREATE TABLE feedback_requests (
  id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  group_id    bigint NOT NULL REFERENCES class_groups(id),
  parent_id   bigint NOT NULL REFERENCES users(id),
  student_id  bigint NOT NULL REFERENCES users(id),
  feedback_id bigint REFERENCES feedbacks(id),     -- 답으로 쓴 피드백. 비어 있으면 아직 답 안 함
  created_at  timestamptz NOT NULL DEFAULT now()
);

-- 알림 (받는 사람마다 한 줄)
CREATE TABLE notifications (
  id         bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id    bigint NOT NULL REFERENCES users(id),
  type       text NOT NULL CHECK (type IN ('schedule','homework','feedback','group')),
  title      varchar(100) NOT NULL,
  body       varchar(300),
  link       text,                                 -- 버튼을 누르면 갈 화면 주소
  read_at    timestamptz,                          -- 비어 있으면 안 읽음
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX notifications_by_user ON notifications(user_id, created_at DESC);

-- ===== 3단계: Google Calendar =====

-- 사용자별 캘린더 연결
CREATE TABLE google_calendars (
  user_id           bigint PRIMARY KEY REFERENCES users(id),
  calendar_id       text NOT NULL,                 -- 수업을 저장할 캘린더 (users.google_calendar_id와 같아야 한다)
  calendar_selected boolean NOT NULL DEFAULT false, -- 예전에 캘린더를 고르던 때의 칸. 지금은 늘 true
  refresh_token_enc text NOT NULL,                 -- 반드시 암호화해서 저장
  status            text NOT NULL DEFAULT 'connected' CHECK (status IN ('connected','reconnect_needed')),
  push_enabled      boolean NOT NULL DEFAULT true, -- 수업을 Google에 자동 저장
  pull_enabled      boolean NOT NULL DEFAULT true, -- Google에서 바꾼 내용 가져오기
  sync_token        text,                          -- 어디까지 가져왔는지
  channel_id        text,                          -- Google 변경 알림 채널
  channel_resource_id text,                        -- 채널을 끌 때 필요
  channel_expires_at timestamptz,
  last_synced_at    timestamptz
);

-- 수업과 Google 일정의 짝 (사람마다 한 줄)
CREATE TABLE google_events (
  lesson_id       bigint NOT NULL REFERENCES lessons(id),
  user_id         bigint NOT NULL REFERENCES users(id),
  google_event_id text NOT NULL,
  etag            text,                            -- Google 쪽 버전 표시
  synced_at       timestamptz NOT NULL DEFAULT now(),
  deleted_at      timestamptz,                     -- 선생님이 Google에서 지운 것을 알게 된 시각 (재확인 필요)
  PRIMARY KEY (lesson_id, user_id),
  UNIQUE (user_id, google_event_id)
);

-- ===== 보안 =====

-- Supabase는 테이블을 인터넷에서 바로 읽는 주소를 자동으로 만든다.
-- 아래 설정으로 그 길을 막고, 우리 서버만 데이터를 읽고 쓰게 한다.
DO $$
DECLARE t record;
BEGIN
  FOR t IN SELECT tablename FROM pg_tables WHERE schemaname = 'public' LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t.tablename);
  END LOOP;
END $$;
