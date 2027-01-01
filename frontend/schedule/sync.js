// Google 캘린더 동기화 가운데 여러 화면이 함께 쓰는 기능.
import { api, ask, h, run } from '../common/common.js';

// 화면을 열 때 마지막 동기화가 1분보다 오래됐으면 Google에서 바뀐 것을 가져온다. 가져온 것이 있으면 true
export async function syncIfOld(status) {
  if (!status?.connected || status.status !== 'connected' || !status.calendarSelected || !status.pullEnabled) return false;
  if (status.lastSyncedAt && Date.now() - new Date(status.lastSyncedAt) < 60 * 1000) return false;
  try {
    const { pulled, lastSyncedAt } = await api('POST', '/calendar/sync');
    status.lastSyncedAt = lastSyncedAt;
    return pulled > 0;
  } catch {
    return false; // 자동으로 한 일이라 오류를 띄우지 않는다. 캘린더의 "지금 동기화"를 누르면 이유가 보인다
  }
}

// Google에서 지운 수업을 휴강할지 다시 추가할지 고르는 버튼 두 개
export const recheckButtons = (lessonId, done) => [
  h('button', {
    type: 'button', class: 'button light',
    onclick: () => ask('이 수업을 휴강할까요?', '학생과 학부모 캘린더에 휴강으로 표시돼요.', [['휴강하기', async () => {
      await api('PUT', `/lessons/${lessonId}/canceled`, { canceled: true });
      await done();
    }]]),
  }, '휴강하기'),
  h('button', {
    type: 'button', class: 'button',
    onclick: (event) => run(event.currentTarget, async () => {
      await api('POST', `/lessons/${lessonId}/keep`);
      await done();
    }),
  }, '다시 추가'),
];
