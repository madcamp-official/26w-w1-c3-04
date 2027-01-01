// 과제 목록. 교사는 표로 현황을 보고, 학생과 학부모는 받은 과제를 본다.
import { api, dot, h, run, startPage } from '../common/common.js';
import { dateText } from '../common/dates.js';
import { byDue, homeworkBadge, homeworkBadges, isFinished } from './study.js';

const content = document.querySelector('#content');

const table = (homeworks) => h('div', { class: 'scroll' }, h('table', {},
  h('thead', {}, h('tr', {}, ['과제', '수업', '마감', '확인 완료', '현황'].map((name) => h('th', { scope: 'col' }, name)))),
  h('tbody', {}, homeworks.map((homework) => h('tr', {},
    h('th', { scope: 'row' }, h('a', { href: `/homework-detail?id=${homework.id}` }, homework.title)),
    h('td', {}, h('span', { class: 'row' }, dot(homework.color), homework.name)),
    h('td', {}, dateText(homework.date)),
    h('td', {}, h('strong', {}, `${homework.students.filter((s) => s.status === 'confirmed').length} / ${homework.students.length}`)),
    h('td', {}, h('span', { class: 'row wrap' }, homework.students.length ? homeworkBadges(homework) : h('span', { class: 'sub' }, '받은 학생 없음'))))))));

async function teacherPage() {
  const [homeworks, groups] = await Promise.all([api('GET', '/homeworks'), api('GET', '/groups')]);
  if (groups.length) document.querySelector('#actions').append(h('a', { class: 'button white', href: '/homework-edit' }, '과제 설정'));
  const open = homeworks.filter((homework) => !isFinished(homework)).sort(byDue);
  const finished = homeworks.filter(isFinished);
  content.append(h('section', { class: 'card' }, h('h2', {}, '진행 중'),
    open.length ? table(open) : h('p', { class: 'sub' }, groups.length ? '진행 중인 과제가 없어요. 과제 설정을 눌러 새 과제를 내 보세요.' : '먼저 수업 그룹을 만들어 주세요.')));
  if (finished.length) content.append(h('section', { class: 'card' }, h('h2', {}, '지난 과제'), table(finished)));
}

async function familyPage(me) {
  const student = me.role === 'student';
  const homeworks = await api('GET', '/homeworks');
  const items = homeworks.flatMap((homework) => homework.students.map((child) => ({ homework, child })));
  const names = new Set(items.map(({ child }) => child.id));
  const groups = new Set(homeworks.map((homework) => homework.groupId));
  const text = ({ status, redoNote }, { description }) => {
    if (status === 'redo') return `다시 할 내용: ${redoNote}`;
    return status === 'submitted' ? '선생님이 확인하고 있어요.' : description;
  };
  content.append(h('section', { class: 'card' },
    items.length ? h('div', { class: 'list' }, items.map(({ homework, child }) => {
      const href = `/submit?id=${homework.id}${student ? '' : `&student=${child.id}`}`;
      const label = student ? { todo: '제출하기', submitted: '수정', redo: '다시 제출' }[child.status] ?? '보기' : '보기';
      return h('div', { class: 'item' },
        h('div', { class: 'grow' }, h('strong', { class: 'big-text' }, homework.title),
          h('p', { class: 'sub clip' }, text(child, homework)),
          names.size > 1 || groups.size > 1 ? h('p', { class: 'row sub' }, dot(homework.color), [names.size > 1 ? child.name : null, homework.name].filter(Boolean).join(' · ')) : null),
        h('span', { class: 'sub' }, dateText(homework.date)), homeworkBadge(homework, child),
        h('a', { class: `button ${label === '제출하기' ? '' : 'light'}`, href, 'aria-label': `${homework.title} ${label}` }, label));
    })) : h('p', { class: 'sub' }, '아직 받은 과제가 없어요.')));
}

run(null, async () => {
  const me = await startPage('과제');
  await (me.role === 'teacher' ? teacherPage() : familyPage(me));
});
