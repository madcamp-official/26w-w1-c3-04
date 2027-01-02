// 색 계산. 색은 항상 '#2563EB' 모양의 글자로 다룬다.

// '#2563EB' -> [37, 99, 235]
export const toRgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
export const toHex = (rgb) => `#${rgb.map((value) => Math.round(value).toString(16).padStart(2, '0')).join('')}`.toUpperCase();

// 색 위에 쓸 글자색. 흰색과 검정 중 더 잘 보이는 것을 고른다.
export function textOn(hex) {
  const [r, g, b] = toRgb(hex).map((value) => (value / 255 <= 0.04045 ? value / 255 / 12.92 : ((value / 255 + 0.055) / 1.055) ** 2.4));
  const light = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  return 1.05 / (light + 0.05) >= (light + 0.05) / 0.06 ? '#FFFFFF' : '#17181A';
}
