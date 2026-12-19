type Query = Record<string, string | number | boolean | null | undefined>;

export function endpoint(path: string, params: Query = {}) {
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== null && value !== "") query.set(key, String(value));
  }
  return "/api" + path + (query.size ? "?" + query.toString() : "");
}

export class ApiError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
  }
}

type ValidationIssue = { loc?: (string | number)[]; msg: string };

export function errorDetail(detail: unknown) {
  if (typeof detail === "string") return detail;
  if (Array.isArray(detail)) {
    return detail.slice(0, 3).map(({ loc, msg }: ValidationIssue) =>
      [loc?.slice(1).join(".").replaceAll("_", " "), msg].filter(Boolean).join(" — ")
    ).join(" · ");
  }
  return "The request could not be completed. Try again.";
}

export async function request(path: string, init: RequestInit = {}) {
  let response: Response;
  try {
    response = await fetch(path, { cache: "no-store", credentials: "same-origin", ...init });
  } catch (cause) {
    if (init.signal?.aborted) throw cause;
    throw new ApiError("The service is unavailable. Check your connection and retry.", 503);
  }
  if (!response.ok) {
    const body = await response.json().catch(() => ({}));
    throw new ApiError(errorDetail(body.detail), response.status);
  }
  return response;
}

async function json<T>(response: Response): Promise<T> {
  return response.status === 204 ? undefined as T : response.json();
}

export async function get<T>(path: string, params?: Query, signal?: AbortSignal): Promise<T> {
  return json<T>(await request(endpoint(path, params), { signal }));
}

export async function send<T>(
  path: string,
  body: unknown = {},
  csrf?: string,
  method: "POST" | "PUT" | "PATCH" = "POST",
): Promise<T> {
  const headers = new Headers();
  if (csrf) headers.set("X-CSRF-Token", csrf);
  if (!(body instanceof FormData)) headers.set("Content-Type", "application/json");
  return json<T>(await request(endpoint(path), {
    method, headers, body: body instanceof FormData ? body : JSON.stringify(body),
  }));
}

export async function download(kind: string, params?: Query) {
  const response = await request(endpoint("/reports/" + kind + "/export", params));
  const url = URL.createObjectURL(await response.blob());
  const link = document.createElement("a");
  link.href = url;
  link.download = "equipsense-" + kind + ".csv";
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
