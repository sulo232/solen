import { NextResponse } from "next/server";

// Keep this usable by both edge and Node handlers. With about:blank the title
// describes the HTTP status, while detail describes this particular refusal.
const titles: Record<number, string> = {
  400: "Bad Request",
  401: "Unauthorized",
  403: "Forbidden",
  404: "Not Found",
  409: "Conflict",
  422: "Unprocessable Content",
  429: "Too Many Requests",
  500: "Internal Server Error",
  503: "Service Unavailable",
};

export function apiError<T extends { message?: string; error?: string }>(
  body: T,
  init: { status: number },
) {
  const title = titles[init.status] ?? "Request failed";
  return NextResponse.json({
    ...body,
    type: "about:blank",
    title,
    status: init.status,
    detail: body.message || body.error || title,
  }, init);
}
