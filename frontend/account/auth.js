// 가입, 로그인 화면. 문제가 있어서 돌아왔으면 이유를 보여 준다.
const errors = {
  not_ready: 'Google 로그인이 아직 설정되지 않았어요.',
  input: '역할과 이름을 확인해 주세요.',
  google: 'Google 로그인을 마치지 못했어요. 다시 시도해 주세요.',
  not_joined: '아직 가입하지 않은 계정이에요. 먼저 가입해 주세요.',
  email_used: '이미 쓰고 있는 이메일이에요.',
  role_teacher: '교사로 가입한 계정이에요. 교사 탭에서 로그인해 주세요.',
  role_student: '학생으로 가입한 계정이에요. 학생 탭에서 로그인해 주세요.',
  role_parent: '학부모로 가입한 계정이에요. 학부모 탭에서 로그인해 주세요.',
};
try { sessionStorage.removeItem('tutorlog-me'); } catch { /* 저장소를 못 쓰는 브라우저 */ } // 이 탭에 기억해 둔 예전 계정을 지운다
const params = new URLSearchParams(location.search);
const error = params.get('error');
const message = document.querySelector('.message');
if (Object.hasOwn(errors, error ?? '')) {
  message.textContent = errors[error];
  message.hidden = false;
} else if (params.get('withdrawn') === '1') {
  message.textContent = '탈퇴가 완료되었어요. 그동안 TutorLog를 이용해 주셔서 감사합니다.';
  message.classList.add('ok');
  message.hidden = false;
}
