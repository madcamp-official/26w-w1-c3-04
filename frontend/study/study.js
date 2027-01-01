// 과제와 진도 화면들이 함께 쓰는 조각: 상태 배지, 진도 계산, 파일 올리기.
import { api, h, progressBar } from '../common/common.js';
import { nearText } from '../common/dates.js';

const STATUS = { todo: ['미완료', ''], submitted: ['제출 완료', 'info'], redo: ['보완 필요', 'warn'], confirmed: ['확인 완료', 'ok'], late: ['지연', 'late'] };
export const badge = (label, kind = '') => h('span', { class: `badge ${kind}` }, label);

// 마감이 지났는데 아직 내지 않았으면 '지연'
export const statusOf = (homework, student) => (student.status === 'todo' && homework.past ? 'late' : student.status);
export const homeworkBadge = (homework, student) => badge(...STATUS[statusOf(homework, student)]);
// 여러 학생의 상태를 한 번씩만 보여 준다. 예: [제출 완료] [확인 완료]
export const homeworkBadges = (homework) => [...new Set(homework.students.map((s) => statusOf(homework, s)))].map((status) => badge(...STATUS[status]));

// 모든 학생을 확인했으면 지난 과제다. 학생이 없으면 마감으로 나눈다.
export const isFinished = (homework) => (homework.students.length ? homework.students.every((s) => s.status === 'confirmed') : homework.past);
export const byDue = (a, b) => `${a.date}${a.time}`.localeCompare(`${b.date}${b.time}`);

// 그룹이나 학생 한 명의 진도. current는 아직 끝내지 않은 첫 단원이다.
export function progressOf({ units, students }) {
  const isDone = (unit) => students.length > 0 && students.every((s) => s.done.includes(unit.id));
  const total = units.length * students.length;
  const done = students.reduce((sum, s) => sum + s.done.length, 0);
  return {
    percent: total ? Math.round((done / total) * 100) : 0,
    count: units.filter(isDone).length, total: units.length, isDone, current: units.find((unit) => !isDone(unit)),
  };
}

// 수업 상세의 진도 카드와 과제 카드
export function lessonCards(progress, homeworks, teacher) {
  const people = teacher || progress.students.length < 2 ? [progress] : progress.students.map((s) => ({ ...progress, students: [s] }));
  const open = homeworks.filter((homework) => homework.groupId === progress.groupId && !isFinished(homework)).sort(byDue).slice(0, 3);
  return [
    h('section', { class: 'card' }, cardLink('진도', `/progress?groupId=${progress.groupId}`),
      progress.units.length ? people.map((one) => {
        const { percent, count, total, current } = progressOf(one);
        return h('div', { class: 'stack small' },
          people.length > 1 ? h('strong', {}, one.students[0].name) : null,
          h('div', { class: 'row' }, h('strong', { class: 'grow' }, current ? `${progress.units.indexOf(current) + 1}. ${current.title}` : '모든 단원을 마쳤어요'),
            current ? badge('진행 중', 'info') : badge('완료', 'ok')),
          progressBar(percent, progress.color), h('p', { class: 'sub' }, `전체 ${total}단원 중 ${count}단원을 마쳤어요.`));
      }) : h('p', { class: 'sub' }, '아직 등록한 단원이 없어요.')),
    h('section', { class: 'card' }, cardLink('과제', '/homework'),
      open.length ? open.map((homework) => h('div', {},
        h('div', { class: 'row wrap' }, h('strong', { class: 'grow' }, homework.title), homeworkBadges(homework)),
        h('p', { class: 'sub' }, `${nearText(homework.date)}까지`))) : h('p', { class: 'sub' }, '진행 중인 과제가 없어요.')),
  ];
}

export const cardLink = (title, href) => h('a', { class: 'card-link', href }, h('h2', {}, title), h('span', { 'aria-hidden': 'true' }, '›'));

// 올린 파일을 보여 준다. 사진은 그림으로, 나머지는 이름으로
export const fileTile = ({ name, image, url }, ...extra) => h('div', { class: 'file' },
  h('a', { href: url, target: '_blank', rel: 'noopener' }, image ? h('img', { src: url, alt: name }) : h('span', {}, name)), ...extra);
export const showFiles = (files) => h('div', { class: 'files' }, files.map((file) => fileTile({ ...file, url: `/api/files/${file.id}` })));

const MAX_FILES = 5;
const MAX_SIZE = 10 * 1024 * 1024;
const TYPES = '.jpg,.jpeg,.png,.webp,.gif,.heic,.pdf,.hwp,.hwpx,.doc,.docx';

// 휴대폰 사진은 너무 커서 긴 쪽을 2000px로 줄인다. 줄일 수 없는 파일은 그대로 올린다.
async function shrink(file) {
  if (!/^image\/(jpeg|png|webp)$/.test(file.type) || file.size < 500 * 1024) return file;
  try {
    const image = await createImageBitmap(file);
    const scale = Math.min(1, 2000 / Math.max(image.width, image.height));
    const canvas = h('canvas', { width: Math.round(image.width * scale), height: Math.round(image.height * scale) });
    const context = canvas.getContext('2d');
    context.fillStyle = '#fff'; // 투명한 곳이 검게 나오지 않게 한다
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise((resolve) => { canvas.toBlob(resolve, 'image/jpeg', 0.85); });
    return blob && blob.size < file.size ? new File([blob], file.name.replace(/\.\w+$/, '.jpg'), { type: 'image/jpeg' }) : file;
  } catch {
    return file;
  }
}

// 파일을 고르는 칸. 고른 파일은 upload()를 부를 때 한꺼번에 올라간다.
export function filePicker(saved) {
  let files = saved.map((file) => ({ ...file, url: `/api/files/${file.id}` }));
  const message = h('p', { class: 'message', role: 'alert', hidden: true });
  const input = h('input', {
    type: 'file', multiple: true, accept: TYPES, 'aria-label': '파일 추가',
    async onchange() {
      const chosen = [...input.files];
      input.value = '';
      message.hidden = true;
      for (const original of chosen) {
        const file = await shrink(original);
        const problem = files.length >= MAX_FILES ? `파일은 ${MAX_FILES}개까지 올릴 수 있어요.`
          : file.size > MAX_SIZE ? `${file.name}은(는) 10MB가 넘어서 올릴 수 없어요.`
            : !TYPES.split(',').includes(`.${file.name.split('.').pop().toLowerCase()}`) ? '사진, PDF, 한글, 워드 파일만 올릴 수 있어요.' : null;
        if (problem) { message.textContent = problem; message.hidden = false; continue; }
        files.push({ file, name: file.name, image: /^image\/(jpeg|png|webp|gif)$/.test(file.type), url: URL.createObjectURL(file) });
      }
      draw();
    },
  });
  const add = h('label', { class: 'file add' }, input, h('span', {}, '＋ 파일 추가'));
  const list = h('div', { class: 'files' });
  const draw = () => {
    list.replaceChildren(...files.map((file) => fileTile(file, h('button', {
      type: 'button', class: 'button light', 'aria-label': `${file.name} 빼기`, onclick() { files = files.filter((f) => f !== file); draw(); },
    }, '빼기'))), add);
    add.hidden = files.length >= MAX_FILES;
  };
  draw();

  return {
    element: h('div', { class: 'stack small' }, list, message,
      h('p', { class: 'sub' }, `사진, PDF, 한글, 워드 파일을 ${MAX_FILES}개까지, 하나에 10MB까지 올릴 수 있어요.`)),
    // 새 파일만 올리고 남길 파일 번호를 모두 돌려준다. 중간에 실패해도 올라간 파일은 다시 올리지 않는다.
    async upload(path) {
      for (const item of files) item.id ??= (await api('POST', `${path}?name=${encodeURIComponent(item.name)}`, item.file)).id;
      return files.map((file) => file.id);
    },
  };
}
