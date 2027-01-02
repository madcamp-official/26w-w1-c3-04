import { api, ask, dot, h, logout, ROLE_NAMES, run, startPage, timeText } from '../common/common.js';

const form = document.querySelector('form');
const preview = document.querySelector('#preview');
const submit = document.querySelector('#submit');
const waiting = document.querySelector('#waiting');
let checked = null; // 확인을 마친 코드
let needsConsent = false; // 학부모 동의가 먼저 필요한 수업인지

document.querySelector('#logout').addEventListener('click', logout);

run(null, async () => {
  const me = await startPage(null, { only: ['student', 'parent'] });
  document.querySelector('.badge').textContent = ROLE_NAMES[me.role];
  document.querySelector('#desc').textContent = me.role === 'parent'
    ? '선생님에게 받은 자녀의 학부모 코드를 넣어 주세요.'
    : '선생님에게 받은 코드를 넣어 주세요.';
  if (me.role === 'student') await showWaiting();
});

// 보낸 동의 요청이 있으면 상태를 보여 준다.
async function showWaiting() {
  const { waiting: sent } = await api('GET', '/consents/mine');
  waiting.hidden = !sent;
  if (!sent) return;
  waiting.replaceChildren(
    h('strong', {}, '학부모 동의를 기다리는 중이에요'),
    h('p', { class: 'sub' }, `${sent.teacher} 선생님 · ${sent.group}`),
    h('p', { class: 'sub', style: 'word-break: keep-all' }, `${sent.email} 계정으로 학부모가 가입하면, 알림에서 동의할 수 있어요.`),
    h('button', {
      type: 'button', class: 'button',
      onclick: (event) => run(event.currentTarget, async () => { await api('DELETE', '/consents/mine'); await showWaiting(); }),
    }, '요청 취소'));
}

// 초등학생 이하 수업이면 참여하기 전에 뜨는 창
function askConsent(path) {
  const email = h('input', { type: 'email', placeholder: 'parent@gmail.com', maxlength: 200, autocomplete: 'off' });
  ask('학부모 동의가 필요해요', '초등학생 이하 수업은 학부모가 동의해야 참여할 수 있어요. 학부모가 가입할 때 쓰는 Google 이메일을 넣어 주세요.', [
    ['동의 요청하기', async () => {
      await api('POST', `${path}/consent`, { email: email.value });
      form.reset();
      resetCode();
      await showWaiting();
    }],
  ], [h('label', { class: 'field' }, '학부모 이메일', email)]);
}

// 코드를 고치면 처음부터 다시 확인한다.
function resetCode() {
  checked = null;
  preview.hidden = true;
  submit.textContent = '코드 확인하기';
}
form.code.addEventListener('input', resetCode);

form.addEventListener('submit', (event) => {
  event.preventDefault();
  run(submit, async () => {
    const path = `/invites/${encodeURIComponent(checked ?? form.code.value.trim())}`;
    if (checked && needsConsent) return askConsent(path);
    if (checked) {
      await api('POST', `${path}/join`);
      location.href = '/home';
      return;
    }
    const code = form.code.value;
    const group = await api('GET', path);
    if (form.code.value !== code) return; // 확인하는 사이에 코드를 고쳤다
    checked = code.trim();
    needsConsent = group.needsConsent;
    preview.replaceChildren(
      h('div', { class: 'row' }, dot(group.color), h('strong', {}, group.name)),
      h('p', { class: 'sub' }, `${group.teacher} 선생님 · ${timeText(group.times)}`),
      ...(group.child ? [h('p', { class: 'sub' }, `연결할 자녀: ${group.child}`)] : []));
    preview.hidden = false;
    submit.textContent = '수업 참여하기';
  });
});
