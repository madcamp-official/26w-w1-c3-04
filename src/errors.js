// 사용자에게 그대로 보여 줘도 되는 오류. 예: throw new UserError(404, '없는 그룹이에요.')
export class UserError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}
