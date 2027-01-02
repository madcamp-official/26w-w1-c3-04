// 캘린더. 교사는 한 주를 시간표로, 학생과 학부모는 한 달을 달력으로 본다.
// 수업은 그룹 색으로만 표시하고, 이름과 시간은 마우스를 올리거나 수업을 눌러서 본다.
// Google 캘린더를 연결하면 수업 일정이 양방향 동기화되고 개인 Google 일정도 함께 표시된다.
import { api, ask, DAYS, dot, h, run, startPage } from '../common/common.js';
import {
  addDays, dateText, dayNumber, firstDay, isDate, lastDay, monday, monthText, nextMonth, toMinutes, toTime, today, weekday,
} from '../common/dates.js';
import { timeRange } from './schedule.js';
import { syncIfOld } from './sync.js';

const HOUR = 56; // 한 시간의 높이(px). style.css의 .week와 같아야 한다.
const box = document.querySelector('#calendar');
const syncBox = document.querySelector('#google-sync');
const statusMessage = document.querySelector('.message');
const params = new URLSearchParams(location.search);
const wanted = params.get('date') ?? '';
let date = isDate(wanted) ? wanted : today();
let teacher;
let loading = 0;
let syncState = null;
let myGroups = [];
let shown = null; // 지금 기간(from, to)에 있는 모든 일정

// 전체 보기(all)인지 선택 보기(pick)인지와, 체크를 푼 그룹. 이 브라우저에 기억해 둔다.
const GOOGLE = 'google';
const GOOGLE_COLOR = '#0284c7';
const VIEW_KEY = 'tutorlog-calendar-view';
const view = loadView();

function loadView() {
  try {
    const saved = JSON.parse(localStorage.getItem(VIEW_KEY));
    return { mode: saved?.mode === 'pick' ? 'pick' : 'all', hidden: new Set(Array.isArray(saved?.hidden) ? saved.hidden : []) };
  } catch {
    return { mode: 'all', hidden: new Set() };
  }
}

function saveView() {
  try {
    localStorage.setItem(VIEW_KEY, JSON.stringify({ mode: view.mode, hidden: [...view.hidden] }));
  } catch { /* 저장하지 못해도 지금 화면에서는 쓸 수 있다 */ }
  renderLegend();
  paint();
}

const isShown = (id) => view.mode === 'all' || !view.hidden.has(id);

function renderLegend() {
  const items = myGroups.map((group) => [group.id, group.color, group.name]);
  if (syncState?.connected && syncState?.calendarSelected && syncState?.pullEnabled) {
    items.push([GOOGLE, GOOGLE_COLOR, 'Google 일정']);
  }
  document.querySelector('#filter').hidden = items.length === 0;
  document.querySelector(`#filter [value="${view.mode}"]`).checked = true;
  document.querySelector('#legend').replaceChildren(...items.map(([id, color, name]) => (view.mode === 'all'
    ? h('span', { class: 'row legend' }, dot(color), name)
    : h('label', { class: 'row legend check' },
      h('input', {
        type: 'checkbox', checked: !view.hidden.has(id), style: `accent-color: ${color}`,
        onchange(event) {
          if (event.target.checked) view.hidden.delete(id);
          else view.hidden.add(id);
          saveView();
          document.querySelector(`#legend [data-id="${id}"]`).focus(); // 다시 그려도 키보드 위치를 지킨다
        },
        'data-id': id,
      }), dot(color), name))));
}

function showNotice(text, ok = false) {
  if (!statusMessage) return;
  statusMessage.textContent = text;
  statusMessage.classList.toggle('ok', ok);
  statusMessage.hidden = false;
}

function formatSyncTime(iso) {
  if (!iso) return '아직 동기화 전';
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return '';
  return new Intl.DateTimeFormat('ko-KR', {
    timeZone: 'Asia/Seoul', month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).format(parsed);
}

const note = (lesson) => {
  if (lesson.status === 'canceled') return '휴강';
  if (lesson.recheck) return '재확인 필요';
  return lesson.pending ? '변경 요청 중' : null;
};

// 수업 블록. 색만 보여 주고, 누르면 수업 상세로 간다.
function lessonBlock(lesson) {
  const state = lesson.status === 'canceled' ? 'canceled' : lesson.recheck ? 'recheck' : lesson.pending ? 'pending' : !teacher && lesson.ended ? 'past' : '';
  const text = [lesson.name, `${dateText(lesson.date)} ${timeRange(lesson)}`, lesson.place?.name ?? '장소 미정', note(lesson)].filter(Boolean);
  const link = h('a', { class: `lesson ${state}`, href: `/lesson?id=${lesson.id}`, title: text.join('\n'), 'aria-label': text.join(', ') });
  link.style.setProperty('--color', lesson.color);
  return link;
}

// 개인 Google 캘린더 일정 블록. 클릭하면 Google 캘린더에서 열 수 있다.
function googleBlock(event) {
  const time = event.allDay ? '종일' : `${event.start} – ${event.end}`;
  const text = [`Google 일정: ${event.title}`, `${dateText(event.date)} ${time}`, event.location].filter(Boolean);
  const link = event.htmlLink && { href: event.htmlLink, target: '_blank', rel: 'noopener noreferrer' };
  return h(link ? 'a' : 'div', { class: 'lesson google-event', title: text.join('\n'), 'aria-label': text.join(', '), role: link ? null : 'img', ...link });
}

// 색 말고 모양으로 구분하는 상태. 지금 보이는 것만 달력 아래에 설명한다.
function renderStates(lessons) {
  const canceled = (lesson) => lesson.status === 'canceled';
  const states = [
    ['pending', '변경 요청 중', (lesson) => !canceled(lesson) && !lesson.recheck && lesson.pending],
    ['recheck', '재확인 필요', (lesson) => !canceled(lesson) && lesson.recheck],
    ['canceled', '휴강', canceled],
    ['past', '지난 수업', (lesson) => !teacher && !canceled(lesson) && !lesson.recheck && !lesson.pending && lesson.ended],
  ].filter(([, , matches]) => lessons.some(matches));
  document.querySelector('#states').replaceChildren(...states.map(([name, label]) => h('span', { class: 'row legend' },
    h('span', { class: `lesson sample ${name}` }), label)));
}

const dayLabel = (day) => h('span', { class: day === today() ? 'day today' : 'day', 'aria-current': day === today() ? 'date' : null }, dayNumber(day));

// 겹치는 수업과 Google 일정을 옆으로 나란히 놓는다.
function placeInDay(items, firstMinute) {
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
      element.style.top = `${((start - firstMinute) / 60) * HOUR + 2}px`;
      element.style.height = `${((end - start) / 60) * HOUR - 4}px`;
      element.style.left = `calc(${(lane / lanes) * 100}% + 4px)`;
      element.style.width = `calc(${100 / lanes}% - 8px)`;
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

function drawWeek(from, lessons, googleEvents) {
  const items = [
    ...lessons.map((l) => ({ ...l, kind: 'lesson' })),
    ...googleEvents.map((e) => ({ ...e, kind: 'google' })),
  ];
  const first = Math.min(10, ...items.map((item) => Math.floor(toMinutes(item.start) / 60)));
  const last = Math.max(22, ...items.map((item) => Math.ceil(toMinutes(item.end) / 60)));
  const hours = Array.from({ length: last - first + 1 }, (_, i) => h('span', {}, toTime((first + i) * 60)));
  const days = DAYS.map((name, i) => ({ name, date: addDays(from, i) }));

  box.className = 'week';
  box.replaceChildren(
    h('span'), ...days.map((day) => h('div', { class: 'week-head' }, h('strong', {}, day.name), dayLabel(day.date))),
    h('div', { class: 'hours' }, hours),
    ...days.map((day) => {
      const dayItems = items.filter((item) => item.date === day.date);
      const column = h('div', { class: 'week-day' }, placeInDay(dayItems, first * 60));
      column.style.height = `${(last - first) * HOUR}px`;
      return column;
    }));
}

function drawMonth(from, to, lessons, googleEvents) {
  const cells = Array.from({ length: weekday(from) - 1 }, () => h('div', { class: 'month-day' }));
  for (let day = from; day <= to; day = addDays(day, 1)) {
    const mine = lessons.filter((lesson) => lesson.date === day).map(lessonBlock);
    const mineGoogle = googleEvents.filter((event) => event.date === day).map(googleBlock);
    const blocks = [...mine, ...mineGoogle];
    cells.push(h('div', { class: 'month-day' }, dayLabel(day), blocks));
  }
  box.className = 'month';
  box.replaceChildren(...DAYS.map((name) => h('div', { class: 'month-head sub' }, name)), ...cells);
}

function renderHeaderActions() {
  const actions = document.querySelector('#actions');
  if (!actions) return;
  // 교사의 수업 등록은 수업 그룹 화면에서 한다.
  if (!teacher) actions.replaceChildren(h('a', { class: 'button white', href: '/request' }, '일정 변경 요청'));
}

function renderSyncPanel() {
  if (!syncBox || !syncState) return;
  syncBox.hidden = false;

  if (!syncState.configured) {
    syncBox.replaceChildren(
      h('div', { class: 'row wrap' },
        h('div', { class: 'grow' },
          h('div', { class: 'row wrap' },
            h('strong', {}, 'Google 캘린더 동기화'),
            h('span', { class: 'badge warn' }, '환경 변수 필요')),
          h('p', { class: 'sub' }, '서버에 GOOGLE_CLIENT_ID와 GOOGLE_CLIENT_SECRET을 설정하면 양방향 동기화를 사용할 수 있어요.')),
        h('a', { class: 'button', href: '/auth/google/calendar' }, 'Google 캘린더 연결')),
    );
    return;
  }

  if (!syncState.connected) {
    syncBox.replaceChildren(
      h('div', { class: 'row wrap' },
        h('div', { class: 'grow' },
          h('div', { class: 'row wrap' },
            h('strong', {}, 'Google 캘린더 동기화'),
            h('span', { class: 'badge' }, '미연결')),
          h('p', { class: 'sub' }, teacher
            ? '연결하면 수업 일정이 Google 캘린더와 양방향 동기화되고, 개인 일정도 시간표와 가능 시간 계산에 반영돼요.'
            : '연결하면 수업 일정이 내 Google 캘린더에 자동 저장되고, 개인 일정도 달력과 가능 시간 계산에 함께 보여요.')),
        h('a', { class: 'button', href: '/auth/google/calendar' }, 'Google 캘린더 연결')),
    );
    return;
  }

  const needsReconnect = syncState.status === 'reconnect_needed';
  const needsSelection = !needsReconnect && !syncState.calendarSelected;

  const disconnectButton = h('button', {
    type: 'button',
    class: 'button light',
    onclick: () => ask(
      'Google 캘린더 연결을 끊을까요?',
      '앞으로 수업 변경이 Google 캘린더에 자동으로 반영되지 않아요. 이미 저장된 Google 일정은 그대로 남아요.',
      [['연결 해제', async () => {
        await api('DELETE', '/calendar/connection');
        syncState = await api('GET', '/calendar/status');
        renderSyncPanel();
        renderHeaderActions();
        renderLegend();
        await draw();
        showNotice('Google 캘린더 연결을 해제했어요.', true);
      }]],
    ),
  }, '연결 해제');

  // 맨 처음 연결 직후: 동기화하기 전에 대상 캘린더를 먼저 고른다.
  if (needsSelection) {
    const calendars = syncState.calendars?.length
      ? syncState.calendars
      : [{ id: syncState.calendarId || 'primary', summary: '기본 캘린더' }];
    const selectEl = h('select', {}, calendars.map((cal) => h('option', {
      value: cal.id,
      selected: cal.id === syncState.calendarId,
    }, cal.summary)));
    const pushInput = h('input', { type: 'checkbox', checked: syncState.pushEnabled });
    const pullInput = h('input', { type: 'checkbox', checked: syncState.pullEnabled });

    const confirmSelection = async (syncNow) => {
      const updated = await api('PUT', '/calendar/settings', {
        calendarId: selectEl.value,
        pushEnabled: pushInput.checked,
        pullEnabled: pullInput.checked,
        calendarSelected: true,
      });
      syncState.calendarId = updated.calendarId;
      syncState.calendarSelected = true;
      syncState.pushEnabled = updated.pushEnabled;
      syncState.pullEnabled = updated.pullEnabled;

      if (syncNow) {
        const result = await api('POST', '/calendar/sync');
        syncState.lastSyncedAt = result.lastSyncedAt;
        showNotice(`대상 캘린더를 설정하고 동기화를 마쳤어요. (가져옴 ${result.pulled}건 · 내보냄 ${result.pushed}건)`, true);
      } else {
        showNotice('대상 캘린더를 선택했어요. 준비되면 "지금 동기화" 버튼을 눌러 동기화해 주세요.', true);
      }
      renderSyncPanel();
      renderHeaderActions();
      renderLegend();
      await draw();
    };

    syncBox.replaceChildren(
      h('div', { class: 'row wrap' },
        h('div', { class: 'grow' },
          h('div', { class: 'row wrap' },
            h('strong', {}, 'Google 캘린더 동기화'),
            h('span', { class: 'badge warn' }, '대상 캘린더 선택 필요')),
          h('p', { class: 'sub' }, '동기화하기 전에 사용할 대상 캘린더를 먼저 선택해 주세요. 선택한 캘린더로만 수업이 내보내지고, 그 캘린더의 개인 일정만 표시됩니다.')),
        disconnectButton),
      h('div', { class: 'row wrap sync-options' },
        h('label', { class: 'row sync-select' }, h('span', { class: 'sub' }, '대상 캘린더'), selectEl),
        h('label', { class: 'row check sync-check' }, pushInput, '수업 자동 내보내기 (TutorLog → Google)'),
        h('label', { class: 'row check sync-check' }, pullInput,
          teacher ? '대상 캘린더 변경 가져오기 · 개인 일정 표시 (Google → TutorLog)' : '대상 캘린더 개인 일정 표시 · 가능 시간 반영')),
      h('div', { class: 'row wrap' },
        h('button', {
          type: 'button',
          class: 'button',
          onclick: (event) => run(event.currentTarget, () => confirmSelection(true)),
        }, '선택 후 바로 동기화')),
    );
    return;
  }

  const badge = needsReconnect
    ? h('span', { class: 'badge warn' }, '재연결 필요')
    : h('span', { class: 'badge ok' }, '양방향 연결됨');

  const syncButton = h('button', {
    type: 'button',
    class: 'button',
    onclick: (event) => run(event.currentTarget, async () => {
      const result = await api('POST', '/calendar/sync');
      syncState.lastSyncedAt = result.lastSyncedAt;
      renderSyncPanel();
      await draw();
      showNotice(`동기화를 마쳤어요. (가져옴 ${result.pulled}건 · 내보냄 ${result.pushed}건)`, true);
    }),
  }, '지금 동기화');

  const updateSettings = async (patch) => {
    const updated = await api('PUT', '/calendar/settings', patch);
    syncState.pushEnabled = updated.pushEnabled;
    syncState.pullEnabled = updated.pullEnabled;
    syncState.calendarId = updated.calendarId;
    syncState.calendarSelected = updated.calendarSelected;
    if (patch.calendarId) {
      showNotice('대상 캘린더를 바꿨어요. 선택한 캘린더의 개인 일정만 표시되며, "지금 동기화"를 누르면 새 캘린더와 수업이 동기화됩니다.', true);
    }
    renderSyncPanel();
    renderHeaderActions();
    renderLegend();
    await draw();
  };

  const pushCheck = h('label', { class: 'row check sync-check' },
    h('input', {
      type: 'checkbox',
      checked: syncState.pushEnabled,
      onchange: (event) => run(event.currentTarget, () => updateSettings({ pushEnabled: event.currentTarget.checked })),
    }),
    '수업 자동 내보내기 (TutorLog → Google)');

  const pullCheck = h('label', { class: 'row check sync-check' },
    h('input', {
      type: 'checkbox',
      checked: syncState.pullEnabled,
      onchange: (event) => run(event.currentTarget, () => updateSettings({ pullEnabled: event.currentTarget.checked })),
    }),
    teacher ? '대상 캘린더 변경 가져오기 · 개인 일정 표시 (Google → TutorLog)' : '대상 캘린더 개인 일정 표시 · 가능 시간 반영');

  const calendarSelect = syncState.calendars?.length
    ? h('label', { class: 'row sync-select' },
      h('span', { class: 'sub' }, '대상 캘린더'),
      h('select', {
        onchange: (event) => run(event.currentTarget, () => updateSettings({ calendarId: event.currentTarget.value })),
      }, syncState.calendars.map((cal) => h('option', {
        value: cal.id,
        selected: cal.id === syncState.calendarId,
      }, cal.summary))))
    : null;

  syncBox.replaceChildren(
    h('div', { class: 'row wrap' },
      h('div', { class: 'grow' },
        h('div', { class: 'row wrap' },
          h('strong', {}, 'Google 캘린더 동기화'),
          badge,
          h('span', { class: 'sub' }, `최근 동기화: ${formatSyncTime(syncState.lastSyncedAt)}`)),
        needsReconnect
          ? h('p', { class: 'sub' }, '인증이 만료되어 동기화가 멈춰 있어요. 다시 연결해 주세요.')
          : null),
      h('div', { class: 'row wrap' },
        needsReconnect
          ? h('a', { class: 'button', href: '/auth/google/calendar' }, '다시 연결')
          : syncButton,
        disconnectButton)),
    !needsReconnect
      ? h('div', { class: 'row wrap sync-options' }, calendarSelect, pushCheck, pullCheck)
      : null,
  );
}

async function draw() {
  const from = teacher ? monday(date) : firstDay(date);
  const to = teacher ? addDays(from, 6) : lastDay(date);
  const mine = ++loading;
  const shouldFetchGoogle = Boolean(
    syncState?.connected && syncState?.status === 'connected' && syncState?.calendarSelected && syncState?.pullEnabled,
  );
  const [lessons, googleEvents] = await Promise.all([
    api('GET', `/lessons?from=${from}&to=${to}`),
    shouldFetchGoogle ? api('GET', `/calendar/google-events?from=${from}&to=${to}`).catch(() => []) : Promise.resolve([]),
  ]);
  if (mine !== loading) return; // 그 사이에 다른 날짜로 넘어갔다

  shown = { from, to, lessons, googleEvents };
  document.querySelector('#range').textContent = teacher
    ? `${monthText(from)} ${dayNumber(from)}일 – ${from.slice(0, 7) === to.slice(0, 7) ? '' : `${Number(to.slice(5, 7))}월 `}${dayNumber(to)}일`
    : monthText(from);
  history.replaceState(null, '', `?date=${date}`);
  paint();
}

// 불러온 일정 중에서 고른 것만 그린다.
function paint() {
  if (!shown) return; // 아직 불러오는 중이다
  const lessons = shown.lessons.filter((lesson) => isShown(lesson.groupId));
  const googleEvents = isShown(GOOGLE) ? shown.googleEvents : [];
  const empty = document.querySelector('#empty');
  empty.hidden = lessons.length > 0 || googleEvents.length > 0;
  if (shown.lessons.length || shown.googleEvents.length) empty.replaceChildren('체크한 수업 중에는 보여 줄 일정이 없어요.');
  else if (teacher) empty.replaceChildren('이번 주에는 등록한 수업이 없어요. 수업은 ', h('a', { href: '/groups' }, '수업 그룹'), '에서 등록해요.');
  else empty.replaceChildren('이 달에는 수업이 없어요.');
  renderStates(lessons);
  if (teacher) drawWeek(shown.from, lessons, googleEvents);
  else drawMonth(shown.from, shown.to, lessons, googleEvents);
}

document.querySelectorAll('#filter [name=view]').forEach((input) => input.addEventListener('change', () => {
  view.mode = input.value;
  saveView();
}));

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
  renderHeaderActions();

  const [groups, status] = await Promise.all([
    api('GET', '/groups'),
    api('GET', '/calendar/status').catch(() => ({ configured: true, connected: false, status: 'disconnected' })),
  ]);
  myGroups = groups;
  syncState = status;
  renderSyncPanel();
  renderHeaderActions();
  renderLegend();

  await draw();
  syncIfOld(syncState).then(async (changed) => {
    renderSyncPanel(); // 최근 동기화 시각
    if (changed) await draw();
  }).catch(() => {});

  const synced = params.get('calendar_synced');
  const calendarError = params.get('calendar_error');
  if (synced === 'select') showNotice('Google 계정을 연결했어요. 아래에서 대상 캘린더를 선택한 뒤 동기화를 시작해 주세요.', true);
  else if (synced === 'ok') showNotice('Google 캘린더를 연결하고 양방향 동기화를 완료했어요.', true);
  else if (synced === 'connected_only') showNotice('Google 캘린더를 연결했어요. "지금 동기화"를 눌러 일정을 맞춰 주세요.', true);
  else if (calendarError === 'not_ready') showNotice('서버에 Google 캘린더 설정(.env)이 아직 준비되지 않았어요.');
  else if (calendarError === 'no_token') showNotice('Google에서 갱신 토큰을 받지 못했어요. Google 계정 권한을 해제한 뒤 다시 연결해 주세요.');
  else if (calendarError) showNotice('Google 캘린더 연결을 완료하지 못했어요. 리디렉션 URI와 Calendar API 사용 설정을 확인해 주세요.');
});
