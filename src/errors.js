export class HttpError extends Error {
  constructor(status, error, fields = null) {
    super(error);
    this.status = status;
    this.fields = fields;
  }
}

export function validationError(fields) {
  const entries = Object.entries(fields).filter(([, message]) => message);
  if (!entries.length) return;
  throw new HttpError(400, "Validation failed", Object.fromEntries(entries));
}
