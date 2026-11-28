import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { onlineManager, QueryClient, QueryObserver } from "@tanstack/react-query";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { StaticRouter, Route, Routes } from "react-router-dom";
import { createServer } from "vite";

async function testServer(context, mode, fetchHandler) {
  const previousMode = process.env.VITE_API_MODE;
  const previousFetch = globalThis.fetch;
  const previousStorage = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
  const values = new Map();
  Object.defineProperty(globalThis, "localStorage", {
    configurable: true,
    value: {
      getItem: key => values.get(key) ?? null,
      setItem: (key, value) => values.set(key, value),
      removeItem: key => values.delete(key),
    },
  });
  process.env.VITE_API_MODE = mode;
  globalThis.fetch = fetchHandler;
  context.after(() => {
    if (previousMode === undefined) delete process.env.VITE_API_MODE;
    else process.env.VITE_API_MODE = previousMode;
    globalThis.fetch = previousFetch;
    if (previousStorage) Object.defineProperty(globalThis, "localStorage", previousStorage);
    else delete globalThis.localStorage;
  });
  const server = await createServer({
    configFile: false,
    optimizeDeps: { noDiscovery: true, include: [] },
    server: { middlewareMode: true, hmr: false, watch: null },
  });
  context.after(() => server.close());
  return server;
}

async function fixtureFetch(path) {
  assert.match(path, /^\/fixtures\/[a-z0-9-]+\.json$/);
  try {
    return Response.json(JSON.parse(await readFile(new URL(`../public${path}`, import.meta.url), "utf8")));
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
    return new Response(null, {status: 404});
  }
}

const rejects = (promise, status, code) =>
  assert.rejects(promise, error => error.status === status && error.code === code);

test("removing the budget filter preserves other filters and distinguishes zero from no budget", async context => {
  const server = await testServer(context, "live");
  const { activeFilterChips, filtersToParams, parseFilters } = await server.ssrLoadModule("/src/shared/lib.ts");
  const filters = parseFilters(new URLSearchParams("budget_max=1500&duration_max=90&q=музей"));
  const budget = activeFilterChips(filters, slug => slug, slug => slug).find(chip => chip.key === "budget");
  const params = filtersToParams({ ...filters, ...budget.patch(filters) });
  assert.equal(params.has("budget_max"), false);
  assert.equal(params.get("duration_max"), "90");
  assert.equal(params.get("q"), "музей");
  assert.equal(parseFilters(new URLSearchParams("budget_max=")).budgetMax, null);
  const free = parseFilters(new URLSearchParams("budget_max=0"));
  assert.equal(free.budgetMax, 0);
  assert.equal(filtersToParams(free).get("budget_max"), "0");
});

test("mock catalog applies the live strict budget contract", async context => {
  const server = await testServer(context, "mock", fixtureFetch);
  const { api } = await server.ssrLoadModule("/src/shared/api/client.ts");
  const catalog = async budget => {
    const params = new URLSearchParams(budget === undefined ? "" : { budget_max: String(budget) });
    return (await api.places(params)).items.map(item => item.slug).sort();
  };
  assert.deepEqual(await catalog(0), ["demo-park"]);
  assert.deepEqual(await catalog(500), ["demo-gallery", "demo-park"]);
  const allowed = ["demo-gallery", "demo-museum", "demo-park"];
  assert.deepEqual(await catalog(600), allowed);
  assert.deepEqual(await catalog(1500), allowed);
  assert.deepEqual(await catalog(), ["demo-cafe", ...allowed, "demo-studio"]);
});

test("catalog GET retries temporary failures and respects HTTP 4xx even with a damaged response body", async context => {
  const problem = (status, code) => ({ type: "about:blank", status, code, title: code, traceId: "" });
  const cases = [
    { status: 429, code: "RATE_LIMIT_EXCEEDED", body: problem(429, "RATE_LIMIT_EXCEEDED"), calls: 1 },
    { status: 429, code: "RATE_LIMIT_EXCEEDED", malformed: true, calls: 1 },
    { status: 429, code: "RATE_LIMIT_EXCEEDED", html: true, calls: 1 },
    { status: 400, code: "SERVICE_UNAVAILABLE", malformed: true, calls: 1 },
    { status: 400, code: "INTERNAL_ERROR", body: problem(500, "INTERNAL_ERROR"), calls: 1 },
    { status: 503, code: "SERVICE_UNAVAILABLE", body: problem(503, "SERVICE_UNAVAILABLE"), calls: 3 },
    { networkError: true, calls: 3 },
  ];
  let scenario;
  let calls = 0;
  const server = await testServer(context, "live", async (path, options) => {
    assert.match(path, /^\/api\/v1\/places\?/);
    assert.equal(options.method, "GET");
    calls += 1;
    if (scenario.networkError) throw new TypeError("Network error");
    const headers = {
      "Content-Type": scenario.html ? "text/html" : "application/problem+json",
      ...(scenario.status === 429 ? { "Retry-After": "17" } : {}),
    };
    const body = scenario.html ? "<p>Too many requests</p>" :
      scenario.malformed ? "{" : JSON.stringify(scenario.body);
    return new Response(body, { status: scenario.status, headers });
  });
  const { placesQueryOptions } = await server.ssrLoadModule("/src/shared/api/queries.ts");
  const { parseFilters } = await server.ssrLoadModule("/src/shared/lib.ts");
  const queryClient = new QueryClient({ defaultOptions: { queries: { retryDelay: 0 } } });
  context.after(() => queryClient.clear());
  for (const [index, testCase] of cases.entries()) {
    scenario = testCase;
    calls = 0;
    const filters = parseFilters(new URLSearchParams(`q=scenario-${index}`));
    await assert.rejects(queryClient.fetchQuery(placesQueryOptions(filters)), error => {
      if (testCase.networkError) return error instanceof TypeError && error.message === "Network error";
      if (testCase.status === 429) assert.match(error.userMessage, /17 сек/);
      return error.status === testCase.status && error.code === testCase.code;
    });
    assert.equal(calls, testCase.calls, `scenario ${index}`);
  }
});

test("restoring network does not replay 429, but refreshes successful and temporarily failed queries", { timeout: 15000 }, async context => {
  const statuses = { limited: 429, unavailable: 503, loaded: 200 };
  const calls = { limited: 0, unavailable: 0, loaded: 0 };
  let reconnected = false;
  const server = await testServer(context, "live", async path => {
    const name = new URL(path, "http://localhost").searchParams.get("q");
    calls[name]++;
    const status = statuses[name];
    if (status === 200 || reconnected) return Response.json({ items: [], total: 0 });
    const code = status === 429 ? "RATE_LIMIT_EXCEEDED" : "SERVICE_UNAVAILABLE";
    return Response.json({ status, code }, { status });
  });
  const { makeClient } = await server.ssrLoadModule("/src/app/App.tsx");
  const { placesQueryOptions } = await server.ssrLoadModule("/src/shared/api/queries.ts");
  const { DEFAULT_FILTERS } = await server.ssrLoadModule("/src/shared/lib.ts");
  const queryClient = makeClient();
  const previousNetworkState = onlineManager.isOnline();
  onlineManager.setOnline(true);
  queryClient.mount();
  context.after(() => {
    queryClient.unmount();
    queryClient.clear();
    onlineManager.setOnline(previousNetworkState);
  });

  const observers = Object.keys(statuses).map(name => {
    const options = placesQueryOptions({ ...DEFAULT_FILTERS, q: name });
    const observer = new QueryObserver(queryClient, { ...options, retry: false });
    const stop = observer.subscribe(() => {});
    context.after(stop);
    return observer;
  });
  await Promise.all(observers.map(observer => observer.refetch()));
  assert.deepEqual(calls, { limited: 1, unavailable: 1, loaded: 1 });

  const refreshed = observers.slice(1).map(observer => new Promise(resolve => {
    const stop = observer.subscribe(result => {
      if (result.isSuccess && result.fetchStatus === "idle") {
        stop();
        resolve();
      }
    });
    context.after(stop);
  }));
  onlineManager.setOnline(false);
  reconnected = true;
  onlineManager.setOnline(true);
  await Promise.all(refreshed);
  assert.deepEqual(calls, { limited: 1, unavailable: 2, loaded: 2 });
  assert.equal(observers[0].getCurrentResult().error.status, 429);
  assert.equal((await observers[0].refetch()).isSuccess, true);
  assert.equal(calls.limited, 2);
});

test("a pending filtered catalog query does not show the previous results", async context => {
  const server = await testServer(context, "live", async (_path, options) => {
    await new Promise((_resolve, reject) => {
      options.signal.addEventListener("abort", () => reject(options.signal.reason), { once: true });
    });
  });
  const { placesQueryOptions } = await server.ssrLoadModule("/src/shared/api/queries.ts");
  const { parseFilters } = await server.ssrLoadModule("/src/shared/lib.ts");
  const queryClient = new QueryClient();
  context.after(() => queryClient.clear());
  const original = placesQueryOptions(parseFilters(new URLSearchParams()));
  queryClient.setQueryData(original.queryKey, { items: [{ id: "outside-budget" }], total: 1 });
  const observer = new QueryObserver(queryClient, original);
  assert.equal(observer.getCurrentResult().data.total, 1);

  const filtered = placesQueryOptions(parseFilters(new URLSearchParams("budget_max=1500")));
  observer.setOptions(filtered);
  const unsubscribe = observer.subscribe(() => {});
  try {
    const result = observer.getCurrentResult();
    assert.equal(result.isFetching, true);
    assert.equal(result.isPending, true);
    assert.equal(result.data, undefined);
  } finally {
    unsubscribe();
  }
});

test("login preserves an internal admin destination and drops untrusted return paths", async context => {
  const server = await testServer(context, "mock", fixtureFetch);
  const { adminReturnPath } = await server.ssrLoadModule("/src/pages/admin/adminReturnPath.ts");
  const destination = "/admin/revisions/place/123?q=test%20place#sources";
  assert.equal(adminReturnPath(destination), destination);
  assert.equal(adminReturnPath("/admin/collections?q=https%3A%2F%2Fexample.invalid"), "/admin/collections?q=https%3A%2F%2Fexample.invalid");
  assert.equal(adminReturnPath("/admin"), "/admin");

  for (const value of [
    undefined, null, { pathname: "/admin" }, "admin/places",
    "https://example.invalid/admin", "//example.invalid/admin",
    "/\\example.invalid/admin", "/admin/\\example.invalid", "/admin\t/places",
    "/admin/%5Cexample.invalid", "/admin/%2Fexample.invalid",
    "/admin/../../places", "/admin/%2e%2e/contact", "/administrator",
    "/admin/login?next=places", "/ADMIN/%6Cogin", "/admin//login",
    "/admin/%broken",
  ]) {
    assert.equal(adminReturnPath(value), "/admin/places", JSON.stringify(value));
  }
});

test("form writes the full draft, nulls and UTC dates without server-owned fields", async context => {
  const server = await testServer(context, "mock", fixtureFetch);
  const { placeForm, placePayload, validateDraft } = await server.ssrLoadModule("/src/pages/admin/placeForm.ts");
  const form = { ...placeForm(), slug: "manual-smoke", name: "  Draft  ", websiteUrl: " " };
  assert.deepEqual(validateDraft(form, true), {});
  const minimum = {
    name: "Draft", description: null, categoryId: null, address: null,
    priceType: "UNKNOWN", priceMinKopecks: null, priceMaxKopecks: null,
    durationMinMinutes: null, durationMaxMinutes: null, openingHours: null,
    websiteUrl: null, mapUrl: null, ageLabel: null, checkedAt: null,
    tagIds: [], sources: [], media: [],
  };
  assert.deepEqual(placePayload(form), minimum);
  assert.equal(validateDraft({ ...form, name: " " }, true).name, "Обязательное поле");
  assert.ok(validateDraft({ ...form, durationMinMinutes: 1.5, durationMaxMinutes: 10 }, false).duration);
  assert.ok(validateDraft({ ...form, priceType: "FIXED", priceMinKopecks: Infinity }, false).price);

  const loaded = placeForm({
    ...minimum,
    categoryId: "50000000-0000-4000-8000-000000000001",
    checkedAt: "2026-11-26T15:00:00+03:00",
    priceType: "FIXED", priceMinKopecks: 1550, priceMaxKopecks: 1550,
    sources: [
      { id: "server-id", sourceUrl: "https://example.com", sourceType: "official",
        checkedAt: "2026-11-24T10:15:00.123456+00:00", evidenceNote: null },
      { id: "server-id-2", sourceUrl: "https://example.org", sourceType: "other",
        checkedAt: "2026-11-25T11:33:00+03:00", evidenceNote: "Note" },
    ],
  });
  const saved = placePayload(loaded);
  assert.equal(saved.checkedAt, "2026-11-26T12:00:00.000Z");
  assert.equal(saved.sources[0].checkedAt, "2026-11-24T10:15:00.123456Z");
  assert.equal(saved.sources[1].checkedAt, "2026-11-25T08:33:00.000Z");
  assert.equal(saved.priceMinKopecks, 1550);
  assert.equal(saved.categoryId, loaded.categoryId);
  assert.ok(saved.sources.every(source => !("id" in source)));
});

test("map URL is optional for draft saving but required before submission", async context => {
  const server = await testServer(context, "mock", fixtureFetch);
  const { api } = await server.ssrLoadModule("/src/shared/api/client.ts");
  const { placeForm, placePayload, validateDraft, missingForSubmit } =
    await server.ssrLoadModule("/src/pages/admin/placeForm.ts");
  const { city } = await api.config();
  const [category] = await api.categories();
  const checkedAt = new Date().toISOString();
  const form = {
    ...placeForm(), slug: "map-url-regression", name: "Map regression",
    address: "Белгород, тестовый адрес", description: "Description",
    categoryId: category.id, checkedAt,
    sources: [{ sourceUrl: "https://example.com/source", sourceType: "official",
      checkedAt, evidenceNote: null }],
  };

  assert.deepEqual(validateDraft(form, true), {});
  assert.equal(placePayload(form).mapUrl, null);
  for (const mapUrl of ["", "  ", "http://example.com/map", "https:///map"]) {
    assert.ok(missingForSubmit({ ...form, mapUrl }).mapUrl);
  }
  const complete = { ...form, mapUrl: "https://example.com/map" };
  assert.deepEqual(missingForSubmit(complete), {});

  await api.login("demo-editor", "demo-editor");
  const created = await api.createPlace({ cityId: city.id, slug: form.slug, revision: placePayload(form) });
  const initial = await api.getPlaceRevision(created.data.latestRevisionId);
  assert.equal(initial.data.status, "DRAFT");
  assert.equal(initial.data.mapUrl, null);
  await assert.rejects(
    api.transition("place-revisions", initial.data.id, "submit", initial.etag),
    error => error.status === 400 && error.code === "VALIDATION_ERROR" && !!error.fieldErrors().mapUrl,
  );
  const unchanged = await api.getPlaceRevision(initial.data.id);
  assert.equal(unchanged.data.status, "DRAFT");
  assert.equal(unchanged.etag, initial.etag);

  const saved = await api.putPlaceRevision(initial.data.id, placePayload(complete), unchanged.etag);
  const submitted = await api.transition("place-revisions", initial.data.id, "submit", saved.etag);
  assert.equal(submitted.data.status, "PENDING_REVIEW");
});

test("rechecking a place does not silently renew its source; the source date can be corrected", async context => {
  const server = await testServer(context, "mock", fixtureFetch);
  const { api } = await server.ssrLoadModule("/src/shared/api/client.ts");
  const { dateInputUtc, placeForm, placePayload, validateDraft, missingForSubmit } =
    await server.ssrLoadModule("/src/pages/admin/placeForm.ts");
  const { isFreshRevisionCheck, isFreshSourceCheck } =
    await server.ssrLoadModule("/src/shared/api/catalogFreshness.ts");

  const morning = Date.parse("2026-11-28T04:00:00Z");
  const day = dateInputUtc("2026-11-28");
  assert.equal(day, "2026-11-28T00:00:00Z");
  assert.equal(dateInputUtc(""), "");
  assert.ok(isFreshSourceCheck(day, morning));
  assert.ok(isFreshRevisionCheck(day, morning));
  assert.equal(isFreshSourceCheck("2026-11-28T12:00:00Z", morning), false);
  assert.equal(isFreshSourceCheck("2026-10-29T04:00:00Z", morning), true);
  assert.equal(isFreshRevisionCheck("2026-10-29T04:00:00Z", morning), false);

  const { city } = await api.config();
  const [category] = await api.categories();
  const checkedAt = dateInputUtc(new Date().toISOString().slice(0, 10));
  const stale = "2021-09-10T12:00:00Z";
  const form = {
    ...placeForm(), slug: "source-date-regression", name: "Source date regression",
    address: "Белгород, тестовый адрес", description: "Description", categoryId: category.id,
    mapUrl: "https://example.com/map", checkedAt,
    sources: [
      { sourceUrl: "https://example.com/official", sourceType: "official", checkedAt: stale, evidenceNote: null },
      { sourceUrl: "https://example.org/other", sourceType: "other", checkedAt: stale, evidenceNote: null },
    ],
  };

  assert.deepEqual(validateDraft(form, true), {});
  assert.ok(missingForSubmit(form)["sources[0].checkedAt"]);
  const noSourceDate = { ...form, sources: [{ ...form.sources[0], checkedAt: "" }, form.sources[1]] };
  assert.ok(validateDraft(noSourceDate, true)["sources[0].checkedAt"]);
  assert.ok(missingForSubmit(noSourceDate)["sources[0].checkedAt"]);

  await api.login("demo-editor", "demo-editor");
  const created = await api.createPlace({ cityId: city.id, slug: form.slug, revision: placePayload(form) });
  const initial = await api.getPlaceRevision(created.data.latestRevisionId);
  const fork = await api.newRevision("places", created.data.id, initial.data.id, created.data.etag);
  const current = await api.getPlaceRevision(fork.data.id);
  const recheckedPlace = { ...placeForm(current.data), checkedAt };
  assert.equal(placePayload(recheckedPlace).sources[0].checkedAt, stale);
  assert.ok(missingForSubmit(recheckedPlace)["sources[0].checkedAt"]);
  await assert.rejects(
    api.transition("place-revisions", current.data.id, "submit", current.etag),
    error => error.status === 400 && error.code === "VALIDATION_ERROR" && !!error.fieldErrors()["sources[0].checkedAt"],
  );
  const unchanged = await api.getPlaceRevision(current.data.id);
  assert.equal(unchanged.data.status, "DRAFT");
  assert.equal(unchanged.etag, current.etag);

  const recheckedSource = {
    ...recheckedPlace,
    sources: [{ ...recheckedPlace.sources[0], checkedAt }, ...recheckedPlace.sources.slice(1)],
  };
  assert.deepEqual(missingForSubmit(recheckedSource), {});
  const payload = placePayload(recheckedSource);
  assert.equal(Date.parse(payload.sources[0].checkedAt), Date.parse(checkedAt));
  assert.equal(payload.sources[1].checkedAt, stale);
  const saved = await api.putPlaceRevision(current.data.id, payload, current.etag);
  assert.equal(Date.parse(saved.data.sources[0].checkedAt), Date.parse(checkedAt));
  assert.equal(saved.data.sources[1].checkedAt, stale);
  const submitted = await api.transition("place-revisions", current.data.id, "submit", saved.etag);
  assert.equal(submitted.data.status, "PENDING_REVIEW");
});

test("role matrix keeps Editor, Moderator and Admin distinct, including combined roles", async context => {
  const server = await testServer(context, "mock", fixtureFetch);
  const { can, availableActions } = await server.ssrLoadModule("/src/shared/api/permissions.ts");
  const sample = (...roles) => ({ id: "author", username: "example", roles });
  const editor = sample("Editor");
  const moderator = sample("Moderator");
  const admin = sample("Admin");
  assert.deepEqual([editor, moderator, admin].map(can.author), [true, false, false]);
  assert.deepEqual([editor, moderator, admin].map(can.queue), [false, true, false]);
  assert.deepEqual([editor, moderator, admin].map(can.suspend), [false, true, true]);
  assert.deepEqual([editor, moderator, admin].map(can.restore), [false, true, false]);
  assert.deepEqual([editor, moderator, admin].map(can.audit), [false, true, true]);
  assert.deepEqual(availableActions("DRAFT", editor, true), ["submit"]);
  assert.deepEqual(availableActions("DRAFT", sample("Editor", "Admin"), false), []);
  assert.equal(can.editDraft(sample("Editor", "Moderator"), "other"), false);
  assert.deepEqual(availableActions("UNDER_REVIEW", moderator, false), ["approve", "needs-info", "reject"]);
  assert.deepEqual(availableActions("UNDER_REVIEW", sample("Editor", "Moderator"), true), ["needs-info", "reject"]);
  assert.deepEqual(availableActions("APPROVED", admin, false), []);
  assert.deepEqual(availableActions("APPROVED", sample("Editor", "Moderator"), true), []);
  assert.equal(can.restore(sample("Editor", "Moderator"), "author"), false);
});

test("mock create, full edit, fork, stale ETags, visibility and direct RBAC", async context => {
  const server = await testServer(context, "mock", fixtureFetch);
  const { api } = await server.ssrLoadModule("/src/shared/api/client.ts");
  const { handleMock } = await server.ssrLoadModule("/src/shared/api/mock/server.ts");
  const { loadDb, saveDb } = await server.ssrLoadModule("/src/shared/api/mock/db.ts");
  const { placeForm, placePayload } = await server.ssrLoadModule("/src/pages/admin/placeForm.ts");
  const { city } = await api.config();
  const input = { cityId: city.id, slug: "mock-test-be03", revision: { name: "Minimal draft" } };
  await rejects(api.createPlace(input), 401, "AUTH_REQUIRED");
  await api.login("demo-editor", "demo-editor");
  const created = await api.createPlace(input);
  const place = created.data;
  assert.notEqual(place.id, place.latestRevisionId);
  assert.equal(place.latestRevisionStatus, "DRAFT");
  assert.equal(place.publishedRevisionId, null);
  assert.equal(created.etag, null);
  await rejects(api.createPlace(input), 409, "SLUG_CONFLICT");
  await rejects(api.place(input.slug), 404, "NOT_FOUND");
  assert.ok(!(await api.places(new URLSearchParams({ q: "Minimal draft" }))).items.some(x => x.slug === input.slug));

  const initial = await api.getPlaceRevision(place.latestRevisionId);
  assert.equal(initial.data.placeId, place.id);
  assert.equal(initial.data.categoryId, null);
  assert.match(initial.etag, /^".+"$/);
  const body = placePayload({ ...placeForm(initial.data), name: "Edited draft" });
  const revisionUrl = `/admin/place-revisions/${initial.data.id}`;
  const csrf = await handleMock({ method: "GET", path: "/admin/auth/csrf", headers: {}, query: new URLSearchParams() });
  const put = (value, headers = {}) => handleMock({
    method: "PUT", path: revisionUrl, query: new URLSearchParams(), body: value, headers,
  });
  assert.equal((await put(body, { "if-match": initial.etag })).body.code, "CSRF_INVALID");
  assert.equal((await put(body, { "x-csrf-token": csrf.body.requestToken })).body.code, "PRECONDITION_REQUIRED");
  await rejects(api.putPlaceRevision(initial.data.id, { name: "Partial" }, initial.etag), 400, "VALIDATION_ERROR");
  await rejects(api.putPlaceRevision(initial.data.id, { ...body, websiteUrl: "" }, initial.etag), 400, "VALIDATION_ERROR");
  const saved = await api.putPlaceRevision(initial.data.id, body, initial.etag);
  assert.notEqual(saved.etag, initial.etag);
  await rejects(api.putPlaceRevision(initial.data.id, { ...body, name: "Stale" }, initial.etag), 412, "VERSION_CONFLICT");
  const fork = await api.newRevision("places", place.id, initial.data.id, place.etag);
  assert.equal(fork.data.revisionNo, 2);
  assert.equal(fork.data.name, "Edited draft");
  assert.notEqual(fork.etag, saved.etag);
  await rejects(api.newRevision("places", place.id, initial.data.id, place.etag), 412, "VERSION_CONFLICT");
  assert.equal((await api.getPlaceRevision(initial.data.id)).data.name, "Edited draft");

  const db = await loadDb();
  const otherEditor = "other-editor";
  db.users.push({ id: crypto.randomUUID(), username: otherEditor, displayName: "Другой редактор", password: otherEditor, roles: ["Editor"] });
  saveDb(db);
  for (const username of ["demo-moderator", "demo-admin", otherEditor]) {
    await api.logout();
    await api.login(username, username);
    assert.equal((await api.getPlaceRevision(initial.data.id)).etag, saved.etag);
    await rejects(api.putPlaceRevision(initial.data.id, body, saved.etag), 403, "ACCESS_DENIED");
    if (username !== otherEditor) {
      await rejects(api.createPlace({ ...input, slug: `denied-${username}` }), 403, "ACCESS_DENIED");
      await rejects(api.newRevision("places", place.id, initial.data.id, place.etag), 403, "ACCESS_DENIED");
    }
  }
});

test("live transport preserves the form ETag and never replays failed writes", async context => {
  const calls = [];
  const outcomes = [
    [403, "CSRF_INVALID"],
    [409, "INVALID_TRANSITION"],
    [412, "VERSION_CONFLICT"],
    [428, "PRECONDITION_REQUIRED"],
    [429, "RATE_LIMIT_EXCEEDED"],
    [401, "AUTH_REQUIRED"],
  ];
  const server = await testServer(context, "live", async (url, request) => {
    calls.push({ url, ...request });
    if (url.endsWith("/csrf")) return Response.json({ requestToken: `csrf-${calls.length}` });
    assert.equal(request.method, "PUT");
    const [status, code] = outcomes.shift();
    return Response.json({ status, code, title: code, traceId: "fixture" }, {
      status,
      headers: { "Content-Type": "application/problem+json", "Retry-After": "17" },
    });
  });
  const { api } = await server.ssrLoadModule("/src/shared/api/client.ts");
  const { placePayload, placeForm } = await server.ssrLoadModule("/src/pages/admin/placeForm.ts");
  const payload = placePayload({ ...placeForm(), name: "Draft" });
  const codes = [...outcomes];
  for (const [status, code] of codes) {
    await assert.rejects(api.putPlaceRevision("id", payload, '"form-etag"'), error => {
      assert.equal(error.status, status);
      assert.equal(error.code, code);
      if (status === 429) assert.match(error.userMessage, /17 сек/);
      return true;
    });
  }
  const writes = calls.filter(request => request.method === "PUT");
  assert.equal(writes.length, codes.length);
  assert.equal(calls.length, codes.length + 2);
  for (const request of writes) {
    assert.equal(request.credentials, "include");
    assert.equal(request.headers["if-match"], '"form-etag"');
    assert.equal(request.url, "/api/v1/admin/place-revisions/id");
    assert.deepEqual(JSON.parse(request.body), payload);
  }
  assert.notEqual(writes[0].headers["x-csrf-token"], writes[1].headers["x-csrf-token"]);
});

test("mock keeps disabled media and P1 routes unavailable", async context => {
  const server = await testServer(context, "mock", fixtureFetch);
  const { handleMock } = await server.ssrLoadModule("/src/shared/api/mock/server.ts");

  for (const [method, path] of [
    ["GET", "/media/00000000-0000-4000-8000-000000000001"],
    ["GET", "/admin/media"],
    ["POST", "/admin/media"],
    ["GET", "/events"],
    ["POST", "/analytics/events"],
  ]) {
    const result = await handleMock({ method, path, headers: {}, query: new URLSearchParams() });
    assert.equal(result.status, 404);
    assert.equal(result.body.code, "NOT_FOUND");
    assert.equal(result.headers["Cache-Control"], "no-store");
  }
});

test("demo legal pages describe contact availability without collecting or sending messages", async context => {
  const server = await testServer(context, "live", () => assert.fail("Unexpected API request"));

  const { ContactPage, LegalPage } = await server.ssrLoadModule("/src/pages/LegalPage.tsx");
  const render = path => renderToStaticMarkup(
    createElement(StaticRouter, { location: path },
      createElement(Routes, null,
        createElement(Route, { path: "/contact", element: createElement(ContactPage) }),
        createElement(Route, { path: "/legal/:kind", element: createElement(LegalPage) }),
      ),
    ),
  );

  for (const path of ["/contact", "/legal/privacy", "/legal/terms", "/legal/cookies", "/legal/moderation"]) {
    const html = render(path);
    assert.match(html, /<h1>/);
    assert.doesNotMatch(html, /mailto:|<form\b|<textarea\b|<input\b|operator@cityvibe\.example/);
  }
  assert.match(render("/contact"), /приём обращений недоступен/);
  assert.match(render("/legal/privacy"), /приём обращений недоступен/);
  assert.match(render("/legal/moderation"), /приём жалоб недоступен/);
  assert.match(render("/legal/constructor"), /Страница не найдена/);
});
