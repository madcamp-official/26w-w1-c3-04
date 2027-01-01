import { api, dot, h, run, startPage, timeText } from './common.js';

run(null, async () => {
  const me = await startPage('홈');
  const groups = await api('GET', '/groups');
  const teacher = me.role === 'teacher';
  const title = { teacher: ' 선생님', student: ' 학생', parent: '님' }[me.role];
  document.querySelector('h1').textContent = `안녕하세요, ${me.name}${title}`;

  document.querySelector('#groups').replaceChildren(
    ...groups.map((group) => h('div', { class: 'tile' },
      h('div', { class: 'row' }, dot(group.color), h('strong', { class: 'grow' }, group.name),
        teacher ? h('span', { class: 'sub' }, `학생 ${group.students.length}명`) : null),
      h('p', {}, timeText(group.times)),
      h('p', { class: 'sub' }, [teacher ? null : `${group.teacher} 선생님`, group.place?.name].filter(Boolean).join(' · ')))),
  );
  if (!groups.length) {
    document.querySelector('#groups').append(
      h('p', { class: 'sub' }, teacher ? '아직 수업 그룹이 없어요. 그룹을 만들고 학생을 초대해 보세요.' : '아직 참여한 수업이 없어요.'),
      h('a', { class: 'button big', href: teacher ? '/group-new' : '/invite' }, teacher ? '그룹 만들기' : '초대 코드 입력'),
    );
  }
});
