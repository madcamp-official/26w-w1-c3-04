// 캘린더. 교사는 한 주를 시간표로, 학생과 학부모는 한 달을 달력으로 본다.
import { api, DAYS, dot, h, run, startPage } from './common.js';
import {
  addDays, dateText, dayNumber, firstDay, isDate, lastDay, monday, monthText, nextMonth, toMinutes, toTime, today, weekday,
} from './dates.js';
import { timeRange } from './schedule.js';

const HOUR = 56; // 한 시간의 높이(px). style.css의 .week와 같아야 한다.
const box = document.querySelector('#calendar');
const wanted = new URLSearchParams(location.search).get('date') ?? '';
let date = isDate(wanted) ? wanted : today();
let teacher;
let loading = 0;

const note = (lesson) => {
  if (lesson.status === 'canceled') return '휴강';
  return lesson.pending ? '변경 요청 중' : null;
};

// 수업 블록. 누르면 수업 상세로 간다.
function block(lesson) {
  const link = h('a', {
    class: `lesson ${lesson.status === 'canceled' ? 'canceled' : lesson.pending ? 'pending' : !teacher && lesson.ended ? 'past' : ''}`,
    href: `/lesson?id=${lesson.id}`,
    'aria-label': `${lesson.name} ${dateText(lesson.date)} ${timeRange(lesson)} ${note(lesson) ?? ''}`,
  }, h('strong', {}, lesson.name),
  teacher && note(lesson) ? h('span', {}, note(lesson)) : null,
  h('span', {}, !teacher && note(lesson) ? note(lesson) : timeRange(lesson)),
  teacher && !note(lesson) ? h('span', {}, lesson.place?.name ?? '장소 미정') : null);
  link.style.setProperty('--color', lesson.color);
  return link;
}

const dayLabel = (day) => h('span', { class: day === today() ? 'day today' : 'day', 'aria-current': day === today() ? 'date' : null }, dayNumber(day));

// 겹치는 수업은 옆으로 나란히 놓는다.
function placeInDay(lessons, firstMinute) {
  const result = [];
  let group = [];
  let groupEnd = 0;
  const flush = () => {
    const lanes = Math.max(0, ...group.map((item) => item.lane + 1));
    for (const { lesson, lane } of group) {
      const element = block(lesson);
      const start = toMinutes(lesson.start);
      element.style.top = `${((start - firstMinute) / 60) * HOUR + 2}px`;
      element.style.height = `${((toMinutes(lesson.end) - start) / 60) * HOUR - 4}px`;
      element.style.left = `calc(${(lane / lanes) * 100}% + 4px)`;
      element.style.width = `calc(${100 / lanes}% - 8px)`;
      result.push(element);
    }
    group = [];
  };
  for (const lesson of lessons) {
    const start = toMinutes(lesson.start);
    if (start >= groupEnd) flush();
    let lane = 0;
    while (group.some((item) => item.lane === lane && toMinutes(item.lesson.end) > start)) lane += 1;
    group.push({ lesson, lane });
    groupEnd = Math.max(group.length === 1 ? 0 : groupEnd, toMinutes(lesson.end));
  }
  flush();
  return result;
}

function drawWeek(from, lessons) {
  // 보통 10시부터 22시까지 보여 주고, 그 밖에 수업이 있으면 늘린다.
  const first = Math.min(10, ...lessons.map((l) => Math.floor(toMinutes(l.start) / 60)));
  const last = Math.max(22, ...lessons.map((l) => Math.ceil(toMinutes(l.end) / 60)));
  const hours = Array.from({ length: last - first + 1 }, (_, i) => h('span', {}, toTime((first + i) * 60)));
  const days = DAYS.map((name, i) => ({ name, date: addDays(from, i) }));

  box.className = 'week';
  box.replaceChildren(
    h('span'), ...days.map((day) => h('div', { class: 'week-head' }, h('strong', {}, day.name), dayLabel(day.date))),
    h('div', { class: 'hours' }, hours),
    ...days.map((day) => {
      const column = h('div', { class: 'week-day' }, placeInDay(lessons.filter((l) => l.date === day.date), first * 60));
      column.style.height = `${(last - first) * HOUR}px`;
      return column;
    }));
}

function drawMonth(from, to, lessons) {
  const cells = Array.from({ length: weekday(from) - 1 }, () => h('div', { class: 'month-day blank' }));
  for (let day = from; day <= to; day = addDays(day, 1)) {
    const mine = lessons.filter((lesson) => lesson.date === day);
    cells.push(h('div', { class: `month-day ${mine.length ? '' : 'blank'}` },
      h('div', { class: 'row' }, dayLabel(day), h('span', { class: 'sub only-small' }, `${DAYS[weekday(day) - 1]}요일`)), mine.map(block)));
  }
  box.className = 'month';
  box.replaceChildren(...DAYS.map((name) => h('div', { class: 'month-head sub' }, name)), ...cells);
}

async function draw() {
  const from = teacher ? monday(date) : firstDay(date);
  const to = teacher ? addDays(from, 6) : lastDay(date);
  const mine = ++loading;
  const lessons = await api('GET', `/lessons?from=${from}&to=${to}`);
  if (mine !== loading) return; // 그 사이에 다른 날짜로 넘어갔다

  document.querySelector('#range').textContent = teacher
    ? `${monthText(from)} ${dayNumber(from)}일 – ${from.slice(0, 7) === to.slice(0, 7) ? '' : `${Number(to.slice(5, 7))}월 `}${dayNumber(to)}일`
    : monthText(from);
  history.replaceState(null, '', `?date=${date}`);
  const empty = document.querySelector('#empty');
  empty.hidden = lessons.length > 0;
  empty.textContent = teacher ? '이번 주에는 등록한 수업이 없어요.' : '이 달에는 수업이 없어요.';
  if (teacher) drawWeek(from, lessons);
  else drawMonth(from, to, lessons);
}

const go = (selector, next) => document.querySelector(selector).addEventListener('click', (event) => {
  date = next();
  run(event.currentTarget, draw);
});
go('#prev', () => (teacher ? addDays(date, -7) : firstDay(addDays(firstDay(date), -1))));
go('#next', () => (teacher ? addDays(date, 7) : nextMonth(date)));
go('#today', today);

run(null, async () => {
  const me = await startPage('캘린더');
  teacher = me.role === 'teacher';
  document.querySelector('#actions').append(teacher
    ? h('a', { class: 'button white', href: '/lesson-new' }, '+ 수업 등록')
    : h('a', { class: 'button white', href: '/request' }, '일정 변경 요청'));
  const [groups] = await Promise.all([api('GET', '/groups'), draw()]);
  document.querySelector('#legend').replaceChildren(
    ...groups.map((group) => h('span', { class: 'row legend' }, dot(group.color), group.name)));
});
