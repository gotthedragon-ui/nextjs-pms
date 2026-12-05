import type { FieldErrors } from "./logic.ts";

/** An error the API turns into a JSON response with this status. Anything else becomes a 500. */
export class ApiError extends Error {
  status: number;
  code: string;
  fields?: FieldErrors;
  details?: unknown;
  constructor(status: number, code: string, message: string, extra: { fields?: FieldErrors; details?: unknown } = {}) {
    super(message);
    this.status = status;
    this.code = code;
    this.fields = extra.fields;
    this.details = extra.details;
  }
}

export const validationError = (fields: FieldErrors) =>
  new ApiError(400, "validation_error", "ข้อมูลไม่ถูกต้อง กรุณาตรวจช่องที่แจ้งไว้", { fields });

export const notFound = (what: string) => new ApiError(404, "not_found", `ไม่พบ${what}`);
