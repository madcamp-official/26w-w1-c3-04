// 일정 조율 (교사). 받은 요청을 고르고, 시간을 확인해 승인하거나 거절한다.
import { api, ask, dot, h, run, saveOrAsk, startPage } from './common.js';
import { dateText, toMinutes } from './dates.js';
import { changeText, compareBars, drawSlots, loadAvailability, requestTile, scheduleBox, statusBadge } from './schedule.js';

const $ = (selector) => document.querySelector(selector);
let current; // 지금 보고 있는 요청
let loading = 0;

async function load() {
  const requests = await api('GET', '/requests');
  const pending = requests.filter((r) => r.status === 'pending');
  const done = requests.filter((r) => r.status !== 'pending').slice(0, 10);

  $('#count').textContent = `받은 요청 ${pending.length}개`;
  $('#history-card').hidden = !done.length;
  $('#history').replaceChildren(...done.map((request) => requestTile(request, request.who)));
  if (!pending.length) $('#pending').replaceChildren(h('p', { class: 'sub' }, '답할 요청이 없어요.'));
  $('#detail').hidden = !pending.length;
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
  const { date, start, place } = request.new;
  drawSlots($('#slots'), result.slots, selected, (slot) => draw(request, result, slot),
    selected.start === start ? '요청한 시간' : '선택함');
  $('#detail').replaceChildren(
    h('h2', {}, `${request.who}의 요청`),
    h('div', { class: 'two' },
      scheduleBox('지금 일정', request.old, request.old.place),
      scheduleBox('바꿀 일정', { date, ...selected }, place, true)),
    request.reason ? h('p', { class: 'note' }, request.reason) : null,
    h('h3', {}, `${dateText(date)} 일정 비교`),
    compareBars(result, selected),
    h('div', { class: 'row wrap end' },
      h('button', { type: 'button', class: 'button light', onclick: () => reject(request) }, '거절'),
      h('button', {
        type: 'button', class: 'button',
        onclick: (event) => run(event.currentTarget, () => saveOrAsk(
          (force) => api('POST', `/requests/${request.id}/approve`, { date, ...selected, force }), load)),
      }, '승인하기')));
}

function reject(request) {
  const reason = h('textarea', { rows: 3, maxlength: 300, placeholder: '그날은 다른 일정이 있어요.' });
  ask('요청을 거절할까요?', '수업은 지금 일정 그대로 남아요.', [['거절하기', async () => {
    await api('POST', `/requests/${request.id}/reject`, { reason: reason.value });
    await load();
  }]], [h('label', { class: 'field' }, '이유 (선택, 보낸 사람에게 보여요)', reason)]);
}

run(null, async () => {
  await startPage('일정 조율', { only: ['teacher'] });
  await load();
});
