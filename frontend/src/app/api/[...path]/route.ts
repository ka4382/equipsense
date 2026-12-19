import type { NextRequest } from "next/server";

export const dynamic = "force-dynamic";

const cookie = "equipsense_session";
const limit = 3 * 1024 * 1024;

function error(detail: string, status: number) {
  return Response.json({ detail }, { status, headers: { "Cache-Control": "no-store" } });
}

// Resolve at request time so a single build can run on different local API ports.
// Only the project's session cookie and REST headers cross this boundary.
async function proxy(request: NextRequest) {
  const { pathname, search } = request.nextUrl;
  if (!/^\/api\/[A-Za-z0-9_/-]+$/.test(pathname)) return error("Unknown endpoint.", 404);
  const backend = new URL(process.env.EQUIPSENSE_API_URL ?? "http://127.0.0.1:8000");
  if (pathname === "/api/config" && request.method === "GET") {
    return Response.json({ docs: backend.origin + "/docs" }, { headers: { "Cache-Control": "no-store" } });
  }

  const write = request.method !== "GET";
  const origin = request.headers.get("origin");
  const site = request.headers.get("sec-fetch-site");
  if (write && ((origin && URL.parse(origin)?.host !== request.headers.get("host")) ||
                (site && site !== "same-origin" && site !== "none"))) {
    return error("Use the EquipSense app to submit changes.", 403);
  }
  const headers = new Headers();
  for (const name of ["content-type", "accept", "x-csrf-token"]) {
    const value = request.headers.get(name);
    if (value) headers.set(name, value);
  }
  const session = request.cookies.get(cookie);
  if (session) headers.set("Cookie", cookie + "=" + encodeURIComponent(session.value));
  if (write && Number(request.headers.get("content-length")) > limit) {
    return error("Upload a smaller CSV file.", 413);
  }

  try {
    const body = write ? await request.arrayBuffer() : undefined;
    if (body && body.byteLength > limit) return error("Upload a smaller CSV file.", 413);
    const response = await fetch(backend.origin + pathname + search, {
      method: request.method,
      headers,
      body,
      redirect: "error",
      cache: "no-store",
      signal: AbortSignal.any([request.signal, AbortSignal.timeout(60_000)]),
    });
    const outgoing = new Headers({ "Cache-Control": "private, no-store" });
    for (const name of ["content-type", "content-disposition", "retry-after"]) {
      const value = response.headers.get(name);
      if (value) outgoing.set(name, value);
    }
    for (const value of response.headers.getSetCookie()) {
      if (value.startsWith(cookie + "=")) outgoing.append("Set-Cookie", value);
    }
    return new Response(response.body, { status: response.status, headers: outgoing });
  } catch {
    return error("The EquipSense API is unavailable. Check the local service and retry.", 503);
  }
}

export { proxy as GET, proxy as POST, proxy as PATCH, proxy as PUT };
