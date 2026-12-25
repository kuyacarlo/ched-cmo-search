// Structured API errors. CMO routes keep the juris.ph public API shape:
//   { "error": { "code": "...", "message": "..." } }
// ODP routes add `success: false`, matching the upstream OpenAPI ErrorResponse.
export class ApiError extends Error {
  constructor(status, code, message, extra = undefined, headers = undefined) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.extra = extra;
    this.headers = headers;
  }

  toBody() {
    const error = { code: this.code, message: this.message };
    if (this.extra) Object.assign(error, this.extra);
    return { error };
  }
}

export function badRequest(code, message, extra = undefined) {
  return new ApiError(400, code, message, extra);
}

export function notFound(message = 'Not found.', extra = undefined) {
  return new ApiError(404, 'not_found', message, extra);
}
