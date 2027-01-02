import { api, copyButton, h, run, startPage } from '../common/common.js';
import { groupFields, readGroupForm } from './group-form.js';

const form = document.querySelector('form');
const submit = document.querySelector('#submit');
run(null, async () => {
  await startPage('수업 그룹', { only: ['teacher'] });
  form.append(...groupFields(null, await api('GET', '/groups')));
  submit.disabled = false;
});

form.addEventListener('submit', (event) => {
  event.preventDefault();
  run(submit, async () => {
    const { studentCode } = await api('POST', '/groups', readGroupForm(form));
    document.querySelector('#student-code').replaceChildren(
      h('span', { class: 'code big grow' }, studentCode), copyButton(studentCode, ''));
    form.inert = true; // 만든 뒤에는 이 화면에서 더 고치지 않는다
    submit.replaceWith(h('a', { class: 'button big', href: '/groups' }, '수업 그룹 보기'));
  });
});
