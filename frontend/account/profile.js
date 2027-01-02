// 프로필 설정. 수정을 누르면 같은 화면에서 이름, 연락처, 사진을 바꾼다.
import { api, archivedList, ask, avatar, DAYS, dot, forgetMe, h, ROLE_NAMES, run, SCHOOL_LEVELS, startPage } from '../common/common.js';
import { dateText } from '../common/dates.js';
import { badge } from '../study/study.js';

const $ = (selector) => document.querySelector(selector);
const MAX_SIZE = 5 * 1024 * 1024;
// 역할마다 받는 알림
const NOTICES = {
  teacher: [['schedule', '일정 변경 요청'], ['homework', '과제 제출과 마감'], ['feedback', '피드백 요청']],
  student: [['schedule', '수업 일정 변경'], ['homework', '새 과제와 확인 결과']],
  parent: [['schedule', '수업 일정 변경'], ['homework', '새 과제'], ['feedback', '새 피드백']],
};
let profile;
let archived = []; // 보관된 수업
let photo; // 수정 중에 고른 것. undefined는 그대로, null은 기본 이미지, 아니면 사진 파일

const button = (label, onclick, kind) => h('button', { type: 'button', class: `button ${kind}`, onclick }, label);
const info = (label, value) => h('div', { class: 'info-row' }, h('span', { class: 'sub' }, label), h('strong', { class: 'grow' }, value));
const bigAvatar = (url) => { const element = avatar(profile.name, url); element.classList.add('big'); return element; };
const joined = () => `${profile.joinedDate.slice(0, 4)}년 ${dateText(profile.joinedDate)}`;

// 사진, 이름, 역할을 한 줄로 보여 준다. 수정 중에는 사진을 바꾸는 버튼이 함께 나온다.
function head(editing) {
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
  return h('div', { class: 'profile-head' }, picture,
    h('div', { class: 'grow' },
      h('div', { class: 'row wrap' }, h('strong', { class: 'name' }, profile.name), badge(ROLE_NAMES[profile.role])),
      h('p', { class: 'sub' }, profile.email)),
    editing ? h('div', { class: 'photo-edit' },
      h('div', { class: 'row wrap' },
        h('label', { class: 'button' }, input, '새 사진 올리기'),
        button('기본 이미지로 바꾸기', () => { photo = null; show(null); }, 'light')),
      h('p', { class: 'sub' }, 'JPG나 PNG, 5MB까지 올릴 수 있어요.')) : null);
}

const accountCard = () => h('section', { class: 'card account' }, h('h2', {}, '계정 정보'), head(false),
  h('div', {}, info('연락처', profile.phone ?? '아직 없어요'),
    profile.role === 'teacher' ? [info('출신 중학교', profile.middleSchool ?? '아직 없어요'), info('출신 고등학교', profile.highSchool ?? '아직 없어요')] : null,
    profile.role === 'student' ? [info('학교', profile.school ?? '아직 없어요'), info('연결된 학부모', profile.family ?? '아직 없어요')] : null,
    profile.role === 'parent' ? info('연결된 자녀', profile.family ?? '아직 없어요') : null,
    info('가입일', joined())));

const editCard = () => h('form', { class: 'card account', id: 'edit', onsubmit: save }, h('h2', {}, '계정 정보'), head(true),
  h('div', { class: 'two' },
    h('label', { class: 'field' }, '이름', h('input', { name: 'name', value: profile.name, maxlength: 30, required: true, autocomplete: 'name' })),
    h('label', { class: 'field' }, '연락처 (선택)', h('input', { name: 'phone', type: 'tel', value: profile.phone ?? '', maxlength: 20, placeholder: '010-0000-0000', autocomplete: 'tel' })),
    profile.role === 'teacher' ? [
      h('label', { class: 'field' }, '출신 중학교 (선택)', h('input', { name: 'middleSchool', value: profile.middleSchool ?? '', maxlength: 40 })),
      h('label', { class: 'field' }, '출신 고등학교 (선택)', h('input', { name: 'highSchool', value: profile.highSchool ?? '', maxlength: 40 })),
    ] : null,
    profile.role === 'student' ? h('label', { class: 'field' }, '학교 (선택)', h('input', { name: 'school', value: profile.school ?? '', maxlength: 40, placeholder: '예: 한빛중학교' })) : null),
  profile.role === 'teacher' ? h('p', { class: 'sub' }, '출신 학교를 적으면 내 수업의 학생과 학부모에게 보여요.') : null,
  profile.role === 'student' ? h('p', { class: 'sub' }, '학교를 적으면 내 수업의 선생님과 학부모에게 보여요.') : null,
  h('p', { class: 'sub' }, '역할과 가입일, Google 계정은 바꿀 수 없어요.'));

function scheduleText(times = []) {
  if (!times.length) return '정해진 시간 없음';
  const byRange = new Map();
  for (const { weekday, start, end } of times) {
    const range = `${start}~${end}`;
    byRange.set(range, [...(byRange.get(range) ?? []), DAYS[weekday - 1]]);
  }
  return `매주 ${[...byRange].map(([range, days]) => `${days.join(', ')} ${range}`).join(', ')}`;
}

function classCard(item) {
  const placeName = item.place ? item.place.name : '장소 미정';
  const placeDetail = item.place
    ? (item.place.type === 'online' ? '온라인 수업' : item.place.address)
    : null;
  const placeLine = placeDetail ? `${placeName} · ${placeDetail}` : placeName;
  const schools = [item.teacher?.middleSchool, item.teacher?.highSchool].filter(Boolean).join(', ');
  const childNote = profile.role === 'parent' && item.students?.length ? item.students.join(', ') : null;

  return h('article', { class: 'class-card' },
    h('div', { class: 'row wrap' },
      dot(item.color),
      h('h3', {}, item.name),
      item.schoolLevel ? h('span', { class: 'badge' }, SCHOOL_LEVELS[item.schoolLevel]) : null,
      h('span', { class: 'badge line' }, item.subject),
      childNote ? h('span', { class: 'sub' }, `· ${childNote}`) : null),
    h('div', {},
      h('p', {}, scheduleText(item.times)),
      h('p', { class: 'sub' }, placeLine)),
    h('hr'),
    h('div', { class: 'teacher-row' },
      h('strong', {}, item.teacher?.name ? `${item.teacher.name} 선생님` : '담당 선생님 없음'),
      schools ? h('span', { class: 'sub' }, `${schools} 졸업`) : null));
}

const infoCard = (editing) => {
  const isTeacher = profile.role === 'teacher';
  const classes = profile.classes ?? [];
  return h('section', { class: isTeacher ? 'card' : 'card full' },
    h('div', { class: 'row' }, h('h2', { class: 'grow' }, profile.role === 'parent' ? '자녀 수업 정보' : '수업 정보'),
      !isTeacher && !editing ? h('a', { class: 'button light', href: '/invite' }, '+ 수업 추가') : null),
    isTeacher
      ? h('div', { class: 'grid three info-tiles' }, profile.info.map(([label, value, note]) => h('div', { class: 'tile' }, h('p', { class: 'sub' }, label), h('strong', {}, value), note ? h('p', { class: 'sub' }, note) : null)))
      : classes.length
        ? h('div', { class: 'class-cards' }, classes.map(classCard))
        : h('div', { class: 'tile' }, h('strong', {}, '아직 참여 중인 수업이 없어요'), h('p', { class: 'sub' }, '오른쪽 위 "+ 수업 추가"에서 초대 코드를 입력해 수업을 추가해 보세요.')),
    archivedList(archived));
};

// 누르면 바로 저장된다. 저장하지 못하면 원래대로 돌린다.
const noticeCard = () => h('section', { class: profile.role === 'teacher' ? 'card' : 'card full' }, h('h2', {}, '알림 설정'), h('div', {}, NOTICES[profile.role].map(([key, label]) => {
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

function withdraw() {
  const detail = profile.role === 'teacher'
    ? '탈퇴하면 계정 정보와 내가 만든 수업 그룹, 수업 일정, 과제, 진도, 피드백 기록이 모두 삭제되며 되돌릴 수 없어요.'
    : '탈퇴하면 계정 정보와 연결된 수업, 일정 요청, 과제 제출 및 알림 기록이 모두 삭제되며 되돌릴 수 없어요.';
  ask('정말 탈퇴할까요?', detail, [
    ['취소', () => {}, 'light'],
    ['탈퇴하기', async () => {
      await api('DELETE', '/profile');
      forgetMe();
      location.replace('/?withdrawn=1');
    }, 'danger'],
  ]);
}

function draw(editing = false) {
  photo = undefined;
  $('h1').textContent = editing ? '프로필 수정' : '프로필 설정';
  $('#actions').replaceChildren(...(editing
    ? [button('취소', () => { $('.message').hidden = true; draw(); }, 'gray'), h('button', { type: 'submit', class: 'button white', form: 'edit' }, '저장하기')]
    : [button('수정', () => draw(true), 'white'), button('탈퇴하기', withdraw, 'danger')]));
  $('#content').replaceChildren(editing ? editCard() : accountCard(), infoCard(editing), noticeCard());
}

function save(event) {
  event.preventDefault();
  const body = Object.fromEntries(new FormData(event.currentTarget));
  run($('#actions [type=submit]'), async () => {
    await api('PUT', '/profile', body);
    if (photo) await api('PUT', '/profile/photo', photo);
    else if (photo === null) await api('DELETE', '/profile/photo');
    forgetMe(); // 이름과 사진이 바뀌었으니 새로 받는다
    await load();
  });
}

async function load() {
  const me = await startPage('프로필'); // 사이드바의 이름과 사진도 새로 그린다
  [profile, archived] = await Promise.all([
    api('GET', '/profile'),
    me.role === 'teacher' ? [] : api('GET', '/groups/archived'), // 교사는 그룹 편집에서 본다
  ]);
  draw();
}

run(null, load);
