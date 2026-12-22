export const STALE_ACTION_EVENT = "pd-stale-action";
export const STALE_ACTION_MESSAGE = "页面已更新，请刷新后继续。";

export function isStaleActionError(error: unknown) {
  return error instanceof Error && (
    error.name === "UnrecognizedActionError" ||
    /Failed to find Server Action|Server Action "[^"]+" was not found on the server/.test(error.message)
  );
}

export function isStaleActionResponse(request: Headers, response: Headers) {
  return request.has("next-action") && response.get("x-nextjs-action-not-found") === "1";
}
