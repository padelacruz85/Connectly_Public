const { test } = require("node:test");
const assert = require("node:assert/strict");
const { Readable } = require("node:stream");
const sharp = require("sharp");
const { receiveImage } = require("./imageUpload");

function picture(format, width = 24, height = 12) {
  return sharp({ create: { width, height, channels: 3, background: "blue" } })
    .toFormat(format).toBuffer();
}

// Encode real multipart data and run Multer in memory without starting a server.
async function submit(...files) {
  const form = new FormData();
  form.append("content", "Photo caption");
  for (const file of files) form.append("image", file);
  const request = new Request("http://localhost/api/posts", { method: "POST", body: form });
  const bytes = Buffer.from(await request.arrayBuffer());
  const req = Readable.from([bytes]);
  req.method = "POST";
  req.headers = {
    "content-type": request.headers.get("content-type"),
    "content-length": String(bytes.length)
  };
  return new Promise((resolve, reject) => {
    const res = {
      locals: {},
      status(code) { this.code = code; return this; },
      json(body) { resolve({ code: this.code, body, image: this.locals.image }); }
    };
    receiveImage(req, res, error => {
      if (error) return reject(error);
      resolve({ passed: true, image: res.locals.image, content: req.body.content });
    });
  });
}

function photo(bytes, format = "png") {
  return new File([bytes], "photo." + format, { type: "image/" + format });
}

async function expectRejection(code, ...files) {
  const result = await submit(...files);
  assert.equal(result.code, code);
  assert.ok(result.body.message);
  assert.equal(result.image, undefined);
}

test("posts without an attachment keep their text", async () => {
  assert.deepEqual(await submit(), { passed: true, image: undefined, content: "Photo caption" });
});

for (const format of ["jpeg", "png", "webp"]) {
  test(`accepts ${format} and produces JPEG without enlarging small images`, async () => {
    const result = await submit(photo(await picture(format), format));
    assert.equal(result.passed, true);
    assert.equal(result.content, "Photo caption");
    const { format: output, width, height } = await sharp(result.image).metadata();
    assert.deepEqual([output, width, height], ["jpeg", 24, 12]);
  });
}

test("limits the longest side to 2048 pixels while preserving aspect ratio", async () => {
  const result = await submit(photo(await picture("png", 300, 2400)));
  assert.equal(result.passed, true);
  const { width, height } = await sharp(result.image).metadata();
  assert.deepEqual([width, height], [256, 2048]);
});

test("rejects unsupported GIF files", async () => {
  await expectRejection(400, photo(await picture("gif"), "gif"));
});

test("rejects uploads over 5 MB before decoding", async () => {
  await expectRejection(413, photo(Buffer.alloc(5 * 1024 * 1024 + 1)));
});

test("rejects a truncated PNG", async () => {
  const png = await picture("png");
  await expectRejection(400, photo(png.subarray(0, 32)));
});

test("rejects text disguised as an image", async () => {
  await expectRejection(400, photo("ordinary text"));
});

test("rejects JPEG data labeled as PNG", async () => {
  await expectRejection(400, photo(await picture("jpeg")));
});

test("rejects multiple images in one submission", async () => {
  const file = photo(await picture("png"));
  await expectRejection(400, file, file);
});

test("rejects animated WebP even though static WebP is allowed", async () => {
  const pixels = Buffer.concat([Buffer.alloc(48), Buffer.alloc(48, 255)]);
  const animation = await sharp(pixels, {
    raw: { width: 4, height: 8, channels: 3, pageHeight: 4 }
  }).webp({ delay: [100, 100] }).toBuffer();
  assert.equal((await sharp(animation).metadata()).pages, 2);
  await expectRejection(400, photo(animation, "webp"));
});
