// 일정 조율. 교사는 받은 요청에, 학생과 학부모는 선생님의 제안에 답한다. 내가 먼저 보내는 화면은 /request 다.
import { api, dot, h, run, saveOrAsk, startPage } from '../common/common.js';
import { dateText, toMinutes } from '../common/dates.js';
import { renderMiniMap } from '../common/map.js';
import { askReject, changeText, compareBars, drawSlots, loadAvailability, placeButton, requestTile, scheduleBox, senderText, sentTile, statusBadge } from './schedule.js';
import { createMyWeek } from './week.js';

const $ = (selector) => document.querySelector(selector);
const myWeek = createMyWeek($('#my-week'));
let teacher;
let current; // 지금 보고 있는 요청
let loading = 0;

const titleOf = (request) => (request.fromTeacher ? '선생님의 제안' : `${request.who}의 요청`);

// week: 요청을 기다리는 동안 미리 불러온 "나의 일정"
async function load(week = null) {
  const requests = await api('GET', '/requests');
  const pending = requests.filter((r) => r.canAnswer);
  // 나는 동의했고 다른 학생의 답을 기다리는 제안
  const agreed = requests.filter((r) => r.status === 'pending' && !r.canAnswer && r.fromTeacher && !r.mine);
  const sent = requests.filter((r) => r.status === 'pending' && !r.canAnswer && !agreed.includes(r));
  const done = requests.filter((r) => r.status !== 'pending').slice(0, 10);

  $('#count').textContent = `받은 ${teacher ? '요청' : '제안'} ${pending.length}개`;
  $('#pending').replaceChildren(pending.length ? '' : h('p', { class: 'sub' }, `답할 ${teacher ? '요청이' : '제안이'} 없어요.`));
  $('#agreed').hidden = !agreed.length;
  $('#agreed').replaceChildren(...agreed.map((request) => requestTile(request, senderText(request),
    h('p', { class: 'sub' }, '동의했어요. 다른 학생의 답을 기다리고 있어요.'))));
  $('#sent-card').hidden = !sent.length;
  $('#sent').replaceChildren(...sent.map((request) => sentTile(request, load)));
  $('#history-card').hidden = !done.length;
  $('#history').replaceChildren(...done.map((request) => requestTile(request, senderText(request))));
  $('#detail').hidden = !pending.length;
  $('#slot-card').hidden = !teacher || !pending.length; // 시간을 고쳐서 승인하는 것은 교사만 할 수 있다
  // 답할 것이 있으면 바꿀 날짜가 있는 주를 함께 보여 준다
  await Promise.all(pending.length ? [select(pending, pending[0])] : [week ?? myWeek.show()]);
}

async function select(pending, request) {
  current = request;
  const mine = ++loading;
  $('#pending').replaceChildren(...pending.map((item) => h('button', {
    type: 'button', class: 'tile pick', 'aria-pressed': String(item === request),
    onclick: () => { if (item !== current) run(null, () => select(pending, item)); },
  }, h('span', { class: 'row' }, h('strong', { class: 'grow' }, senderText(item)), statusBadge(item.status)),
  h('span', { class: 'row' }, dot(item.color), item.name), changeText(item))));
  $('#slots').replaceChildren();
  $('#detail').replaceChildren(h('h2', {}, titleOf(request)));

  const { date, start, end } = request.new;
  const [result] = await Promise.all([
    loadAvailability({ groupId: request.groupId, lessonId: request.lessonId, date, minutes: toMinutes(end) - toMinutes(start) }),
    myWeek.show(date),
  ]);
  if (mine !== loading) return;
  $('#slot-date').textContent = dateText(date);
  draw(request, result, { start, end });
}

function draw(request, result, selected) {
  const { date, start, place, placeInfo } = request.new;
  if (teacher) {
    drawSlots($('#slots'), result.slots, selected, (slot) => draw(request, result, slot),
      selected.start === start ? '요청한 시간' : '선택함');
  }
  const mapTarget = placeInfo?.type === 'offline' ? placeInfo : null;
  $('#detail').replaceChildren(
    h('h2', {}, titleOf(request)),
    h('div', { class: 'two' },
      scheduleBox('지금 일정', request.old, request.old.place),
      scheduleBox('바꿀 일정', { date, ...selected }, place, true)),
    request.reason ? h('p', { class: 'note' }, request.reason) : '',
    mapTarget ? renderMiniMap(mapTarget, { height: 180 }) : '',
    h('h3', {}, `${dateText(date)} 일정 비교`),
    compareBars(result, selected),
    h('div', { class: 'row wrap end' },
      mapTarget ? placeButton(mapTarget) : null,
      h('button', { type: 'button', class: 'button light', onclick: () => askReject(request, load) }, '거절'),
      h('button', {
        type: 'button', class: 'button',
        onclick: (event) => run(event.currentTarget, () => saveOrAsk(
          (force) => api('POST', `/requests/${request.id}/approve`, { date, ...selected, force }), load)),
      }, teacher ? '승인하기' : '동의하기')));
}

run(null, async () => {
  teacher = (await startPage('일정 조율')).role === 'teacher';
  if (teacher) $('#sent-title').textContent = '보낸 제안';
  const week = myWeek.show();
  week.catch(() => {}); // 이유는 아래의 load가 보여 준다
  await load(week);
});
