// 과제 상세 (교사). 학생마다 냈는지 보고 확인한다.
import { api, ask, avatar, dot, h, run, startPage } from '../common/common.js';
import { dateText, nearText } from '../common/dates.js';
import { homeworkBadge, showFiles } from './study.js';

const id = new URLSearchParams(location.search).get('id');
const content = document.querySelector('#content');

const confirmStudent = async (student) => {
  await api('POST', `/homeworks/${id}/students/${student.id}/review`, { status: 'confirmed' });
  await load();
};

function studentRow(homework, student) {
  const sent = student.submittedDate
    ? `${nearText(student.submittedDate)} ${student.submittedTime} 제출${student.files.length ? `, 파일 ${student.files.length}개` : ''}` : '아직 제출하지 않았어요';
  const confirm = () => h('button', {
    type: 'button', class: `button ${student.status === 'redo' ? '' : 'light'}`,
    onclick: () => ask(`${student.name} 학생의 과제를 확인 완료할까요?`, '수업에서 직접 확인했을 때 눌러 주세요.', [['확인 완료', () => confirmStudent(student)]]),
  }, student.status === 'redo' ? '확인' : '직접 확인');
  return h('div', { class: 'item' }, avatar(student.name),
    h('div', { class: 'grow' }, h('strong', { class: 'big-text' }, student.name), h('p', { class: 'sub' }, sent)),
    homeworkBadge(homework, student),
    student.submittedDate ? h('a', { class: `button ${student.status === 'submitted' ? '' : 'light'}`, href: `/submission?id=${id}&student=${student.id}` }, '제출물 보기') : null,
    student.status === 'todo' ? confirm() : null,
    student.status === 'redo' ? h('div', { class: 'redo' }, h('div', { class: 'tile grow note' }, `다시 할 내용: ${student.redoNote}`), confirm()) : null);
}

async function load() {
  const homework = await api('GET', `/homeworks/${id}`);
  document.querySelector('h1').textContent = homework.title;
  const confirmed = homework.students.filter((s) => s.status === 'confirmed').length;
  content.replaceChildren(
    h('section', { class: 'card' }, h('h2', {}, '학생별 제출'), homework.students.length
      ? h('div', { class: 'list' }, homework.students.map((student) => studentRow(homework, student)))
      : h('p', { class: 'sub' }, '이 과제를 받은 학생이 없어요. 마감 전에 학생이 그룹에 참여하면 자동으로 받아요.')),
    h('section', { class: 'card' }, h('h2', {}, '과제 내용'),
      h('div', { class: 'row' }, dot(homework.color), h('strong', {}, homework.name)),
      homework.description ? h('p', { class: 'note' }, homework.description) : null,
      homework.files.length ? showFiles(homework.files) : null,
      h('div', {}, h('p', { class: 'sub' }, '마감'), h('strong', {}, `${dateText(homework.date)} ${homework.time}`)),
      h('div', {}, h('p', { class: 'sub' }, '현황'), h('strong', {}, `${homework.students.length}명 중 ${confirmed}명 확인 완료`)),
      h('div', { class: 'row' },
        h('a', { class: 'button light grow', href: `/homework-edit?id=${id}` }, '수정하기'),
        h('button', {
          type: 'button', class: 'button light',
          onclick: () => ask('과제를 지울까요?', '학생이 제출한 내용도 함께 사라지고 되돌릴 수 없어요.', [['지우기', async () => {
            await api('DELETE', `/homeworks/${id}`);
            location.href = '/homework';
          }]]),
        }, '지우기'))));
}

run(null, async () => {
  await startPage('과제', { only: ['teacher'] });
  await load();
});
