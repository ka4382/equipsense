import { expect, it, vi } from "vitest";
import { endpoint, errorDetail, get, send } from "@/lib/api";
import { safeDestination } from "@/lib/utils";

it("keeps zeros while omitting absent filters and escaping search text", () => {
  expect(endpoint("/equipment", { q: "A + B", status: "", offset: 0, id: undefined }))
    .toBe("/api/equipment?q=A+%2B+B&offset=0");
});

it("presents validation locations without repeating rejected values", () => {
  expect(errorDetail([{ loc: ["body", "air_temp"], msg: "Out of range", input: "private" }]))
    .toBe("air temp — Out of range");
});

it("sets the session CSRF header and sends JSON", async () => {
  const mock = vi.fn().mockResolvedValue(Response.json({ id: 8 }));
  vi.stubGlobal("fetch", mock);
  expect(await send("/maintenance/8", { status: "Scheduled" }, "ticket", "PATCH")).toEqual({ id: 8 });
  const [path, init] = mock.mock.calls[0];
  expect(path).toBe("/api/maintenance/8");
  expect(init.method).toBe("PATCH");
  expect(init.headers.get("x-csrf-token")).toBe("ticket");
  expect(init.headers.get("content-type")).toBe("application/json");
  expect(JSON.parse(init.body)).toEqual({ status: "Scheduled" });
});

it("lets the browser set the multipart boundary", async () => {
  const mock = vi.fn().mockResolvedValue(Response.json({ imported: 1 }));
  vi.stubGlobal("fetch", mock);
  const body = new FormData();
  await send("/readings/import", body, "ticket");
  expect(mock.mock.calls[0][1].headers.has("content-type")).toBe(false);
});

it("propagates a failed response with its status", async () => {
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue(Response.json({ detail: "Forbidden" }, { status: 403 })));
  await expect(get("/admin/users")).rejects.toMatchObject({ status: 403, message: "Forbidden" });
});

it("stays inside the app after sign-in", () => {
  for (const value of ["//example.net", "/\\example.net", "/a/..//example.net", "https://example.net"]) {
    expect(safeDestination(value)).toBe("/dashboard");
  }
  expect(safeDestination("/equipment?q=a")).toBe("/equipment?q=a");
});
