const express = require("express");
const path = require("path");
const fs = require("fs");

require("dotenv").config({ path: path.join(__dirname, ".env") });
const moderationMiddleware = require("./moderation");

const app = express();
const PORT = 3000;

app.use(express.json());
app.use(express.static(path.join(__dirname, "public")));

app.get("/api/locations", async (req, res) => {
  const query = typeof req.query.q === "string" ? req.query.q.trim() : "";
  if (query.length < 3 || query.length > 100) {
    return res.status(400).json({ message: "Enter 3 to 100 characters." });
  }

  const apiKey = process.env.GEOAPIFY_API_KEY;
  if (!apiKey) {
    return res.status(503).json({ message: "Location service is unavailable." });
  }

  const params = new URLSearchParams({
    text: query, type: "city", format: "json", limit: "5", apiKey
  });
  try {
    const response = await fetch(
      `https://api.geoapify.com/v1/geocode/autocomplete?${params}`,
      { signal: AbortSignal.timeout(5000) }
    );
    if (!response.ok) throw new Error("Geoapify request failed.");
    const { results } = await response.json();
    if (!Array.isArray(results) ||
        !results.every(place => typeof place?.formatted === "string")) {
      throw new Error("Invalid Geoapify response.");
    }
    const names = results.map(place => place.formatted.trim()).filter(Boolean);
    res.json([...new Set(names)]);
  } catch (error) {
    res.status(error.name === "TimeoutError" ? 504 : 502)
      .json({ message: "Unable to retrieve locations." });
  }
});

app.get("/api/posts", (req, res) => {
  const postsPath = path.join(__dirname, "data", "posts.json");
  const usersPath = path.join(__dirname, "data", "users.json");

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
  const usersPath = path.join(__dirname, "data", "users.json");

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

app.put("/api/users/:username", (req, res) => {
  const usersPath = path.join(__dirname, "data", "users.json");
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
    user.location = location;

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

app.post("/api/posts", moderationMiddleware, (req, res) => {
  const postsPath = path.join(__dirname, "data", "posts.json");
  const usersPath = path.join(__dirname, "data", "users.json");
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
        likes: 0,
        likedBy: [],
        comments: []
      };

      posts.unshift(newPost);

      fs.writeFile(
        postsPath,
        JSON.stringify(posts, null, 2),
        "utf8",
        (writeError) => {
          if (writeError) {
            return res.status(500).json({
              message: "Unable to save post."
            });
          }

          res.status(201).json(newPost);
        }
      );
    });
  });
});


app.delete("/api/posts/:id", (req, res) => {
  const postsPath = path.join(__dirname, "data", "posts.json");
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

    fs.writeFile(
      postsPath,
      JSON.stringify(updatedPosts, null, 2),
      "utf8",
      (writeError) => {
        if (writeError) {
          return res.status(500).json({
            message: "Unable to delete post."
          });
        }

        res.json({
          message: "Post deleted."
        });
      }
    );
  });
});

app.put("/api/posts/:id", moderationMiddleware, (req, res) => {
  const postsPath = path.join(__dirname, "data", "posts.json");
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

    fs.writeFile(
      postsPath,
      JSON.stringify(posts, null, 2),
      "utf8",
      (writeError) => {
        if (writeError) {
          return res.status(500).json({
            message: "Unable to update post."
          });
        }

        res.json(post);
      }
    );
  });
});

app.post("/api/posts/:id/like", (req, res) => {
  const postsPath = path.join(__dirname, "data", "posts.json");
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

app.post("/api/posts/:id/comments", moderationMiddleware, (req, res) => {
  const postsPath = path.join(__dirname, "data", "posts.json");
  const usersPath = path.join(__dirname, "data", "users.json");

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

app.listen(PORT, () => {
  console.log(`Connectly is running at http://localhost:${PORT}`);
});
