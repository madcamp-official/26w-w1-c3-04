// 제출물 확인 (교사)
import { api, h, run, startPage } from '../common/common.js';
import { nearText } from '../common/dates.js';
import { homeworkBadge, showFiles } from './study.js';

const query = new URLSearchParams(location.search);
const id = query.get('id');

run(null, async () => {
  await startPage('과제', { only: ['teacher'] });
  const homework = await api('GET', `/homeworks/${id}`);
  const student = homework.students.find((s) => s.id === query.get('student'));
  if (!student) throw new Error('이 과제를 받은 학생이 아니에요.');
  const back = document.querySelector('.back');
  back.href = `/homework-detail?id=${id}`;
  back.textContent = '‹ 과제 상세';
  document.querySelector('h1').textContent = `${student.name}의 제출물`;

  const note = h('textarea', { rows: 5, maxlength: 1000, placeholder: '3번 그래프의 점근선 표시하기' });
  note.value = student.redoNote ?? '';
  const review = (status) => (event) => run(event.currentTarget, async () => {
    await api('POST', `/homeworks/${id}/students/${student.id}/review`, { status, redoNote: note.value });
    location.href = `/homework-detail?id=${id}`;
  });
  document.querySelector('#content').append(
    h('section', { class: 'card' }, h('h2', {}, `제출한 파일 ${student.files.length}개`),
      student.files.length ? showFiles(student.files) : null,
      student.memo ? h('div', {}, h('p', { class: 'sub' }, '학생 메모'), h('p', { class: 'note' }, student.memo)) : null,
      !student.files.length && !student.memo ? h('p', { class: 'sub' }, '아직 제출한 내용이 없어요.') : null),
    h('section', { class: 'card' },
      h('div', { class: 'row' }, h('h2', { class: 'grow' }, '확인하기'), homeworkBadge(homework, student)),
      h('div', {}, h('strong', {}, homework.title),
        student.submittedDate ? h('p', { class: 'sub' }, `${nearText(student.submittedDate)} ${student.submittedTime} 제출`) : null),
      h('label', { class: 'field' }, '다시 할 내용 (학생과 학부모에게 보여요)', note),
      h('button', { type: 'button', class: 'button light big', onclick: review('redo') }, '보완 요청하기'),
      h('hr'),
      h('button', { type: 'button', class: 'button big', disabled: student.status === 'confirmed', onclick: review('confirmed') }, '확인 완료')));
});
