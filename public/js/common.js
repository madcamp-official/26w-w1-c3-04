// 로그인한 뒤의 모든 화면이 함께 쓰는 기능.

export const ROLE_NAMES = { teacher: '교사', student: '학생', parent: '학부모' };
export const DAYS = ['월', '화', '수', '목', '금', '토', '일'];

// 서버에 요청을 보내고 답을 받는다. 예: await api('POST', '/groups', { ... })
export async function api(method, path, body) {
  let res;
  try {
    res = await fetch(`/api${path}`, {
      method,
      headers: body ? { 'content-type': 'application/json' } : {},
      body: body ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new Error('서버에 연결하지 못했어요. 인터넷을 확인해 주세요.');
  }
  const data = await res.json().catch(() => ({}));
  if (res.status === 401) location.href = '/login'; // 로그인이 풀렸으면 로그인 화면으로
  if (!res.ok) throw new Error(data.error ?? '잠시 문제가 생겼어요.');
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
export const avatar = (name) => h('span', { class: 'avatar', 'aria-hidden': 'true' }, name.length > 2 ? name.slice(-2) : name);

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
export async function run(button, work) {
  const message = document.querySelector('.message');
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

// 왼쪽 메뉴를 그리고 로그인한 사람의 정보를 돌려준다.
export async function startPage(current, { only } = {}) {
  const me = await api('GET', '/me');
  if (only && !only.includes(me.role)) location.replace('/home');

  const menus = [['홈', '/home']];
  if (me.role === 'teacher') menus.push(['수업 그룹', '/groups']);
  else menus.push(['초대 코드 입력', '/invite']);

  document.querySelector('.sidebar')?.replaceChildren(
    h('div', { class: 'profile' }, avatar(me.name), h('div', {}, h('strong', {}, me.name), h('small', {}, ROLE_NAMES[me.role]))),
    ...menus.map(([label, href]) => h('a', { href, 'aria-current': current === label ? 'page' : null }, label)),
    h('button', { type: 'button', onclick: logout }, '로그아웃'),
  );
  return me;
}

export async function logout() {
  await api('POST', '/logout');
  location.href = '/login';
}
