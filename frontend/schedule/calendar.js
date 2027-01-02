// 캘린더. 교사, 학생, 학부모 모두 한 달을 달력으로 본다.
// 수업 블록은 그룹 색으로 칠하고, 보고 싶은 수업만 골라 볼 수 있다.
// Google 캘린더를 연결하면 수업 일정이 양방향 동기화되고 개인 일정은 바쁜 시간만 표시된다.
import { api, ask, DAYS, dot, h, run, startPage } from '../common/common.js';
import {
  addDays, firstDay, isDate, lastDay, monthText, nextMonth, today, weekday,
} from '../common/dates.js';
import { syncIfOld } from './sync.js';
import { dayLabel, googleBlock, lessonBlock, loadEvents } from './week.js';

const box = document.querySelector('#calendar');
const syncBox = document.querySelector('#google-sync');
const statusMessage = document.querySelector('.message');
const params = new URLSearchParams(location.search);
const wanted = params.get('date') ?? '';
let date = isDate(wanted) ? wanted : today();
let teacher;
let loading = 0;
let syncState = null;
let statusLoading = null; // syncState를 기다리는 요청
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
  if (syncState?.connected && syncState.status === 'connected' && syncState.pullEnabled) {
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

function drawMonth(from, to, lessons, googleEvents) {
  const cells = Array.from({ length: weekday(from) - 1 }, () => h('div', { class: 'month-day blank' }));
  for (let day = from; day <= to; day = addDays(day, 1)) {
    const mine = lessons.filter((lesson) => lesson.date === day).map(lessonBlock);
    const mineGoogle = googleEvents.filter((event) => event.date === day).map(googleBlock);
    const blocks = [...mine, ...mineGoogle];
    cells.push(h('div', { class: `month-day ${blocks.length ? '' : 'blank'}` },
      h('div', { class: 'row' }, dayLabel(day), h('span', { class: 'sub only-small' }, `${DAYS[weekday(day) - 1]}요일`)), blocks));
  }
  box.className = 'month';
  box.replaceChildren(...DAYS.map((name) => h('div', { class: 'month-head sub' }, name)), ...cells);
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
            ? '연결하면 내 Google에 TutorLog 캘린더가 생기고 수업이 양방향 동기화돼요. 개인 일정은 제목 없이 바쁜 시간만 확인해요.'
            : '연결하면 내 Google에 TutorLog 캘린더가 생기고 수업이 자동 저장돼요. 개인 일정은 제목 없이 바쁜 시간만 확인해요.')),
        h('a', { class: 'button', href: '/auth/google/calendar' }, 'Google 캘린더 연결')),
    );
    return;
  }

  const needsReconnect = syncState.status === 'reconnect_needed';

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
        renderLegend();
        await draw();
        showNotice('Google 캘린더 연결을 해제했어요.', true);
      }]],
    ),
  }, '연결 해제');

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
    renderSyncPanel();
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
    teacher ? '수업 변경 가져오기 · 바쁜 시간 표시 (Google → TutorLog)' : '바쁜 시간 표시 · 가능 시간 반영');

  syncBox.replaceChildren(
    h('div', { class: 'row wrap' },
      h('div', { class: 'grow' },
        h('div', { class: 'row wrap' },
          h('strong', {}, 'Google 캘린더 동기화'),
          badge,
          h('span', { class: 'sub' }, `최근 동기화: ${formatSyncTime(syncState.lastSyncedAt)}`)),
        needsReconnect
          ? h('p', { class: 'sub' }, '동기화가 멈춰 있어요. 다시 연결하면 내 Google의 TutorLog 캘린더에 수업을 저장해요.')
          : null),
      h('div', { class: 'row wrap' },
        needsReconnect
          ? h('a', { class: 'button', href: '/auth/google/calendar' }, '다시 연결')
          : syncButton,
        disconnectButton)),
    !needsReconnect
      ? h('div', { class: 'row wrap sync-options' }, pushCheck, pullCheck)
      : null,
  );
}

async function draw() {
  const from = firstDay(date);
  const to = lastDay(date);
  const mine = ++loading;
  await loadEvents(from, to, syncState ?? statusLoading, (events) => {
    if (mine !== loading) return; // 그 사이에 다른 날짜로 넘어갔다
    shown = { from, to, ...events };
    document.querySelector('#range').textContent = monthText(from);
    history.replaceState(null, '', `?date=${date}`);
    paint();
  });
}

// 불러온 일정 중에서 고른 것만 그린다.
function paint() {
  if (!shown) return; // 아직 불러오는 중이다
  const lessons = shown.lessons.filter((lesson) => isShown(lesson.groupId));
  const allGoogle = shown.googleEvents ?? []; // null이면 아직 오는 중이다
  const googleEvents = isShown(GOOGLE) ? allGoogle : [];
  const empty = document.querySelector('#empty');
  empty.hidden = lessons.length > 0 || googleEvents.length > 0 || !shown.googleEvents;
  if (shown.lessons.length || allGoogle.length) empty.replaceChildren('체크한 수업 중에는 보여 줄 일정이 없어요.');
  else if (teacher) empty.replaceChildren('이 달에는 등록한 수업이 없어요. 수업은 ', h('a', { href: '/groups' }, '수업 그룹'), '에서 등록해요.');
  else empty.replaceChildren('이 달에는 수업이 없어요.');
  drawMonth(shown.from, shown.to, lessons, googleEvents);
}

document.querySelectorAll('#filter [name=view]').forEach((input) => input.addEventListener('change', () => {
  view.mode = input.value;
  saveView();
}));

const go = (selector, next) => document.querySelector(selector).addEventListener('click', (event) => {
  date = next();
  run(event.currentTarget, draw);
});
go('#prev', () => firstDay(addDays(firstDay(date), -1)));
go('#next', () => nextMonth(date));
go('#today', today);

run(null, async () => {
  const me = await startPage('캘린더');
  teacher = me.role === 'teacher';

  // 세 가지를 한꺼번에 물어보고, 답이 오는 대로 그린다.
  statusLoading = api('GET', '/calendar/status')
    .catch(() => ({ configured: true, connected: false, status: 'disconnected' }))
    .then((status) => {
      syncState = status;
      renderSyncPanel();
      renderLegend();
      return status;
    });
  const groupsLoading = api('GET', '/groups').then((groups) => {
    myGroups = groups;
    renderLegend();
  });
  await Promise.all([groupsLoading, draw(), statusLoading]);
  syncIfOld(syncState).then(async (changed) => {
    renderSyncPanel(); // 최근 동기화 시각
    if (changed) await draw();
  }).catch(() => {});

  const synced = params.get('calendar_synced');
  const calendarError = params.get('calendar_error');
  if (synced === 'ok') showNotice('Google에 TutorLog 캘린더를 연결하고 수업을 동기화했어요.', true);
  else if (synced === 'connected_only') showNotice('Google 캘린더를 연결했어요. "지금 동기화"를 눌러 일정을 맞춰 주세요.', true);
  else if (calendarError === 'not_ready') showNotice('서버에 Google 캘린더 설정(.env)이 아직 준비되지 않았어요.');
  else if (calendarError === 'no_token') showNotice('Google에서 갱신 토큰을 받지 못했어요. Google 계정 권한을 해제한 뒤 다시 연결해 주세요.');
  else if (calendarError === 'scope') showNotice('Google 화면에서 캘린더 권한을 모두 체크해야 연결할 수 있어요. 다시 연결해 주세요.');
  else if (calendarError) showNotice('Google 캘린더 연결을 완료하지 못했어요. 리디렉션 URI와 Calendar API 사용 설정을 확인해 주세요.');
});
