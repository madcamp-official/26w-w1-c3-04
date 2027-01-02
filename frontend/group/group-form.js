// 그룹 만들기와 편집 화면이 함께 쓰는 입력 칸.
import { DAYS, h, SCHOOL_LEVELS } from '../common/common.js';

// 팔레트. 서버(backend/group/groups.js)와 같아야 한다.
const COLORS = {
  '#2563EB': '파랑', '#047857': '초록', '#7C3AED': '보라', '#C2410C': '주황', '#DC2626': '빨강', '#DB2777': '분홍',
  '#0D9488': '청록', '#CA8A04': '노랑', '#65A30D': '연두', '#1E3A8A': '남색', '#A21CAF': '자주', '#78350F': '갈색',
};

const field = (label, props) => h('label', { class: 'field' }, label, h('input', props));

function timeRow(time) {
  const row = h('div', { class: 'row time-row' },
    h('select', { 'aria-label': '요일' }, DAYS.map((day, i) => h('option', { value: i + 1, selected: time.weekday === i + 1 }, `${day}요일`))),
    h('input', { type: 'time', 'aria-label': '시작 시간', value: time.start, required: true, class: 'grow' }),
    h('span', { class: 'dash' }, '–'),
    h('input', { type: 'time', 'aria-label': '끝나는 시간', value: time.end, required: true, class: 'grow' }),
    h('button', {
      type: 'button', class: 'button light', 'aria-label': '이 시간 삭제',
      onclick() { if (row.parentElement.children.length > 1) row.remove(); }, // 하나는 남긴다
    }, '삭제'));
  return row;
}

// 색 고르기. 캘린더에서는 색으로만 수업을 구분하므로, 다른 그룹과 같은 색이면 알려 준다.
function palette(group, groups) {
  const ownerOf = (color) => groups.find((other) => other.id !== group?.id && other.color === color);
  const first = group?.color ?? Object.keys(COLORS).find((color) => !ownerOf(color)) ?? Object.keys(COLORS)[0];
  const picked = h('p', { class: 'sub', role: 'status' });
  const tell = (color) => {
    const owner = ownerOf(color);
    picked.textContent = `${COLORS[color]}${owner ? ` · ${owner.name} 그룹도 이 색을 써요. 캘린더에서 구분하기 어려워요.` : ''}`;
  };
  tell(first);
  return h('fieldset', {}, h('legend', {}, '캘린더에 표시할 색'), h('div', { class: 'colors' }, Object.entries(COLORS).map(([color, name]) =>
    h('label', { title: name },
      h('input', { type: 'radio', name: 'color', value: color, 'aria-label': name, checked: color === first, onchange: () => tell(color) }),
      h('span', { color })))), picked);
}

// groups는 내 모든 그룹. 이미 쓰고 있는 색을 알려 줄 때 쓴다.
export function groupFields(group, groups) {
  const times = h('div', { class: 'form' }, (group?.times ?? [{ weekday: 1, start: '17:00', end: '18:30' }]).map(timeRow));
  const online = group?.place?.type === 'online';
  const link = field('수업 링크 (선택)', { name: 'onlineUrl', type: 'url', placeholder: 'https://', value: group?.place?.onlineUrl ?? '' });
  link.hidden = !online;

  return [
    field('그룹 이름', { name: 'name', value: group?.name ?? '', placeholder: '고2 수학', maxlength: 40, required: true }),
    field('과목', { name: 'subject', value: group?.subject ?? '', placeholder: '수학', maxlength: 20, required: true }),
    h('fieldset', {}, h('legend', {}, '학교급'), h('div', { class: 'tabs' }, Object.entries(SCHOOL_LEVELS).map(([level, name]) =>
      h('label', {}, h('input', { type: 'radio', name: 'schoolLevel', value: level, required: true, checked: group?.schoolLevel === level }), h('span', {}, name))))),
    palette(group, groups),
    h('fieldset', {}, h('legend', {}, '수업 시간'), times,
      h('button', {
        type: 'button', class: 'button light',
        onclick() {
          const rows = readTimes(times);
          const last = rows.at(-1);
          times.append(timeRow({ ...last, weekday: (last.weekday % 7) + 1 }));
        },
      }, '시간 추가')),
    h('fieldset', {}, h('legend', {}, '기본 장소'), h('div', { class: 'row' },
      h('select', { name: 'placeType', 'aria-label': '수업 방식', onchange(event) { link.hidden = event.target.value !== 'online'; } },
        h('option', { value: 'offline' }, '대면'), h('option', { value: 'online', selected: online }, '온라인')),
      h('input', { name: 'placeName', class: 'grow', 'aria-label': '장소 이름', placeholder: '한빛 스터디카페 2층', value: group?.place?.name ?? '', maxlength: 80 }))),
    link,
  ];
}

const readTimes = (box) => [...box.querySelectorAll('.time-row')].map((row) => {
  const [day, start, end] = row.querySelectorAll('select, input');
  return { weekday: Number(day.value), start: start.value, end: end.value };
});

// 입력한 값을 서버가 받는 모양으로 바꾼다.
export function readGroupForm(form) {
  const data = Object.fromEntries(new FormData(form));
  const online = data.placeType === 'online';
  const name = data.placeName.trim() || (online ? '온라인' : '');
  return {
    name: data.name,
    subject: data.subject,
    color: data.color,
    schoolLevel: data.schoolLevel,
    times: readTimes(form),
    place: name ? { type: data.placeType, name, onlineUrl: online ? data.onlineUrl : null } : null,
  };
}
