// 일정 조율 (교사). 받은 요청은 시간을 확인해 승인하거나 거절한다. 내가 먼저 제안하는 화면은 /request 다.
import { api, dot, h, run, saveOrAsk, startPage } from '../common/common.js';
import { dateText, toMinutes } from '../common/dates.js';
import { renderMiniMap } from '../common/map.js';
import { askReject, changeText, compareBars, drawSlots, loadAvailability, placeButton, requestTile, scheduleBox, senderText, sentTile, statusBadge } from './schedule.js';

const $ = (selector) => document.querySelector(selector);
let current; // 지금 보고 있는 요청
let loading = 0;

async function load() {
  const requests = await api('GET', '/requests');
  const pending = requests.filter((r) => r.canAnswer);
  const sent = requests.filter((r) => r.mine && r.status === 'pending');
  const done = requests.filter((r) => r.status !== 'pending').slice(0, 10);

  $('#count').textContent = `받은 요청 ${pending.length}개`;
  $('#history-card').hidden = !done.length;
  $('#history').replaceChildren(...done.map((request) => requestTile(request, senderText(request))));
  $('#sent-card').hidden = !sent.length;
  $('#sent').replaceChildren(...sent.map((request) => sentTile(request, load)));
  if (!pending.length) $('#pending').replaceChildren(h('p', { class: 'sub' }, '답할 요청이 없어요.'));
  if (!pending.length) {
    $('#detail').replaceChildren(h('h2', {}, '먼저 일정을 조율해 보세요'),
      h('p', {}, '바꾸고 싶은 수업과 시간을 골라 보내면 학생이나 학부모가 답해요. 모두 동의하면 일정이 바뀌어요.'),
      h('a', { class: 'button', href: '/request' }, '일정 조율하기'));
  }
  $('#slot-card').hidden = !pending.length;
  if (pending.length) await select(pending, pending[0]);
}

async function select(pending, request) {
  current = request;
  const mine = ++loading;
  $('#pending').replaceChildren(...pending.map((item) => h('button', {
    type: 'button', class: 'tile pick', 'aria-pressed': String(item === request),
    onclick: () => { if (item !== current) run(null, () => select(pending, item)); },
  }, h('span', { class: 'row' }, h('strong', { class: 'grow' }, item.who), statusBadge(item.status)),
  h('span', { class: 'row' }, dot(item.color), item.name), changeText(item))));
  $('#slots').replaceChildren();
  $('#detail').replaceChildren(h('h2', {}, `${request.who}의 요청`));

  const { date, start, end } = request.new;
  const result = await loadAvailability({
    groupId: request.groupId, lessonId: request.lessonId, date, minutes: toMinutes(end) - toMinutes(start),
  });
  if (mine !== loading) return;
  $('#slot-date').textContent = dateText(date);
  draw(request, result, { start, end });
}

function draw(request, result, selected) {
  const { date, start, place, placeInfo } = request.new;
  drawSlots($('#slots'), result.slots, selected, (slot) => draw(request, result, slot),
    selected.start === start ? '요청한 시간' : '선택함');
  const mapTarget = placeInfo?.type === 'offline' ? placeInfo : null;
  $('#detail').replaceChildren(
    h('h2', {}, `${request.who}의 요청`),
    h('div', { class: 'two' },
      scheduleBox('지금 일정', request.old, request.old.place),
      scheduleBox('바꿀 일정', { date, ...selected }, place, true)),
    request.reason ? h('p', { class: 'note' }, request.reason) : '',
    mapTarget ? renderMiniMap(mapTarget, { height: 180 }) : null,
    h('h3', {}, `${dateText(date)} 일정 비교`),
    compareBars(result, selected),
    h('div', { class: 'row wrap end' },
      mapTarget ? placeButton(mapTarget) : null,
      h('button', { type: 'button', class: 'button light', onclick: () => askReject(request, load) }, '거절'),
      h('button', {
        type: 'button', class: 'button',
        onclick: (event) => run(event.currentTarget, () => saveOrAsk(
          (force) => api('POST', `/requests/${request.id}/approve`, { date, ...selected, force }), load)),
      }, '승인하기')));
}

run(null, async () => {
  await startPage('일정 조율', { only: ['teacher'] });
  await load();
});
