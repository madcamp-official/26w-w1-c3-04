// 색 선택기. 바깥 고리에서 색상을, 안쪽 원에서 진하기와 밝기를 고른다. Hex와 RGB로 직접 적어도 된다.
import { toHex, toRgb } from '../common/colors.js';
import { h } from '../common/common.js';

// 새 그룹의 처음 색. 아직 쓰지 않은 색부터 쓴다.
const FIRST_COLORS = ['#2563EB', '#047857', '#7C3AED', '#C2410C', '#DC2626', '#DB2777', '#FACC15', '#4B5563'];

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

// 안쪽 원과 [진하기, 밝기] 사각형을 서로 바꾼다. 그냥 원으로 자르면 모서리의 선명한 색을 고를 수 없어서,
// 사각형을 원 모양으로 눌러 담는다. 값은 모두 -1~1이고 가운데가 0이다.
const toSquare = (u, v) => {
  const side = (a, b) => (Math.sqrt(Math.max(0, 2 + a * a - b * b + 2 * Math.SQRT2 * a)) - Math.sqrt(Math.max(0, 2 + a * a - b * b - 2 * Math.SQRT2 * a))) / 2;
  return [clamp(side(u, v) + 1, 2) - 1, clamp(side(v, u) + 1, 2) - 1];
};
const toCircle = (x, y) => [x * Math.sqrt(1 - (y * y) / 2), y * Math.sqrt(1 - (x * x) / 2)];

// 안쪽 원을 지금 색상으로 칠한다.
function paintDisc(canvas, hue) {
  const size = canvas.width;
  const context = canvas.getContext('2d');
  const image = context.createImageData(size, size);
  const base = toRgb(fromHsv({ hue, strong: 1, bright: 1 }));
  for (let row = 0; row < size; row += 1) {
    for (let column = 0; column < size; column += 1) {
      const [x, y] = toSquare(((column + 0.5) / size) * 2 - 1, ((row + 0.5) / size) * 2 - 1);
      const strong = (x + 1) / 2;
      const bright = (1 - y) / 2;
      const at = (row * size + column) * 4;
      for (let i = 0; i < 3; i += 1) image.data[at + i] = (255 + (base[i] - 255) * strong) * bright;
      image.data[at + 3] = 255;
    }
  }
  context.putImageData(image, 0, 0);
}

// 누르거나 끌면 가운데가 0, 가장자리가 1인 좌표로 알려 준다. 키보드 화살표로도 조금씩 움직인다.
function draggable(element, onmove, onstep) {
  const move = ({ clientX, clientY }) => {
    const box = element.getBoundingClientRect();
    onmove(((clientX - box.left) / box.width) * 2 - 1, ((clientY - box.top) / box.height) * 2 - 1);
  };
  element.addEventListener('pointerdown', (event) => {
    event.preventDefault();
    event.stopPropagation(); // 안쪽 원을 누를 때 바깥 고리는 움직이지 않는다
    element.focus({ focusVisible: false });
    element.setPointerCapture(event.pointerId);
    move(event);
  });
  element.addEventListener('pointermove', (event) => { if (element.hasPointerCapture(event.pointerId)) move(event); });
  element.addEventListener('keydown', (event) => {
    const step = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[event.key];
    if (!step) return;
    event.preventDefault();
    event.stopPropagation();
    onstep(...step);
  });
}

// 스포이트 아이콘
function dropperIcon() {
  const box = h('span', { class: 'dropper-icon', 'aria-hidden': 'true' });
  box.innerHTML = '<svg viewBox="0 0 24 24" class="icon"><path d="M14 6l4 4M12 8l4 4M13 9l-8 8-1 3 3-1 8-8M15 7l2.5-2.5a2 2 0 0 1 3 3L18 10"/></svg>';
  return box;
}

// 고른 색은 이름이 color인 칸에 담겨 폼과 함께 저장된다.
export function colorPicker(group, groups) {
  const others = groups.filter((other) => other.id !== group?.id);
  let hex = group?.color ?? FIRST_COLORS.find((color) => !others.some((other) => isClose(other.color, color))) ?? FIRST_COLORS[0];
  let hsv = toHsv(hex);
  let paintedHue = null;

  const value = h('input', { type: 'hidden', name: 'color' });
  const sample = h('span', { class: 'color-sample' });
  const sampleText = h('span', {});
  const warning = h('p', { class: 'sub' });
  const popupWarning = h('p', { class: 'sub color-warning', role: 'status' });

  const canvas = h('canvas', { width: 264, height: 264 });
  const discDot = h('span', { class: 'color-dot' });
  const disc = h('div', { class: 'color-disc', tabindex: 0, role: 'slider', 'aria-label': '진하기와 밝기', 'aria-valuemin': 0, 'aria-valuemax': 100 }, canvas, discDot);
  const hueDot = h('span', { class: 'color-dot hue' });
  const ring = h('div', { class: 'color-ring', tabindex: 0, role: 'slider', 'aria-label': '색상', 'aria-valuemin': 0, 'aria-valuemax': 360 }, hueDot);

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
  draggable(disc, (u, v) => {
    const far = Math.max(1, Math.hypot(u, v)); // 원 밖으로 끌면 가장자리에 머문다
    const [x, y] = toSquare(u / far, v / far);
    pickHsv({ strong: (x + 1) / 2, bright: (1 - y) / 2 });
  }, (x, y) => pickHsv({ strong: clamp(hsv.strong + x * 0.02, 1), bright: clamp(hsv.bright - y * 0.02, 1) }));
  // 오른쪽이 빨강이고 시계 반대 방향으로 돈다
  draggable(ring, (u, v) => pickHsv({ hue: ((Math.atan2(-v, u) * 180) / Math.PI + 360) % 360 }),
    (x, y) => pickHsv({ hue: (hsv.hue + (x - y) * 3 + 360) % 360 }));

  // 글자로 넣는 칸에서 Enter를 누르면 저장하지 않고 색만 바꾼다.
  const onkeydown = (event) => {
    if (event.key !== 'Enter') return;
    event.preventDefault();
    event.target.dispatchEvent(new Event('change'));
  };
  const hexInput = h('input', {
    maxlength: 7, spellcheck: 'false', autocomplete: 'off', 'aria-label': 'Hex 색 코드', onkeydown,
    onchange() {
      const typed = `#${hexInput.value.trim().replace(/^#/, '')}`;
      if (/^#[0-9a-f]{6}$/i.test(typed)) pickHex(typed);
      else draw(); // 잘못 쓰면 원래 색으로 되돌린다
    },
  });
  const channels = ['R', 'G', 'B'].map((name, i) => h('input', {
    inputmode: 'numeric', maxlength: 3, autocomplete: 'off', 'aria-label': `${name} 값`, onkeydown,
    onchange(event) {
      const rgb = toRgb(hex);
      rgb[i] = clamp(Math.round(Number(event.target.value) || 0), 255);
      pickHex(toHex(rgb));
    },
  }));
  // 화면에서 색을 집는 스포이트. 지원하는 브라우저(Chrome, Edge)에서만 보인다.
  const dropper = 'EyeDropper' in window ? h('button', {
    type: 'button', class: 'color-dropper', 'aria-label': '화면에서 색 가져오기', title: '화면에서 색 가져오기',
    async onclick() {
      try {
        pickHex((await new window.EyeDropper().open()).sRGBHex);
      } catch { /* 고르지 않고 취소했다 */ }
    },
  }, dropperIcon()) : null;

  function draw() {
    const close = others.find((other) => isClose(other.color, hex));
    value.value = hex;
    sample.style.background = hex;
    sampleText.textContent = hex;
    for (const line of [warning, popupWarning]) {
      line.textContent = close ? `${close.name} 그룹과 비슷한 색이에요.` : '';
      line.hidden = !close;
    }
    if (paintedHue !== hsv.hue) paintDisc(canvas, hsv.hue);
    paintedHue = hsv.hue;
    const [u, v] = toCircle(hsv.strong * 2 - 1, 1 - hsv.bright * 2);
    discDot.style.left = `${(u + 1) * 50}%`;
    discDot.style.top = `${(v + 1) * 50}%`;
    discDot.style.background = hex;
    disc.setAttribute('aria-valuenow', Math.round(hsv.bright * 100));
    disc.setAttribute('aria-valuetext', `진하기 ${Math.round(hsv.strong * 100)}%, 밝기 ${Math.round(hsv.bright * 100)}%`);
    const angle = (hsv.hue * Math.PI) / 180;
    hueDot.style.left = `${50 + 43 * Math.cos(angle)}%`; // 43%는 고리 두께의 한가운데
    hueDot.style.top = `${50 - 43 * Math.sin(angle)}%`;
    hueDot.style.background = hex;
    ring.setAttribute('aria-valuenow', Math.round(hsv.hue));
    hexInput.value = hex.slice(1);
    toRgb(hex).forEach((number, i) => { channels[i].value = number; });
  }

  const column = (label, input) => h('label', { class: 'color-column' }, input, h('span', { 'aria-hidden': 'true' }, label));
  const popup = h('div', { class: 'color-popup', role: 'group', 'aria-label': '색 선택', hidden: true },
    h('strong', {}, '색 선택'),
    h('div', { class: 'color-wheel' }, ring, disc),
    h('div', { class: 'color-values' }, column('#', hexInput), channels.map((input, i) => column('RGB'[i], input)), dropper),
    popupWarning);
  const toggle = h('button', { type: 'button', class: 'color-toggle', 'aria-expanded': 'false', onclick: () => show(popup.hidden) },
    sample, sampleText, h('span', { class: 'sub' }, '색 바꾸기'));
  const box = h('div', { class: 'color-box' }, toggle, popup);

  const closeOutside = (event) => { if (!box.contains(event.target)) show(false); };
  function show(open) {
    popup.hidden = !open;
    toggle.setAttribute('aria-expanded', String(open));
    if (open) {
      document.addEventListener('pointerdown', closeOutside);
      popup.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    } else document.removeEventListener('pointerdown', closeOutside);
  }
  box.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape' || popup.hidden) return;
    show(false);
    toggle.focus();
  });
  draw();

  return h('fieldset', {}, h('legend', {}, '캘린더에 표시할 색'), value, box, warning);
}
