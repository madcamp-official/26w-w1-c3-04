import { api, avatar, copyButton, dot, h, run, startPage } from './common.js';
import { groupFields, readGroupForm } from './group-form.js';

const list = document.querySelector('#list');
const form = document.querySelector('form');
const members = document.querySelector('#members');
let groups = [];
let group; // 지금 고치는 그룹

// 초대 코드와 학생 명단만 다시 그린다. 아직 저장하지 않은 입력은 그대로 남는다.
async function refresh() {
  groups = await api('GET', '/groups');
  if (!groups.length) return location.replace('/groups');
  const wanted = new URLSearchParams(location.search).get('id');
  group = groups.find((g) => g.id === (group?.id ?? wanted)) ?? groups[0];

  list.replaceChildren(...groups.map((g) => h('a', {
    class: 'tile select-tile', href: `/group-edit?id=${g.id}`, 'aria-current': g === group ? 'true' : null,
  }, dot(g.color), h('strong', { class: 'grow' }, g.name), h('span', { class: 'sub' }, `학생 ${g.students.length}명`))));

  members.replaceChildren(
    h('h3', {}, '학생과 학부모'),
    group.students.length ? h('div', {}, group.students.map(member))
      : h('p', { class: 'sub' }, '아직 참여한 학생이 없어요. 아래 코드를 학생에게 보내 주세요.'),
    h('div', { class: 'tile' }, h('p', { class: 'sub' }, '학생 초대 코드'), h('div', { class: 'row' },
      h('span', { class: 'code big grow' }, group.studentCode.code), expired(group.studentCode),
      newCodeButton(), copyButton(group.studentCode.code, ''))));
}

const expired = (code) => (code.expired ? h('span', { class: 'badge warn' }, '기간 지남') : null);

const action = (label, work) => h('button', {
  type: 'button', class: 'button light', onclick: (event) => run(event.currentTarget, async () => { await work(); await refresh(); }),
}, label);

const newCodeButton = (studentId) => action('새 코드', () => api('POST', `/groups/${group.id}/codes`, { studentId }));

const member = (student) => h('div', { class: 'member' },
  avatar(student.name),
  h('div', { class: 'grow' }, h('strong', {}, student.name), h('p', { class: 'sub' }, student.parentJoined ? '학부모 연결됨' : '학부모 초대 중')),
  h('div', {}, h('p', { class: 'sub' }, '학부모 코드'), h('span', { class: 'code' }, student.parentCode.code)),
  expired(student.parentCode),
  copyButton(student.parentCode.code),
  newCodeButton(student.id),
  h('button', {
    type: 'button', class: 'button light',
    onclick: () => ask(`${student.name} 학생을 내보낼까요?`, '학부모도 함께 나가고, 학생 초대 코드가 새로 바뀌어요.', '내보내기', async () => {
      await api('DELETE', `/groups/${group.id}/students/${student.id}`);
      await refresh();
    }),
  }, '내보내기'));

// 되돌리기 어려운 일은 한 번 더 물어본다.
function ask(title, text, label, work) {
  const dialog = h('dialog', { class: 'card', 'aria-label': title, onclose() { dialog.remove(); } },
    h('h2', {}, title), h('p', { class: 'sub' }, text),
    h('div', { class: 'row' },
      h('button', { type: 'button', class: 'button light grow', onclick: () => dialog.close() }, '취소'),
      h('button', { type: 'button', class: 'button grow', onclick: () => { dialog.close(); run(null, work); } }, label)));
  document.body.append(dialog);
  dialog.showModal();
}

document.querySelector('#archive').addEventListener('click', () => {
  ask(`${group.name} 그룹을 보관할까요?`, '목록에서 사라지고 초대 코드를 쓸 수 없게 돼요. 기록은 남아요.', '보관하기', async () => {
    await api('POST', `/groups/${group.id}/archive`);
    location.href = '/groups';
  });
});

form.addEventListener('submit', (event) => {
  event.preventDefault();
  run(document.querySelector('#save'), async () => {
    await api('PUT', `/groups/${group.id}`, readGroupForm(form));
    location.href = '/groups';
  });
});

run(null, async () => {
  await startPage('수업 그룹', { only: ['teacher'] });
  await refresh();
  if (!group) return;
  document.querySelector('#title').textContent = group.name;
  document.querySelector('#fields').replaceChildren(...groupFields(group));
});
