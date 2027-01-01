// 사용자에게 그대로 보여 줘도 되는 오류. 예: throw new UserError(404, '없는 그룹이에요.')
export class UserError extends Error {
  constructor(status, message, extra = {}) {
    super(message);
    this.status = status;
    this.extra = extra; // 화면에 함께 보낼 값. 예: { conflict: true }
  }
}
