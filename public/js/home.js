// 홈. 이번 달 달력과 다음 수업, 수업 그룹, (학생과 학부모는) 변경 요청을 보여 준다.
import { api, DAYS, dot, h, run, startPage, timeText } from './common.js';
import { addDays, dayNumber, firstDay, lastDay, monthText, nearText, today, weekday } from './dates.js';
import { requestTile, timeRange } from './schedule.js';

const $ = (selector) => document.querySelector(selector);

function smallMonth(lessons) {
  const cells = DAYS.map((name) => h('span', { class: 'sub' }, name));
  for (let i = 1; i < weekday(firstDay(today())); i += 1) cells.push(h('span'));
  for (let day = firstDay(today()); day <= lastDay(today()); day = addDays(day, 1)) {
    const colors = [...new Set(lessons.filter((l) => l.date === day).map((l) => l.color))];
    cells.push(h('a', {
      href: `/calendar?date=${day}`, class: day === today() ? 'today' : null, 'aria-current': day === today() ? 'date' : null,
    }, dayNumber(day), h('span', { class: 'dots' }, colors.map(dot))));
  }
  return [h('strong', {}, monthText(today())), h('div', { class: 'small-month' }, cells)];
}

const lessonTile = (label, lesson, dark) => h('a', { class: `tile lesson-tile ${dark ? 'dark' : ''}`, href: `/lesson?id=${lesson.id}` },
  h('small', {}, label), h('strong', {}, lesson.name),
  h('span', {}, `${nearText(lesson.date)} ${timeRange(lesson)}`),
  h('small', {}, lesson.pending ? '변경 요청 중' : lesson.place?.name ?? '장소 미정'));

run(null, async () => {
  const me = await startPage('홈');
  const teacher = me.role === 'teacher';
  const title = { teacher: ' 선생님', student: ' 학생', parent: '님' }[me.role];
  $('h1').textContent = `안녕하세요, ${me.name}${title}`;

  const from = firstDay(today());
  const [groups, all, requests] = await Promise.all([
    api('GET', '/groups'), api('GET', `/lessons?from=${from}&to=${addDays(from, 60)}`), api('GET', '/requests')]);
  const lessons = all.filter((lesson) => lesson.status !== 'canceled');
  const coming = lessons.filter((lesson) => !lesson.ended);
  const todays = lessons.filter((lesson) => lesson.date === today());
  const pending = requests.filter((request) => request.status === 'pending');

  $('#summary').append(todays.length ? `오늘은 수업이 ${todays.length}개 있어요. ` : '오늘은 수업이 없어요. ');
  if (teacher) {
    if (pending.length) $('#summary').append(h('a', { href: '/requests' }, `답할 요청이 ${pending.length}개 있어요.`));
    if (groups.length) $('#actions').append(h('a', { class: 'button white', href: '/lesson-new' }, '+ 수업 등록'));
  } else {
    $('#request-card').hidden = false;
    $('#requests').replaceChildren(...requests.slice(0, 2).map((request) => requestTile(request, request.mine ? '내 요청' : request.who)));
    if (!requests.length) $('#requests').append(h('p', { class: 'sub' }, '아직 보낸 요청이 없어요.'));
  }

  $('#month').replaceChildren(...smallMonth(lessons));
  $('#next').replaceChildren(...coming.slice(0, 2).map((lesson, i) => lessonTile(i ? '그다음 수업' : '바로 다음 수업', lesson, i === 0)));
  if (!coming.length) $('#next').append(h('p', { class: 'sub' }, '다가오는 수업이 없어요.'));

  $('#groups').replaceChildren(
    ...groups.map((group) => h('div', { class: 'tile' },
      h('div', { class: 'row' }, dot(group.color), h('strong', { class: 'grow' }, group.name),
        teacher ? h('span', { class: 'sub' }, `학생 ${group.students.length}명`) : null),
      h('p', {}, timeText(group.times)),
      h('p', { class: 'sub' }, [teacher ? null : `${group.teacher} 선생님`, group.place?.name].filter(Boolean).join(' · ')))),
  );
  if (!groups.length) {
    $('#groups').append(
      h('p', { class: 'sub' }, teacher ? '아직 수업 그룹이 없어요. 그룹을 만들고 학생을 초대해 보세요.' : '아직 참여한 수업이 없어요.'),
      h('a', { class: 'button big', href: teacher ? '/group-new' : '/invite' }, teacher ? '그룹 만들기' : '초대 코드 입력'),
    );
  }
});
