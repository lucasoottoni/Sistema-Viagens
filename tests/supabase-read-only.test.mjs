import assert from "node:assert/strict";
import test from "node:test";
import { createSupabaseReadOnlyFetch } from "../lib/supabase-read-only.ts";

test("local read-only mode permits reads, login, logout, and signing existing attachments", async () => {
  const calls = [];
  const baseFetch = async (input, init) => {
    calls.push([String(input), init?.method || "GET"]);
    return new Response("ok", { status: 200 });
  };
  const guardedFetch = createSupabaseReadOnlyFetch(baseFetch, "https://project.supabase.co", true);

  for (const [url, method] of [
    ["https://project.supabase.co/rest/v1/trips", "GET"],
    ["https://project.supabase.co/auth/v1/token?grant_type=password", "POST"],
    ["https://project.supabase.co/auth/v1/logout", "POST"],
    ["https://project.supabase.co/storage/v1/object/sign/booking-attachments/a.pdf", "POST"],
  ]) {
    assert.equal((await guardedFetch(url, { method })).status, 200);
  }
  assert.equal(calls.length, 4);
});

test("local read-only mode blocks Postgres, RPC, Storage upload, and delete mutations", async () => {
  let networkCalls = 0;
  const guardedFetch = createSupabaseReadOnlyFetch(async () => {
    networkCalls += 1;
    return new Response("unexpected", { status: 200 });
  }, "https://project.supabase.co", true);

  for (const [url, method] of [
    ["https://project.supabase.co/rest/v1/trips", "POST"],
    ["https://project.supabase.co/rest/v1/rpc/save_shopping_source", "POST"],
    ["https://project.supabase.co/rest/v1/bookings?id=eq.trip-1", "PATCH"],
    ["https://project.supabase.co/storage/v1/object/booking-attachments/file.pdf", "POST"],
    ["https://project.supabase.co/storage/v1/object/booking-attachments/file.pdf", "DELETE"],
  ]) {
    const response = await guardedFetch(url, { method });
    assert.equal(response.status, 403);
    assert.equal((await response.json()).code, "LOCAL_READ_ONLY");
  }
  assert.equal(networkCalls, 0);
});

test("disabled read-only mode passes mutations through unchanged", async () => {
  let networkCalls = 0;
  const guardedFetch = createSupabaseReadOnlyFetch(async () => {
    networkCalls += 1;
    return new Response("ok", { status: 200 });
  }, "https://project.supabase.co", false);

  assert.equal((await guardedFetch("https://project.supabase.co/rest/v1/trips", { method: "POST" })).status, 200);
  assert.equal(networkCalls, 1);
});
