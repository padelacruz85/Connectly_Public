const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const { once } = require("node:events");
const fs = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");
const app = require("./server");
const moderationResult = require("./moderation.fixture");

// Keep real HTTP for localhost while mocking the moderation client's fetch.
const localFetch = globalThis.fetch;
const originalKey = process.env.OPENAI_API_KEY;
const originalGeoKey = process.env.GEOAPIFY_API_KEY;
const originalDir = app.locals.dataDir;
let server;
let baseUrl;

before(async () => {
  process.env.GEOAPIFY_API_KEY = "test-geo";
  process.env.OPENAI_API_KEY = "test-key";
  server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  baseUrl = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
  if (originalGeoKey === undefined) delete process.env.GEOAPIFY_API_KEY;
  else process.env.GEOAPIFY_API_KEY = originalGeoKey;
  if (originalKey === undefined) delete process.env.OPENAI_API_KEY;
  else process.env.OPENAI_API_KEY = originalKey;
  await new Promise(resolve => server.close(resolve));
});

test("image validation, moderation, publication and cleanup", async t => {
  const sharp = require("sharp");
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "connectly-images-"));
  app.locals.dataDir = dir;
  t.after(async () => {
    app.locals.dataDir = originalDir;
    await fs.rm(dir, { recursive: true, force: true });
  });
  await fs.writeFile(path.join(dir, "users.json"), JSON.stringify([{ name: "Mika", username: "@mikas" }]));
  await fs.writeFile(path.join(dir, "posts.json"), "[]");
  const png = await sharp({ create: { width: 12, height: 12, channels: 3, background: "blue" } }).png().toBuffer();
  let flagged = true;
  let input;
  const mock = t.mock.method(globalThis, "fetch", async (url, options) => {
    if (url.includes("geoapify.com")) return new Response(null, { status: 503 });
    input = JSON.parse(options.body).input;
    return Response.json({ results: [moderationResult(flagged)] });
  });
  const url = baseUrl + "/api/posts";
  function upload(bytes, id) {
    const body = new FormData();
    body.append("content", "Trip");
    body.append("location", "Cebu");
    body.append("image", new Blob([bytes], { type: "image/png" }), "photo.png");
    return localFetch(id ? url + "/" + id : url, { method: id ? "PUT" : "POST", body });
  }
  assert.equal((await upload("broken")).status, 400);
  assert.equal((await upload(Buffer.alloc(5242881))).status, 413);
  assert.equal(mock.mock.callCount(), 0);
  assert.equal((await upload(png)).status, 422);
  flagged = undefined;
  assert.equal((await upload(png)).status, 502);
  assert.deepEqual(await (await localFetch(url)).json(), []);
  assert.equal((await fs.readdir(dir)).includes("uploads"), false);
  flagged = false;
  const response = await upload(png);
  assert.equal(response.status, 201);
  const post = await response.json();
  assert.equal(post.location, "Cebu");
  assert.deepEqual(input[0], { type: "text", text: "Trip" });
  assert.equal(input[1].type, "image_url");
  const bytes = await (await localFetch(baseUrl + post.image)).arrayBuffer();
  assert.equal(input[1].image_url.url, "data:image/jpeg;base64," + Buffer.from(bytes).toString("base64"));
  const postUrl = url + "/" + post.id;
  function edit(removeImage) {
    return localFetch(postUrl, { method: "PUT", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ content: "Updated", removeImage }) });
  }
  assert.equal((await (await edit()).json()).image, post.image);
  flagged = true;
  assert.equal((await upload(png, post.id)).status, 422);
  assert.equal((await (await localFetch(url)).json())[0].image, post.image);
  flagged = false;
  const replacement = await (await upload(png, post.id)).json();
  assert.notEqual(replacement.image, post.image);
  assert.equal((await localFetch(baseUrl + post.image)).status, 404);
  assert.equal((await (await edit("true")).json()).image, undefined);
  assert.deepEqual(await fs.readdir(path.join(dir, "uploads")), []);
  assert.equal((await upload(png, post.id)).status, 200);
  assert.equal((await localFetch(postUrl, { method: "DELETE" })).status, 200);
  assert.deepEqual(await fs.readdir(path.join(dir, "uploads")), []);
});

test("post locations persist independently and support edits and removal", async t => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "connectly-places-"));
  app.locals.dataDir = dir;
  t.after(async () => {
    app.locals.dataDir = originalDir;
    await fs.rm(dir, { recursive: true, force: true });
  });
  await fs.writeFile(path.join(dir, "users.json"), JSON.stringify([
    { name: "Mika", username: "@mikas", location: "Cebu" }
  ]));
  await fs.writeFile(path.join(dir, "posts.json"), "[]");
  t.mock.method(globalThis, "fetch", async url => {
    if (!url.includes("geoapify.com")) return Response.json({ results: [moderationResult(false)] });
    const city = new URL(url).searchParams.get("text");
    if (city === "Unknown") return Response.json({ results: [] });
    if (city === "Offline") throw new Error("offline");
    return Response.json({ results: [{ formatted: city, result_type: "city",
      lat: 14.59, lon: 120.98, rank: { confidence: 0.97 } }] });
  });
  const url = baseUrl + "/api/posts";
  const save = (id, location) => localFetch(id ? url + "/" + id : url, {
    method: id ? "PUT" : "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ content: "Trip", location })
  });
  const read = async () => (await (await localFetch(url)).json())[0].location;
  const updateProfile = location => localFetch(baseUrl + "/api/users/@mikas", {
    method: "PUT", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name: "Mika", bio: "Hello", location, locationDetails: { latitude: 90 } })
  });
  assert.equal((await updateProfile("Manila")).status, 200);
  assert.equal((await updateProfile("Unknown")).status, 422);
  const users = await (await localFetch(baseUrl + "/api/users")).json();
  assert.equal(users[0].locationDetails.latitude, 14.59);
  const created = await save(null, "  Manila  ");
  assert.equal(created.status, 201);
  const { id } = await created.json();
  assert.equal(await read(), "Manila");
  const details = async () => (await (await localFetch(url)).json())[0].locationDetails;
  assert.deepEqual(await details(), { formatted: "Manila", latitude: 14.59, longitude: 120.98, confidence: 0.97 });
  assert.equal((await save(id, "Unknown")).status, 422);
  assert.equal((await details()).formatted, "Manila");
  assert.equal((await save(id)).status, 200);
  assert.equal(await read(), "Manila");
  assert.equal((await save(id, "Makati")).status, 200);
  assert.equal((await details()).formatted, "Makati");
  for (const invalid of [123, {}, "x".repeat(101), "a\nb"]) {
    assert.equal((await save(id, invalid)).status, 400);
    assert.equal((await save(null, invalid)).status, 400);
    assert.equal(await read(), "Makati");
  }
  assert.equal((await save(id, "Offline")).status, 200);
  assert.equal(await details(), undefined);
  assert.equal((await save(id, "")).status, 200);
  assert.equal(await read(), "");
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
      Response.json({ results: [moderationResult(true)] })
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

    const incomplete = moderationResult(false);
    delete incomplete.category_scores.violence;
    moderation.mock.mockImplementation(async () => Response.json({ results: [incomplete] }));
    assert.equal((await submit("Unchecked submission")).status, 502);
    assert.deepEqual(await fs.readFile(postsPath), before);

    // Confirm the route actually writes to the file being checked.
    moderation.mock.mockImplementation(async () =>
      Response.json({ results: [moderationResult(false)] })
    );
    const approved = await submit("Approved submission");
    assert.equal(approved.status, method === "PUT" ? 200 : 201);
    const saved = JSON.parse(await fs.readFile(postsPath, "utf8"));
    assert.equal(savedContent(saved), "Approved submission");
  });
}
