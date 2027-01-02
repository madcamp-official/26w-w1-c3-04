// 바꿀 수업과 시간을 골라 보낸다. 학생과 학부모는 선생님에게 요청하고, 교사는 학생과 학부모에게 제안한다.
import { api, DAYS, h, run, startPage } from '../common/common.js';
import { addDays, dateText, dayNumber, monday, toMinutes, today } from '../common/dates.js';
import { createPlaceSearch } from '../common/map.js';
import { askReject, compareBars, drawSlots, loadAvailability, requestTile, scheduleBox, senderText, sentTile, timeRange } from './schedule.js';

const $ = (selector) => document.querySelector(selector);
const form = $('#form');
let teacher;
let lesson; // 바꿀 수업
let day; // 요청할 날짜
let slot; // 요청할 시간. 아직 안 골랐으면 null
let placeSearch;
let loading = 0;

const boxes = h('div', { class: 'two' });
const compare = h('div');
const reason = h('textarea', { name: 'reason', rows: 4, maxlength: 300, placeholder: '그날 학교 행사가 있어요.' });
const submit = h('button', { type: 'submit', class: 'button big' }, '변경 요청 보내기');

async function load() {
  const from = today();
  const [lessons, requests] = await Promise.all([
    api('GET', `/lessons?from=${from}&to=${addDays(from, 60)}`), api('GET', '/requests')]);

  const offers = requests.filter((request) => request.fromTeacher && !request.mine && request.status === 'pending');
  const sent = requests.filter((request) => !offers.includes(request) && (!teacher || request.fromTeacher));
  $('#offer-card').hidden = !offers.length;
  $('#offers').replaceChildren(...offers.map(offerTile));
  $('#sent').replaceChildren(...sent.slice(0, 10).map((request) => sentTile(request, load)));
  if (!sent.length) $('#sent').append(h('p', { class: 'sub' }, `아직 보낸 ${teacher ? '제안이' : '요청이'} 없어요.`));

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
  const placeInput = h('input', { name: 'place', maxlength: 80, placeholder: '장소 이름' });
  placeSearch = createPlaceSearch(placeInput, { initialPlace: first.place?.type === 'offline' ? first.place : null, onChange: drawBoxes, showPreview: true });
  form.replaceChildren(
    h('label', { class: 'field' }, '바꿀 수업', h('select', {
      name: 'lessonId', onchange(event) { pickLesson(choices.find((l) => l.id === event.target.value)); },
    }, choices.map((l) => h('option', { value: l.id, selected: l === first }, `${l.name} · ${dateText(l.date)} ${timeRange(l)}`)))),
    boxes, compare,
    h('div', { class: 'field' }, h('span', {}, '장소'), placeSearch.element),
    h('label', { class: 'field' }, '이유 (선택)', reason),
    submit, h('p', { class: 'sub center' }, teacher ? '학생이나 학부모가 답해요. 학생이 여러 명이면 모두 동의해야 일정이 바뀌어요.' : '선생님이 승인하면 일정이 바뀌어요.'));
  pickLesson(first);
}

// 선생님의 제안에 답한다.
const offerTile = (request) => requestTile(request, senderText(request),
  request.reason ? h('p', { class: 'note' }, request.reason) : null,
  request.canAnswer ? h('div', { class: 'row wrap dialog-buttons' },
    h('button', { type: 'button', class: 'button light', onclick: () => askReject(request, load) }, '거절'),
    h('button', {
      type: 'button', class: 'button',
      onclick: (event) => run(event.currentTarget, async () => {
        await api('POST', `/requests/${request.id}/approve`);
        await load();
      }),
    }, '동의하기')) : h('p', { class: 'sub' }, '동의했어요. 다른 학생의 답을 기다리고 있어요.'));

function pickLesson(next) {
  lesson = next;
  placeSearch.setPlace(lesson.place?.type === 'offline' ? lesson.place : { name: lesson.place?.name ?? '' });
  placeSearch.setVisible(lesson.place?.type !== 'online');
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
    const picked = placeSearch?.getValue();
    await api('POST', '/requests', {
      lessonId: lesson.id,
      date: day,
      ...slot,
      place: form.place.value,
      placeInfo: picked?.lat != null ? picked : undefined,
      reason: reason.value,
    });
    reason.value = '';
    await load();
    $('#sent').scrollIntoView({ block: 'nearest' });
  });
});

run(null, async () => {
  teacher = (await startPage('일정 조율')).role === 'teacher';
  if (teacher) {
    document.title = '일정 변경 제안 | TutorLog';
    $('h1').textContent = '일정 변경 제안';
    $('#sent-title').textContent = '보낸 제안';
    $('#slot-card h2').textContent = '제안하고 싶은 시간';
    submit.textContent = '변경 제안 보내기';
    reason.placeholder = '그날 제가 다른 일정이 있어요.';
  }
  await load();
});
