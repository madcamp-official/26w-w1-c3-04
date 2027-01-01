// 피드백. 교사는 쓰고, 학부모는 읽고 요청한다. 학생은 들어올 수 없다.
import { api, ask, dot, h, run, startPage } from '../common/common.js';
import { dateText } from '../common/dates.js';
import { field } from '../schedule/schedule.js';
import { badge } from './study.js';

const content = document.querySelector('#content');
const query = new URLSearchParams(location.search);
let editing = null; // 고치고 있는 피드백

const key = ({ groupId, studentId }) => `${groupId}:${studentId}`;
const fromKey = (value) => ({ groupId: value.split(':')[0], studentId: value.split(':')[1] });

function writeCard(children) {
  const body = h('textarea', { name: 'body', rows: 9, maxlength: 2000, required: true, placeholder: '오늘은 사인함수 그래프를 배웠어요. 주기를 찾는 문제를 스스로 해결했습니다.' });
  body.value = editing?.body ?? '';
  const wanted = editing ?? { groupId: query.get('groupId'), studentId: query.get('studentId') };
  const chosen = children.find((child) => key(child) === key(wanted)) ?? children.find((child) => child.groupId === wanted.groupId);
  const save = h('button', { type: 'submit', class: 'button big grow' }, editing ? '수정 저장' : '보내기');
  const form = h('form', {
    class: 'form',
    onsubmit(event) {
      event.preventDefault();
      run(save, async () => {
        const data = Object.fromEntries(new FormData(form));
        if (editing) await api('PUT', `/feedbacks/${editing.id}`, data);
        else await api('POST', '/feedbacks', { ...data, ...fromKey(data.child) });
        editing = null;
        history.replaceState(null, '', '/feedback');
        await teacherPage();
      });
    },
  },
  h('label', { class: 'field' }, '받는 학부모', h('select', { name: 'child', disabled: Boolean(editing) }, children.map((child) =>
    h('option', { value: key(child), selected: child === chosen },
      `${child.student} 학부모 (${child.group})${child.requested ? ' · 요청함' : child.parentJoined ? '' : ' · 아직 참여 전'}`)))),
  field('제목', { name: 'title', value: editing?.title ?? '', maxlength: 80, required: true, placeholder: '삼각함수 그래프' }),
  h('label', { class: 'field' }, '내용', body),
  h('div', { class: 'row' }, editing ? h('button', { type: 'button', class: 'button light big', onclick: () => { editing = null; run(null, teacherPage); } }, '취소') : null, save));
  return h('section', { class: 'card' }, h('h2', {}, editing ? '피드백 수정' : '새 피드백'),
    h('p', { class: 'sub' }, '학부모에게만 보여요. 학생에게는 보이지 않아요.'),
    children.length ? form : h('p', {}, '아직 참여한 학생이 없어요. 학생이 그룹에 들어오면 쓸 수 있어요.'));
}

async function teacherPage() {
  const { feedbacks, children } = await api('GET', '/feedbacks');
  const requested = children.filter((child) => child.requested);
  content.replaceChildren(
    writeCard(children),
    h('section', { class: 'card' },
      requested.length && !editing ? [h('h2', {}, `받은 요청 ${requested.length}개`), requested.map((child) => h('div', { class: 'tile row' },
        h('div', { class: 'grow' }, h('strong', {}, `${child.student} 학부모`), h('p', { class: 'sub' }, child.group)),
        h('button', {
          type: 'button', class: 'button light',
          onclick() { const form = content.querySelector('form'); form.elements.child.value = key(child); form.elements.title.focus(); },
        }, '피드백 쓰기')))].flat() : [],
      h('h2', {}, '보낸 피드백'),
      feedbacks.length ? h('div', { class: 'list' }, feedbacks.map((feedback) => h('div', { class: 'item' },
        h('div', { class: 'grow' }, h('strong', { class: 'big-text' }, `${feedback.student} 학부모`), h('p', { class: 'sub' }, feedback.title)),
        h('span', { class: 'sub' }, dateText(feedback.date)),
        feedback.id === editing?.id ? badge('수정 중', 'info') : [
          h('button', { type: 'button', class: 'button light', onclick: () => { editing = feedback; run(null, teacherPage); scrollTo(0, 0); } }, '수정'),
          h('button', {
            type: 'button', class: 'button light',
            onclick: () => ask('피드백을 지울까요?', '학부모 화면에서도 사라지고 되돌릴 수 없어요.', [['지우기', async () => {
              await api('DELETE', `/feedbacks/${feedback.id}`);
              if (editing?.id === feedback.id) editing = null;
              await teacherPage();
            }]]),
          }, '삭제')]))) : h('p', { class: 'sub' }, '아직 보낸 피드백이 없어요.')));
}

async function parentPage() {
  content.className = '';
  const { feedbacks, children } = await api('GET', '/feedbacks');
  const many = children.length > 1;
  const waiting = children.length > 0 && children.every((child) => child.requested);
  const send = async (child) => { await api('POST', '/feedbacks/requests', child); await parentPage(); };
  const names = (child) => `${child.student} · ${child.group}`;

  document.querySelector('#actions').replaceChildren(...(children.length ? [h('button', {
    type: 'button', class: 'button white', disabled: waiting,
    onclick: () => ask('피드백을 요청할까요?', '선생님에게 알림이 가요.', children.filter((child) => !child.requested)
      .map((child) => [many ? names(child) : '요청하기', () => send(child)])),
  }, waiting ? '요청했어요' : '피드백 요청')] : []));
  content.replaceChildren(h('section', { class: 'card' }, feedbacks.length
    ? h('div', { class: 'list' }, feedbacks.map((feedback) => h('article', { class: 'article' },
      h('div', { class: 'row' }, h('h2', { class: 'grow' }, feedback.title), h('span', { class: 'sub' }, dateText(feedback.date))),
      many ? h('p', { class: 'row sub' }, dot(feedback.color), names(feedback)) : null,
      h('p', { class: 'note' }, feedback.body))))
    : h('p', { class: 'sub' }, children.length ? '아직 받은 피드백이 없어요. 궁금하면 위의 피드백 요청을 눌러 보세요.' : '아직 참여한 수업이 없어요.')));
}

run(null, async () => {
  const me = await startPage('피드백', { only: ['teacher', 'parent'] });
  if (me.role === 'student') return;
  await (me.role === 'teacher' ? teacherPage() : parentPage());
});
