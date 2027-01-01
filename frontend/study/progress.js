// 진도. 교사는 단원을 만들고 체크하며, 학생과 학부모는 보기만 한다.
import { api, ask, dot, h, progressBar, run, startPage } from '../common/common.js';
import { badge, progressOf } from './study.js';

const content = document.querySelector('#content');
let groupId = new URLSearchParams(location.search).get('groupId');
let studentId = null; // null이면 그룹 전체

const big = (group) => {
  const { percent, count, total } = progressOf(group);
  return [h('div', { class: 'row' }, h('strong', { class: 'percent' }, `${percent}%`),
    h('span', { class: 'sub' }, `${total}단원 중 ${count}단원 완료`)), progressBar(percent, group.color)];
};

// 단원 목록. check를 주면 체크할 수 있다.
function unitList(group, check) {
  const { isDone, current } = progressOf(group);
  return h('div', { class: 'units' }, group.units.map((unit, i) => {
    const done = isDone(unit);
    const some = !done && group.students.some((s) => s.done.includes(unit.id));
    const state = done ? badge('완료', 'ok') : some ? badge('일부 완료', 'warn') : unit === current ? badge('진행 중', 'info') : null;
    const input = check && h('input', { type: 'checkbox', checked: done, disabled: !group.students.length, 'data-unit': unit.id, onchange: () => check(unit, input.checked) });
    return h(check ? 'label' : 'div', { class: 'unit' }, input, h('span', { class: 'sub number' }, i + 1),
      h(unit === current ? 'strong' : 'span', { class: 'grow' }, unit.title), state);
  }));
}

// 단원 추가, 이름 바꾸기, 순서 바꾸기, 지우기를 한 창에서 한다.
function openUnits(group, adding) {
  const list = h('div', { class: 'stack small' });
  const move = (row, step) => {
    const other = step < 0 ? row.previousElementSibling : row.nextElementSibling;
    if (other) other[step < 0 ? 'before' : 'after'](row);
  };
  const row = (unit) => {
    const input = h('input', {
      value: unit?.title ?? '', maxlength: 60, placeholder: '삼각함수의 그래프', 'aria-label': '단원 이름', 'data-id': unit?.id, class: 'grow',
      onkeydown(event) {
        if (event.key !== 'Enter' || event.isComposing) return; // 한글을 쓰는 중에 누른 엔터는 무시한다
        event.preventDefault();
        add(element);
      },
    });
    const element = h('div', { class: 'row unit-edit' }, input,
      [['위로', '↑', () => move(element, -1)], ['아래로', '↓', () => move(element, 1)], ['지우기', '×', () => element.remove()]].map(([label, sign, onclick]) =>
        h('button', { type: 'button', class: 'button light', 'aria-label': `이 단원 ${label}`, onclick }, sign)));
    return element;
  };
  const add = (after) => {
    const element = row();
    if (after) after.after(element); else list.append(element);
    element.querySelector('input').focus();
  };
  list.append(...group.units.map(row));
  ask(`${group.name} 단원`, '엔터를 누르면 다음 단원을 이어서 쓸 수 있어요. 지운 단원은 완료 표시도 사라져요.', [['저장하기', async () => {
    const units = [...list.querySelectorAll('input')].map((input) => ({ id: input.dataset.id, title: input.value.trim() }))
      .filter((unit) => unit.id || unit.title);
    await api('PUT', `/progress/${group.groupId}/units`, { units });
    await load();
  }]], [h('div', { class: 'form' }, list, h('button', { type: 'button', class: 'button light', onclick: () => add() }, '+ 단원 추가'))]);
  if (adding) add();
}

function teacherPage(groups) {
  if (!groups.length) {
    content.replaceChildren(h('section', { class: 'card' }, h('p', { class: 'sub' }, '먼저 수업 그룹을 만들어 주세요.'), h('a', { class: 'button', href: '/group-new' }, '그룹 만들기')));
    return;
  }
  const group = groups.find((g) => g.groupId === groupId) ?? groups[0];
  const student = group.students.find((s) => s.id === studentId);
  const shown = student ? { ...group, students: [student] } : group;
  const show = (nextGroup, nextStudent) => { groupId = nextGroup; studentId = nextStudent; teacherPage(groups); };
  const check = (unit, done) => run(null, async () => {
    try {
      await api('PUT', `/progress/units/${unit.id}`, { done, studentId: student?.id });
    } finally {
      await load();
      content.querySelector(`[data-unit="${unit.id}"]`)?.focus(); // 키보드로 이어서 체크할 수 있게 한다
    }
  });

  content.replaceChildren(h('div', { class: 'grid edit' },
    h('section', { class: 'card' }, h('h2', {}, '수업 그룹'), groups.map((g) => {
      const { percent, count, total } = progressOf(g);
      return h('button', { type: 'button', class: 'tile pick', 'aria-pressed': String(g === group), onclick: () => show(g.groupId, null) },
        h('span', { class: 'row' }, dot(g.color), h('strong', { class: 'grow' }, g.name), h('strong', {}, `${percent}%`), h('span', { class: 'sub' }, `${count}/${total}`)),
        progressBar(percent, g.color));
    })),
    h('section', { class: 'card' },
      h('div', { class: 'row' }, h('h2', { class: 'grow' }, group.name),
        group.units.length ? h('button', { type: 'button', class: 'button light', onclick: () => openUnits(group) }, '단원 편집') : null),
      group.students.length > 1 ? h('div', { class: 'choices wrap', role: 'group', 'aria-label': '학생' }, [null, ...group.students].map((s) =>
        h('button', { type: 'button', 'aria-pressed': String((s?.id ?? null) === (student?.id ?? null)), onclick: () => show(group.groupId, s?.id ?? null) }, s?.name ?? '전체'))) : null,
      big(shown),
      !group.students.length ? h('p', { class: 'sub' }, '학생이 참여하면 단원을 체크할 수 있어요.')
        : group.students.length > 1 && group.units.length ? h('p', { class: 'sub' }, student ? `${student.name} 학생만 체크돼요.` : '모든 학생에게 함께 체크돼요. 한 명만 바꾸려면 이름을 눌러 주세요.') : null,
      group.units.length ? unitList(shown, check) : h('p', { class: 'sub' }, '아직 단원이 없어요. 배울 단원을 순서대로 추가해 주세요.'),
      h('div', {}, h('button', { type: 'button', class: 'button light', onclick: () => openUnits(group, true) }, '+ 단원 추가')))));
}

function familyPage(groups, parent) {
  const cards = groups.flatMap((group) => group.students.map((student) => ({ ...group, students: [student] })));
  const many = new Set(cards.map((card) => card.students[0].id)).size > 1;
  content.replaceChildren(...cards.map((card) => h('section', { class: 'card' },
    h('h2', { class: 'row' }, dot(card.color), parent && many ? `${card.students[0].name} · ${card.name}` : card.name),
    card.units.length ? [big(card), unitList(card)].flat() : h('p', { class: 'sub' }, '아직 선생님이 등록한 단원이 없어요.'))));
  if (!cards.length) content.append(h('section', { class: 'card' }, h('p', { class: 'sub' }, '아직 참여한 수업이 없어요.')));
}

let me;
async function load() {
  const groups = await api('GET', '/progress');
  if (me.role === 'teacher') teacherPage(groups);
  else familyPage(groups, me.role === 'parent');
}

run(null, async () => {
  me = await startPage('진도');
  await load();
});
