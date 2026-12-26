const { test, beforeEach, afterEach } = require("node:test");
const assert = require("node:assert/strict");
const moderate = require("./moderation");
const moderationResult = require("./moderation.fixture");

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
    Response.json({ results: [moderationResult(false)] })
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

for (const [label, change] of [
  ["missing categories", r => delete r.categories],
  ["missing scores", r => delete r.category_scores],
  ["array of categories", r => { r.categories = []; }],
  ["missing required pair", r => { delete r.categories.illicit; delete r.category_scores.illicit; }],
  ["non-boolean category", r => { r.categories.hate = "false"; }],
  ["missing category score", r => delete r.category_scores["sexual/minors"]],
  ["unpaired score", r => { r.category_scores.extra = 0; }],
  ["unpaired category", r => { r.categories.extra = false; }],
  ["negative score", r => { r.category_scores.violence = -0.01; }],
  ["score above one", r => { r.category_scores.hate = 1.01; }],
  ["string score", r => { r.category_scores.harassment = "0.1"; }],
  ["null score", r => { r.category_scores["self-harm"] = null; }]
]) {
  test(label + " prevents saving", async t => {
    const result = moderationResult(false);
    change(result);
    assertRejected(await submit(t, () => Response.json({ results: [result] })), 502, 1);
  });
}

test("a category flag overrides a false overall flag, including at score boundaries", async t => {
  const result = moderationResult(false);
  result.categories.violence = true;
  result.category_scores.violence = 1;
  result.category_scores.hate = 0;
  assertRejected(await submit(t, () => Response.json({ results: [result] })), 422, 1);
});

test("the overall flag still blocks content when individual flags are false", async t => {
  const result = { ...moderationResult(false), flagged: true };
  assertRejected(await submit(t, () => Response.json({ results: [result] })), 422, 1);
});

for (const [label, status, reply] of [
  ["flagged text", 422, () => Response.json({ results: [moderationResult(true)] })],
  ["upstream error", 502, () => new Response(null, { status: 429 })],
  ["network failure", 502, () => { throw new TypeError("offline"); }],
  ["invalid JSON", 502, () => new Response("invalid")],
  ["missing results", 502, () => Response.json({})],
  ["invalid flag", 502, () => Response.json({ results: [moderationResult("false")] })],
  ["timeout", 504, () => { throw new DOMException("timeout", "TimeoutError"); }]
]) {
  test(label + " prevents saving", async (t) => {
    assertRejected(await submit(t, reply), status, 1);
  });
}
