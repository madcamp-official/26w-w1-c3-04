// Google 로그인과 Google Calendar API 연결을 다루는 파일.
import { OAuth2Client } from 'google-auth-library';

const CALENDAR_API = 'https://www.googleapis.com/calendar/v3';
// 심사가 필요 없는 좁은 권한만 요청한다. Google Cloud의 "데이터 액세스"에 등록한 범위와 똑같아야 경고 화면이 나오지 않는다.
const CALENDAR_SCOPES = [
  'https://www.googleapis.com/auth/calendar.app.created', // TutorLog가 만든 캘린더에서만 일정을 읽고 쓴다
  'https://www.googleapis.com/auth/calendar.freebusy', // 기본 캘린더에서 바쁜 시간만 확인한다 (제목은 볼 수 없다)
];

// Google 동의 화면에서는 권한을 하나씩 끌 수 있다. 필요한 것을 모두 허용했는지 확인한다.
export function hasCalendarScopes(scope) {
  const allowed = scope.split(' ');
  return CALENDAR_SCOPES.every((one) => allowed.includes(one));
}

export class GoogleApiError extends Error {
  constructor(status, message, { reconnect = false, code = null } = {}) {
    super(message);
    this.status = status;
    this.reconnect = reconnect;
    this.code = code;
  }
}

export function createGoogle({ clientId, clientSecret, baseUrl }) {
  if (!clientId || !clientSecret) return null;
  // 기존 로그인에 이미 등록된 리디렉션 URI를 그대로 써서 Render 등 배포 환경에서도 추가 URI 없이 동작한다.
  const redirectUri = `${baseUrl}/auth/google/callback`;
  const newClient = () => new OAuth2Client({ clientId, clientSecret, redirectUri });

  return {
    getLoginUrl({ state, nonce }) {
      return newClient().generateAuthUrl({
        scope: ['openid', 'email', 'profile'],
        prompt: 'select_account',
        state,
        nonce,
      });
    },

    async getProfile({ code, nonce }) {
      const client = newClient();
      const { tokens } = await client.getToken(code);
      const ticket = await client.verifyIdToken({ idToken: tokens.id_token, audience: clientId });
      const info = ticket.getPayload();
      if (info.nonce !== nonce) throw new Error('nonce가 달라요.');
      return { googleId: info.sub, email: info.email, photoUrl: info.picture ?? null };
    },

    getCalendarAuthUrl({ state, loginHint }) {
      return newClient().generateAuthUrl({
        scope: CALENDAR_SCOPES,
        access_type: 'offline',
        prompt: 'consent select_account',
        state,
        ...(loginHint && { login_hint: loginHint }),
      });
    },

    async exchangeCalendarCode({ code }) {
      const client = newClient();
      const { tokens } = await client.getToken(code);
      return {
        refreshToken: tokens.refresh_token ?? null,
        accessToken: tokens.access_token ?? null,
        allowed: !tokens.scope || hasCalendarScopes(tokens.scope),
      };
    },

    async getAccessToken(refreshToken) {
      const client = newClient();
      client.setCredentials({ refresh_token: refreshToken });
      try {
        const result = await client.getAccessToken();
        const token = typeof result === 'string' ? result : result?.token;
        if (!token) throw new GoogleApiError(401, 'Google 접근 토큰을 받지 못했어요.', { reconnect: true });
        return token;
      } catch (error) {
        if (error instanceof GoogleApiError) throw error;
        const text = String(error?.response?.data?.error ?? error?.message ?? '');
        const reconnect = text.includes('invalid_grant') || error?.response?.status === 400 || error?.response?.status === 401;
        throw new GoogleApiError(reconnect ? 401 : 502, 'Google 캘린더 인증이 만료되었어요. 다시 연결해 주세요.', { reconnect });
      }
    },

    async revokeToken(token) {
      if (!token) return;
      try {
        await newClient().revokeToken(token);
      } catch {
        // 이미 취소된 토큰은 무시한다.
      }
    },
  };
}

// Google Calendar REST API 호출기. 테스트에서는 가짜 구현을 대신 넣을 수 있다.
export function createCalendarClient({ google, fetchImpl = fetch } = {}) {
  if (!google) return null;

  // 접근 토큰은 1시간 동안 쓸 수 있다. 요청마다 새로 받으면 느려서 50분 동안 기억해 둔다.
  const tokens = new Map();
  async function accessTokenFor(refreshToken) {
    const saved = tokens.get(refreshToken);
    if (saved && saved.until > Date.now()) return saved.token;
    const token = await google.getAccessToken(refreshToken);
    tokens.set(refreshToken, { token, until: Date.now() + 50 * 60 * 1000 });
    return token;
  }

  async function request(refreshToken, method, endpoint, body) {
    const accessToken = await accessTokenFor(refreshToken);
    const res = await fetchImpl(`${CALENDAR_API}${endpoint}`, {
      method,
      headers: {
        authorization: `Bearer ${accessToken}`,
        ...(body && { 'content-type': 'application/json' }),
      },
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(15000), // Google이 답하지 않아도 계속 기다리지 않는다
    });
    if (res.status === 204) return null;
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      if (res.status === 401) tokens.delete(refreshToken);
      const reason = data?.error?.errors?.[0]?.reason ?? null;
      const message = data?.error?.message ?? `Google Calendar API 오류 (${res.status})`;
      throw new GoogleApiError(res.status, message, {
        reconnect: res.status === 401 || reason === 'authError' || reason === 'insufficientPermissions', // 동의 화면에서 캘린더를 체크하지 않은 경우도
        code: reason,
      });
    }
    return data;
  }

  return {
    async createCalendar(refreshToken) {
      const { id } = await request(refreshToken, 'POST', '/calendars', { summary: 'TutorLog', timeZone: 'Asia/Seoul' });
      return id;
    },

    // 전에 만든 캘린더가 아직 있는지 확인한다. 사용자가 지웠거나 다른 Google 계정으로 연결했으면 false
    async hasCalendar(refreshToken, calendarId) {
      try {
        await request(refreshToken, 'GET', `/calendars/${encodeURIComponent(calendarId)}`);
        return true;
      } catch (error) {
        if (error instanceof GoogleApiError && [403, 404, 410].includes(error.status)) return false;
        throw error;
      }
    },

    createEvent(refreshToken, calendarId, event) {
      return request(refreshToken, 'POST', `/calendars/${encodeURIComponent(calendarId)}/events`, event);
    },

    updateEvent(refreshToken, calendarId, eventId, event) {
      return request(
        refreshToken,
        'PATCH',
        `/calendars/${encodeURIComponent(calendarId)}/events/${encodeURIComponent(eventId)}`,
        event,
      );
    },

    async deleteEvent(refreshToken, calendarId, eventId) {
      try {
        await request(
          refreshToken,
          'DELETE',
          `/calendars/${encodeURIComponent(calendarId)}/events/${encodeURIComponent(eventId)}`,
        );
      } catch (error) {
        if (error instanceof GoogleApiError && (error.status === 404 || error.status === 410)) return;
        throw error;
      }
    },

    async listChanges(refreshToken, calendarId, { syncToken, timeMin, timeMax } = {}) {
      const items = [];
      let pageToken = null;
      let nextSyncToken = null;
      do {
        const params = new URLSearchParams({ showDeleted: 'true', maxResults: '250' });
        if (syncToken) params.set('syncToken', syncToken);
        else {
          if (timeMin) params.set('timeMin', timeMin);
          if (timeMax) params.set('timeMax', timeMax);
        }
        if (pageToken) params.set('pageToken', pageToken);
        const data = await request(refreshToken, 'GET', `/calendars/${encodeURIComponent(calendarId)}/events?${params}`);
        items.push(...(data.items ?? []));
        pageToken = data.nextPageToken ?? null;
        if (data.nextSyncToken) nextSyncToken = data.nextSyncToken;
      } while (pageToken);
      return { items, nextSyncToken };
    },

    async listRangeEvents(refreshToken, calendarId, { timeMin, timeMax }) {
      const params = new URLSearchParams({
        singleEvents: 'true',
        orderBy: 'startTime',
        timeMin,
        timeMax,
        maxResults: '250',
      });
      const data = await request(refreshToken, 'GET', `/calendars/${encodeURIComponent(calendarId)}/events?${params}`);
      return (data.items ?? []).filter((item) => item.status !== 'cancelled');
    },

    async queryFreeBusy(refreshToken, { calendarId = 'primary', timeMin, timeMax }) {
      const data = await request(refreshToken, 'POST', '/freeBusy', {
        timeMin,
        timeMax,
        timeZone: 'Asia/Seoul',
        items: [{ id: calendarId }],
      });
      return data?.calendars?.[calendarId]?.busy ?? [];
    },
  };
}
