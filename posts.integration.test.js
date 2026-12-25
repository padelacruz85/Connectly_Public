const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const { once } = require("node:events");
const fs = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");
const app = require("./server");

// Keep real HTTP for localhost while mocking the moderation client's fetch.
const localFetch = globalThis.fetch;
const originalKey = process.env.OPENAI_API_KEY;
const originalDir = app.locals.dataDir;
let server;
let baseUrl;

before(async () => {
  process.env.OPENAI_API_KEY = "test-key";
  server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  baseUrl = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
  if (originalKey === undefined) delete process.env.OPENAI_API_KEY;
  else process.env.OPENAI_API_KEY = originalKey;
  await new Promise(resolve => server.close(resolve));
});

for (const [action, method, route, savedContent] of [
  ["new post", "POST", "/api/posts", posts => posts[0].content],
  ["post edit", "PUT", "/api/posts/1", posts => posts[0].content],
  ["comment", "POST", "/api/posts/1/comments", posts => posts[0].comments[0].content]
]) {
  test(`rejected ${action} leaves posts.json unchanged`, async t => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), "connectly-posts-"));
    const postsPath = path.join(dir, "posts.json");
    app.locals.dataDir = dir;
    t.after(async () => {
      app.locals.dataDir = originalDir;
      await fs.rm(dir, { recursive: true, force: true });
    });

    const user = { name: "Mika", username: "@mikas" };
    await fs.writeFile(path.join(dir, "users.json"), JSON.stringify([user]));
    await fs.writeFile(postsPath, JSON.stringify([
      { id: 1, ...user, content: "Original post", comments: [] }
    ]));

    const moderation = t.mock.method(globalThis, "fetch", async () =>
      Response.json({ results: [{ flagged: true }] })
    );
    function submit(content) {
      return localFetch(baseUrl + route, {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ content })
      });
    }

    const before = await fs.readFile(postsPath);
    const rejected = await submit("Rejected submission");
    assert.equal(rejected.status, 422);
    assert.equal(moderation.mock.callCount(), 1);
    assert.deepEqual(await fs.readFile(postsPath), before);

    // Confirm the route actually writes to the file being checked.
    moderation.mock.mockImplementation(async () =>
      Response.json({ results: [{ flagged: false }] })
    );
    const approved = await submit("Approved submission");
    assert.equal(approved.status, method === "PUT" ? 200 : 201);
    const saved = JSON.parse(await fs.readFile(postsPath, "utf8"));
    assert.equal(savedContent(saved), "Approved submission");
  });
}
