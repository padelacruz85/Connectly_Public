const { test, beforeEach, afterEach } = require("node:test");
const assert = require("node:assert/strict");
const moderate = require("./moderation");

const originalKey = process.env.OPENAI_API_KEY;
beforeEach(() => {
  process.env.OPENAI_API_KEY = "test-key";
});
afterEach(() => {
  if (originalKey === undefined) delete process.env.OPENAI_API_KEY;
  else process.env.OPENAI_API_KEY = originalKey;
});

async function submit(t, reply, content = "  Hello  ", path = "/api/posts") {
  const request = t.mock.method(globalThis, "fetch", reply);
  const next = t.mock.fn();
  const res = {
    locals: {},
    status(code) { this.code = code; return this; },
    json(body) { this.body = body; }
  };
  await moderate({ body: { content }, path }, res, next);
  return { res, next, request };
}

test("approved text reaches the save handler exactly as checked", async (t) => {
  const { res, next, request } = await submit(t, async () =>
    Response.json({ results: [{ flagged: false }] })
  );
  assert.equal(request.mock.callCount(), 1);
  const [url, options] = request.mock.calls[0].arguments;
  assert.equal(url, "https://api.openai.com/v1/moderations");
  assert.equal(options.method, "POST");
  assert.equal(options.headers.Authorization, "Bearer test-key");
  assert.deepEqual(JSON.parse(options.body), {
    model: "omni-moderation-latest", input: "Hello"
  });
  assert.equal(res.locals.content, "Hello");
  assert.equal(next.mock.callCount(), 1);
  assert.equal(res.code, undefined);
});

function assertRejected({ res, next, request }, status, calls) {
  assert.equal(res.code, status);
  assert.ok(res.body.message);
  assert.equal(next.mock.callCount(), 0);
  assert.equal(res.locals.content, undefined);
  assert.equal(request.mock.callCount(), calls);
}

for (const [label, content, path] of [
  ["blank post", "  ", "/api/posts"],
  ["empty comment", "", "/api/posts/1/comments"],
  ["whitespace comment", "   ", "/api/posts/1/comments/"],
  ["missing comment", null, "/api/posts/1/comments"],
  ["non-string edit", 42, "/api/posts/1"]
]) {
  test(label + " is rejected locally", async (t) => {
    const result = await submit(t, async () => {}, content, path);
    assertRejected(result, 400, 0);
    assert.equal(result.res.body.message, label.includes("comment")
      ? "Comment content is required." : "Post content is required.");
  });
}

test("missing key prevents submission", async (t) => {
  delete process.env.OPENAI_API_KEY;
  assertRejected(await submit(t, async () => {}), 503, 0);
});

for (const [label, status, reply] of [
  ["flagged text", 422, () => Response.json({ results: [{ flagged: true }] })],
  ["upstream error", 502, () => new Response(null, { status: 429 })],
  ["network failure", 502, () => { throw new TypeError("offline"); }],
  ["invalid JSON", 502, () => new Response("invalid")],
  ["missing results", 502, () => Response.json({})],
  ["invalid flag", 502, () => Response.json({ results: [{ flagged: "false" }] })],
  ["timeout", 504, () => { throw new DOMException("timeout", "TimeoutError"); }]
]) {
  test(label + " prevents saving", async (t) => {
    assertRejected(await submit(t, reply), status, 1);
  });
}
