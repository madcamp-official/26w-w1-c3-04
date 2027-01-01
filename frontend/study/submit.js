// 과제 제출 (학생). 확인이 끝난 과제와 학부모 화면은 보기만 한다.
import { api, h, run, startPage } from '../common/common.js';
import { dateText, nearText } from '../common/dates.js';
import { filePicker, homeworkBadge, showFiles } from './study.js';

const query = new URLSearchParams(location.search);
const id = query.get('id');

run(null, async () => {
  const me = await startPage('과제', { only: ['student', 'parent'] });
  const homework = await api('GET', `/homeworks/${id}`);
  const child = homework.students.find((s) => s.id === query.get('student')) ?? homework.students[0];
  const editable = me.role === 'student' && child.status !== 'confirmed';
  document.querySelector('h1').textContent = !editable ? '과제' : child.status === 'submitted' ? '과제 수정' : '과제 제출';

  const top = [
    h('div', { class: 'row wrap' },
      h('h2', { class: 'grow' }, homework.title),
      h('span', { class: 'sub' }, `${dateText(homework.date)} ${homework.time}까지`), homeworkBadge(homework, child)),
    me.role === 'parent' ? h('p', { class: 'sub' }, `${child.name} · ${homework.name}`) : null,
    homework.description ? h('p', { class: 'note' }, homework.description) : null,
    homework.files.length ? [h('h3', {}, '참고 파일'), showFiles(homework.files)] : null,
    child.status === 'redo' ? h('div', { class: 'message note' }, `다시 할 내용: ${child.redoNote}`) : null,
    h('hr'),
  ].flat().filter(Boolean);
  const content = document.querySelector('#content');

  if (!editable) {
    content.append(h('section', { class: 'card' }, top,
      h('h3', {}, child.submittedDate ? `제출한 내용 (${nearText(child.submittedDate)} ${child.submittedTime})` : '제출한 내용'),
      child.files.length ? showFiles(child.files) : null,
      child.memo ? h('p', { class: 'note' }, child.memo) : null,
      !child.files.length && !child.memo ? h('p', { class: 'sub' }, '앱으로 제출한 내용이 없어요.') : null));
    return;
  }

  const picker = filePicker(child.files);
  const memo = h('textarea', { rows: 4, maxlength: 1000, placeholder: '9번 문제는 풀이가 맞는지 확인 부탁드려요.' });
  memo.value = child.memo ?? '';
  const submit = h('button', {
    type: 'button', class: 'button big wide',
    onclick: () => run(submit, async () => {
      await api('POST', `/homeworks/${id}/submission`, { memo: memo.value, fileIds: await picker.upload(`/homeworks/${id}/submission/files`) });
      location.href = '/homework';
    }),
  }, { submitted: '수정하기', redo: '다시 제출하기' }[child.status] ?? '제출하기');
  content.append(h('section', { class: 'card' }, top,
    h('h3', {}, '사진과 파일'), picker.element,
    h('label', { class: 'field' }, '선생님께 남길 말 (선택)', memo), h('div', { class: 'row end' }, submit)));
});
