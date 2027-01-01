import { api, dot, h, logout, ROLE_NAMES, run, startPage, timeText } from '../common/common.js';

const form = document.querySelector('form');
const preview = document.querySelector('#preview');
const submit = document.querySelector('#submit');
let checked = null; // 확인을 마친 코드

document.querySelector('#logout').addEventListener('click', logout);

run(null, async () => {
  const me = await startPage(null, { only: ['student', 'parent'] });
  document.querySelector('.badge').textContent = ROLE_NAMES[me.role];
  document.querySelector('#desc').textContent = me.role === 'parent'
    ? '선생님에게 받은 자녀의 학부모 코드를 넣어 주세요.'
    : '선생님에게 받은 코드를 넣어 주세요.';
});

// 코드를 고치면 처음부터 다시 확인한다.
form.code.addEventListener('input', () => {
  checked = null;
  preview.hidden = true;
  submit.textContent = '코드 확인하기';
});

form.addEventListener('submit', (event) => {
  event.preventDefault();
  run(submit, async () => {
    const path = `/invites/${encodeURIComponent(checked ?? form.code.value.trim())}`;
    if (checked) {
      await api('POST', `${path}/join`);
      location.href = '/home';
      return;
    }
    const code = form.code.value;
    const group = await api('GET', path);
    if (form.code.value !== code) return; // 확인하는 사이에 코드를 고쳤다
    checked = code.trim();
    preview.replaceChildren(
      h('div', { class: 'row' }, dot(group.color), h('strong', {}, group.name)),
      h('p', { class: 'sub' }, `${group.teacher} 선생님 · ${timeText(group.times)}`),
      ...(group.child ? [h('p', { class: 'sub' }, `연결할 자녀: ${group.child}`)] : []));
    preview.hidden = false;
    submit.textContent = '수업 참여하기';
  });
});
