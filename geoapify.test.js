const { test, beforeEach, afterEach } = require("node:test");
const assert = require("node:assert/strict");
const getLocations = require("./geoapify");
const { forwardGeocode } = getLocations;

const originalKey = process.env.GEOAPIFY_API_KEY;
beforeEach(() => {
  process.env.GEOAPIFY_API_KEY = "test-key";
});
afterEach(() => {
  if (originalKey === undefined) delete process.env.GEOAPIFY_API_KEY;
  else process.env.GEOAPIFY_API_KEY = originalKey;
});

async function search(q) {
  const res = {
    statusCode: 200,
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; }
  };
  await getLocations({ query: { q } }, res);
  return { status: res.statusCode, body: res.body };
}

const city = { formatted: "Manila, Philippines", result_type: "city",
  lat: 14.59, lon: 120.98, rank: { confidence: 0.8 } };

test("forward geocoding accepts the minimum confidence and maps coordinates", async t => {
  const request = t.mock.method(globalThis, "fetch", async () => Response.json({ results: [city] }));
  assert.deepEqual(await forwardGeocode("Manila"), {
    formatted: city.formatted, latitude: 14.59, longitude: 120.98, confidence: 0.8
  });
  const url = new URL(request.mock.calls[0].arguments[0]);
  assert.equal(url.origin + url.pathname, "https://api.geoapify.com/v1/geocode/search");
  assert.equal(url.searchParams.get("text"), "Manila");
  assert.equal(url.searchParams.get("type"), "city");
});

test("unmatched, ambiguous, non-city and low-confidence searches require clarification", async t => {
  const request = t.mock.method(globalThis, "fetch");
  for (const results of [[], [city, { ...city, formatted: "Another city" }],
    [{ ...city, result_type: "country" }], [{ ...city, rank: { confidence: 0.79 } }]]) {
    request.mock.mockImplementation(async () => Response.json({ results }));
    assert.equal(await forwardGeocode("Manila"), null);
  }
});

test("out-of-range or missing geography never produces verified details", async t => {
  const request = t.mock.method(globalThis, "fetch");
  for (const invalid of [{ lat: 91 }, { lon: -181 }, { lat: null },
    { rank: {} }, { rank: { confidence: 1.1 } }]) {
    request.mock.mockImplementation(async () => Response.json({ results: [{ ...city, ...invalid }] }));
    await assert.rejects(forwardGeocode("Manila"), /Invalid geographic data/);
  }
});

test("requests city suggestions and returns unique nonempty names in order", async t => {
  const results = [" Manila ", "", "Manila", "Manila City"].map(formatted => ({ formatted }));
  const request = t.mock.method(globalThis, "fetch", async () => Response.json({ results }));
  assert.deepEqual(await search("  Man  "), { status: 200, body: ["Manila", "Manila City"] });
  assert.equal(request.mock.callCount(), 1);
  const [url, options] = request.mock.calls[0].arguments;
  const parsed = new URL(url);
  assert.equal(parsed.origin + parsed.pathname, "https://api.geoapify.com/v1/geocode/autocomplete");
  assert.deepEqual(Object.fromEntries(parsed.searchParams), {
    text: "Man", type: "city", format: "json", limit: "5", apiKey: "test-key"
  });
  assert.ok(options.signal instanceof AbortSignal);
});

test("accepts 100 characters and returns an empty list for no matches", async t => {
  t.mock.method(globalThis, "fetch", async () => Response.json({ results: [] }));
  assert.deepEqual(await search("x".repeat(100)), { status: 200, body: [] });
});

test("rejects invalid queries before calling Geoapify", async t => {
  const request = t.mock.method(globalThis, "fetch", async () => {});
  for (const q of [undefined, ["Manila"], " Ma ", "x".repeat(101)]) {
    assert.deepEqual(await search(q), {
      status: 400, body: { message: "Enter 3 to 100 characters." }
    });
  }
  assert.equal(request.mock.callCount(), 0);
});

test("reports a missing API key without sending a request", async t => {
  delete process.env.GEOAPIFY_API_KEY;
  const request = t.mock.method(globalThis, "fetch", async () => {});
  assert.deepEqual(await search("Manila"), {
    status: 503, body: { message: "Location service is unavailable." }
  });
  assert.equal(request.mock.callCount(), 0);
});

for (const [scenario, status, fetchResponse] of [
  ["HTTP error", 502, () => new Response(null, { status: 429 })],
  ["network failure", 502, () => { throw new TypeError("offline"); }],
  ["invalid JSON", 502, () => new Response("invalid JSON")],
  ["missing results", 502, () => Response.json({})],
  ["invalid city", 502, () => Response.json({ results: [null] })],
  ["timeout", 504, () => { throw new DOMException("timeout", "TimeoutError"); }]
]) {
  test(`Geoapify ${scenario} returns ${status}`, async t => {
    t.mock.method(globalThis, "fetch", fetchResponse);
    assert.deepEqual(await search("Manila"), {
      status, body: { message: "Unable to retrieve locations." }
    });
  });
}
