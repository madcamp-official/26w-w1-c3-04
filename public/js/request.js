// 일정 변경 요청 (학생, 학부모). 바꿀 수업과 시간을 골라 선생님에게 보낸다.
import { api, DAYS, h, run, startPage } from './common.js';
import { addDays, dateText, dayNumber, monday, toMinutes, today } from './dates.js';
import { compareBars, drawSlots, field, loadAvailability, requestTile, scheduleBox, timeRange } from './schedule.js';

const $ = (selector) => document.querySelector(selector);
const form = $('#form');
let lesson; // 바꿀 수업
let day; // 요청할 날짜
let slot; // 요청할 시간. 아직 안 골랐으면 null
let loading = 0;

const boxes = h('div', { class: 'two' });
const compare = h('div');
const reason = h('textarea', { name: 'reason', rows: 4, maxlength: 300, placeholder: '그날 학교 행사가 있어요.' });
const submit = h('button', { type: 'submit', class: 'button big' }, '변경 요청 보내기');

async function load() {
  const from = today();
  const [lessons, requests] = await Promise.all([
    api('GET', `/lessons?from=${from}&to=${addDays(from, 60)}`), api('GET', '/requests')]);

  $('#sent').replaceChildren(...requests.slice(0, 10).map((request) => requestTile(request, request.mine ? '내 요청' : request.who,
    request.mine && request.status === 'pending' ? h('button', {
      type: 'button', class: 'button light',
      onclick: (event) => run(event.currentTarget, async () => {
        await api('POST', `/requests/${request.id}/cancel`);
        await load();
      }),
    }, '요청 취소') : null)));
  if (!requests.length) $('#sent').append(h('p', { class: 'sub' }, '아직 보낸 요청이 없어요.'));

  const choices = lessons.filter((l) => l.status !== 'canceled' && !l.pending && !l.started);
  const wanted = new URLSearchParams(location.search).get('lessonId');
  $('#slot-card').hidden = !choices.length;
  if (!choices.length) {
    form.replaceChildren(h('h2', {}, '바꿀 수 있는 수업이 없어요'),
      h('p', { class: 'sub' }, '앞으로 60일 안의 수업 중에서 답을 기다리는 요청이 없는 수업만 바꿀 수 있어요.'),
      h('a', { class: 'button', href: '/calendar' }, '캘린더 보기'));
    return;
  }
  const first = choices.find((l) => l.id === wanted) ?? choices[0];
  form.replaceChildren(
    h('label', { class: 'field' }, '바꿀 수업', h('select', {
      name: 'lessonId', onchange(event) { pickLesson(choices.find((l) => l.id === event.target.value)); },
    }, choices.map((l) => h('option', { value: l.id, selected: l === first }, `${l.name} · ${dateText(l.date)} ${timeRange(l)}`)))),
    boxes, compare,
    field('장소', { name: 'place', maxlength: 80, placeholder: '장소 이름', oninput: drawBoxes }),
    h('label', { class: 'field' }, '이유 (선택)', reason),
    submit, h('p', { class: 'sub center' }, '선생님이 승인하면 일정이 바뀌어요.'));
  pickLesson(first);
}

function pickLesson(next) {
  lesson = next;
  form.place.value = lesson.place?.name ?? '';
  pickDay(lesson.date, { start: lesson.start, end: lesson.end });
}

function pickDay(date, selected = null) {
  day = date;
  slot = selected;
  run(null, drawDay);
}

function drawBoxes() {
  boxes.replaceChildren(
    scheduleBox('지금 일정', lesson, lesson.place?.name),
    scheduleBox('바꿀 일정', slot && { date: day, ...slot }, form.place.value, true));
  submit.disabled = !slot;
}

async function drawDay() {
  const mine = ++loading;
  const start = monday(day);
  const move = (days) => () => {
    const next = addDays(start, days);
    pickDay(next < today() ? today() : next);
  };
  $('#days').replaceChildren(
    h('button', { type: 'button', class: 'day-button', 'aria-label': '이전 주', disabled: start <= today(), onclick: move(-7) }, '‹'),
    ...DAYS.map((name, i) => {
      const date = addDays(start, i);
      return h('button', {
        type: 'button', class: 'day-button', disabled: date < today(), 'aria-pressed': String(date === day),
        'aria-label': dateText(date), onclick: () => pickDay(date),
      }, h('small', {}, name), dayNumber(date));
    }),
    h('button', { type: 'button', class: 'day-button', 'aria-label': '다음 주', onclick: move(7) }, '›'));
  $('#slot-date').textContent = dateText(day);
  $('#slots').replaceChildren();
  compare.replaceChildren();
  drawBoxes();

  const result = await loadAvailability({
    groupId: lesson.groupId, lessonId: lesson.id, date: day, minutes: toMinutes(lesson.end) - toMinutes(lesson.start),
  });
  if (mine !== loading) return;
  const draw = () => {
    drawSlots($('#slots'), result.slots, slot, (next) => { slot = next; draw(); },
      day === lesson.date && slot?.start === lesson.start ? '지금 시간' : '선택함');
    compare.replaceChildren(h('h3', {}, `${dateText(day)} 가능 시간`), compareBars(result, slot));
    drawBoxes();
  };
  draw();
}

form.addEventListener('submit', (event) => {
  event.preventDefault();
  run(submit, async () => {
    await api('POST', '/requests', { lessonId: lesson.id, date: day, ...slot, place: form.place.value, reason: reason.value });
    reason.value = '';
    await load();
    $('#sent').scrollIntoView({ block: 'nearest' });
  });
});

run(null, async () => {
  await startPage('일정 조율', { only: ['student', 'parent'] });
  await load();
});
