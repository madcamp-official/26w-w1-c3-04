// 홈. 달력과 다음 수업, 진도, 과제, 피드백을 한눈에 보여 준다.
import { api, archivedList, DAYS, dot, h, progressBar, run, startPage, timeText } from '../common/common.js';
import { addDays, dateText, dayNumber, firstDay, lastDay, monthText, nearText, today, weekday } from '../common/dates.js';
import { requestTile, senderText, timeRange } from '../schedule/schedule.js';
import { badge, byDue, cardLink, homeworkBadge, isFinished, progressOf } from '../study/study.js';
import { syncIfOld } from '../schedule/sync.js';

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

// 위는 이름, 아래는 내역, 오른쪽은 상태
const line = (name, detail, state, href) => h('a', { class: 'item small', href },
  h('div', { class: 'grow' }, h('strong', {}, name), h('p', { class: 'sub clip' }, detail)), state);

const percentRow = (name, one, color) => {
  const { percent } = progressOf(one);
  return h('div', { class: 'percent-row' }, h('span', { class: 'clip' }, name), progressBar(percent, color), h('strong', {}, `${percent}%`));
};

// 과제: 할 일이 남은 것부터 마감 순서로 보여 준다.
function drawHomeworks(homeworks, role) {
  const items = [...homeworks.filter((homework) => !isFinished(homework)).sort(byDue), ...homeworks.filter(isFinished)]
    .flatMap((homework) => homework.students.map((student) => ({ homework, student }))).slice(0, role === 'teacher' ? 7 : 4);
  const names = new Set(items.map(({ student }) => student.id)); // 자녀가 둘 이상이면 이름도 보여 준다
  $('#homeworks').replaceChildren(...items.map(({ homework, student }) => (role === 'teacher'
    ? line(student.name, homework.title, homeworkBadge(homework, student), `/homework-detail?id=${homework.id}`)
    : line(homework.title, `${names.size > 1 ? `${student.name}, ` : ''}${nearText(homework.date)}까지`, homeworkBadge(homework, student), `/submit?id=${homework.id}&student=${student.id}`))));
  if (!items.length) $('#homeworks').append(h('p', { class: 'sub' }, '아직 과제가 없어요.'));
}

// 일정 조율: 내가 답할 것을 먼저, 그다음은 최근 것
function drawRequests(requests, teacher) {
  if (teacher) {
    $('#request-link').href = '/requests';
    $('#request-button').textContent = '일정 조율하기';
  }
  const items = [...requests].sort((a, b) => b.canAnswer - a.canAnswer).slice(0, 2);
  $('#requests').replaceChildren(...items.map((request) => requestTile(request, senderText(request),
    request.canAnswer ? h('a', { class: 'button light', href: teacher ? '/requests' : '/request' }, '답하기') : null)));
  if (!items.length) $('#requests').append(h('p', { class: 'sub' }, teacher ? '아직 주고받은 요청이 없어요.' : '아직 보낸 요청이 없어요.'));
}

// 그룹이 많으면 3개만 보여 주고, 나머지는 더보기를 눌렀을 때 보여 준다.
const SHOWN = 3;
function drawGroups(lines) {
  const rest = lines.slice(SHOWN);
  const show = (open) => {
    rest.forEach((line) => { line.hidden = !open; });
    more.textContent = open ? '접기' : `더보기 (${rest.length}개)`;
    more.setAttribute('aria-expanded', String(open));
  };
  const more = h('button', { type: 'button', class: 'button light', onclick: () => show(more.getAttribute('aria-expanded') !== 'true') });
  $('#groups').replaceChildren(...lines);
  if (!rest.length) return;
  show(false);
  $('#groups').append(more);
}

// 교사: 그룹마다 학생별 진도, 마지막 수업의 피드백을 썼는지
function drawTeacher(groups, progress, { children, feedbacks }) {
  $('#groups-link').href = '/groups';
  $('#groups-link h2').textContent = '수업 그룹';
  drawGroups(progress.map((group) => h('div', { class: 'group-line' },
    h('div', { class: 'row' }, dot(group.color), h('a', { class: 'grow clip plain', href: `/progress?groupId=${group.groupId}` }, h('strong', {}, group.name)),
      h('span', { class: 'sub' }, timeText(groups.find((g) => g.id === group.groupId).times))),
    group.students.length ? group.students.map((student) => percentRow(student.name, { ...group, students: [student] }, group.color))
      : h('p', { class: 'sub' }, '아직 참여한 학생이 없어요.'))));
  const wait = (child) => child.requested || (child.lessonDate && !child.written);
  const lines = [...children].sort((a, b) => wait(b) - wait(a) || b.requested - a.requested).slice(0, 7);
  $('#last-card').replaceChildren(cardLink('피드백', '/feedback'), h('div', { class: 'list' }, lines.map((child) => {
    const last = feedbacks.find((f) => f.studentId === child.studentId && f.groupId === child.groupId);
    return line(child.student, wait(child) && child.lessonDate ? `${dateText(child.lessonDate)} 수업` : last?.title ?? '아직 수업 전',
      child.requested ? badge('요청 받음', 'warn') : wait(child) ? badge('피드백 전', 'line') : child.written || last ? badge('피드백 완료', 'ok') : null,
      `/feedback?groupId=${child.groupId}&studentId=${child.studentId}`);
  })));
  if (!children.length) $('#last-card').append(h('p', { class: 'sub' }, '아직 참여한 학생이 없어요.'));
}

// 학생과 학부모: 진도율과 지금 배우는 단원, 지난 수업(학생) 또는 피드백(학부모)
function drawFamily(groups, progress, feedback, past) {
  const cards = progress.flatMap((group) => group.students.map((student) => ({ ...group, students: [student] })));
  const many = new Set(cards.map((card) => card.students[0].id)).size > 1;
  drawGroups(cards.map((card) => {
    const { percent, count, total, current } = progressOf(card);
    return h('div', { class: 'group-line' },
      h('div', { class: 'row' }, dot(card.color), h('strong', { class: 'grow' }, many ? `${card.students[0].name} · ${card.name}` : card.name),
        h('span', { class: 'sub' }, `${groups.find((g) => g.id === card.groupId).teacher} 선생님`)),
      h('div', { class: 'row' }, h('strong', { class: 'percent' }, `${percent}%`), h('span', { class: 'sub' }, total ? `${total}단원 중 ${count}단원` : '아직 단원이 없어요')),
      progressBar(percent, card.color),
      current ? h('div', { class: 'row' }, h('span', { class: 'grow' }, current.title), badge('진행 중', 'info')) : null);
  }));
  const tile = (title, date, text, href) => h('a', { class: 'tile plain', href },
    h('div', { class: 'row' }, h('strong', { class: 'grow clip' }, title), h('span', { class: 'sub' }, dateText(date))), h('p', { class: 'sub clip' }, text));
  const tiles = feedback ? feedback.feedbacks.slice(0, 3).map((f) => tile(f.title, f.date, f.body, '/feedback'))
    : past.filter((lesson) => lesson.ended && lesson.sharedNote).reverse().slice(0, 3)
      .map((lesson) => tile(lesson.name, lesson.date, lesson.sharedNote, `/lesson?id=${lesson.id}`));
  $('#last-card').replaceChildren(feedback ? cardLink('피드백', '/feedback') : h('h2', {}, '지난 수업'),
    tiles.length ? h('div', { class: 'stack small' }, tiles) : h('p', { class: 'sub' }, feedback ? '아직 받은 피드백이 없어요.' : '최근 한 달 동안 선생님이 쓴 수업 내용이 없어요.'));
}

// Google 캘린더가 연결되지 않았거나 대상 캘린더를 아직 고르지 않았을 때 안내한다.
function showCalendarLink(calendar) {
  const box = $('#home-google-sync');
  if (!calendar?.configured || (calendar.connected && calendar.status === 'connected' && calendar.calendarSelected)) return;
  box.hidden = false;
  if (calendar.connected && calendar.status === 'connected' && !calendar.calendarSelected) {
    box.replaceChildren(
      h('span', { class: 'badge warn' }, '캘린더 선택 필요'),
      h('span', { class: 'grow sub' }, 'Google 계정이 연결됐어요. 동기화할 대상 캘린더를 먼저 선택해 주세요.'),
      h('a', { class: 'button', href: '/calendar' }, '대상 캘린더 선택'),
    );
  } else if (calendar.status === 'reconnect_needed') {
    box.replaceChildren(h('span', { class: 'badge warn' }, '재연결 필요'), h('span', { class: 'grow sub' }, 'Google 캘린더 연결이 만료됐어요.'),
      h('a', { class: 'button', href: '/auth/google/calendar' }, '다시 연결'));
  }
}

run(null, async () => {
  const me = await startPage('홈');
  const teacher = me.role === 'teacher';
  const title = { teacher: ' 선생님', student: ' 학생', parent: '님' }[me.role];
  $('h1').textContent = `안녕하세요, ${me.name}${title}`;

  const from = firstDay(today());
  const [groups, all, requests, progress, homeworks, feedback, past, calendar, archived] = await Promise.all([
    api('GET', '/groups'), api('GET', `/lessons?from=${from}&to=${addDays(from, 60)}`), api('GET', '/requests'),
    api('GET', '/progress'), api('GET', '/homeworks'),
    me.role === 'student' ? null : api('GET', '/feedbacks'),
    me.role === 'student' ? api('GET', `/lessons?from=${addDays(today(), -30)}&to=${today()}`) : null,
    api('GET', '/calendar/status').catch(() => null),
    teacher ? [] : api('GET', '/groups/archived'), // 교사는 그룹 편집에서 본다
  ]);
  showCalendarLink(calendar);
  syncIfOld(calendar).then((changed) => { if (changed) location.reload(); });
  const lessons = all.filter((lesson) => lesson.status !== 'canceled');
  const coming = lessons.filter((lesson) => !lesson.ended);
  const todays = lessons.filter((lesson) => lesson.date === today());
  const waiting = requests.filter((request) => request.canAnswer);

  $('#summary').append(todays.length ? `오늘은 수업이 ${todays.length}개 있어요. ` : '오늘은 수업이 없어요. ');
  if (waiting.length) $('#summary').append(h('a', { href: teacher ? '/requests' : '/request' }, `답할 ${teacher ? '요청' : '제안'}이 ${waiting.length}개 있어요.`));

  $('#month').replaceChildren(...smallMonth(lessons));
  $('#next').replaceChildren(...coming.slice(0, 2).map((lesson, i) => lessonTile(i ? '그다음 수업' : '바로 다음 수업', lesson, i === 0)));
  if (!coming.length) $('#next').append(h('p', { class: 'sub' }, '다가오는 수업이 없어요.'));

  if (archived.length) {
    $('#archived').hidden = false;
    $('#archived').replaceChildren(archivedList(archived));
  }

  if (!groups.length) {
    $('#groups').append(
      h('p', { class: 'sub' }, teacher ? '아직 수업 그룹이 없어요. 그룹을 만들고 학생을 초대해 보세요.' : archived.length ? '지금 참여 중인 수업이 없어요.' : '아직 참여한 수업이 없어요.'),
      h('a', { class: 'button big', href: teacher ? '/group-new' : '/invite' }, teacher ? '그룹 만들기' : '초대 코드 입력'),
    );
    return;
  }
  $('#bottom').hidden = false;
  drawRequests(requests, teacher);
  drawHomeworks(homeworks, me.role);
  if (teacher) drawTeacher(groups, progress, feedback);
  else drawFamily(groups, progress, feedback, past);
});
