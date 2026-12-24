class ApiError extends Error {
  constructor(status, code, message) {
    super(message);
    this.status = status;
    this.code = code;
  }
}
const eventNotFound = () => new ApiError(404, 'EVENT_NOT_FOUND', 'No such event');
module.exports = { ApiError, eventNotFound };
