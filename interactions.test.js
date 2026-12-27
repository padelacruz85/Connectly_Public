const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");

async function setup() {
  const nodes = new Map();
  const alerts = [];
  function node(selector) {
    if (!nodes.has(selector)) {
      nodes.set(selector, {
        style: {},
        value: "draft",
        classList: new Set(),
        querySelector: node,
        addEventListener(type, handler) { this[type] = handler; },
        options: [],
        removeAttribute(name) { delete this[name]; },
        replaceChildren(...items) { this.options = items; },
        focus() { this.focused = true; }
      });
    }
    return nodes.get(selector);
  }
  const context = {
    document: { querySelector: node, getElementById: node, createElement: node },
    window: { alert: message => alerts.push(message), scrollTo() {} },
    AbortController, clearTimeout, URL, FormData,
    Option: class { constructor(value) { this.value = value; } },
    console: { error() {} },
    fetch: async url => Response.json(url === "/api/users"
      ? [{ name: "Test", username: "@mikas" }] : [])
  };
  vm.runInNewContext(fs.readFileSync(require.resolve("./public/script.js"), "utf8"), context);
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(alerts, []);
  context.fetch = async () => { throw new TypeError("offline"); };
  const click = action => node("#post-list").click({
    target: { classList: { contains: name => name === action }, dataset: { id: "1" } }
  });
  return { context, node, alerts, click };
}

test("cancel post editing clears pending changes without saving", async () => {
  const { context, node, click } = await setup();
  let requests = 0;
  context.fetch = async () => {
    requests++;
    return Response.json([{ id: 1, username: "@mikas", content: "Old", image: "/photo.jpg", location: "Cebu" }]);
  };
  await click("edit-post");
  const cancel = node("#cancel-post-edit");
  assert.equal(cancel.hidden, false);
  node("#post-content").value = "Changed";
  node("#remove-image").click();
  cancel.click();
  assert.equal(requests, 1);
  assert.equal(node("#post-content").value, "");
  assert.equal(node("#post-location").value, "");
  assert.equal(node("#image-preview").hidden, true);
  assert.equal(node("#create-post-button").textContent, "Post");
  assert.equal(cancel.hidden, true);
  assert.equal(vm.runInContext("editingPostId", context), null);
});

test("only owned comments have an editor, and cancel restores the saved text", async () => {
  const { context } = await setup();
  context.document.createElement = () => ({
    children: [], append(...children) { this.children.push(...children); },
    addEventListener(type, fn) { this[type] = fn; }, setAttribute() {}, focus() {}
  });
  const comment = { id: 9, username: "@mikas", content: "Original" };
  assert.equal(context.renderComment(1, { ...comment, username: "@other" }).children.length, 3);
  const [, , text, edit, form] = context.renderComment(1, comment).children;
  const [input, , cancel] = form.children;
  const requests = [];
  context.fetch = async (url, options) => {
    requests.push([url, options.method]);
    return Response.json(JSON.parse(options.body));
  };
  edit.click();
  input.value = "Discard";
  cancel.click();
  assert.equal(form.hidden, true);
  assert.equal(requests.length, 0);
  edit.click();
  assert.equal(input.value, "Original");
  input.value = "Updated";
  await form.submit({ preventDefault() {} });
  assert.deepEqual(requests, [["/api/posts/1/comments/9", "PUT"]]);
  assert.equal(text.textContent, "Updated");
});

test("comment deletion requires confirmation and keeps the row on failure", async () => {
  const { context, alerts } = await setup();
  context.document.createElement = () => ({
    children: [], append(...children) { this.children.push(...children); },
    addEventListener(type, fn) { this[type] = fn; }, setAttribute() {},
    remove() { this.removed = true; }
  });
  const row = context.renderComment(2, { id: 9, username: "@mikas", content: "Mine" });
  const remove = row.children.find(child => child.className === "delete-comment");
  const requests = [];
  context.fetch = async (url, options) => {
    requests.push([url, options.method]);
    return requests.length === 1 ? Response.json({ message: "Try again" }, { status: 500 }) : Response.json({});
  };
  context.window.confirm = () => false;
  await remove.click();
  assert.equal(requests.length, 0);
  context.window.confirm = () => true;
  await remove.click();
  assert.equal(alerts.pop(), "Try again");
  assert.equal(row.removed, undefined);
  assert.equal(remove.disabled, false);
  await remove.click();
  assert.deepEqual(requests[1], ["/api/posts/2/comments/9", "DELETE"]);
  assert.equal(row.removed, true);
});

test("image preview and draft survive rejection and clear after retry", async () => {
  const { context, node, alerts } = await setup();
  const picker = node("#post-image");
  const preview = node("#image-preview");
  picker.files = [new File(["image"], "photo.png", { type: "image/png" })];
  picker.change();
  assert.match(preview.src, /^blob:/);
  let body;
  context.fetch = async (_, request) => {
    body = request.body;
    return Response.json({ message: "Rejected" }, { status: 422 });
  };
  await node("#create-post-button").click();
  assert.equal(body.get("image").name, "photo.png");
  assert.equal(body.get("content"), "draft");
  assert.equal(alerts.pop(), "Rejected");
  assert.equal(preview.hidden, false);
  assert.equal(node("#post-content").value, "draft");
  context.fetch = async () => Response.json([]);
  await node("#create-post-button").click();
  assert.equal(preview.hidden, true);
  assert.equal(node("#post-content").value, "");
});

test("post search handles no matches, outages, selection and failed saves", async () => {
  const { context, node, alerts, click } = await setup();
  const input = node("#post-location");
  const status = node("#post-location-status");
  context.setTimeout = callback => { context.search = callback; };
  input.value = "Man";
  input.input();
  await context.search();
  assert.match(status.textContent, /manually/);
  context.fetch = async () => Response.json([]);
  input.input();
  await context.search();
  assert.match(status.textContent, /No cities/);
  context.fetch = async () => Response.json(["Manila"]);
  input.input();
  await context.search();
  input.value = node("#post-location-options").options[0].value;
  input.input();
  let payload;
  context.fetch = async (_, request) => {
    payload = JSON.parse(request.body);
    return Response.json({ message: "Rejected" }, { status: 422 });
  };
  await node("#create-post-button").click();
  assert.equal(alerts.pop(), "Rejected");
  assert.equal(payload.location, "Manila");
  assert.equal(input.value, "Manila");
  assert.equal(node("#post-content").value, "draft");
  context.fetch = async () => Response.json([{ id: 1, content: "Trip", location: "Cebu" }]);
  await click("edit-post");
  assert.equal(input.value, "Cebu");
});

test("network failures give action-specific feedback and retain drafts", async () => {
  const { node, alerts, click } = await setup();
  await node("#create-post-button").click();
  assert.match(alerts.pop(), /save your post/);
  assert.equal(node("#post-content").value, "draft");
  for (const [action, message] of [
    ["like-post", /like/], ["edit-post", /editing/],
    ["delete-post", /delete/], ["submit-comment", /comment/]
  ]) {
    await click(action);
    assert.match(alerts.pop(), message);
  }
  assert.equal(node(".comment-input").value, "draft");
  await node("#profile-form").submit({ preventDefault() {} });
  assert.match(alerts.pop(), /save your profile/);
  assert.equal(node("#edit-name").value, "draft");
});

test("failed profile lookup keeps the feed visible", async () => {
  const { node, alerts, click } = await setup();
  await click("user-link");
  assert.match(alerts.pop(), /load this profile/);
  assert.notEqual(node(".feed").style.display, "none");
  assert.equal(node("#profile-view").classList.has("active"), false);
});

test("server rejection and missing edit target are explained", async () => {
  const { context, alerts, click } = await setup();
  context.fetch = async () => Response.json({ message: "Permission denied" }, { status: 403 });
  await click("delete-post");
  assert.equal(alerts.pop(), "Permission denied");
  context.fetch = async () => Response.json([]);
  await click("edit-post");
  assert.match(alerts.pop(), /no longer available/);
});
