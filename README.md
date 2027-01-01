# TutorLog (과외로그)

교사, 학생, 학부모가 과외 일정, 과제, 진도, 피드백을 한곳에서 관리하는 웹 서비스입니다.

> 지금 되는 것: Google 가입과 로그인, 초대 코드로 참여하기, 교사의 수업 그룹 관리, 캘린더와 수업 등록, 일정 변경 요청과 승인, 과제와 파일 제출, 진도, 학부모 피드백, 알림, 프로필 설정, Google Calendar 양방향 동기화
> 아직 없는 것: 화면 안의 지도(길찾기 버튼은 네이버 지도로 연결)

내 컴퓨터에서 켜 보려면 [실행 방법](#실행-방법)을 보세요.

## 공통과제 I : 웹 기반 프로젝트 (2인 1팀)

**목적:** 공통 과제를 함께 수행하며 웹 개발의 전체 흐름을 빠르게 익히고 협업에 적응하기

**결과물:** 기획부터 배포까지 완료된 웹 서비스와 관련 문서 일체

---

## 팀원

| 이름 | 학교 | GitHub | 역할 |
|---|---|---|---|
| 정은아 | 이화여대 |  |  |
| 곽민호 | DGIST |  |  |

---

## 기획안

전체 내용: [기획안](docs/01_기획안.md)

- **주제:** 1:1과 소규모 그룹 과외의 일정, 장소, 과제, 진도, 피드백을 한곳에서 관리하는 웹 서비스
- **목적:** 메신저, 개인 캘린더, 메모장에 흩어진 과외 운영을 하나로 모으고, 역할마다 볼 수 있는 내용을 나눈다
- **핵심 기능:**
  - Google 캘린더와 양방향 동기화하고, 모두 가능한 시간을 찾아 일정을 조율
  - 학생별 과제 제출과 확인, 단원별 진도율
  - 학부모만 보는 피드백과 피드백 요청
- **예상 사용자:** 과외 교사, 학생, 학부모
- **팀원별 역할:**


### 개발 일정

| 날짜 | 목표 |
|---|---|
| Day 1 |  |
| Day 2 |  |
| Day 3 |  |
| Day 4 |  |
| Day 5 |  |
| Day 6 |  |
| Day 7 |  |

---

## 기능 명세서

전체 내용: [기능 명세서](docs/02_기능명세서.md)

| 기능 | 설명 | 우선순위 |
|---|---|---|
| 가입과 로그인 | Google 계정으로 가입하고 역할마다 다른 화면을 봄 | 필수 |
| 수업 그룹 | 그룹을 만들고 초대 코드로 학생과 학부모를 연결 | 필수 |
| 캘린더와 일정 조율 | 수업 등록, 모두 가능한 시간 찾기, 변경 요청과 승인 | 필수 |
| Google 캘린더 동기화 | 양방향 동기화, Google에서 지운 수업은 교사에게 재확인 | 필수 |
| 과제 | 내기, 파일 제출, 보완 요청, 확인 완료 | 필수 |
| 진도와 수업 내용 | 단원 체크와 진도율, 공유 내용과 비공개 메모 | 필수 |
| 피드백과 알림 | 학부모 전용 피드백, 피드백 요청, 앱 안 알림 | 필수 |
| 프로필 설정 | 이름, 연락처, 사진, 알림 켜고 끄기 | 선택 |
| 학생 내보내기 | 그룹에서 연결 해제 | 선택 |
| 길찾기 | 수업 장소를 네이버 지도에서 열기 | 선택 |

---

## IA 및 화면 설계서

전체 내용: [화면 설계서](docs/03_화면설계서.md)

### 서비스 구조 (IA)

<!-- Figma 링크 또는 이미지 첨부 -->

### 페이지별 화면 설계

| 페이지 | 주요 UI 요소 | 사용자 행동 | 비고 |
|---|---|---|---|
| 메인 |  |  |  |
|  |  |  |  |
|  |  |  |  |

---

## DB 스키마

<!-- ERD 이미지 또는 테이블 정의 -->

- 테이블 전체: [db/schema.sql](db/schema.sql)
- 연습용 예시 데이터(가상 인물): [db/seed.sql](db/seed.sql)

### 테이블

| 테이블명 | 설명 |
|---|---|
| users | 교사, 학생, 학부모 |
| sessions | 로그인 상태 |
| profile_photos | 직접 올린 프로필 사진 |
| parent_children | 학부모와 자녀 연결 |
| class_groups | 수업 그룹 |
| group_members | 그룹에 참여한 학생과 학부모 |
| invite_codes | 초대 코드 (학생용은 그룹마다, 학부모용은 자녀마다 하나) |
| group_times | 그룹의 정규 수업 시간 |
| places | 수업 장소 |
| lessons | 수업 한 번 (날짜, 시간, 장소, 수업 내용) |
| lesson_private_memos | 선생님만 보는 비공개 메모 |
| change_requests | 학생과 학부모의 일정 변경 요청, 교사의 일정 변경 제안 |
| change_answers | 교사의 제안에 동의한 학생 |
| homeworks | 과제 |
| submissions | 학생마다 하나씩 생기는 과제 제출 칸과 상태 |
| files | 과제의 참고 파일과 제출 파일 (내용까지 저장) |
| units | 그룹의 진도 단원 |
| unit_progress | 학생마다 끝낸 단원 |
| feedbacks | 학부모에게 보낸 피드백 |
| feedback_requests | 학부모의 피드백 요청 |
| notifications | 알림 |
| google_calendars | 사람마다 연결한 Google 캘린더 (연결 토큰은 암호화해서 저장) |
| google_events | 수업과 Google 일정의 짝 |

이미 만든 데이터베이스에 바뀐 점은 서버를 켤 때 [db/update.js](db/update.js)가 자동으로 적용합니다. 저장된 데이터는 지우지 않습니다.

---

## API 문서

| Method | Endpoint | 설명 | 요청 | 응답 | 인증 |
|---|---|---|---|---|---|
| GET | /api/health | 서버가 켜져 있는지 확인 | 없음 | `{ "ok": true }` | 필요 없음 |
| GET | /auth/google | Google 로그인 시작 | 주소 뒤에 `mode`(signup, login), `role`, `name`, `calendar`(on이면 가입 뒤 캘린더도 연결) | Google 화면으로 이동 | 필요 없음 |
| GET | /auth/google/callback | Google에서 돌아오는 주소 | Google이 채움 | `/home` 또는 `/invite`로 이동 | 필요 없음 |
| GET | /auth/google/calendar | Google 캘린더 연결 시작 | 주소 뒤에 `next`(home, invite, 선택) | Google 화면으로 이동 | 로그인 |
| GET | /api/me | 내 정보 | 없음 | `{ name, role, email, photoUrl, unread }` (`unread`는 새 알림이 있는지) | 로그인 |
| POST | /api/logout | 로그아웃 | 없음 | `{ ok }` | 필요 없음 |
| GET | /api/profile | 프로필과 역할별 정보 | 없음 | `{ name, role, email, phone, photoUrl, joinedDate, notify, info }` | 로그인 |
| PUT | /api/profile | 이름과 연락처 바꾸기 | `{ name, phone }` | `{ ok }` | 로그인 |
| PUT | /api/profile/notify | 알림 켜고 끄기. 보낸 것만 바뀜 | `{ schedule, homework, feedback }` (true, false) | `{ ok }` | 로그인 |
| GET | /api/profile/photo | 내가 올린 사진 | 없음 | 사진 | 로그인 |
| PUT | /api/profile/photo | 사진 바꾸기 (JPG, PNG, 5MB까지) | 본문은 파일 | `{ photoUrl }` | 로그인 |
| DELETE | /api/profile/photo | 기본 이미지로 바꾸기 | 없음 | `{ ok }` | 로그인 |
| GET | /api/groups | 내 수업 그룹 목록. 교사에게는 학생 명단과 초대 코드도 줌 | 없음 | 그룹 목록 | 로그인 |
| POST | /api/groups | 그룹 만들기 | `{ name, subject, color, times, place }` | `{ id, studentCode }` | 교사 |
| PUT | /api/groups/:id | 그룹 고치기 | 만들기와 같음 | `{ ok }` | 만든 교사 |
| POST | /api/groups/:id/archive | 그룹 보관 | 없음 | `{ ok }` | 만든 교사 |
| POST | /api/groups/:id/codes | 새 초대 코드 | `{}` 또는 `{ studentId }`(학부모 코드) | `{ code }` | 만든 교사 |
| DELETE | /api/groups/:id/students/:studentId | 학생 내보내기 | 없음 | `{ ok }` | 만든 교사 |
| GET | /api/invites/:code | 코드가 어떤 수업인지 확인 | 없음 | `{ name, color, teacher, child, times }` | 학생, 학부모 |
| POST | /api/invites/:code/join | 수업에 참여 | 없음 | `{ ok }` | 학생, 학부모 |
| GET | /api/lessons | 기간 안의 수업 목록 (70일까지) | 주소 뒤에 `from`, `to` | 수업 목록 | 로그인 |
| GET | /api/lessons/availability | 누가 언제 바쁜지와 모두 가능한 시간 | 주소 뒤에 `groupId`, `date`, `minutes`, `lessonId`(옮길 수업, 선택) | `{ open, close, people, slots }` | 그룹에 참여한 사람 |
| GET | /api/lessons/:id | 수업 상세. 비공개 메모는 교사에게만 줌 | 없음 | 수업 | 그룹에 참여한 사람 |
| POST | /api/lessons | 수업 등록. `weeks`만큼 매주 반복 | `{ groupId, date, start, end, place, weeks, force }` | `{ ids }` | 만든 교사 |
| PUT | /api/lessons/:id | 시간과 장소 바꾸기 | `{ date, start, end, place, force }` | `{ ok }` | 만든 교사 |
| PUT | /api/lessons/:id/notes | 수업 내용과 비공개 메모 저장 | `{ sharedNote, memo }` | `{ ok }` | 만든 교사 |
| PUT | /api/lessons/:id/canceled | 휴강하기, 휴강 취소하기 | `{ canceled, force }` | `{ ok }` | 만든 교사 |
| POST | /api/lessons/:id/keep | Google에서 지운 수업을 그대로 하기 (Google에 다시 추가) | 없음 | `{ ok }` | 만든 교사 |
| DELETE | /api/lessons/:id | 수업 지우기. `?following=1`이면 이후 반복 수업도 | 없음 | `{ ok }` | 만든 교사 |
| GET | /api/calendar/status | Google 캘린더 연결 상태 | 없음 | `{ configured, connected, status, calendarId, pushEnabled, pullEnabled, lastSyncedAt, calendars }` | 로그인 |
| POST | /api/calendar/sync | 지금 동기화 | 없음 | `{ ok, pulled, pushed, lastSyncedAt }` | 로그인 |
| PUT | /api/calendar/settings | 내보내기, 가져오기, 저장할 캘린더 바꾸기 | `{ pushEnabled, pullEnabled, calendarId }` | 바뀐 설정 | 로그인 |
| GET | /api/calendar/google-events | 내 Google 개인 일정 (70일까지) | 주소 뒤에 `from`, `to` | 일정 목록 | 로그인 |
| DELETE | /api/calendar/connection | 연결 해제 | 없음 | `{ ok }` | 로그인 |
| GET | /api/requests | 변경 요청과 제안 목록. 교사는 자기 그룹의 것, 나머지는 본인과 가족이 보낸 것과 교사의 제안. `canAnswer`가 true면 내가 답할 차례 | 없음 | 요청 목록 | 로그인 |
| POST | /api/requests | 일정 변경 요청 (교사가 보내면 제안) | `{ lessonId, date, start, end, place, reason }` (`place`는 장소 이름) | `{ id }` | 로그인 |
| POST | /api/requests/:id/approve | 승인. 교사는 시간을 보내면 그 시간으로 승인. 교사의 제안은 그룹의 학생이 모두 동의하면 바뀜(`done`) | `{}` 또는 `{ date, start, end, force }` | `{ ok, done }` | 요청은 만든 교사, 제안은 학생과 학부모 |
| POST | /api/requests/:id/reject | 거절 | `{ reason }` | `{ ok }` | 요청은 만든 교사, 제안은 학생과 학부모 |
| POST | /api/requests/:id/cancel | 보낸 요청 취소 | 없음 | `{ ok }` | 보낸 사람 |
| GET | /api/homeworks | 과제 목록. 학생은 본인, 학부모는 자녀의 상태만 들어 있음 | 없음 | 과제 목록 | 로그인 |
| GET | /api/homeworks/:id | 과제 상세와 파일 목록 | 없음 | 과제 | 그룹에 참여한 사람 |
| POST | /api/homeworks | 과제 내기 | `{ groupId, title, description, date, time }` | `{ id }` | 만든 교사 |
| PUT | /api/homeworks/:id | 과제 고치기 | `{ title, description, date, time, fileIds }` | `{ ok }` | 만든 교사 |
| DELETE | /api/homeworks/:id | 과제 지우기 | 없음 | `{ ok }` | 만든 교사 |
| POST | /api/homeworks/:id/files | 참고 파일 올리기 | 주소 뒤에 `name`, 본문은 파일 | `{ id }` | 만든 교사 |
| POST | /api/homeworks/:id/submission/files | 제출할 파일 올리기 | 주소 뒤에 `name`, 본문은 파일 | `{ id }` | 과제를 받은 학생 |
| POST | /api/homeworks/:id/submission | 제출하기, 다시 제출하기 | `{ memo, fileIds }` | `{ ok }` | 과제를 받은 학생 |
| POST | /api/homeworks/:id/students/:studentId/review | 확인 완료 또는 보완 요청 | `{ status, redoNote }` (`status`는 confirmed, redo) | `{ ok }` | 만든 교사 |
| GET | /api/files/:id | 파일 보기 | 없음 | 파일 | 교사, 과제를 받은 학생과 학부모 |
| GET | /api/progress | 그룹마다 단원과 학생이 끝낸 단원 | 없음 | 진도 목록 | 로그인 |
| PUT | /api/progress/:groupId/units | 단원 추가, 이름과 순서 바꾸기, 지우기 | `{ units: [{ id, title }] }` (새 단원은 `id` 없이) | `{ ok }` | 만든 교사 |
| PUT | /api/progress/units/:unitId | 단원 완료 표시. `studentId`가 없으면 모든 학생 | `{ done, studentId }` | `{ ok }` | 만든 교사 |
| GET | /api/feedbacks | 피드백 목록과 학생(자녀)별 요청 상태 | 없음 | `{ feedbacks, children }` | 교사, 학부모 |
| POST | /api/feedbacks | 피드백 보내기 | `{ groupId, studentId, title, body }` | `{ id }` | 만든 교사 |
| PUT | /api/feedbacks/:id | 피드백 고치기 | `{ title, body }` | `{ ok }` | 만든 교사 |
| DELETE | /api/feedbacks/:id | 피드백 지우기 | 없음 | `{ ok }` | 만든 교사 |
| POST | /api/feedbacks/requests | 피드백 요청 | `{ groupId, studentId }` | `{ ok }` | 학부모 |
| GET | /api/notifications | 최근 알림 50개 | 없음 | 알림 목록 (`recheckId`가 있으면 Google에서 지워서 확인이 필요한 수업) | 로그인 |
| POST | /api/notifications/read | `lastId`까지 읽은 것으로 표시 | `{ lastId }` | `{ ok }` | 로그인 |

파일은 사진, PDF, 한글, 워드만 되고 하나에 10MB, 과제마다 5개까지입니다. 올린 파일은 `fileIds`에 넣어 저장하거나 제출해야 남습니다.

`times`는 `[{ "weekday": 2, "start": "17:00", "end": "18:30" }]` 모양이고 1이 월요일, 7이 일요일입니다. `place`는 `{ "type": "offline", "name": "한빛 스터디카페 2층" }` 모양이며 비워 둘 수 있습니다. 날짜는 `"2027-01-20"`, 시간은 `"16:00"` 모양이고 모두 한국 시간입니다.

수업 시간이 선생님이나 학생의 다른 수업과 겹치면 409와 함께 `{ "error": "이유", "conflict": true }`를 줍니다. `force: true`를 넣어 다시 보내면 겹쳐도 저장합니다.

### Google 캘린더 동기화

- TutorLog에서 수업을 등록하거나 바꾸면 연결한 교사, 학생, 학부모의 Google 캘린더에 바로 저장됩니다.
- Google에서 바꾼 내용은 홈이나 캘린더 화면을 열 때(마지막 동기화에서 1분이 지났으면) 또는 "지금 동기화"를 누를 때 가져옵니다. 교사가 바꾼 것만 수업에 반영됩니다.
- 교사가 Google에서 수업을 지우면 자동으로 휴강하지 않고, 알림에서 휴강할지 다시 추가할지 묻습니다.
- 개인 일정은 본인에게만 보이고, 다른 사람에게는 가능한 시간을 찾을 때 "바쁨"으로만 보입니다.

### 에러

에러가 나면 `{ "error": "이유" }`를 줍니다.

| 번호 | 뜻 |
|---|---|
| 400 | 보낸 값이 잘못됨 |
| 401 | 로그인하지 않음 |
| 403 | 역할이 맞지 않음 |
| 404 | 없는 주소, 그룹, 코드 (남의 그룹도 포함) |
| 409 | 다른 수업과 겹치거나 이미 처리된 요청 |
| 410 | 기간이 지난 초대 코드 |
| 413 | 파일이 너무 큼 (과제 10MB, 프로필 사진 5MB) |
| 429 | 초대 코드를 10번 틀림 (10분 뒤 다시 가능) |
| 500 | 서버 문제 |
| 502 | Google 캘린더와 동기화하지 못함 |
| 503 | 서버에 Google 키가 없음 |

---

## 배포 결과물

- **서비스 URL:**
- **시연 영상:** (선택)

### 실행 방법

**1. Node.js 설치**

[nodejs.org](https://nodejs.org)에서 LTS 버전을 받아 설치합니다. 22 이상이면 됩니다. Node.js는 JavaScript를 브라우저 밖에서 실행해 주는 프로그램입니다.

터미널에 아래를 입력해 버전이 나오면 설치된 것입니다.

```bash
node -v
```

**2. 코드 내려받기**

```bash
git clone https://github.com/madcamp-official/26w-w1-c3-04.git
cd 26w-w1-c3-04
```

**3. 필요한 패키지 설치** (처음 한 번)

```bash
npm install
```

**4. 설정 파일 만들기** (처음 한 번)

`.env.example`을 복사해 `.env`를 만듭니다. 안에 넣을 값은 [처음 설정하기](docs/setup.md)를 따라 받습니다. 비밀번호나 키는 `.env`에만 적습니다. 이 파일은 GitHub에 올라가지 않습니다.

```bash
cp .env.example .env
```

**5. 서버 켜기**

```bash
npm run dev
```

브라우저에서 http://localhost:3000 을 열면 회원가입 화면이 보입니다. 끌 때는 터미널에서 `Ctrl + C`를 누릅니다.

코드가 잘 동작하는지 확인하려면 `npm test`를 실행합니다.

### 폴더 구조

| 위치 | 하는 일 |
|---|---|
| `server.js` | 서버를 켭니다 |
| `app.js` | 주소마다 무엇을 보내 줄지 정합니다 |
| `src/` | 로그인, 수업 그룹, 초대 코드, 수업 일정, 변경 요청, 과제, 진도, 피드백, 알림, 프로필, Google 캘린더 동기화 기능 |
| `public/` | 브라우저가 받는 화면 (HTML, CSS, JavaScript, 아이콘) |
| `db/` | 데이터베이스 테이블, 예시 데이터, 이미 만든 데이터베이스를 고치는 코드 |
| `docs/setup.md` | 데이터베이스와 Google 로그인 설정 방법 |
| `test/` | 자동 확인 코드 |

### 기술 스택

| 분류 | 사용 기술 |
|---|---|
| Frontend | HTML, CSS, JavaScript |
| Backend | Node.js, Express |
| Database | Supabase (PostgreSQL) |
| Deployment | Render |
| 기타 | Google 로그인, Google Calendar API |

---

## 회고 문서

> [KPT 방법론 참고](https://velog.io/@habwa/%EB%8B%A8%EA%B8%B0-%ED%94%84%EB%A1%9C%EC%A0%9D%ED%8A%B8-%ED%9A%8C%EA%B3%A0-KPT-%EB%B0%A9%EB%B2%95%EB%A1%A0)

### Keep — 잘 된 점, 다음에도 유지할 것

-
-
-

### Problem — 아쉬웠던 점, 개선이 필요한 것

-
-
-

### Try — 다음번에 시도해볼 것

-
-
-

### 팀원별 소감

**팀원 1:**

> 

**팀원 2:**

> 

---

## 참고 자료

- [SDD(스펙 주도 개발) 이해하기](https://news.hada.io/topic?id=21338)
- [Software Design Document Best Practices](https://www.atlassian.com/work-management/project-management/design-document)
- [IA 정보구조도 작성 방법](https://brunch.co.kr/@nyonyo/7)
- [기획자 화면설계서 작성법](https://brunch.co.kr/@soup/10)
- [Figma 와이어프레임 가이드](https://www.figma.com/ko-kr/resource-library/what-is-wireframing/)
- [무료 Figma 와이어프레임 키트](https://www.figma.com/ko-kr/templates/wireframe-kits/)
- [와이어프레임 실전](https://www.elancer.co.kr/blog/view?seq=164)
- [ERD/DB 설계 총정리](https://inpa.tistory.com/entry/DB-%F0%9F%93%9A-%EB%8D%B0%EC%9D%B4%ED%84%B0-%EB%AA%A8%EB%8D%B8%EB%A7%81-%EA%B0%9C%EB%85%90-ERD-%EB%8B%A4%EC%9D%B4%EC%96%B4%EA%B7%B8%EB%9E%A8)
- [API 명세서 작성 가이드라인](https://velog.io/@sebinChu/BackEnd-API-%EB%AA%85%EC%84%B8%EC%84%9C-%EC%9E%91%EC%84%B1-%EA%B0%80%EC%9D%B4%EB%93%9C-%EB%9D%BC%EC%9D%B8)
- [좋은 README 작성하는 방법](https://velog.io/@sabo/good-readme)
- [단기 프로젝트 회고 KPT 방법론](https://velog.io/@habwa/%EB%8B%A8%EA%B8%B0-%ED%94%84%EB%A1%9C%EC%A0%9D%ED%8A%B8-%ED%9A%8C%EA%B3%A0-KPT-%EB%B0%A9%EB%B2%95%EB%A1%A0)
