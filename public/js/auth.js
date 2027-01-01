// Google 로그인은 다음 단계에서 연결한다. 지금은 버튼을 누르면 안내만 보여 준다.
const form = document.querySelector('form');
const message = document.querySelector('.message');

form.addEventListener('submit', (event) => {
  event.preventDefault(); // 화면이 새로고침되지 않게 막는다
  message.textContent = 'Google 로그인은 아직 준비 중이에요.';
  message.hidden = false;
});
