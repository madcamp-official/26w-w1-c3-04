// 일정 화면들이 함께 쓰는 조각: 시간 비교 막대, 가능한 시간 목록, 장소 칸, 요청 카드.
import { api, ask, dot, h, run } from '../common/common.js';
import { dateText, toMinutes } from '../common/dates.js';
import { createPlaceSearch, mapDirectionsUrl } from '../common/map.js';

export const timeRange = ({ start, end }) => `${start} – ${end}`;
export const mapLink = (place) => mapDirectionsUrl(place);

export const field = (label, props) => h('label', { class: 'field' }, label, h('input', props));

// 장소로 가는 버튼. 온라인 수업은 입장 링크, 대면 수업은 네이버 지도 검색
export function placeButton(place) {
  const href = place?.type === 'online' ? place.onlineUrl : place && mapLink(place);
  if (!href) return null;
  return h('a', { class: 'button light grow', href, target: '_blank', rel: 'noopener' }, place.type === 'online' ? '수업 입장' : '길찾기');
}

export const loadAvailability = ({ groupId, date, minutes, lessonId }) =>
  api('GET', `/lessons/availability?${new URLSearchParams({ groupId, date, minutes, ...(lessonId && { lessonId }) })}`);

// 누가 언제 바쁜지 막대로 비교한다. selected는 지금 고른 시간이다.
export function compareBars({ open, close, people, slots }, selected) {
  const from = toMinutes(open);
  const length = toMinutes(close) - from;
  const bar = (time, kind, text) => {
    const start = Math.max(toMinutes(time.start) - from, 0);
    const end = Math.min(toMinutes(time.end) - from, length);
    if (end <= start) return null;
    const block = h('span', { class: `bar ${kind}`, title: timeRange(time) }, text);
    block.style.left = `${(start / length) * 100}%`;
    block.style.width = `${((end - start) / length) * 100}%`;
    return block;
  };
  const line = (name, bars, kind = '') => h('div', { class: `compare-row ${kind}` }, h('span', { class: 'name' }, name), h('div', { class: 'track' }, bars));

  const hours = h('div', { class: 'track hours' }, [0, 180, 360, 540, 720].map((minute) => {
    const label = h('span', {}, `${(from + minute) / 60}시`);
    label.style.left = `${(minute / length) * 100}%`;
    return label;
  }));
  return h('div', { class: 'compare' },
    h('div', { class: 'compare-row' }, h('span'), hours),
    people.map((person) => line(person.name, person.busy.map((time) => bar(time, 'busy', '바쁨')))),
    line('함께 가능', [
      ...slots.map((time) => bar(time, 'free', '')),
      selected && bar(selected, 'selected', selected.start),
    ], 'together'));
}

// box 안에 시간 목록을 그린다. 하나를 고르면 onpick(slot)을 부른다.
export function drawSlots(box, slots, selected, onpick, selectedText = '선택함') {
  const same = (slot) => selected && slot.start === selected.start && slot.end === selected.end;
  const all = selected && !slots.some(same) ? [{ ...selected, outside: true }, ...slots] : slots;
  if (!all.length) {
    box.replaceChildren(h('p', { class: 'sub' }, '이 날은 모두 가능한 시간이 없어요. 다른 날을 골라 보세요.'));
    return;
  }
  const focused = box.contains(document.activeElement);
  box.replaceChildren(...all.map((slot) => h('label', { class: 'slot' },
    h('input', { type: 'radio', name: 'slot', checked: same(slot), onchange: () => onpick(slot) }),
    h('span', { class: 'grow' }, timeRange(slot)),
    h('span', { class: 'sub' }, slot.outside ? '가능 시간 밖' : same(slot) ? selectedText : '모두 가능'))));

  // 고른 시간이 목록 안에서 보이게 하고, 키보드로 고르던 중이면 이어서 고를 수 있게 한다.
  const checked = box.querySelector(':checked');
  if (!checked) return;
  const row = checked.parentElement;
  const top = row.getBoundingClientRect().top - box.getBoundingClientRect().top;
  if (top < 0 || top + row.offsetHeight > box.clientHeight) box.scrollTop += top - row.offsetHeight;
  if (focused) checked.focus({ preventScroll: true });
}

// 교사가 쓰는 장소 입력 칸. 비워 두면 장소 미정이다.
export function placeFields(place) {
  const online = place?.type === 'online';
  const nameInput = h('input', { name: 'placeName', value: place?.name ?? '', placeholder: '한빛 스터디카페 2층', maxlength: 80 });
  const search = createPlaceSearch(nameInput, { initialPlace: online ? null : place });
  const link = field('수업 링크 (선택)', { name: 'onlineUrl', type: 'url', placeholder: 'https://', value: place?.onlineUrl ?? '', maxlength: 500 });
  const guide = field('찾아오는 길 (선택)', { name: 'guide', value: place?.guide ?? '', placeholder: '입구에서 왼쪽, 4인실', maxlength: 200 });
  const show = (isOnline) => {
    link.hidden = !isOnline;
    guide.hidden = isOnline;
    search.setVisible(!isOnline);
  };
  show(online);
  const choice = (value, label, checked) => h('label', {},
    h('input', { type: 'radio', name: 'placeType', value, checked, onchange: () => show(value === 'online') }), h('span', {}, label));
  return [
    h('fieldset', {}, h('legend', {}, '장소'), h('div', { class: 'choices' },
      choice('offline', '오프라인', !online), choice('online', '온라인', online))),
    h('div', { class: 'field' }, h('span', {}, '장소 이름'), search.element),
    link, guide,
  ];
}

export function readPlaceFields(form) {
  const data = Object.fromEntries(new FormData(form));
  const online = data.placeType === 'online';
  const name = data.placeName.trim() || (online ? '온라인' : '');
  if (!name) return null;
  return {
    type: data.placeType,
    name,
    address: online ? null : (data.placeAddress || null),
    lat: online || !data.placeLat ? null : Number(data.placeLat),
    lng: online || !data.placeLng ? null : Number(data.placeLng),
    onlineUrl: data.onlineUrl,
    guide: data.guide,
  };
}

const STATUS = { pending: ['승인 대기', 'wait'], approved: ['승인됨', 'ok'], rejected: ['거절됨', 'no'], canceled: ['취소함', ''] };
export const statusBadge = (status) => h('span', { class: `badge ${STATUS[status][1]}` }, STATUS[status][0]);

// '1월 14일 (목) 17:00 → 1월 15일 (금) 17:00'
export const changeText = (request) => [
  h('p', {}, h('span', { class: 'sub' }, `${dateText(request.old.date)} ${request.old.start} → `),
    h('strong', {}, `${dateText(request.new.date)} ${request.new.start}`)),
  request.old.place !== request.new.place
    ? h('p', { class: 'sub' }, `장소: ${request.old.place ?? '미정'} → ${request.new.place ?? '미정'}`) : null,
];

// 이 요청을 누가 보냈는지. 교사의 것은 제안, 학생과 학부모의 것은 요청이라고 부른다.
export const senderText = (request) => (request.fromTeacher ? (request.mine ? '내 제안' : '선생님의 제안') : request.mine ? '내 요청' : request.who);

// 보낸 요청이나 지난 요청 한 건. 다른 내용은 children으로 덧붙인다.
export const requestTile = (request, who, ...children) => h('div', { class: 'tile' },
  h('div', { class: 'row' }, h('strong', { class: 'grow' }, who), statusBadge(request.status)),
  h('div', { class: 'row' }, dot(request.color), request.name),
  changeText(request),
  request.fromTeacher && request.status === 'pending' && request.students > 1
    ? h('p', { class: 'sub' }, `학생 ${request.students}명 중 ${request.agreed}명이 동의했어요.`) : null,
  request.rejectReason ? h('p', {}, `답: ${request.rejectReason}`) : null, ...children);

// 내가 보낸 요청이나 제안. 답이 오기 전이면 취소할 수 있다.
export const sentTile = (request, reload) => requestTile(request, senderText(request),
  request.mine && request.status === 'pending' ? h('button', {
    type: 'button', class: 'button light',
    onclick: (event) => run(event.currentTarget, async () => {
      await api('POST', `/requests/${request.id}/cancel`);
      await reload();
    }),
  }, request.fromTeacher ? '제안 취소' : '요청 취소') : null);

// 거절할 때 이유를 물어본다.
export function askReject(request, reload) {
  const reason = h('textarea', { rows: 3, maxlength: 300, placeholder: '그날은 다른 일정이 있어요.' });
  ask(`${request.fromTeacher ? '제안' : '요청'}을 거절할까요?`, '수업은 지금 일정 그대로 남아요.', [['거절하기', async () => {
    await api('POST', `/requests/${request.id}/reject`, { reason: reason.value });
    await reload();
  }]], [h('label', { class: 'field' }, '이유 (선택, 보낸 사람에게 보여요)', reason)]);
}

// 지금 일정과 바꿀 일정을 나란히 보여 준다.
export const scheduleBox = (label, time, place, selected) => h('div', { class: `tile ${selected ? 'selected' : ''}` },
  h('p', { class: 'sub' }, label),
  time ? [h('strong', {}, dateText(time.date)), h('p', {}, timeRange(time))] : h('strong', {}, '시간을 골라 주세요'),
  h('p', { class: 'sub' }, place || '장소 미정'));
