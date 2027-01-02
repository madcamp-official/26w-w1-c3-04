// 수업 상세. 교사는 고치고, 학생과 학부모는 보기만 한다.
import { api, ask, h, run, saveOrAsk, startPage } from '../common/common.js';
import { dateText } from '../common/dates.js';
import { renderMiniMap } from '../common/map.js';
import { lessonCards } from '../study/study.js';
import { recheckButtons } from './sync.js';
import { field, placeButton, placeFields, readPlaceFields, timeRange } from './schedule.js';

const id = new URLSearchParams(location.search).get('id');
const box = document.querySelector('#lesson');
let me;
let lesson;
let progress;
let homeworks;

const button = (label, onclick, kind = 'light') => h('button', { type: 'button', class: `button ${kind}`, onclick }, label);

function openEdit() {
  const form = h('form', { class: 'form', onsubmit: (event) => event.preventDefault() },
    field('날짜', { name: 'date', type: 'date', value: lesson.date, required: true }),
    h('div', { class: 'two' },
      field('시작 시간', { name: 'start', type: 'time', value: lesson.start, required: true }),
      field('끝나는 시간', { name: 'end', type: 'time', value: lesson.end, required: true })),
    placeFields(lesson.place));
  const text = lesson.pending ? '저장하면 답을 기다리던 변경 요청은 거절돼요.' : lesson.repeats ? '이 수업 하나만 바뀌어요.' : null;
  ask('시간·장소 바꾸기', text, [['저장하기', async () => {
    if (!form.reportValidity()) throw new Error('빈칸을 확인해 주세요.');
    const { date, start, end } = Object.fromEntries(new FormData(form));
    const body = { date, start, end, place: readPlaceFields(form) };
    await saveOrAsk((force) => api('PUT', `/lessons/${id}`, { ...body, force }), load);
  }]], [form]);
}

const setCanceled = (canceled) => saveOrAsk((force) => api('PUT', `/lessons/${id}/canceled`, { canceled, force }), load);

function openDelete() {
  const remove = (following) => async () => {
    await api('DELETE', `/lessons/${id}${following ? '?following=1' : ''}`);
    location.href = `/calendar?date=${lesson.date}`;
  };
  ask('수업을 지울까요?', `캘린더에서 사라지고 되돌릴 수 없어요. 쉬는 날이면 휴강하기를 눌러 주세요.${lesson.repeats ? ' 반복 수업도 지우면 이 수업부터 뒤의 수업이 모두 사라져요.' : ''}`, [
    [lesson.repeats ? '이 수업만 지우기' : '지우기', remove(false)],
    ...(lesson.repeats ? [['반복 수업도 지우기', remove(true)]] : []),
  ]);
}

const recheckCard = () => h('section', { class: 'card' },
  h('div', { class: 'row' }, h('h2', { class: 'grow' }, '이 수업을 계속할까요?'), h('span', { class: 'badge warn' }, '재확인 필요')),
  h('p', {}, 'Google 캘린더에서 지운 수업이에요. 쉬는 날이면 휴강하고, 실수로 지웠으면 다시 추가해 주세요.'),
  h('div', { class: 'row wrap' }, recheckButtons(id, load)));

function timeCard() {
  const canceled = lesson.status === 'canceled';
  const teacher = me.role === 'teacher';
  const main = teacher ? !canceled && button('시간·장소 바꾸기', openEdit, 'light grow')
    : !canceled && !lesson.pending && !lesson.started && h('a', { class: 'button grow', href: `/request?lessonId=${id}` }, '변경 요청하기');
  return h('section', { class: 'card' },
    h('div', { class: 'row' }, h('h2', { class: 'grow' }, '시간·장소'),
      canceled ? h('span', { class: 'badge' }, '휴강') : null,
      lesson.pending ? h('span', { class: 'badge wait' }, '변경 요청 중') : null),
    h('div', {},
      h('strong', { class: 'big-text' }, `${dateText(lesson.date)} ${timeRange(lesson)}`),
      h('p', {}, lesson.place?.name ?? '장소 미정'),
      lesson.place?.address ? h('p', { class: 'sub' }, lesson.place.address) : null,
      lesson.place?.guide ? h('p', { class: 'sub' }, lesson.place.guide) : null),
    renderMiniMap(lesson.place, { height: 210 }),
    h('div', { class: 'row wrap' }, placeButton(lesson.place), main || null),
    teacher && lesson.pending ? h('a', { class: 'button', href: '/requests' }, '변경 요청 확인하기') : null,
    teacher ? h('div', { class: 'row wrap' },
      button(canceled ? '휴강 취소하기' : '휴강하기', (event) => run(event.currentTarget, async () => {
        if (canceled) await setCanceled(false);
        else ask('이 수업을 휴강할까요?', '학생과 학부모 캘린더에 휴강으로 표시돼요.', [['휴강하기', () => setCanceled(true)]]);
      }), 'light grow'),
      button('수업 지우기', openDelete, 'light grow')) : null);
}

const noteCard = (title, label, props, value) => {
  const area = h('textarea', { rows: 8, ...props });
  area.value = value;
  return h('section', { class: 'card' }, h('h2', {}, title), h('label', { class: 'field' }, label, area));
};

const readCard = (title, text, small) => h('section', { class: 'card' },
  h('h2', {}, title), h('p', { class: 'note' }, text), small ? h('p', { class: 'sub' }, small) : null);

function draw() {
  const cards = lessonCards(progress, homeworks, me.role === 'teacher');
  if (me.role !== 'teacher') {
    box.replaceChildren(h('div', { class: 'stack' }, timeCard(), cards), h('div', { class: 'stack' },
      lesson.sharedNote ? readCard('수업 내용', lesson.sharedNote) : null,
      lesson.previous ? readCard('지난 수업 내용', lesson.previous.note, `${dateText(lesson.previous.date)} 수업`) : null,
      !lesson.sharedNote && !lesson.previous ? readCard('수업 내용', '아직 선생님이 쓴 내용이 없어요.') : null));
    return;
  }
  const form = h('form', {
    class: 'stack',
    onsubmit(event) {
      event.preventDefault();
      const save = form.querySelector('[type=submit]');
      run(save, async () => {
        await api('PUT', `/lessons/${id}/notes`, Object.fromEntries(new FormData(form)));
        save.textContent = '저장했어요';
        setTimeout(() => { save.textContent = '내용 저장하기'; }, 1500);
      });
    },
  },
  noteCard('수업 내용', '학생과 학부모에게 보여요', { name: 'sharedNote', maxlength: 1000 }, lesson.sharedNote),
  noteCard('비공개 메모', '선생님만 볼 수 있어요', { name: 'memo', maxlength: 2000, class: 'memo' }, lesson.memo),
  h('button', { type: 'submit', class: 'button white big' }, '내용 저장하기'));
  box.replaceChildren(h('div', { class: 'stack' }, lesson.recheck ? recheckCard() : '', timeCard(), cards), form);
  document.querySelector('#actions').replaceChildren(
    h('a', { class: 'button gray', href: `/homework-edit?groupId=${lesson.groupId}` }, '과제 설정'),
    h('a', { class: 'button gray', href: `/feedback?groupId=${lesson.groupId}` }, '피드백 쓰기'));
}

// 시간이나 상태를 바꾼 뒤에 다시 불러온다. 쓰고 있던 수업 내용은 그대로 둔다.
async function load() {
  const typed = box.querySelector('form') && Object.fromEntries(new FormData(box.querySelector('form')));
  const [found, allProgress, allHomeworks] = await Promise.all([api('GET', `/lessons/${id}`), api('GET', '/progress'), api('GET', '/homeworks')]);
  lesson = { ...found, ...typed };
  progress = allProgress.find((group) => group.groupId === lesson.groupId);
  homeworks = allHomeworks;
  const one = lesson.students?.length === 1 ? lesson.students[0] : null;
  document.querySelector('h1').textContent = `${lesson.name} · ${one ?? dateText(lesson.date)}`;
  document.querySelector('.back').href = `/calendar?date=${lesson.date}`;
  draw();
}

run(null, async () => {
  me = await startPage('캘린더');
  await load();
});
