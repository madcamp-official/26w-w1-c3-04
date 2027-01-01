// 과제 설정 (교사). 주소에 id가 있으면 고치기, 없으면 새로 내기
import { api, h, run, startPage } from '../common/common.js';
import { addDays, today } from '../common/dates.js';
import { field } from '../schedule/schedule.js';
import { filePicker } from './study.js';

const query = new URLSearchParams(location.search);
let id = query.get('id');

run(null, async () => {
  await startPage('과제', { only: ['teacher'] });
  const [groups, homework] = await Promise.all([api('GET', '/groups'), id ? api('GET', `/homeworks/${id}`) : null]);
  if (!groups.length) throw new Error('먼저 수업 그룹을 만들어 주세요.');
  const groupId = homework?.groupId ?? query.get('groupId');
  const picker = filePicker(homework?.files ?? []);
  const description = h('textarea', { name: 'description', rows: 14, maxlength: 2000, placeholder: '교재 84~87쪽, 1번부터 12번까지 풀어 오세요.' });
  description.value = homework?.description ?? '';
  const save = h('button', { type: 'submit', class: 'button big wide' }, '저장하기');

  const form = h('form', {
    class: 'card',
    onsubmit(event) {
      event.preventDefault();
      run(save, async () => {
        const data = Object.fromEntries(new FormData(form));
        // 과제를 먼저 만든 뒤 파일을 올린다. 파일에서 실패해도 다시 누르면 같은 과제에 이어서 올린다.
        if (!id) {
          id = (await api('POST', '/homeworks', data)).id;
          history.replaceState(null, '', `/homework-edit?id=${id}`);
          form.elements.groupId.disabled = true;
        }
        await api('PUT', `/homeworks/${id}`, { ...data, fileIds: await picker.upload(`/homeworks/${id}/files`) });
        location.href = `/homework-detail?id=${id}`;
      });
    },
  }, h('div', { class: 'grid' },
    h('div', { class: 'form' },
      h('label', { class: 'field' }, '수업 그룹', h('select', { name: 'groupId', disabled: Boolean(homework) },
        groups.map((group) => h('option', { value: group.id, selected: group.id === groupId }, `${group.name} (학생 ${group.students.length}명)`)))),
      field('과제 이름', { name: 'title', value: homework?.title ?? '', placeholder: '삼각함수 그래프 12문제', maxlength: 80, required: true }),
      h('div', { class: 'two' },
        field('마감 날짜', { name: 'date', type: 'date', value: homework?.date ?? addDays(today(), 7), required: true }),
        field('마감 시간', { name: 'time', type: 'time', value: homework?.time ?? '22:00', required: true })),
      h('fieldset', {}, h('legend', {}, '참고 파일 (선택)'), picker.element)),
    h('label', { class: 'field' }, '설명 (선택)', description)),
  h('div', { class: 'row end' }, save));
  document.querySelector('#content').append(form);
});
