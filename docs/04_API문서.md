# API 문서

| Method | Endpoint | 설명 | 요청 | 응답 | 인증 |
|---|---|---|---|---|---|
| GET | /api/health | 서버가 켜져 있는지 확인 | 없음 | `{ "ok": true }` | 필요 없음 |
| GET | /auth/google | Google 로그인 시작 | 주소 뒤에 `mode`(signup, login), `role`, `name`, `calendar`(on이면 가입 뒤 캘린더도 연결) | Google 화면으로 이동 | 필요 없음 |
| GET | /auth/google/callback | Google에서 돌아오는 주소 | Google이 채움 | `/home` 또는 `/invite`로 이동 | 필요 없음 |
| GET | /auth/google/calendar | Google 캘린더 연결 시작 | 주소 뒤에 `next`(home, invite, 선택) | Google 화면으로 이동 | 로그인 |
| GET | /api/me | 내 정보 | 없음 | `{ name, role, email, photoUrl, unread }` (`unread`는 새 알림이 있는지) | 로그인 |
| POST | /api/logout | 로그아웃 | 없음 | `{ ok }` | 필요 없음 |
| GET | /api/profile | 프로필과 역할별 정보 | 없음 | `{ name, role, email, phone, photoUrl, joinedDate, notify, info }`. 교사는 `middleSchool, highSchool`도 줌 | 로그인 |
| PUT | /api/profile | 이름과 연락처 바꾸기. 출신 학교는 교사만, 비워도 됨 | `{ name, phone, middleSchool, highSchool }` | `{ ok }` | 로그인 |
| PUT | /api/profile/notify | 알림 켜고 끄기. 보낸 것만 바뀜 | `{ schedule, homework, feedback }` (true, false) | `{ ok }` | 로그인 |
| GET | /api/profile/photo | 내가 올린 사진 | 없음 | 사진 | 로그인 |
| PUT | /api/profile/photo | 사진 바꾸기 (JPG, PNG, 5MB까지) | 본문은 파일 | `{ photoUrl }` | 로그인 |
| DELETE | /api/profile/photo | 기본 이미지로 바꾸기 | 없음 | `{ ok }` | 로그인 |
| GET | /api/groups | 내 수업 그룹 목록. 교사에게는 학생 명단과 초대 코드도 줌 | 없음 | 그룹 목록 | 로그인 |
| POST | /api/groups | 그룹 만들기 | `{ name, subject, schoolLevel, color, times, place }`. schoolLevel은 `elementary`, `middle`, `high`. color는 `#2563EB` 모양의 색 코드 | `{ id, studentCode }` | 교사 |
| PUT | /api/groups/:id | 그룹 고치기 | 만들기와 같음 | `{ ok }` | 만든 교사 |
| POST | /api/groups/:id/archive | 그룹 보관 | 없음 | `{ ok }` | 만든 교사 |
| POST | /api/groups/:id/restore | 보관된 그룹 다시 추가 | 없음 | `{ ok }` | 만든 교사 |
| GET | /api/groups/archived | 보관된 그룹 목록. 학생과 학부모는 참여했던 그룹. `students`(학생 수)는 교사에게만 줌 | 없음 | `[{ id, name, color, teacher, students }]` | 로그인 |
| POST | /api/groups/:id/codes | 새 초대 코드 | `{}` 또는 `{ studentId }`(학부모 코드) | `{ code }` | 만든 교사 |
| DELETE | /api/groups/:id/students/:studentId | 학생 내보내기 | 없음 | `{ ok }` | 만든 교사 |
| GET | /api/invites/:code | 코드가 어떤 수업인지 확인 | 없음 | `{ name, color, teacher, child, times, needsConsent }` | 학생, 학부모 |
| POST | /api/invites/:code/join | 수업에 참여. 학부모 동의가 필요한 학생은 403 | 없음 | `{ ok }` | 학생, 학부모 |
| POST | /api/invites/:code/consent | 초등학생 이하 그룹: 학부모에게 동의 요청 | `{ email }` | `{ ok }` | 학생 |
| GET | /api/consents/mine | 내가 보낸 동의 요청 | 없음 | `{ waiting }` (없으면 null) | 학생 |
| DELETE | /api/consents/mine | 동의 요청 취소 | 없음 | `{ ok }` | 학생 |
| POST | /api/consents/:studentId/approve | 동의하고 자녀와 함께 참여 | `{ agreed: true }` | `{ ok }` | 요청받은 학부모 |
| POST | /api/consents/:studentId/decline | 동의하지 않기 | 없음 | `{ ok }` | 요청받은 학부모 |
| GET | /api/lessons | 기간 안의 수업 목록 (70일까지) | 주소 뒤에 `from`, `to` | 수업 목록 | 로그인 |
| GET | /api/lessons/availability | 누가 언제 바쁜지와 모두 가능한 시간 | 주소 뒤에 `groupId`, `date`, `minutes`, `lessonId`(옮길 수업, 선택) | `{ open, close, people, slots }` | 그룹에 참여한 사람 |
| GET | /api/lessons/:id | 수업 상세. 비공개 메모는 교사에게만 줌 | 없음 | 수업 | 그룹에 참여한 사람 |
| POST | /api/lessons | 수업 등록. `weeks`만큼 매주 반복 | `{ groupId, date, start, end, place, weeks, force }` | `{ ids }` | 만든 교사 |
| PUT | /api/lessons/:id | 시간과 장소 바꾸기 | `{ date, start, end, place, force }` | `{ ok }` | 만든 교사 |
| PUT | /api/lessons/:id/notes | 수업 내용과 비공개 메모 저장 | `{ sharedNote, memo }` | `{ ok }` | 만든 교사 |
| PUT | /api/lessons/:id/canceled | 휴강하기, 휴강 취소하기 | `{ canceled, force }` | `{ ok }` | 만든 교사 |
| POST | /api/lessons/:id/keep | Google에서 지운 수업을 그대로 하기 (Google에 다시 추가) | 없음 | `{ ok }` | 만든 교사 |
| DELETE | /api/lessons/:id | 수업 지우기. `?following=1`이면 이후 반복 수업도 | 없음 | `{ ok }` | 만든 교사 |
| GET | /api/calendar/status | Google 캘린더 연결 상태 | 없음 | `{ configured, connected, status, pushEnabled, pullEnabled, lastSyncedAt }` | 로그인 |
| POST | /api/calendar/sync | 지금 동기화 | 없음 | `{ ok, pulled, pushed, lastSyncedAt }` | 로그인 |
| PUT | /api/calendar/settings | 내보내기, 가져오기 바꾸기 | `{ pushEnabled, pullEnabled }` | 바뀐 설정 | 로그인 |
| GET | /api/calendar/google-events | 내 Google 일정 (70일까지). 기본 캘린더는 제목 없이 바쁜 시간만 | 주소 뒤에 `from`, `to` | 일정 목록 | 로그인 |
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

## Google 캘린더 동기화

- TutorLog에서 수업을 등록하거나 바꾸면 연결한 교사, 학생, 학부모의 Google에 바로 저장됩니다. 수업은 연결할 때 TutorLog가 만든 "TutorLog" 캘린더에만 저장합니다.
- Google에서 바꾼 내용은 홈이나 캘린더 화면을 열 때(마지막 동기화에서 1분이 지났으면) 또는 "지금 동기화"를 누를 때 가져옵니다. 교사가 바꾼 것만 수업에 반영됩니다.
- 교사가 Google에서 수업을 지우면 자동으로 휴강하지 않고, 알림에서 휴강할지 다시 추가할지 묻습니다.
- 기본 캘린더의 개인 일정은 제목을 읽지 않고 바쁜 시간만 확인합니다. 본인 달력에는 "개인 일정"으로 보이고, 다른 사람에게는 가능한 시간을 찾을 때 "바쁨"으로만 보입니다.

## 에러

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
