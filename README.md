# TutorLog (과외로그)

교사, 학생, 학부모가 과외 일정, 과제, 진도, 피드백을 한곳에서 관리하는 웹 서비스입니다.

> 지금 되는 것: Google 가입과 로그인, 초대 코드로 참여하기, 교사의 수업 그룹 관리, 캘린더와 수업 등록, 일정 변경 요청과 승인, 과제와 파일 제출, 진도, 학부모 피드백, 알림, 프로필 설정, Google Calendar 양방향 동기화, 카카오맵 장소 검색·미니 지도·길찾기 연동



[![Live Demo](https://img.shields.io/badge/Live_Demo-tutorlog.madcamp--kaist.org-1E88E5?style=flat-square)](https://tutorlog.madcamp-kaist.org)
[![Node.js](https://img.shields.io/badge/Node.js-%3E%3D22-339933?style=flat-square&logo=node.js&logoColor=white)](https://nodejs.org)
[![Express](https://img.shields.io/badge/Express-5.3-000000?style=flat-square&logo=express&logoColor=white)](https://expressjs.com)
[![PostgreSQL](https://img.shields.io/badge/Supabase-PostgreSQL-3ECF8E?style=flat-square&logo=supabase&logoColor=white)](https://supabase.com)
[![Render](https://img.shields.io/badge/Deploy-Render-46E3B7?style=flat-square&logo=render&logoColor=black)](https://render.com)

[서비스 바로가기](https://tutorlog.madcamp-kaist.org) · [기획안](docs/01_기획안.md) · [기능 명세서](docs/02_기능명세서.md) · [화면 설계서](docs/03_화면설계서.md) · [API 문서](docs/04_API문서.md) · [초기 설정 가이드](docs/setup.md)

</div>

---

## 팀원

| 이름 | 학교 | GitHub | 역할 |
|---|---|---|---|
| 정은아 | 이화여대 | una-gif | 개발자 1 |
| 곽민호 | DGIST | Kkiidd777 | 개발자 2 |

---

## 기획안

전체 내용: [기획안](docs/01_기획안.md)

- **주제:** 1:1과 소규모 그룹 과외의 일정, 장소, 과제, 진도, 피드백을 한곳에서 관리하는 웹 서비스
- **목적:** 메신저, 개인 캘린더, 메모장에 흩어진 과외 운영을 하나로 모으고, 학부모와 학생, 선생님의 소통을 관리한다
- **핵심 기능:**
  - Google 캘린더와 양방향 동기화하고, 일정을 조율
  - 학생 별 과제 확인 및 제출, 단원별 진도율
  - 학부모만 보는 피드백과 피드백 요청
- **예상 사용자:** 과외 교사, 학생, 학부모
- **팀원별 역할:**

## 핵심 기능 및 역할별 흐름

| 분류 | 기능 | 교사 | 학생 | 학부모 | 우선순위 |
| --- | --- | :---: | :---: | :---: | :---: |
| **계정 · 권한** | Google OAuth 가입/로그인 및 역할별 화면 분리 | O | O | O | 필수 |
| **그룹 · 초대** | 수업 그룹 생성, 초대 코드 발급(학생용/학부모용), 참여 및 내보내기 | 생성 · 관리 | 코드 참여 | 자녀별 참여 | 필수 / 선택 |
| **일정 조율** | 정규 수업 등록, 모두 가능한 시간 찾기, 일정 변경 요청/제안 및 승인 | 등록 · 승인 | 변경 요청 · 동의 | 변경 요청 | 필수 |
| **캘린더 연동** | Google Calendar 양방향 동기화 (외부 삭제 시 교사 재확인) | O | O | O | 필수 |
| **과제 · 제출** | 과제 출제, 참고/제출 파일 업로드, 보완 요청 및 확인 완료 | 출제 · 검수 | 파일 제출 | 현황 확인 | 필수 |
| **진도 · 메모** | 단원 체크 및 진도율, 공유 수업 내용 및 교사 전용 비공개 메모 | 전체 관리 | 진도 · 공유 내용 | 진도 · 공유 내용 | 필수 |
| **피드백 · 알림** | 학부모 전용 피드백 작성, 피드백 요청, 앱 내 알림 | 작성 · 수신 | 알림 수신 | 열람 · 요청 | 필수 |
| **부가 기능** | 프로필 설정(이름·연락처·사진·알림 On/Off), 카카오맵 장소 검색·미니 지도·길찾기 | O | O | O | 선택 |

> 상세 요구사항은 [기획안](docs/01_기획안.md)과 [기능 명세서](docs/02_기능명세서.md)에서 확인할 수 있습니다.

---

### 개발 일정

| 날짜 | 목표 |
|---|---|
| Day 1 | 기획안, 기능 명세서 및 와이어 프레임 초안 구축 |
| Day 2 | DB 설계 초안 바탕으로 주요 기능 구현 |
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
| 지도 · 길찾기 | 카카오맵 장소 검색·미니 지도 표시 및 지도/버튼 클릭 시 길찾기 연결 | 선택 |

---

## IA 및 화면 설계서

전체 내용: [화면 설계서](docs/03_화면설계서.md) · [Figma 전체 화면 보드](https://www.figma.com/design/nINqniuXt7P8OhUDOrM886/)

### 서비스 구조 (IA) 및 역할별 유저 플로우

교사 · 학생 · 학부모 역할마다 사이드바 탭 구성과 접근 가능한 기능이 다르므로, 실제 구현(`main`) 코드 기준으로 **로그인부터 전체 화면까지 3개 역할별 플로우(총 45화면)** 로 정리했습니다.

#### 1. 교사 (Teacher · 20화면)
- **사이드바 구성:** 프로필 + 알림 종 · `홈` · `캘린더` · `일정 조율(/requests)` · `수업 그룹 ▾ (과제 · 진도 · 피드백)` · 하단 `로그아웃`
- [Figma 교사 섹션 바로가기](https://www.figma.com/design/nINqniuXt7P8OhUDOrM886/?node-id=37-2)

![교사 정보구조도(IA)](docs/images/ia-teacher.png)
![교사 유저 플로우 전체 화면](docs/images/flow-teacher.png)

#### 2. 학생 (Student · 12화면)
- **사이드바 구성:** 프로필 + 알림 종 · `홈` · `캘린더` · `일정 조율(/request)` · `과제` · `진도` · 하단 `로그아웃` *(수업 그룹 · 피드백 없음, 피드백 알림 차단)*
- [Figma 학생 섹션 바로가기](https://www.figma.com/design/nINqniuXt7P8OhUDOrM886/?node-id=37-113)

![학생 정보구조도(IA)](docs/images/ia-student.png)
![학생 유저 플로우 전체 화면](docs/images/flow-student.png)

#### 3. 학부모 (Parent · 13화면)
- **사이드바 구성:** 프로필 + 알림 종 · **`[자녀 요약 카드]`** · `홈` · `캘린더` · `일정 조율(/request)` · `과제(읽기 전용)` · `진도` · `피드백` · 하단 `로그아웃`
- [Figma 학부모 섹션 바로가기](https://www.figma.com/design/nINqniuXt7P8OhUDOrM886/?node-id=37-200)

![학부모 정보구조도(IA)](docs/images/ia-parent.png)
![학부모 유저 플로우 전체 화면](docs/images/flow-parent.png)

### 페이지별 화면 설계

| 페이지 (라우트) | 주요 UI 요소 | 사용자 행동 | 역할별 비고 |
|---|---|---|---|
| **가입 · 로그인 · 초대** (`/`, `/login`, `/invite`) | 역할 탭(`교사·학부모·학생`), 이름 입력, Google 캘린더 연동 체크, 초대 코드 미리보기 | Google OAuth 가입/로그인, 초대 코드 검증 후 수업 참여 | 학부모 `/invite`는 연결할 자녀 미리보기 표시; 추가 참여는 프로필 `+ 수업 추가`로 진입 |
| **홈 (대시보드)** (`/home`) | 미니 달력, 다음 수업 타일, 수업 그룹/진도율, 하단 3열(`일정 조율·과제·피드백/지난 수업`) | 다음 수업·대기 요청·과제·피드백 현황 한눈에 확인 및 이동 | 교사: `+ 수업 등록` / 학생: `지난 수업` / 학부모: 사이드바 자녀 요약 + `피드백` |
| **캘린더** (`/calendar`) | 상단 `Google 캘린더 동기화` 패널, 교사 주간 시간표 / 학생·학부모 월간 달력 | 대상 캘린더 선택·양방향 동기화, 수업 블록 클릭 시 상세 이동 | `Google 일정`(`G · ...`) 및 외부 삭제 `재확인 필요` 블록 표시 |
| **수업 상세 · 등록** (`/lesson`, `/lesson-new`) | 시간·장소(`길찾기` 링크), 진도·과제 요약, 공유 수업 내용, 비공개 메모, 가능 시간 비교 | 교사: 수업 등록(매주 반복)·수정·휴강·삭제·메모 저장 / 학생·학부모: 열람 및 변경 요청 | 비공개 메모는 교사 전용 |
| **일정 조율 · 요청** (`/requests`, `/request`) | 받은 요청 목록, 지금/바꿀 일정 비교, 전원 가능 시간 막대, 7일 날짜·슬롯 선택 | 학생·학부모: 변경 요청 발송·제안 동의 / 교사: 요청 승인·거절 및 먼저 변경 제안 | 그룹 학생이 여러 명이면 전원 동의 시 일정 확정 |
| **수업 그룹** (`/groups`, `/group-new`, `/group-edit`) | 그룹 카드(학교급 뱃지), 학교급 3단 탭, 색상·정규 시간·기본 장소, 학생/학부모 초대 코드 | 그룹 생성/수정/보관, 초대 코드 복사·재발급, 학생 내보내기 | 교사 전용 메뉴 |
| **과제 · 제출** (`/homework`, `/homework-detail`, `/submission`, `/homework-edit`, `/submit`) | 교사 현황 표, 학생별 제출 목록, 파일 피커(최대 5개·10MB), 보완 메모 | 교사: 출제·제출물 확인·보완 요청·확인 완료 / 학생: 파일·메모 제출 | 학부모는 전체 `보기` 전용(제출 파일·보완 메모 열람) |
| **진도 · 피드백** (`/progress`, `/feedback`) | 그룹별 진도율 바, 2열 단원 목록, 학생 필터 칩, 피드백 작성/받은 요청/열람 목록 | 교사: 단원 편집·체크, 학부모 피드백 작성·인라인 수정 / 학부모: 열람·피드백 요청 | 학생은 진도 읽기 전용, 피드백 페이지 접근 차단 |
| **알림 · 프로필** (`/notifications`, `/profile`) | 알림 종류 뱃지, Google 삭제 재확인 버튼, 계정 정보, 수업/자녀 정보, 알림 스위치 | 알림 확인·바로가기, 인라인 프로필 수정(사진·연락처·출신학교), 알림 On/Off | 교사: 출신 중/고교 표시·알림 3종 / 학생: 알림 2종(피드백 제외) / 학부모: `자녀 정보`·알림 3종 |

---

## DB 스키마

<!-- ERD 이미지 또는 테이블 정의 -->

- 테이블 전체: [database/schema.sql](database/schema.sql)
- 연습용 예시 데이터(가상 인물): [database/seed.sql](database/seed.sql)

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

이미 만든 데이터베이스에 바뀐 점은 서버를 켤 때 [database/update.js](database/update.js)가 자동으로 적용합니다. 저장된 데이터는 지우지 않습니다.

---

## API 문서

전체 내용: [API 문서](docs/04_API문서.md) (주소 59개의 요청값, 응답값, 에러)

| 주소 | 하는 일 |
|---|---|
| /auth, /api/me, /api/profile | 가입과 로그인, 내 정보, 프로필 |
| /api/groups, /api/invites | 수업 그룹과 초대 코드 |
| /api/lessons, /api/requests | 수업 일정, 일정 변경 요청과 제안 |
| /api/calendar | Google 캘린더 동기화 |
| /api/homeworks, /api/files | 과제와 파일 |
| /api/progress, /api/feedbacks | 진도와 피드백 |
| /api/notifications | 알림 |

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

```
frontend/   브라우저에 보이는 화면 (HTML, CSS, JavaScript)
backend/    서버. server.js가 켜고, app.js가 주소마다 할 일을 정한다
database/   테이블(schema.sql), 예시 데이터, 이미 만든 데이터베이스를 고치는 코드
docs/       기획안, 기능 명세서, 화면 설계서, API 문서, 처음 설정하는 방법
test/       자동 확인 코드
```

`frontend`와 `backend`는 같은 이름의 폴더로 나뉩니다. 예를 들어 과제 화면은 `frontend/study/homework.html`과 `homework.js`이고, 과제를 저장하는 서버 코드는 `backend/study/homeworks.js`입니다.

| 폴더 | 기능 |
|---|---|
| `account/` | 가입, 로그인, 초대 코드 입력, 프로필 |
| `home/` | 홈, 알림 |
| `group/` | 수업 그룹 |
| `schedule/` | 캘린더, 수업, 일정 조율, Google 캘린더 동기화 |
| `study/` | 과제, 진도, 피드백 |
| `common/` | 여러 곳에서 함께 쓰는 코드와 디자인 |

### 기술 스택

| 분류 | 사용 기술 |
|---|---|
| Frontend | HTML, CSS, JavaScript |
| Backend | Node.js, Express |
| Database | Supabase (PostgreSQL) |
| Deployment | Render |
| 기타 | Google 로그인, Google Calendar API, Kakao Maps JavaScript API |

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
