const multer = require("multer");
const sharp = require("sharp");
const fs = require("node:fs/promises");
const path = require("node:path");
const { randomUUID } = require("node:crypto");

const parse = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024, files: 1, fields: 4, fieldSize: 100000 }
}).single("image");

function receiveImage(req, res, next) {
  parse(req, res, async error => {
    if (error) {
      const large = error.code === "LIMIT_FILE_SIZE";
      return res.status(large ? 413 : 400).json({
        message: large ? "Choose an image up to 5 MB." : "Invalid upload. Attach only one image."
      });
    }
    if (!req.file) return next();
    try {
      const image = sharp(req.file.buffer, { limitInputPixels: 40000000 });
      const { format, pages } = await image.metadata();
      if (!["jpeg", "png", "webp"].includes(format) ||
          req.file.mimetype !== "image/" + format || pages > 1) {
        throw new Error("Unsupported image");
      }
      res.locals.image = await image.rotate()
        .resize(2048, 2048, { fit: "inside", withoutEnlargement: true })
        .flatten({ background: "white" }).jpeg({ quality: 88 }).toBuffer();
    } catch {
      return res.status(400).json({
        message: "Choose a valid, non-animated JPEG, PNG or WebP image up to 40 megapixels."
      });
    }
    next();
  });
}

async function removeFile(file) {
  try {
    await fs.unlink(file);
  } catch (error) {
    if (error.code !== "ENOENT") console.error("File cleanup failed", error);
  }
}

// Only the normalized bytes checked by moderation can be published.
async function savePosts(req, res, posts, post, previousImage) {
  const dir = req.app.locals.dataDir;
  const temp = path.join(dir, randomUUID() + ".tmp");
  let uploaded;
  try {
    if (res.locals.image) {
      await fs.mkdir(path.join(dir, "uploads"), { recursive: true });
      post.image = "/uploads/" + randomUUID() + ".jpg";
      uploaded = path.join(dir, post.image);
      await fs.writeFile(uploaded, res.locals.image);
    } else if (post && req.body?.removeImage === "true") {
      delete post.image;
    }
    await fs.writeFile(temp, JSON.stringify(posts, null, 2), "utf8");
    await fs.rename(temp, path.join(dir, "posts.json"));
  } catch (error) {
    await removeFile(temp);
    if (uploaded) await removeFile(uploaded);
    console.error("Post storage failed", error);
    return res.status(500).json({ message: "Unable to save changes. Please try again." });
  }
  if (/^\/uploads\/[a-f0-9-]{36}\.jpg$/.test(previousImage) &&
      !posts.some(item => item.image === previousImage)) {
    await removeFile(path.join(dir, previousImage));
  }
  res.status(req.method === "POST" ? 201 : 200).json(post || { message: "Post deleted." });
}

module.exports = { receiveImage, savePosts };
