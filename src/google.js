// Google 로그인과 Google Calendar API 연결을 다루는 파일.
import { OAuth2Client } from 'google-auth-library';

const CALENDAR_API = 'https://www.googleapis.com/calendar/v3';
const CALENDAR_SCOPES = ['https://www.googleapis.com/auth/calendar'];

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
  const redirectUri = `${baseUrl}/auth/google/callback`;
  const calendarRedirectUri = `${baseUrl}/auth/google/calendar/callback`;
  const newClient = (uri = redirectUri) => new OAuth2Client({ clientId, clientSecret, redirectUri: uri });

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
      return newClient(calendarRedirectUri).generateAuthUrl({
        scope: CALENDAR_SCOPES,
        access_type: 'offline',
        prompt: 'consent select_account',
        include_granted_scopes: true,
        state,
        ...(loginHint && { login_hint: loginHint }),
      });
    },

    async exchangeCalendarCode({ code }) {
      const client = newClient(calendarRedirectUri);
      const { tokens } = await client.getToken(code);
      return {
        refreshToken: tokens.refresh_token ?? null,
        accessToken: tokens.access_token ?? null,
      };
    },

    async getAccessToken(refreshToken) {
      const client = newClient(calendarRedirectUri);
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
        await newClient(calendarRedirectUri).revokeToken(token);
      } catch {
        // 이미 취소된 토큰은 무시한다.
      }
    },
  };
}

// Google Calendar REST API 호출기. 테스트에서는 가짜 구현을 대신 넣을 수 있다.
export function createCalendarClient({ google, fetchImpl = fetch } = {}) {
  if (!google) return null;

  async function request(refreshToken, method, endpoint, body) {
    const accessToken = await google.getAccessToken(refreshToken);
    const res = await fetchImpl(`${CALENDAR_API}${endpoint}`, {
      method,
      headers: {
        authorization: `Bearer ${accessToken}`,
        ...(body && { 'content-type': 'application/json' }),
      },
      body: body ? JSON.stringify(body) : undefined,
    });
    if (res.status === 204) return null;
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      const reason = data?.error?.errors?.[0]?.reason ?? null;
      const message = data?.error?.message ?? `Google Calendar API 오류 (${res.status})`;
      throw new GoogleApiError(res.status, message, {
        reconnect: res.status === 401 || reason === 'authError',
        code: reason,
      });
    }
    return data;
  }

  return {
    async listCalendars(refreshToken) {
      const data = await request(refreshToken, 'GET', '/users/me/calendarList?minAccessRole=writer');
      return (data.items ?? []).map((item) => ({
        id: item.primary ? 'primary' : item.id,
        summary: item.primary ? `${item.summary} (기본)` : item.summary,
        primary: Boolean(item.primary),
      }));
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
