// 색 선택기. 색 영역, 색상 막대, Hex와 RGB 중 편한 방법으로 원하는 색을 고른다.
import { toHex, toRgb } from '../common/colors.js';
import { h } from '../common/common.js';

// 바로 고를 수 있는 색. 새 그룹은 아직 쓰지 않은 색부터 쓴다.
const PRESETS = ['#2563EB', '#047857', '#7C3AED', '#C2410C', '#DC2626', '#DB2777', '#FACC15', '#4B5563'];

const clamp = (value, max) => Math.min(max, Math.max(0, value));

// 색상(0~360), 진하기(0~1), 밝기(0~1)와 RGB를 서로 바꾼다.
function toHsv(hex) {
  const [r, g, b] = toRgb(hex).map((value) => value / 255);
  const max = Math.max(r, g, b);
  const size = max - Math.min(r, g, b);
  let hue = 0;
  if (size) hue = max === r ? ((g - b) / size + 6) % 6 : max === g ? (b - r) / size + 2 : (r - g) / size + 4;
  return { hue: hue * 60, strong: max ? size / max : 0, bright: max };
}
function fromHsv({ hue, strong, bright }) {
  const part = (n) => {
    const k = (n + hue / 60) % 6;
    return 255 * (bright - bright * strong * Math.max(0, Math.min(k, 4 - k, 1)));
  };
  return toHex([part(5), part(3), part(1)]);
}

// 눈으로 구분하기 어려울 만큼 가까운 색인지
const isClose = (a, b) => Math.hypot(...toRgb(a).map((value, i) => value - toRgb(b)[i])) < 48;

// 누르거나 끌면 그 자리를 0~1로 알려 준다. 키보드 화살표로도 조금씩 움직인다.
function draggable(element, onmove, onstep) {
  const move = ({ clientX, clientY }) => {
    const box = element.getBoundingClientRect();
    onmove(clamp((clientX - box.left) / box.width, 1), clamp((clientY - box.top) / box.height, 1));
  };
  element.addEventListener('pointerdown', (event) => {
    event.preventDefault();
    element.focus();
    element.setPointerCapture(event.pointerId);
    move(event);
  });
  element.addEventListener('pointermove', (event) => { if (element.hasPointerCapture(event.pointerId)) move(event); });
  element.addEventListener('keydown', (event) => {
    const step = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[event.key];
    if (!step) return;
    event.preventDefault();
    onstep(...step);
  });
}

// 고른 색은 이름이 color인 칸에 담겨 폼과 함께 저장된다.
export function colorPicker(group, groups) {
  const others = groups.filter((other) => other.id !== group?.id);
  let hex = group?.color ?? PRESETS.find((color) => !others.some((other) => isClose(other.color, color))) ?? PRESETS[0];
  let hsv = toHsv(hex);

  const value = h('input', { type: 'hidden', name: 'color' });
  const warning = h('p', { class: 'sub', role: 'status' });
  const sample = h('span', { class: 'color-sample' });
  const sampleText = h('span', {});
  const preview = h('span', { class: 'color-sample' });

  const areaDot = h('span', { class: 'color-dot' });
  const area = h('div', { class: 'color-area', tabindex: 0, role: 'slider', 'aria-label': '진하기와 밝기', 'aria-valuemin': 0, 'aria-valuemax': 100 }, areaDot);
  const hueDot = h('span', { class: 'color-dot' });
  const hueBar = h('div', { class: 'color-hue', tabindex: 0, role: 'slider', 'aria-label': '색상', 'aria-orientation': 'vertical', 'aria-valuemin': 0, 'aria-valuemax': 360 }, hueDot);

  const pickHex = (color) => {
    hex = color.toUpperCase();
    const next = toHsv(hex);
    // 회색이나 검정에는 색상 정보가 없어서, 쓰던 색상을 그대로 둔다
    hsv = { hue: next.strong && next.bright ? next.hue : hsv.hue, strong: next.bright ? next.strong : hsv.strong, bright: next.bright };
    draw();
  };
  const pickHsv = (change) => {
    hsv = { ...hsv, ...change };
    hex = fromHsv(hsv);
    draw();
  };
  draggable(area, (x, y) => pickHsv({ strong: x, bright: 1 - y }),
    (x, y) => pickHsv({ strong: clamp(hsv.strong + x * 0.02, 1), bright: clamp(hsv.bright - y * 0.02, 1) }));
  draggable(hueBar, (x, y) => pickHsv({ hue: 360 * (1 - y) }), (x, y) => pickHsv({ hue: clamp(hsv.hue + (x - y) * 3, 360) }));

  // 글자로 넣는 칸에서 Enter를 누르면 저장하지 않고 색만 바꾼다.
  const onkeydown = (event) => {
    if (event.key !== 'Enter') return;
    event.preventDefault();
    event.target.dispatchEvent(new Event('change'));
  };
  const hexInput = h('input', {
    'aria-label': 'Hex 색 코드', maxlength: 7, spellcheck: 'false', autocomplete: 'off', onkeydown,
    onchange() {
      const typed = `#${hexInput.value.trim().replace(/^#/, '')}`;
      if (/^#[0-9a-f]{6}$/i.test(typed)) pickHex(typed);
      else draw(); // 잘못 쓰면 원래 색으로 되돌린다
    },
  });
  const channels = ['R', 'G', 'B'].map((name, i) => {
    const pick = (event) => {
      const rgb = toRgb(hex);
      rgb[i] = clamp(Math.round(Number(event.target.value) || 0), 255);
      pickHex(toHex(rgb));
    };
    const number = h('input', { inputmode: 'numeric', maxlength: 3, autocomplete: 'off', 'aria-label': `${name} 값`, onkeydown, onchange: pick });
    const range = h('input', { type: 'range', min: 0, max: 255, 'aria-label': `${name} 막대`, class: `channel-${name}`, oninput: pick });
    return { number, range, row: h('div', { class: 'color-channel' }, h('span', { 'aria-hidden': 'true' }, name), number, range) };
  });
  const presets = PRESETS.map((color) => h('button', { type: 'button', color, 'aria-label': `${color} 고르기`, title: color, onclick: () => pickHex(color) }));

  function draw() {
    const close = others.find((other) => isClose(other.color, hex));
    value.value = hex;
    sample.style.background = hex;
    preview.style.background = hex;
    sampleText.textContent = hex;
    warning.textContent = close ? `${close.name} 그룹과 비슷한 색이에요.` : '';
    warning.hidden = !close;
    area.style.setProperty('--hue', `hsl(${hsv.hue} 100% 50%)`);
    areaDot.style.left = `${hsv.strong * 100}%`;
    areaDot.style.top = `${(1 - hsv.bright) * 100}%`;
    areaDot.style.background = hex;
    area.setAttribute('aria-valuenow', Math.round(hsv.bright * 100));
    area.setAttribute('aria-valuetext', `진하기 ${Math.round(hsv.strong * 100)}%, 밝기 ${Math.round(hsv.bright * 100)}%`);
    hueDot.style.top = `${(1 - hsv.hue / 360) * 100}%`;
    hueDot.style.background = `hsl(${hsv.hue} 100% 50%)`;
    hueBar.setAttribute('aria-valuenow', Math.round(hsv.hue));
    hexInput.value = hex;
    toRgb(hex).forEach((number, i) => {
      channels[i].number.value = number;
      channels[i].range.value = number;
    });
    presets.forEach((button, i) => button.setAttribute('aria-pressed', String(PRESETS[i] === hex)));
  }
  draw();

  const panel = h('div', { class: 'color-panel', hidden: true },
    h('div', { class: 'color-presets' }, presets),
    h('div', { class: 'color-main' }, area, hueBar),
    h('div', { class: 'color-hex' }, h('span', { 'aria-hidden': 'true' }, 'Hex'), hexInput, preview),
    channels.map((channel) => channel.row));
  const toggle = h('button', {
    type: 'button', class: 'color-toggle', 'aria-expanded': 'false',
    onclick() {
      panel.hidden = !panel.hidden;
      toggle.setAttribute('aria-expanded', String(!panel.hidden));
    },
  }, sample, sampleText, h('span', { class: 'sub' }, '색 바꾸기'));

  return h('fieldset', {}, h('legend', {}, '캘린더에 표시할 색'), value, toggle, warning, panel);
}
