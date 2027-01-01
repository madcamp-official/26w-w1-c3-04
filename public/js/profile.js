// 프로필 설정. 수정을 누르면 같은 화면에서 이름, 연락처, 사진을 바꾼다.
import { api, avatar, h, logout, ROLE_NAMES, run, startPage } from './common.js';
import { dateText } from './dates.js';

const $ = (selector) => document.querySelector(selector);
const MAX_SIZE = 5 * 1024 * 1024;
// 역할마다 받는 알림
const NOTICES = {
  teacher: [['schedule', '일정 변경 요청'], ['homework', '과제 제출과 마감'], ['feedback', '피드백 요청']],
  student: [['schedule', '수업 일정 변경'], ['homework', '새 과제와 확인 결과']],
  parent: [['schedule', '수업 일정 변경'], ['homework', '새 과제'], ['feedback', '새 피드백']],
};
let profile;
let photo; // 수정 중에 고른 것. undefined는 그대로, null은 기본 이미지, 아니면 사진 파일

const button = (label, onclick, kind) => h('button', { type: 'button', class: `button ${kind}`, onclick }, label);
const info = (label, value) => h('div', { class: 'info-row' }, h('span', { class: 'sub' }, label), h('strong', { class: 'grow' }, value));
const bigAvatar = (url) => { const element = avatar(profile.name, url); element.classList.add('big'); return element; };
const joined = () => `${profile.joinedDate.slice(0, 4)}년 ${dateText(profile.joinedDate)}`;

function photoCard(editing) {
  const picture = h('div', {}, bigAvatar(profile.photoUrl));
  const show = (url) => picture.replaceChildren(bigAvatar(url));
  const input = h('input', {
    type: 'file', accept: '.jpg,.jpeg,.png',
    onchange: () => run(null, async () => {
      const [file] = input.files;
      input.value = '';
      if (!file) return;
      if (!['image/jpeg', 'image/png'].includes(file.type)) throw new Error('JPG나 PNG 사진만 올릴 수 있어요.');
      if (file.size > MAX_SIZE) throw new Error('사진은 5MB까지 올릴 수 있어요.');
      photo = file;
      show(URL.createObjectURL(file));
    }),
  });
  return h('section', { class: 'card photo-card' }, picture,
    h('div', {}, h('strong', { class: 'name' }, profile.name), h('p', { class: 'sub' }, ROLE_NAMES[profile.role])),
    editing ? [
      h('label', { class: 'button' }, input, '새 사진 올리기'),
      button('기본 이미지로 바꾸기', () => { photo = null; show(null); }, 'light'),
      h('p', { class: 'sub' }, 'JPG나 PNG, 5MB까지 올릴 수 있어요.'),
    ] : []);
}

const fixed = () => [info('역할', ROLE_NAMES[profile.role]), info('가입일', joined()), info('Google 계정', profile.email)];

const accountCard = () => h('section', { class: 'card' }, h('h2', {}, '계정 정보'),
  h('div', {}, info('이름', profile.name), fixed(), info('연락처', profile.phone ?? '아직 없어요')));

const editCard = () => h('form', { class: 'card', id: 'edit', onsubmit: save }, h('h2', {}, '프로필 수정'),
  h('div', { class: 'two' },
    h('label', { class: 'field' }, '이름', h('input', { name: 'name', value: profile.name, maxlength: 30, required: true, autocomplete: 'name' })),
    h('label', { class: 'field' }, '연락처 (선택)', h('input', { name: 'phone', type: 'tel', value: profile.phone ?? '', maxlength: 20, placeholder: '010-0000-0000', autocomplete: 'tel' }))),
  h('div', {}, fixed()),
  h('p', { class: 'sub' }, '역할과 가입일, Google 계정은 바꿀 수 없어요.'));

const infoCard = () => h('section', { class: 'card' }, h('h2', {}, profile.role === 'parent' ? '자녀 정보' : '수업 정보'),
  h('div', { class: 'grid three info-tiles' }, profile.info.map(([label, value]) => h('div', { class: 'tile' }, h('p', { class: 'sub' }, label), h('strong', {}, value)))));

// 누르면 바로 저장된다. 저장하지 못하면 원래대로 돌린다.
const noticeCard = () => h('section', { class: 'card' }, h('h2', {}, '알림 설정'), h('div', {}, NOTICES[profile.role].map(([key, label]) => {
  const input = h('input', {
    type: 'checkbox', role: 'switch', checked: profile.notify[key],
    onchange: () => run(input, async () => {
      try {
        await api('PUT', '/profile/notify', { [key]: input.checked });
        profile.notify[key] = input.checked;
      } catch (error) {
        input.checked = !input.checked;
        throw error;
      }
    }),
  });
  return h('label', { class: 'switch-row' }, h('span', { class: 'grow' }, label), input);
})));

function draw(editing = false) {
  photo = undefined;
  $('h1').textContent = editing ? '프로필 수정' : '프로필 설정';
  $('#actions').replaceChildren(...(editing
    ? [button('취소', () => { $('.message').hidden = true; draw(); }, 'gray'), h('button', { type: 'submit', class: 'button white', form: 'edit' }, '저장하기')]
    : [button('수정', () => draw(true), 'white'), button('로그아웃', (event) => run(event.currentTarget, logout), 'gray')]));
  $('#content').replaceChildren(photoCard(editing),
    h('div', { class: 'stack' }, editing ? editCard() : accountCard(), infoCard(), noticeCard()));
}

function save(event) {
  event.preventDefault();
  const body = Object.fromEntries(new FormData(event.currentTarget));
  run($('#actions [type=submit]'), async () => {
    await api('PUT', '/profile', body);
    if (photo) await api('PUT', '/profile/photo', photo);
    else if (photo === null) await api('DELETE', '/profile/photo');
    await load();
  });
}

async function load() {
  await startPage('프로필'); // 사이드바의 이름과 사진도 새로 그린다
  profile = await api('GET', '/profile');
  draw();
}

run(null, load);
