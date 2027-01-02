import { api, avatar, copyButton, dot, h, run, SCHOOL_LEVELS, startPage, timeText } from '../common/common.js';

const codeRow = (label, code) => h('div', { class: 'row code-row' },
  h('span', { class: 'sub', title: label }, label),
  h('span', { class: 'code grow' }, code.code),
  code.expired ? h('span', { class: 'badge warn' }, '기간 지남') : copyButton(code.code));

run(null, async () => {
  await startPage('수업 그룹', { only: ['teacher'] });
  const [groups, archived] = await Promise.all([api('GET', '/groups'), api('GET', '/groups/archived')]);

  document.querySelector('#edit').hidden = groups.length + archived.length === 0;
  document.querySelector('#groups').replaceChildren(...groups.map((group) => h('section', { class: 'card' },
    h('div', { class: 'row' }, dot(group.color), h('h2', {}, group.name),
      h('div', { class: 'grow' }, group.schoolLevel ? h('span', { class: 'badge' }, SCHOOL_LEVELS[group.schoolLevel]) : null), group.students.map((s) => avatar(s.name))),
    h('div', { class: 'row' },
      h('div', { class: 'grow' }, h('p', {}, timeText(group.times)), h('p', { class: 'sub' }, group.place?.name ?? '장소 미정')),
      h('a', { class: 'button light', href: `/lesson-new?groupId=${group.id}`, 'aria-label': `${group.name} 수업 등록` }, '수업 등록')),
    h('hr'),
    h('h3', {}, '초대 코드'),
    codeRow('학생', group.studentCode),
    group.students.map((s) => codeRow(`${s.name} 학부모`, s.parentCode)))));

  if (!groups.length) {
    document.querySelector('#groups').append(h('section', { class: 'card' },
      h('h2', {}, archived.length ? '지금 쓰는 수업 그룹이 없어요' : '아직 수업 그룹이 없어요'),
      h('p', { class: 'sub' }, archived.length ? '보관된 수업은 그룹 편집에서 다시 추가할 수 있어요.' : '그룹을 만들면 학생에게 보낼 초대 코드가 생겨요.')));
  }
});
