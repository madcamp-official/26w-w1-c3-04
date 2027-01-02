# 처음 설정하기

로그인까지 해 보려면 데이터베이스(Supabase)와 Google 로그인 키가 필요합니다. 한 번만 하면 됩니다.

비밀번호와 키는 `.env` 파일에만 적습니다. GitHub, 메신저, 채팅에 올리지 마세요. 팀원에게는 직접 전달하세요.

## 1. 데이터베이스 만들기 (Supabase)

1. [supabase.com](https://supabase.com)에 가입하고 새 프로젝트를 만듭니다. 지역은 Seoul을 고릅니다.
2. 이때 정한 데이터베이스 비밀번호를 적어 둡니다. 영어와 숫자만 쓰면 편합니다. 특수문자는 주소에 넣을 때 따로 바꿔야 합니다.
3. 프로젝트 화면 위쪽의 **Connect**를 누르고 **Session pooler** 주소를 복사합니다.
4. `.env`의 `DATABASE_URL=` 뒤에 붙여 넣고, 주소 안의 비밀번호 자리(`[YOUR-PASSWORD]`처럼 대괄호로 된 부분)를 대괄호까지 지우고 실제 비밀번호로 바꿉니다.
5. 터미널에서 테이블을 만듭니다.

```bash
npm run db:setup
```

"테이블을 모두 만들었어요."가 나오면 성공입니다. 팀에서 같은 데이터베이스를 쓰면 한 사람만 하면 됩니다.

## 2. Google 로그인 키 만들기

1. [Google Cloud Console](https://console.cloud.google.com)에서 새 프로젝트를 만듭니다. 이름은 TutorLog로 합니다.
2. 검색창에서 **Google Auth Platform**을 찾아 들어가 앱 이름과 이메일을 채웁니다. 사용자 유형(Audience)은 **외부(External)** 입니다.
3. **Audience**에서 게시 상태가 테스트(Testing)이면, **Test users**에 로그인해 볼 Google 계정을 추가합니다.
4. **Clients**에서 **Create client**를 누르고 종류는 **웹 애플리케이션(Web application)** 을 고릅니다.
5. **승인된 리디렉션 URI(Authorized redirect URIs)** 에 아래 주소를 똑같이 넣습니다. (로그인과 캘린더 연결이 같은 주소를 함께 씁니다. 배포 서버가 있으면 `https://배포주소/auth/google/callback`도 추가합니다.)

```
http://localhost:3000/auth/google/callback
```

6. **API 및 서비스 → 라이브러리**에서 **Google Calendar API**를 검색해 **사용(Enable)**을 누릅니다.
7. **Google 인증 플랫폼 → 데이터 액세스 → 범위 추가 또는 삭제**에서 `https://www.googleapis.com/auth/calendar.app.created`와 `https://www.googleapis.com/auth/calendar.freebusy`를 넣고 저장합니다. 둘 다 민감하지 않은 범위라 심사가 필요 없습니다.
7. 만들어진 클라이언트 ID와 보안 비밀(Client secret)을 `.env`의 `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`에 넣습니다. (선택: `TOKEN_ENCRYPTION_KEY`에 64자리 랜덤 hex 문자열을 넣으면 전용 암호화 키를 사용하며, 비워 두면 `GOOGLE_CLIENT_SECRET` 기반으로 자동 동작합니다.)

> 게시 상태가 테스트(Testing)인 동안에는 캘린더 연결이 7일마다 만료됩니다. 화면에 "재연결 필요"가 나오면 다시 연결하면 됩니다.

### 배포한 서버(Render)에서는

Render의 **Environment**에도 `DATABASE_URL`, `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `BASE_URL`(배포 주소), `KAKAO_MAP_APP_KEY`를 넣습니다. 내 컴퓨터와 배포 서버가 같은 데이터베이스를 쓰면 `TOKEN_ENCRYPTION_KEY`는 둘 다 비워 두거나 둘 다 같은 값을 넣어야 합니다. 값이 다르면 캘린더 연결이 풀립니다.

## 2-1. 카카오맵 키 만들기 (장소 검색 · 미니 지도 · 길찾기)

1. [Kakao Developers](https://developers.kakao.com)에 로그인하고 **내 애플리케이션 → 애플리케이션 추가하기**로 앱을 만듭니다. (예: `TutorLog`)
2. 왼쪽 메뉴에서 **제품 설정 → 카카오맵**으로 들어가 **활성화 설정**을 **ON**으로 바꿉니다. (필수)
3. 왼쪽 메뉴 **앱 → 플랫폼 키**로 들어가 **JavaScript 키**를 클릭(또는 수정)한 뒤, **JavaScript SDK 도메인**에 아래 주소를 등록합니다.
   - `http://localhost:3000`
   - 배포 서버가 있으면 `https://배포주소`도 함께 추가
4. 같은 화면(**앱 → 플랫폼 키**)에서 **JavaScript 키** 값을 복사해 `.env`의 `KAKAO_MAP_APP_KEY=` 뒤에 넣습니다.

## 3. 확인하기

`npm run dev`를 다시 실행하고 http://localhost:3000 에서 가입해 봅니다.

계정 하나는 역할 하나만 가질 수 있습니다. 교사, 학생, 학부모를 모두 해 보려면 Google 계정이 3개 필요합니다.

## 잘 안 될 때

| 증상 | 확인할 것 |
|---|---|
| `redirect_uri_mismatch` | 2번의 5에 넣은 주소가 글자 하나까지 같은지 |
| "Google 로그인이 아직 설정되지 않았어요" | `.env`에 키 두 개를 넣고 서버를 다시 켰는지 |
| `password authentication failed` | `DATABASE_URL`의 비밀번호 |
| 캘린더를 연결했는데 동기화하지 못했다고 나올 때 | 2번의 6에서 Google Calendar API를 사용으로 바꿨는지 |
| Google 화면에 "확인하지 않은 앱"이 나올 때 | 우리가 만든 앱이 아직 심사 전이라서 나옵니다. 고급을 누르고 계속하면 됩니다 |
| `ENOTFOUND` | Session pooler 주소를 복사했는지 |

## 자동 확인(npm test)을 전부 돌리려면

`npm test`는 데이터베이스가 없으면 화면만 확인하고 나머지는 건너뜁니다. 전부 돌리려면 내 컴퓨터에 PostgreSQL을 설치하고 `tutorlog_test`라는 빈 데이터베이스를 만든 뒤, `.env.test` 파일에 주소를 넣습니다. 이 데이터베이스는 실행할 때마다 지워집니다.

```
TEST_DATABASE_URL=postgresql://사용자:비밀번호@localhost:5432/tutorlog_test
```
