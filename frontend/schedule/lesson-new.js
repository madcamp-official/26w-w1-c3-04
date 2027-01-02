// 수업 등록 (교사). 왼쪽에 쓰고, 오른쪽에서 모두 가능한 시간을 고른다.
import { api, h, run, saveOrAsk, startPage } from '../common/common.js';
import { addDays, dateText, toMinutes, today, weekday } from '../common/dates.js';
import { compareBars, drawSlots, field, loadAvailability, placeFields, readPlaceFields } from './schedule.js';

const form = document.querySelector('#form');
const fields = document.querySelector('#fields');
const slots = document.querySelector('#slots');
const compare = document.querySelector('#compare');
let groups = [];
let loading = 0;

// 그룹의 정규 수업 시간 중 내일 이후로 가장 가까운 날
function nextTime(group) {
  for (let i = 1; i <= 7; i += 1) {
    const date = addDays(today(), i);
    const time = group.times.find((t) => t.weekday === weekday(date));
    if (time) return { date, ...time };
  }
  return { date: addDays(today(), 1), start: '17:00', end: '18:30' };
}

function drawFields(group) {
  const time = nextTime(group);
  const weeks = h('label', { class: 'field', hidden: true }, '몇 주 동안 반복할까요?',
    h('select', { name: 'weeks' }, [4, 8, 12, 16, 24].map((n) => h('option', { value: n, selected: n === 8 }, `${n}주 (수업 ${n}번)`))));
  fields.replaceChildren(
    h('label', { class: 'field' }, '수업 그룹', h('select', {
      name: 'groupId', onchange(event) { drawFields(groups.find((g) => g.id === event.target.value)); },
    }, groups.map((g) => h('option', { value: g.id, selected: g === group }, g.name)))),
    field('날짜', { name: 'date', type: 'date', value: time.date, required: true, onchange: refresh }),
    h('div', { class: 'two' },
      field('시작 시간', { name: 'start', type: 'time', value: time.start, required: true, onchange: refresh }),
      field('끝나는 시간', { name: 'end', type: 'time', value: time.end, required: true, onchange: refresh })),
    h('label', { class: 'row check' },
      h('input', { type: 'checkbox', name: 'repeat', onchange(event) { weeks.hidden = !event.target.checked; } }), '매주 반복'),
    weeks, h('hr'), ...placeFields(group.place));
  refresh();
}

async function refresh() {
  const mine = ++loading;
  const { groupId, date, start, end } = form;
  const minutes = start.value && end.value ? toMinutes(end.value) - toMinutes(start.value) : 0;
  if (!date.value || minutes < 30) {
    slots.replaceChildren(h('p', { class: 'sub' }, '날짜와 30분 이상의 시간을 넣으면 가능한 시간이 보여요.'));
    compare.replaceChildren();
    return;
  }
  await run(null, async () => {
    const result = await loadAvailability({ groupId: groupId.value, date: date.value, minutes });
    if (mine !== loading) return;
    const draw = () => {
      const selected = { start: start.value, end: end.value };
      drawSlots(slots, result.slots, selected, (slot) => {
        start.value = slot.start;
        end.value = slot.end;
        draw();
      });
      compare.replaceChildren(h('h3', {}, `${dateText(date.value)} 일정 비교`), compareBars(result, selected));
    };
    draw();
  });
}

form.addEventListener('submit', (event) => {
  event.preventDefault();
  run(document.querySelector('#submit'), async () => {
    const data = Object.fromEntries(new FormData(form));
    const body = {
      groupId: data.groupId, date: data.date, start: data.start, end: data.end,
      weeks: data.repeat ? Number(data.weeks) : 1, place: readPlaceFields(form),
    };
    await saveOrAsk((force) => api('POST', '/lessons', { ...body, force }), () => { location.href = `/calendar?date=${data.date}`; });
  });
});

run(null, async () => {
  await startPage('수업 그룹', { only: ['teacher'] });
  groups = await api('GET', '/groups');
  if (!groups.length) return location.replace('/groups');
  form.hidden = false;
  const wanted = new URLSearchParams(location.search).get('groupId');
  drawFields(groups.find((g) => g.id === wanted) ?? groups[0]);
});
