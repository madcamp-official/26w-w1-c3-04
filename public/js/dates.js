// 날짜 계산. 날짜는 항상 '2027-01-14' 모양의 글자로 다룬다. 시간대는 한국이다.
import { DAYS } from './common.js';

const parse = (date) => new Date(`${date}T00:00:00Z`);
const format = (value) => value.toISOString().slice(0, 10);

export const today = () => new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Seoul' });
export const isDate = (date) => /^20\d\d-\d\d-\d\d$/.test(date) && !Number.isNaN(parse(date).getTime());

export function addDays(date, days) {
  const value = parse(date);
  value.setUTCDate(value.getUTCDate() + days);
  return format(value);
}

// 월요일 1 ~ 일요일 7
export const weekday = (date) => parse(date).getUTCDay() || 7;
export const monday = (date) => addDays(date, 1 - weekday(date));
export const dayNumber = (date) => Number(date.slice(8));

export const firstDay = (date) => `${date.slice(0, 8)}01`;
export const nextMonth = (date) => firstDay(addDays(firstDay(date), 31));
export const lastDay = (date) => addDays(nextMonth(date), -1);
export const monthText = (date) => `${date.slice(0, 4)}년 ${Number(date.slice(5, 7))}월`;

// '1월 14일 (목)'
export const dateText = (date) => `${Number(date.slice(5, 7))}월 ${dayNumber(date)}일 (${DAYS[weekday(date) - 1]})`;
export const nearText = (date) => (date === today() ? '오늘' : date === addDays(today(), 1) ? '내일' : dateText(date));

// '17:30' -> 1050, 1050 -> '17:30'
export const toMinutes = (time) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3));
export const toTime = (minutes) => `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;
