const express = require("express");
const path = require("path");
const fs = require("fs");

require("dotenv").config({ path: path.join(__dirname, ".env") });
const moderationMiddleware = require("./moderation");
const getLocations = require("./geoapify");
const { receiveImage, savePosts } = require("./imageUpload");

const app = express();
const PORT = 3000;
app.locals.dataDir = path.join(__dirname, "data");

app.use(express.json());
app.use(express.static(path.join(__dirname, "public")));
app.get("/uploads/:name", (req, res) => {
  if (!/^[a-f0-9-]{36}\.jpg$/.test(req.params.name)) return res.sendStatus(404);
  res.sendFile(req.params.name, { root: path.join(app.locals.dataDir, "uploads") }, error => {
    if (error && !res.headersSent) res.sendStatus(error.status || 500);
  });
});

app.get("/api/locations", getLocations);

app.get("/api/posts", (req, res) => {
  const postsPath = path.join(app.locals.dataDir, "posts.json");
  const usersPath = path.join(app.locals.dataDir, "users.json");

  fs.readFile(postsPath, "utf8", (postsError, postsData) => {
    if (postsError) {
      return res.status(500).json({
        message: "Unable to load posts."
      });
    }

    fs.readFile(usersPath, "utf8", (usersError, usersData) => {
      if (usersError) {
        return res.status(500).json({
          message: "Unable to load users."
        });
      }

      const posts = JSON.parse(postsData);
      const users = JSON.parse(usersData);

      const getCurrentName = (username, fallbackName) => {
        const user = users.find(
          (item) => item.username === username
        );

        return user ? user.name : fallbackName;
      };

      const resolvedPosts = posts.map((post) => ({
        ...post,

        author: getCurrentName(
          post.username,
          post.author
        ),

        comments: (post.comments || []).map((comment) => ({
          ...comment,

          author: getCurrentName(
            comment.username,
            comment.author
          )
        }))
      }));

      res.json(resolvedPosts);
    });
  });
});

app.get("/api/users", (req, res) => {
  const usersPath = path.join(app.locals.dataDir, "users.json");

  fs.readFile(usersPath, "utf8", (err, data) => {
    if (err) {
      return res.status(500).json({
        message: "Unable to load users."
      });
    }

    const users = JSON.parse(data);
    res.json(users);
  });
});

app.put("/api/users/:username", validateLocation, (req, res) => {
  const usersPath = path.join(app.locals.dataDir, "users.json");
  const username = req.params.username;

  const name = req.body.name?.trim();
  const bio = req.body.bio?.trim();
  const location = req.body.location?.trim();

  if (!name || !bio || !location) {
    return res.status(400).json({
      message: "Name, bio, and location are required."
    });
  }

  fs.readFile(usersPath, "utf8", (readError, data) => {
    if (readError) {
      return res.status(500).json({
        message: "Unable to load users."
      });
    }

    const users = JSON.parse(data);

    const user = users.find(
      (item) => item.username === username
    );

    if (!user) {
      return res.status(404).json({
        message: "User not found."
      });
    }

    user.name = name;
    user.bio = bio;
    setLocation(user, location, res.locals.locationDetails);

    fs.writeFile(
      usersPath,
      JSON.stringify(users, null, 2),
      "utf8",
      (writeError) => {
        if (writeError) {
          return res.status(500).json({
            message: "Unable to update profile."
          });
        }

        res.json(user);
      }
    );
  });
});

function setLocation(record, location, details) {
  if (location === undefined) return;
  if (details) record.locationDetails = details;
  else if (!location || record.location !== location) delete record.locationDetails;
  record.location = location;
}

async function validateLocation(req, res, next) {
  const location = req.body?.location;
  if (location === undefined) return next();
  if (typeof location !== "string" || location.trim().length > 100 ||
      /[\x00-\x1f\x7f]/.test(location)) {
    return res.status(400).json({
      message: "Enter a single-line location of up to 100 characters or leave it blank."
    });
  }
  req.body.location = location.trim();
  if (!req.body.location) return next();
  try {
    res.locals.locationDetails = await getLocations.forwardGeocode(req.body.location);
  } catch {
    // Keep manual entry available during outages, without inventing coordinates.
    return next();
  }
  if (!res.locals.locationDetails) {
    return res.status(422).json({
      message: "Could not identify a unique city with enough confidence. Include the region and country or choose a suggestion."
    });
  }
  next();
}

app.post("/api/posts", receiveImage, validateLocation, moderationMiddleware, (req, res) => {
  const postsPath = path.join(app.locals.dataDir, "posts.json");
  const usersPath = path.join(app.locals.dataDir, "users.json");
  const content = res.locals.content;

  fs.readFile(usersPath, "utf8", (userError, userData) => {
    if (userError) {
      return res.status(500).json({
        message: "Unable to load current user."
      });
    }

    const users = JSON.parse(userData);

    const currentUser = users.find(
      (user) => user.username === "@mikas"
    );

    if (!currentUser) {
      return res.status(404).json({
        message: "Current user not found."
      });
    }

    fs.readFile(postsPath, "utf8", (readError, data) => {
      if (readError) {
        return res.status(500).json({
          message: "Unable to load posts."
        });
      }

      const posts = JSON.parse(data);

      const newPost = {
        id: Date.now(),
        author: currentUser.name,
        username: currentUser.username,
        content: content,
        location: req.body.location ?? "",
        locationDetails: res.locals.locationDetails,
        likes: 0,
        likedBy: [],
        comments: []
      };

      posts.unshift(newPost);

      savePosts(req, res, posts, newPost);
    });
  });
});


app.delete("/api/posts/:id", (req, res) => {
  const postsPath = path.join(app.locals.dataDir, "posts.json");
  const postId = Number(req.params.id);

  fs.readFile(postsPath, "utf8", (readError, data) => {
    if (readError) {
      return res.status(500).json({
        message: "Unable to load posts."
      });
    }

    const posts = JSON.parse(data);

    const post = posts.find((item) => item.id === postId);

    if (!post) {
      return res.status(404).json({
        message: "Post not found."
      });
    }

    if (post.username !== "@mikas") {
      return res.status(403).json({
        message: "You can only delete your own posts."
      });
    }

    const updatedPosts = posts.filter((item) => item.id !== postId);

    savePosts(req, res, updatedPosts, null, post.image);
  });
});

app.put("/api/posts/:id", receiveImage, validateLocation, moderationMiddleware, (req, res) => {
  const postsPath = path.join(app.locals.dataDir, "posts.json");
  const postId = Number(req.params.id);
  const content = res.locals.content;

  fs.readFile(postsPath, "utf8", (readError, data) => {
    if (readError) {
      return res.status(500).json({
        message: "Unable to load posts."
      });
    }

    const posts = JSON.parse(data);
    const post = posts.find((item) => item.id === postId);

    if (!post) {
      return res.status(404).json({
        message: "Post not found."
      });
    }

    if (post.username !== "@mikas") {
      return res.status(403).json({
        message: "You can only edit your own posts."
      });
    }

    post.content = content;
    setLocation(post, req.body.location, res.locals.locationDetails);

    savePosts(req, res, posts, post, post.image);
  });
});

app.post("/api/posts/:id/like", (req, res) => {
  const postsPath = path.join(app.locals.dataDir, "posts.json");
  const postId = Number(req.params.id);
  const currentUser = "@mikas";

  fs.readFile(postsPath, "utf8", (readError, data) => {
    if (readError) {
      return res.status(500).json({
        message: "Unable to load posts."
      });
    }

    const posts = JSON.parse(data);
    const post = posts.find((item) => item.id === postId);

    if (!post) {
      return res.status(404).json({
        message: "Post not found."
      });
    }

    if (!Array.isArray(post.likedBy)) {
      post.likedBy = [];
    }

    const alreadyLiked = post.likedBy.includes(currentUser);

    if (alreadyLiked) {
      post.likedBy = post.likedBy.filter(
        (username) => username !== currentUser
      );

      post.likes = Math.max(0, post.likes - 1);
    } else {
      post.likedBy.push(currentUser);
      post.likes += 1;
    }

    fs.writeFile(
      postsPath,
      JSON.stringify(posts, null, 2),
      "utf8",
      (writeError) => {
        if (writeError) {
          return res.status(500).json({
            message: "Unable to update likes."
          });
        }

        res.json(post);
      }
    );
  });
});

async function loadOwnedComment(req, res) {
  try {
    const file = path.join(app.locals.dataDir, "posts.json");
    const posts = JSON.parse(await fs.promises.readFile(file, "utf8"));
    const post = posts.find(item => item.id === Number(req.params.id));
    const comment = post?.comments?.find(item => item.id === Number(req.params.commentId));
    if (!comment) {
      res.status(404).json({ message: "Comment not found." });
    } else if (comment.username !== "@mikas") {
      const action = req.method === "DELETE" ? "delete" : "edit";
      res.status(403).json({ message: `You can only ${action} your own comments.` });
    } else {
      return { posts, post, comment };
    }
  } catch {
    res.status(500).json({ message: "Unable to load comments." });
  }
}

app.delete("/api/posts/:id/comments/:commentId", async (req, res) => {
  const current = await loadOwnedComment(req, res);
  if (!current) return;
  const { posts, post, comment } = current;
  post.comments.splice(post.comments.indexOf(comment), 1);
  return savePosts(req, res, posts, { message: "Comment deleted." });
});

app.put("/api/posts/:id/comments/:commentId",
  async (req, res, next) => {
    if (await loadOwnedComment(req, res)) next();
  },
  moderationMiddleware,
  async (req, res) => {
    // Reload after moderation to preserve changes made during the external request.
    const current = await loadOwnedComment(req, res);
    if (!current) return;
    current.comment.content = res.locals.content;
    return savePosts(req, res, current.posts, current.comment);
  }
);

app.post("/api/posts/:id/comments", moderationMiddleware, (req, res) => {
  const postsPath = path.join(app.locals.dataDir, "posts.json");
  const usersPath = path.join(app.locals.dataDir, "users.json");

  const postId = Number(req.params.id);
  const content = res.locals.content;

  fs.readFile(usersPath, "utf8", (userError, userData) => {
    if (userError) {
      return res.status(500).json({
        message: "Unable to load current user."
      });
    }

    const users = JSON.parse(userData);

    const currentUser = users.find(
      (user) => user.username === "@mikas"
    );

    if (!currentUser) {
      return res.status(404).json({
        message: "Current user not found."
      });
    }

    fs.readFile(postsPath, "utf8", (readError, data) => {
      if (readError) {
        return res.status(500).json({
          message: "Unable to load posts."
        });
      }

      const posts = JSON.parse(data);
      const post = posts.find((item) => item.id === postId);

      if (!post) {
        return res.status(404).json({
          message: "Post not found."
        });
      }

      if (!Array.isArray(post.comments)) {
        post.comments = [];
      }

      const newComment = {
        id: Date.now(),
        author: currentUser.name,
        username: currentUser.username,
        content: content
      };

      post.comments.push(newComment);

      fs.writeFile(
        postsPath,
        JSON.stringify(posts, null, 2),
        "utf8",
        (writeError) => {
          if (writeError) {
            return res.status(500).json({
              message: "Unable to save comment."
            });
          }

          res.status(201).json(newComment);
        }
      );
    });
  });
});

if (require.main === module) {
  app.listen(PORT, () => {
    console.log(`Connectly is running at http://localhost:${PORT}`);
  });
}

module.exports = app;
