// 로그인한 뒤의 모든 화면이 함께 쓰는 기능.

export const ROLE_NAMES = { teacher: '교사', student: '학생', parent: '학부모' };
export const SCHOOL_LEVELS = { elementary: '초등학생 이하', middle: '중학생', high: '고등학생' };
export const DAYS = ['월', '화', '수', '목', '금', '토', '일'];

// 서버에 요청을 보내고 답을 받는다. 예: await api('POST', '/groups', { ... })
// 같은 것을 동시에 두 번 물으면(예: 학부모의 자녀 요약과 홈) 한 번만 보내고 답을 나눠 쓴다.
const asking = new Map(); // 주소 -> 아직 답이 오지 않은 요청
export function api(method, path, body) {
  if (method !== 'GET') {
    asking.clear(); // 무언가 바꾸면, 그 전에 물어본 답은 나눠 쓰지 않는다
    return send(method, path, body);
  }
  if (!asking.has(path)) {
    const answer = send(method, path).finally(() => { if (asking.get(path) === answer) asking.delete(path); });
    asking.set(path, answer);
  }
  return asking.get(path);
}

async function send(method, path, body) {
  const isFile = body instanceof Blob;
  let res;
  try {
    res = await fetch(`/api${path}`, {
      method,
      headers: body ? { 'content-type': isFile ? 'application/octet-stream' : 'application/json' } : {},
      body: isFile ? body : body && JSON.stringify(body),
    });
  } catch {
    throw new Error('서버에 연결하지 못했어요. 인터넷을 확인해 주세요.');
  }
  const data = await res.json().catch(() => ({}));
  if (res.status === 401) { // 로그인이 풀렸으면 로그인 화면으로
    forgetMe();
    location.href = '/login';
  }
  if (!res.ok) throw Object.assign(new Error(data.error ?? '잠시 문제가 생겼어요.'), { conflict: data.conflict });
  return data;
}

// HTML 요소를 만든다. 예: h('p', { class: 'sub' }, '안녕하세요')
// 글자는 항상 글자로만 넣기 때문에, 이름에 <script>를 써도 실행되지 않는다.
export function h(tag, props = {}, ...children) {
  const element = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    if (value === null || value === undefined || value === false) continue;
    if (key.startsWith('on')) element.addEventListener(key.slice(2), value);
    else if (key === 'color') element.style.background = value;
    else element.setAttribute(key, value === true ? '' : value);
  }
  element.append(...children.flat().filter((child) => child !== null && child !== undefined));
  return element;
}

export const dot = (color) => h('span', { class: 'dot', color });

// 학생과 학부모에게 보여 주는 보관된 수업 목록. 없으면 아무것도 보여 주지 않는다.
export const archivedList = (groups) => (groups.length ? h('div', { class: 'archived' },
  h('h3', {}, '보관된 수업'),
  groups.map((group) => h('div', { class: 'row' }, dot(group.color), h('span', { class: 'grow' }, `${group.name} · ${group.teacher} 선생님`), h('span', { class: 'badge' }, '보관됨')))) : null);

// 사진이 없거나 불러오지 못하면 이름 글자를 보여 준다.
export function avatar(name, photoUrl) {
  const box = h('span', { class: 'avatar', 'aria-hidden': 'true' }, name.length > 2 ? name.slice(-2) : name);
  if (photoUrl) {
    const image = h('img', { src: photoUrl, alt: '', referrerpolicy: 'no-referrer', onerror: () => image.remove() });
    box.append(image);
  }
  return box;
}

// 메뉴 아이콘
const ICONS = {
  home: 'M3 10l9-7 9 7v11h-6v-7H9v7H3z',
  calendar: 'M4 5h16v16H4zM4 10h16M8 3v4M16 3v4',
  clock: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18M12 7v5l3 2',
  users: 'M9 4a4 4 0 1 0 0 8 4 4 0 0 0 0-8M2 21v-2a4 4 0 0 1 4-4h6a4 4 0 0 1 4 4v2M16 4a4 4 0 0 1 0 8M19 15a4 4 0 0 1 3 4v2',
  bell: 'M6 9a6 6 0 0 1 12 0c0 6 2 7 2 8H4c0-1 2-2 2-8M10 20a2 2 0 0 0 4 0',
  homework: 'M6 4h12v17H6zM9 2h6v4H9zM9 11h6M9 15h6',
  progress: 'M5 21V12M12 21V4M19 21V9M3 21h18',
  feedback: 'M4 4h16v13H10l-4 4v-4H4z',
  down: 'M6 9l6 6 6-6',
  close: 'M6 6l12 12M18 6L6 18',
  logout: 'M10 4H5v16h5M15 8l4 4-4 4M19 12H10',
};
export function icon(name) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('class', 'icon');
  svg.setAttribute('aria-hidden', 'true');
  const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  path.setAttribute('d', ICONS[name]);
  svg.append(path);
  return svg;
}

// [{weekday: 2, start: '17:00'}, {weekday: 4, start: '17:00'}] -> '매주 화, 목 17:00'
export function timeText(times) {
  const byStart = new Map();
  for (const { weekday, start } of times) byStart.set(start, [...(byStart.get(start) ?? []), DAYS[weekday - 1]]);
  return `매주 ${[...byStart].map(([start, days]) => `${days.join(', ')} ${start}`).join(', ')}`;
}

export function copyButton(code, kind = 'light') {
  return h('button', {
    type: 'button',
    class: `button ${kind}`,
    async onclick(event) {
      const button = event.currentTarget;
      try {
        await navigator.clipboard.writeText(code);
        button.textContent = '복사됨';
      } catch {
        button.textContent = '직접 복사해 주세요';
      }
      setTimeout(() => { button.textContent = '복사'; }, 1500);
    },
  }, '복사');
}

// 버튼을 누른 동안 다시 누르지 못하게 하고, 실패하면 이유를 보여 준다.
export async function run(button, work, message = document.querySelector('.message')) {
  if (message) message.hidden = true;
  if (button) button.disabled = true;
  try {
    await work();
  } catch (error) {
    if (message) {
      message.textContent = error.message;
      message.hidden = false;
      message.scrollIntoView({ block: 'nearest' });
    }
  } finally {
    if (button) button.disabled = false;
  }
}

// 되돌리기 어려운 일은 한 번 더 물어본다. buttons는 [글자, 할 일]의 목록이다.
// 오른쪽 위의 X나 창 바깥을 누르면 닫힌다. 할 일이 실패하면 창을 닫지 않고 창 안에 이유를 보여 준다.
export function ask(title, text, buttons, extra = []) {
  const message = h('p', { class: 'message', role: 'alert', hidden: true });
  const isOutside = ({ clientX, clientY }) => {
    const box = dialog.getBoundingClientRect();
    return clientX < box.left || clientX > box.right || clientY < box.top || clientY > box.bottom;
  };
  let pressedOutside = false; // 글자를 끌어서 고르다가 바깥에서 손을 떼도 닫히지 않게 한다
  const dialog = h('dialog', {
    class: 'card', 'aria-label': title, onclose() { dialog.remove(); },
    onpointerdown(event) { pressedOutside = event.target === dialog && isOutside(event); },
    onclick(event) { if (pressedOutside && event.target === dialog && isOutside(event)) dialog.close(); },
  },
    h('h2', {}, title), text ? h('p', { class: 'sub' }, text) : null, extra, message,
    h('div', { class: 'row wrap dialog-buttons' },
      buttons.map(([label, work, kind = '']) => h('button', {
        type: 'button', class: kind ? `button ${kind}` : 'button',
        onclick: (event) => run(event.currentTarget, async () => { await work(); dialog.close(); }, message),
      }, label))),
    h('button', { type: 'button', class: 'close', 'aria-label': '닫기', autofocus: !extra.length, onclick: () => dialog.close() }, icon('close')));
  document.body.append(dialog);
  dialog.showModal();
}

// 다른 수업과 겹치면 물어보고, 그래도 하겠다고 하면 force를 붙여 다시 보낸다.
export async function saveOrAsk(save, done) {
  try {
    await save(false);
  } catch (error) {
    if (!error.conflict) throw error;
    ask('수업 시간이 겹쳐요', error.message, [['그래도 저장하기', async () => { await save(true); await done(); }]]);
    return;
  }
  await done();
}

// 화면을 내리면 상단 바를 얇게 줄이고, 맨 위로 돌아오면 원래 크기로 되돌린다. 모양은 style.css의 .page-head.small
function shrinkHeadOnScroll() {
  const head = document.querySelector('.page-head');
  if (!head) return;
  const update = () => head.classList.toggle('small', window.scrollY > 24);
  window.addEventListener('scroll', update, { passive: true });
  update();
}

// 내 이름과 역할을 이 탭에 기억해 둔다. 화면을 옮길 때마다 서버의 답을 기다리지 않고 메뉴부터 그리려는 것이다.
const ME_KEY = 'tutorlog-me'; // 로그인 화면(auth.js)에서도 지운다
let allRead = false; // 이 화면에서 알림을 읽었는지

function savedMe() {
  try { return JSON.parse(sessionStorage.getItem(ME_KEY)); } catch { return null; }
}
function saveMe(me) {
  try { sessionStorage.setItem(ME_KEY, JSON.stringify(me)); } catch { /* 기억하지 못해도 쓸 수 있다 */ }
}
export function forgetMe() {
  try { sessionStorage.removeItem(ME_KEY); } catch { /* 위와 같다 */ }
}

// 알림을 읽으면 종의 점을 지운다.
export function markAllRead() {
  allRead = true;
  const me = savedMe();
  if (me) saveMe({ ...me, unread: false });
  document.querySelector('.bell .new')?.remove();
}

async function loadMe() {
  const me = await api('GET', '/me');
  if (allRead) me.unread = false;
  saveMe(me);
  return me;
}

// 왼쪽 메뉴를 그리고 로그인한 사람의 정보를 돌려준다.
export async function startPage(current, { only } = {}) {
  shrinkHeadOnScroll();
  const saved = savedMe();
  const loading = loadMe();
  const me = saved ?? await loading;
  if (only && !only.includes(me.role)) location.replace('/home');
  drawSidebar(current, me);
  // 기억해 둔 것으로 먼저 그렸으면, 서버의 답이 왔을 때 달라진 것만 고친다.
  if (saved) {
    loading.then((now) => {
      if (now.email !== saved.email || now.role !== saved.role) location.reload(); // 다른 계정으로 로그인했다
      else if (JSON.stringify(now) !== JSON.stringify(saved)) document.querySelector('.sidebar .profile')?.replaceWith(profileBox(current, now));
    }).catch(() => {}); // 서버에 문제가 있으면 화면의 다른 요청이 이유를 보여 준다
  }
  return me;
}

// 사이드바 맨 위의 내 이름과 알림 종
const profileBox = (current, me) => h('div', { class: 'profile' },
  h('a', { class: 'me', href: '/profile', 'aria-label': `${me.name} 프로필 설정`, 'aria-current': current === '프로필' ? 'page' : null },
    avatar(me.name, me.photoUrl), h('span', { class: 'grow' }, h('strong', {}, me.name), h('small', {}, ROLE_NAMES[me.role]))),
  h('a', { class: 'bell', href: '/notifications', 'aria-label': me.unread ? '알림, 새 알림 있음' : '알림', 'aria-current': current === '알림' ? 'page' : null },
    icon('bell'), me.unread ? h('span', { class: 'new' }) : null));

// 메뉴에 마우스를 올리면 그 화면의 HTML을 미리 받아 둔다. 지원하지 않는 브라우저는 그냥 지나친다.
function prefetchMenus() {
  if (!HTMLScriptElement.supports?.('speculationrules') || document.querySelector('[type=speculationrules]')) return;
  document.head.append(h('script', { type: 'speculationrules' }, JSON.stringify({
    prefetch: [{ where: { selector_matches: '.sidebar a' }, eagerness: 'moderate' }],
  })));
}

function drawSidebar(current, me) {
  const teacher = me.role === 'teacher';
  const menus = [
    ['홈', '/home', 'home'],
    ['캘린더', '/calendar', 'calendar'],
    ['일정 조율', '/requests', 'clock'],
  ];
  const study = [
    ['과제', '/homework', 'homework'],
    ['진도', '/progress', 'progress'],
    ...(me.role === 'student' ? [] : [['피드백', '/feedback', 'feedback']]), // 피드백은 학생에게 없다
  ];
  const link = ([label, href, name]) => h('a', { href, 'aria-current': current === label ? 'page' : null }, icon(name), label);

  document.querySelector('.sidebar')?.replaceChildren(
    profileBox(current, me),
    me.role === 'parent' ? h('div', { id: 'children' }) : '', // 자녀 요약은 프로필 바로 아래
    ...menus.map(link),
    ...(teacher ? [groupMenu(current, study, link)] : study.map(link)), // 초대 코드는 프로필의 수업 추가에서 넣는다
    h('button', { type: 'button', class: 'logout', onclick: (event) => run(event.currentTarget, logout) }, icon('logout'), '로그아웃'),
  );
  if (me.role === 'parent') showChildren().catch(() => {}); // 요약을 못 불러와도 화면은 쓸 수 있다
  prefetchMenus();
}

// 교사의 수업 그룹 메뉴. 화살표를 누르면 과제, 진도, 피드백이 펼쳐진다.
function groupMenu(current, study, link) {
  const inside = study.some(([label]) => label === current);
  const open = inside || current === '수업 그룹';
  const list = h('div', { class: 'submenu', hidden: !open }, study.map(link));
  const toggle = h('button', {
    type: 'button', 'aria-label': '수업 그룹 메뉴 펼치기', 'aria-expanded': String(open),
    onclick() {
      list.hidden = !list.hidden;
      toggle.setAttribute('aria-expanded', String(!list.hidden));
    },
  }, icon('down'));
  return h('div', { class: `menu-group ${inside ? 'inside' : ''}` },
    h('div', { class: 'menu-head' }, link(['수업 그룹', '/groups', 'users']), toggle), list);
}

// 학부모 프로필 아래의 자녀 요약
async function showChildren() {
  const [groups, homeworks] = await Promise.all([api('GET', '/progress'), api('GET', '/homeworks')]);
  const children = new Map();
  for (const { units, students } of groups) {
    for (const { id, name, done } of students) {
      const child = children.get(id) ?? { name, done: 0, units: 0 };
      children.set(id, { name, done: child.done + done.length, units: child.units + units.length });
    }
  }
  document.querySelector('#children').replaceChildren(...[...children].map(([id, { name, done, units }]) => {
    const mine = homeworks.flatMap((homework) => homework.students.filter((s) => s.id === id));
    const percent = units ? Math.round((done / units) * 100) : 0;
    return h('div', { class: 'child' }, h('strong', {}, `${name} 요약`),
      h('p', { class: 'row' }, h('span', { class: 'grow' }, '진도율'), h('b', {}, `${percent}%`)), progressBar(percent, '#7ea6f8'),
      h('p', { class: 'row' }, h('span', { class: 'grow' }, '과제'), h('b', {}, `${mine.length}개 중 ${mine.filter((s) => s.status === 'confirmed').length}개 완료`)));
  }));
}

export function progressBar(percent, color) {
  const fill = h('span', { color });
  fill.style.width = `${percent}%`;
  return h('div', { class: 'progress', role: 'img', 'aria-label': `진도율 ${percent}%` }, fill);
}

export async function logout() {
  await api('POST', '/logout');
  forgetMe();
  location.href = '/login';
}
