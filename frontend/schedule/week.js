// 캘린더에 그리는 수업 블록과, 일정 조율 화면의 "나의 일정" 주간 시간표. 교사, 학생, 학부모가 함께 쓴다.
import { api, DAYS, h, run } from '../common/common.js';
import { addDays, dateText, dayNumber, monday, monthText, toMinutes, toTime, today } from '../common/dates.js';
import { textOn } from '../common/colors.js';
import { timeRange } from './schedule.js';

const note = (lesson) => {
  if (lesson.status === 'canceled') return '휴강';
  if (lesson.recheck) return '재확인 필요';
  return lesson.pending ? '변경 요청 중' : null;
};

// 수업 블록. 누르면 수업 상세로 간다. 이름, 시간, 장소를 늘 보여 준다.
export function lessonBlock(lesson) {
  const state = lesson.status === 'canceled' ? 'canceled' : lesson.recheck ? 'recheck' : lesson.pending ? 'pending' : lesson.ended ? 'past' : '';
  const place = lesson.place?.name ?? '장소 미정';
  const text = [lesson.name, `${dateText(lesson.date)} ${timeRange(lesson)}`, place, note(lesson)].filter(Boolean);
  const link = h('a', { class: `lesson ${state}`, href: `/lesson?id=${lesson.id}`, title: text.join('\n'), 'aria-label': text.join(', ') },
    h('strong', {}, lesson.name),
    h('span', {}, timeRange(lesson)),
    h('span', {}, place),
    note(lesson) ? h('span', { class: 'state' }, note(lesson)) : null);
  link.style.setProperty('--color', lesson.color);
  link.style.setProperty('--text', textOn(lesson.color));
  return link;
}

// 개인 Google 캘린더 일정 블록. 클릭하면 Google 캘린더에서 열 수 있다.
export function googleBlock(event) {
  const time = event.allDay ? '종일 일정' : `${event.start} – ${event.end}`;
  const text = [`Google 일정: ${event.title}`, `${dateText(event.date)} ${time}`, event.location].filter(Boolean);
  const link = event.htmlLink && { href: event.htmlLink, target: '_blank', rel: 'noopener noreferrer' };
  return h(link ? 'a' : 'div', { class: 'lesson google-event', title: text.join('\n'), 'aria-label': text.join(', '), role: link ? null : 'group', ...link },
    h('strong', {}, `G · ${event.title}`), h('span', {}, time), event.location ? h('span', {}, event.location) : null);
}

export const dayLabel = (day) => h('span', { class: day === today() ? 'day today' : 'day', 'aria-current': day === today() ? 'date' : null }, dayNumber(day));

// 기간 안의 수업과 개인 Google 일정을 불러온다. sync는 /calendar/status 의 답이거나, 그 답을 기다리는 요청이다.
// Google의 답은 늦을 수 있어서 수업부터 show로 보여 주고(googleEvents는 null), Google 일정이 오면 show를 한 번 더 부른다.
export async function loadEvents(from, to, sync, show) {
  const loading = Promise.resolve(sync).then((status) => (status?.connected && status.status === 'connected' && status.calendarSelected && status.pullEnabled
    ? api('GET', `/calendar/google-events?from=${from}&to=${to}`) : [])).catch(() => []);
  const lessons = await api('GET', `/lessons?from=${from}&to=${to}`);
  show({ lessons, googleEvents: null });
  loading.then((googleEvents) => show({ lessons, googleEvents }));
}

// 겹치는 수업과 Google 일정을 옆으로 나란히 놓는다. hour는 한 시간의 높이(px)다.
function placeInDay(items, firstMinute, hour) {
  const sorted = [...items].sort((a, b) => toMinutes(a.start) - toMinutes(b.start) || toMinutes(a.end) - toMinutes(b.end));
  const result = [];
  let group = [];
  let groupEnd = 0;
  const flush = () => {
    const lanes = Math.max(0, ...group.map((item) => item.lane + 1));
    for (const { item, lane } of group) {
      const element = item.kind === 'google' ? googleBlock(item) : lessonBlock(item);
      const start = toMinutes(item.start);
      const end = Math.max(start + 30, toMinutes(item.end));
      element.style.top = `${((start - firstMinute) / 60) * hour + 2}px`;
      element.style.height = `${((end - start) / 60) * hour - 4}px`;
      element.style.left = `calc(${(lane / lanes) * 100}% + 2px)`;
      element.style.width = `calc(${100 / lanes}% - 4px)`;
      result.push(element);
    }
    group = [];
  };
  for (const item of sorted) {
    const start = toMinutes(item.start);
    const end = Math.max(start + 30, toMinutes(item.end));
    if (start >= groupEnd) flush();
    let lane = 0;
    while (group.some((other) => other.lane === lane && Math.max(toMinutes(other.item.start) + 30, toMinutes(other.item.end)) > start)) {
      lane += 1;
    }
    group.push({ item, lane });
    groupEnd = Math.max(group.length === 1 ? 0 : groupEnd, end);
  }
  flush();
  return result;
}

function drawWeek(box, from, { lessons, googleEvents }) {
  const items = [
    ...lessons.map((l) => ({ ...l, kind: 'lesson' })),
    ...(googleEvents ?? []).map((e) => ({ ...e, kind: 'google' })),
  ];
  const first = Math.min(10, ...items.map((item) => Math.floor(toMinutes(item.start) / 60)));
  const last = Math.max(22, ...items.map((item) => Math.ceil(toMinutes(item.end) / 60)));
  // 카드가 화면 아래까지 꼭 맞게 차도록 한 시간의 높이를 정한다. 110은 요일 줄과 카드 아래 여백이다.
  const space = window.innerHeight - (box.getBoundingClientRect().top + window.scrollY) - 110;
  const hour = Math.min(72, Math.max(54, Math.floor(space / (last - first))));
  const days = DAYS.map((name, i) => ({ name, date: addDays(from, i) }));

  box.className = 'week';
  box.style.setProperty('--hour', `${hour}px`);
  box.replaceChildren(
    h('span'), ...days.map((day) => h('div', { class: 'week-head' }, h('strong', {}, day.name), dayLabel(day.date))),
    h('div', { class: 'hours' }, Array.from({ length: last - first + 1 }, (_, i) => h('span', {}, toTime((first + i) * 60)))),
    ...days.map((day) => {
      const column = h('div', { class: 'week-day' }, placeInDay(items.filter((item) => item.date === day.date), first * 60, hour));
      column.style.height = `${(last - first) * hour}px`;
      return column;
    }));
}

const weekText = (from, to) =>
  `${monthText(from)} ${dayNumber(from)}일 – ${from.slice(0, 7) === to.slice(0, 7) ? '' : `${Number(to.slice(5, 7))}월 `}${dayNumber(to)}일`;

// "나의 일정" 카드를 만든다. show(date)를 부르면 그 날짜가 있는 주를 보여 준다.
export function createMyWeek(card) {
  let date = today();
  let sync; // 처음 그릴 때 한 번만 불러온다
  let drawn; // 지금 그려져 있는 주
  let loading = 0;
  const range = h('span', { class: 'sub grow', 'aria-live': 'polite' });
  const box = h('div');
  const button = (label, next, name) => h('button', {
    type: 'button', class: 'button light', 'aria-label': name, onclick: (event) => run(event.currentTarget, () => show(next())),
  }, label);

  async function show(next = date) {
    date = next;
    const mine = ++loading;
    const from = monday(date);
    const to = addDays(from, 6);
    sync ??= api('GET', '/calendar/status').catch(() => null);
    await loadEvents(from, to, sync, (events) => {
      if (mine !== loading) return; // 그 사이에 다른 주로 넘어갔다
      if (drawn === from && events.googleEvents?.length === 0) return; // 더할 Google 일정이 없다
      range.textContent = weekText(from, to);
      drawWeek(box, from, events);
      drawn = from;
    });
  }

  card.replaceChildren(
    h('div', { class: 'row wrap' }, h('h2', {}, '나의 일정'), range,
      button('‹', () => addDays(date, -7), '이전 주'), button('오늘', today), button('›', () => addDays(date, 7), '다음 주')),
    h('div', { class: 'scroll' }, box));
  return { show };
}
