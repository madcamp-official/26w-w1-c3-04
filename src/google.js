// Google 로그인에 필요한 두 가지 일: 로그인 주소 만들기, 돌아온 사람이 누구인지 확인하기.
import { OAuth2Client } from 'google-auth-library';

export function createGoogle({ clientId, clientSecret, baseUrl }) {
  if (!clientId || !clientSecret) return null;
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
  };
}
