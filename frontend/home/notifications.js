// 알림. 열면 모두 읽은 것으로 바뀐다.
import { api, ask, h, run, startPage } from '../common/common.js';
import { nearText, today } from '../common/dates.js';
import { badge } from '../study/study.js';
import { recheckButtons } from '../schedule/sync.js';

const TYPES = { schedule: ['일정', 'wait'], homework: ['과제', 'info'], feedback: ['피드백', 'warn'], group: ['그룹', ''] };

// 오늘 온 것은 '3분 전', 그 전은 날짜로
function when(createdAt) {
  const date = new Date(createdAt).toLocaleDateString('sv-SE', { timeZone: 'Asia/Seoul' });
  if (date !== today()) return nearText(date);
  const minutes = Math.floor((Date.now() - new Date(createdAt)) / 60000);
  if (minutes < 1) return '방금';
  return minutes < 60 ? `${minutes}분 전` : `${Math.floor(minutes / 60)}시간 전`;
}

// 학부모가 내용을 읽고 체크한 다음 승인한다. 승인하면 자녀와 함께 그룹에 참여한다.
function consentButton({ studentId, student, group }) {
  const check = h('input', { type: 'checkbox' });
  const answer = (path, body) => async () => { await api('POST', `/consents/${studentId}/${path}`, body?.()); await draw(); };
  return h('button', {
    type: 'button', class: 'button',
    onclick: () => ask(`${student} 학생의 가입에 동의할까요?`, `동의하면 ${student} 학생과 함께 ${group} 수업에 참여해요.`, [
      ['동의하지 않기', answer('decline')],
      ['동의 승인하기', answer('approve', () => ({ agreed: check.checked }))],
    ], [
      h('div', { class: 'tile' }, h('strong', {}, '저장하는 정보'), h('p', { class: 'sub' }, '자녀의 이름, 이메일, 연락처, 프로필 사진, 수업 일정, 과제, 진도, 피드백'),
        h('strong', {}, '쓰는 곳'), h('p', { class: 'sub' }, '선생님, 자녀, 학부모의 수업 관리')),
      h('label', { class: 'row check' }, check, h('span', {}, '자녀의 보호자이고, 위 내용에 동의해요')),
    ]),
  }, '동의 승인하기');
}

async function draw() {
  const notifications = await api('GET', '/notifications');
  document.querySelector('#content').replaceChildren(h('section', { class: 'card' }, notifications.length
    ? h('div', { class: 'list' }, notifications.map((item) => h('div', { class: 'item notice' },
      h('span', { class: `new ${item.unread ? '' : 'read'}`, role: 'img', 'aria-label': item.unread ? '새 알림' : '읽음' }),
      h('span', { class: 'kind' }, badge(...TYPES[item.type])),
      h('div', { class: 'grow' }, h(item.unread ? 'strong' : 'span', {}, item.title), item.body ? h('p', { class: 'sub' }, item.body) : null),
      item.recheckId ? h('div', { class: 'row wrap' }, recheckButtons(item.recheckId, draw))
        : item.consent ? consentButton(item.consent)
        : item.link ? h('a', { class: 'button light', href: item.link, 'aria-label': `${item.title} 보기` }, '보기') : null,
      h('span', { class: 'sub time' }, when(item.createdAt)))))
    : h('p', { class: 'sub' }, '아직 알림이 없어요.')));
  if (notifications.some((item) => item.unread)) {
    await api('POST', '/notifications/read', { lastId: notifications[0].id });
    document.querySelector('.bell .new')?.remove();
  }
}

run(null, async () => {
  await startPage('알림');
  await draw();
});
