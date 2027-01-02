// 화면에서 보낸 값이 올바른지 확인하는 공통 함수.
import { UserError } from './errors.js';

export const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;

// 꼭 있어야 하는 글자 칸
export function text(value, label, max) {
  const result = optionalText(value, label, max);
  if (!result) throw new UserError(400, `${label} 칸을 채워 주세요.`);
  return result;
}

// 비워 둘 수 있는 글자 칸. 비어 있으면 null
export function optionalText(value, label, max) {
  const result = typeof value === 'string' ? value.trim() : '';
  if (result.length > max) throw new UserError(400, `${label}은(는) ${max}자까지 쓸 수 있어요.`);
  return result || null;
}

// 데이터베이스 번호. 숫자가 아니면 없는 것과 똑같이 답한다.
export function readId(value, missing) {
  if (!/^\d{1,18}$/.test(String(value))) throw new UserError(404, missing);
  return String(value);
}

function optionalCoord(value, min, max) {
  if (value === null || value === undefined || value === '') return null;
  const num = Number(value);
  if (!Number.isFinite(num) || num < min || num > max) throw new UserError(400, '지도 좌표가 올바르지 않아요.');
  return Math.round(num * 1e6) / 1e6;
}

// 장소는 비워 둘 수 있다.
export function readPlace(place, label = '장소 이름') {
  const name = optionalText(place?.name, label, 80);
  if (!name) return null;
  const online = place.type === 'online';
  const url = online ? optionalText(place.onlineUrl, '수업 링크', 500) : null;
  if (url && !/^https?:\/\//.test(url)) throw new UserError(400, '수업 링크는 https:// 로 시작해야 해요.');
  const lat = online ? null : optionalCoord(place.lat, -90, 90);
  const lng = online ? null : optionalCoord(place.lng, -180, 180);
  return {
    type: online ? 'online' : 'offline',
    name,
    address: online ? null : optionalText(place.address, '주소', 200),
    lat: lat !== null && lng !== null ? lat : null,
    lng: lat !== null && lng !== null ? lng : null,
    onlineUrl: url,
    guide: online ? null : optionalText(place.guide, '찾아오는 길', 200),
  };
}

// 날짜가 진짜 있는 날인지 확인한다. 2027-02-30 같은 날은 받지 않는다.
export function readDate(value) {
  const date = /^20\d\d-\d\d-\d\d$/.test(value) ? new Date(`${value}T00:00:00Z`) : null;
  if (!date || Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== value) {
    throw new UserError(400, '날짜를 확인해 주세요.');
  }
  return value;
}

// 한국 시간의 날짜와 시각을 컴퓨터가 쓰는 시각으로 바꾼다.
export const koreaTime = (date, time) => new Date(`${date}T${time}:00+09:00`);

// { date: '2027-01-20', start: '16:00', end: '17:30' } -> { start: 시각, end: 시각 }
export function readPeriod(body) {
  const date = readDate(body?.date);
  if (!TIME.test(body.start) || !TIME.test(body.end)) throw new UserError(400, '수업 시간을 확인해 주세요.');
  const period = { start: koreaTime(date, body.start), end: koreaTime(date, body.end) };
  if (period.end - period.start < 30 * 60 * 1000) throw new UserError(400, '수업은 30분 이상이어야 해요.');
  return period;
}
