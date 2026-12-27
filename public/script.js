const postList = document.querySelector("#post-list");
const postContent = document.querySelector("#post-content");
const postLocation = document.querySelector("#post-location");
const createPostButton = document.querySelector("#create-post-button");

const sidebarAvatar = document.querySelector("#sidebar-avatar");
const sidebarName = document.querySelector("#sidebar-name");
const sidebarUsername = document.querySelector("#sidebar-username");

const feed = document.querySelector(".feed");
const profileView = document.querySelector("#profile-view");

const discoverView = document.querySelector("#discover-view");
const discoverSearch = document.querySelector("#discover-search");
const discoverResults = document.querySelector("#discover-results");

const homeButton = document.querySelector("#home-button");
const profileButton = document.querySelector("#profile-button");
const discoverButton = document.querySelector("#discover-button");

const profileAvatar = document.querySelector("#profile-avatar");
const profileName = document.querySelector("#profile-name");
const profileUsername = document.querySelector("#profile-username");
const profileBio = document.querySelector("#profile-bio");
const profileLocation = document.querySelector("#profile-location");

const editProfileButton = document.querySelector("#edit-profile-button");
const profileForm = document.querySelector("#profile-form");
const editName = document.querySelector("#edit-name");
const editBio = document.querySelector("#edit-bio");
const editLocation = document.querySelector("#edit-location");
const cancelProfileEdit = document.querySelector("#cancel-profile-edit");

let editingPostId = null;
const cancelPostEdit = document.querySelector("#cancel-post-edit");

class InteractionError extends Error {}

function reportFailure(error, fallback) {
  console.error(error);
  window.alert(error instanceof InteractionError ? error.message : fallback);
}

async function checkResponse(response) {
  if (!response.ok) {
    const data = await response.json().catch(() => ({}));

    if (typeof data?.message === "string" && data.message.trim()) {
      throw new InteractionError(data.message);
    }
    throw new Error(`HTTP ${response.status}`);
  }
}

// DISPLAY POSTS

function element(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text != null) node.textContent = text;
  return node;
}

function button(className, label) {
  const node = element("button", className, label);
  node.type = "button";
  return node;
}

function userButton(className, name, username) {
  const node = button(className, name);
  node.dataset.username = username;
  return node;
}

function geographicSummary(details) {
  if (!details) return "Unverified location";
  return `${details.formatted} · Latitude ${details.latitude.toFixed(5)} · Longitude ${details.longitude.toFixed(5)} · Match confidence ${Math.round(details.confidence * 100)}%`;
}

function renderComment(postId, comment) {
  const row = element("div", "comment");
  const text = element("p", null, comment.content);
  row.append(element("strong", null, comment.author), element("span", null, comment.username), text);
  if (comment.username !== "@mikas") return row;

  const edit = button("edit-comment", "Edit");
  const form = element("form", "comment-editor");
  const input = element("textarea", "comment-input");
  input.rows = 2;
  input.setAttribute("aria-label", "Edit your comment");
  const save = button("save-comment", "Save Changes");
  save.type = "submit";
  const cancel = button("cancel-comment", "Cancel");
  form.hidden = true;
  form.append(input, save, cancel);
  const remove = button("delete-comment", "Delete");
  row.append(edit, form, remove);
  remove.addEventListener("click", async () => {
    if (remove.disabled || !window.confirm("Delete your comment? This cannot be undone.")) return;
    edit.disabled = remove.disabled = true;
    try {
      const response = await fetch(`/api/posts/${postId}/comments/${comment.id}`, {
        method: "DELETE"
      });
      await checkResponse(response);
      row.remove();
    } catch (error) {
      edit.disabled = remove.disabled = false;
      reportFailure(error, "Unable to delete your comment. Please try again.");
    }
  });

  function closeEditor() {
    form.hidden = true;
    remove.hidden = edit.hidden = text.hidden = false;
    input.value = "";
    edit.focus();
  }
  edit.addEventListener("click", () => {
    input.value = text.textContent;
    remove.hidden = edit.hidden = text.hidden = true;
    form.hidden = false;
    input.focus();
  });
  cancel.addEventListener("click", closeEditor);
  form.addEventListener("submit", async event => {
    event.preventDefault();
    if (save.disabled) return;
    input.disabled = save.disabled = cancel.disabled = true;
    try {
      const response = await fetch(`/api/posts/${postId}/comments/${comment.id}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ content: input.value.trim() })
      });
      await checkResponse(response);
      text.textContent = (await response.json()).content;
      closeEditor();
    } catch (error) {
      reportFailure(error, "Unable to save your comment. Please try again.");
    } finally {
      input.disabled = save.disabled = cancel.disabled = false;
    }
  });
  return row;
}

function renderPost(post) {
  const article = element("article", "post");
  const header = element("div", "post-header");
  const author = element("div");
  author.append(
    userButton("user-link", post.author, post.username),
    element("span", null, post.username)
  );
  if (post.location) {
    const place = element("details", "post-location");
    place.append(element("summary", null, "📍 " + post.location),
      element("small", null, geographicSummary(post.locationDetails)));
    author.append(place);
  }
  header.append(element("div", "post-avatar", post.author.charAt(0)), author);
  article.append(header, element("p", "post-content", post.content));

  if (typeof post.image === "string" && post.image.trim()) {
    const url = URL.parse(post.image, document.baseURI);
    if (url && ["http:", "https:"].includes(url.protocol)) {
      const image = element("img", "post-image");
      image.src = url.href;
      image.alt = "Image shared with this post";
      article.append(image);
    }
  }

  function postButton(className, label) {
    const node = button(className, label);
    node.dataset.id = post.id;
    return node;
  }

  const actions = element("div", "post-actions");
  const heart = post.likedBy?.includes("@mikas") ? "♥" : "♡";
  actions.append(
    postButton("like-post", `${heart} ${post.likes}`),
    postButton("comment-post", "Comment")
  );
  if (post.username === "@mikas") {
    actions.append(postButton("edit-post", "Edit"), postButton("delete-post", "Delete"));
  }

  const comments = element("div", "comments");
  for (const comment of post.comments || []) {
    comments.append(renderComment(post.id, comment));
  }

  const form = element("div", "comment-form");
  form.id = `comment-form-${post.id}`;
  const input = element("input", "comment-input");
  input.type = "text";
  input.placeholder = "Write a comment...";
  form.append(input, postButton("submit-comment", "Add Comment"));
  article.append(actions, comments, form);
  return article;
}

function displayPosts(posts) {
  postList.replaceChildren(...posts.map(renderPost));
}


// LOAD POSTS

async function loadPosts() {
  try {
    const response = await fetch("/api/posts");
    await checkResponse(response);
    const posts = await response.json();

    displayPosts(posts);
  } catch (error) {
    postList.replaceChildren(element("p", null, "Unable to load posts."));
    console.error(error);
  }
}


// CREATE OR UPDATE A POST

const imagePicker = document.querySelector("#post-image");
const preview = document.querySelector("#image-preview");
const removeImage = document.querySelector("#remove-image");
const uploadStatus = document.querySelector("#upload-status");
let attachment = null;
let previewUrl = "";
let removingImage = false;

function showImage(file, existing = "") {
  if (previewUrl) URL.revokeObjectURL(previewUrl);
  attachment = file;
  previewUrl = file ? URL.createObjectURL(file) : "";
  const src = previewUrl || existing;
  preview.hidden = removeImage.hidden = !src;
  if (src) preview.src = src;
  else preview.removeAttribute("src");
  removingImage = false;
  uploadStatus.textContent = "";
}

imagePicker.addEventListener("change", () => {
  const file = imagePicker.files[0];
  if (!file) return;
  imagePicker.value = "";
  if (!["image/jpeg", "image/png", "image/webp"].includes(file.type) ||
      !file.size || file.size > 5 * 1024 * 1024) {
    uploadStatus.textContent = "Choose a JPEG, PNG or WebP up to 5 MB. Your attachment hasn't changed.";
    return;
  }
  showImage(file);
});

removeImage.addEventListener("click", () => {
  showImage(null);
  removingImage = true;
});

function resetPostEditor() {
  editingPostId = null;
  createPostButton.textContent = "Post";
  cancelPostEdit.hidden = true;
  postContent.value = "";
  postLocation.value = "";
  showImage(null);
  resetPostLocation();
}

cancelPostEdit.addEventListener("click", () => {
  resetPostEditor();
  postContent.focus();
});

createPostButton.addEventListener("click", async () => {
  if (createPostButton.disabled) return;
  const content = postContent.value.trim();
  const location = postLocation.value.trim();
  const editing = editingPostId !== null;
  const controls = [postContent, postLocation, imagePicker, removeImage, createPostButton, cancelPostEdit];
  controls.forEach(control => { control.disabled = true; });
  uploadStatus.textContent = attachment ? "Checking text and image…" : "Checking text…";
  try {
    const request = { method: editing ? "PUT" : "POST" };
    if (attachment) {
      request.body = new FormData();
      request.body.append("content", content);
      request.body.append("location", location);
      request.body.append("image", attachment);
    } else {
      request.headers = { "Content-Type": "application/json" };
      request.body = JSON.stringify({ content, location,
        removeImage: editing && removingImage ? "true" : undefined });
    }
    const response = await fetch(editing ? "/api/posts/" + editingPostId : "/api/posts", request);
    await checkResponse(response);
    resetPostEditor();
    await loadPosts();
  } catch (error) {
    reportFailure(error, "Unable to save your post. Please try again.");
  } finally {
    controls.forEach(control => { control.disabled = false; });
    uploadStatus.textContent = "";
  }
});


// EDIT OR DELETE A POST

postList.addEventListener("click", async (event) => {

      // VIEW USER PROFILE

  if (event.target.classList.contains("user-link")) {
    const username = event.target.dataset.username;

    if (!await loadUserProfile(username)) return;

    feed.style.display = "none";
    profileView.classList.add("active");

    return;
  }

  // LIKE

  if (event.target.classList.contains("like-post")) {
    const postId = event.target.dataset.id;

    try {
      const response = await fetch(`/api/posts/${postId}/like`, {
        method: "POST"
      });

      await checkResponse(response);

      await loadPosts();
    } catch (error) {
      reportFailure(error, "Unable to update your like. Please try again.");
    }

    return;
  }


  // SHOW COMMENT FORM

  if (event.target.classList.contains("comment-post")) {
    const postId = event.target.dataset.id;
    const commentForm = document.getElementById(`comment-form-${postId}`);

    commentForm.classList.toggle("active");

    if (commentForm.classList.contains("active")) {
      commentForm.querySelector(".comment-input").focus();
    }

    return;
  }


  // ADD COMMENT

  if (event.target.classList.contains("submit-comment")) {
    const postId = event.target.dataset.id;

    const commentForm = document.getElementById(`comment-form-${postId}`);

    const commentInput =
      commentForm.querySelector(".comment-input");

    const content = commentInput.value.trim();

    try {
      const response = await fetch(
        `/api/posts/${postId}/comments`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json"
          },
          body: JSON.stringify({
            content: content
          })
        }
      );

      await checkResponse(response);

      await loadPosts();
    } catch (error) {
      reportFailure(error, "Unable to submit your comment. Please try again.");
    }

    return;
  }


  // EDIT

  if (event.target.classList.contains("edit-post")) {
    const postId = Number(event.target.dataset.id);

    try {
      const response = await fetch("/api/posts");
      await checkResponse(response);
      const posts = await response.json();

      const post = posts.find((item) => item.id === postId);

      if (!post) {
        throw new InteractionError("This post is no longer available.");
      }

      if (createPostButton.disabled) return;
      showImage(null, post.image);
      postContent.value = post.content;
      postLocation.value = post.location ?? "";
      resetPostLocation();
      editingPostId = post.id;
      cancelPostEdit.hidden = false;
      createPostButton.textContent = "Save Changes";

      postContent.focus();

      window.scrollTo({
        top: 0,
        behavior: "smooth"
      });
    } catch (error) {
      reportFailure(error, "Unable to open this post for editing. Please try again.");
    }

    return;
  }


  // DELETE

  if (event.target.classList.contains("delete-post")) {
    const postId = event.target.dataset.id;

    try {
      const response = await fetch(`/api/posts/${postId}`, {
        method: "DELETE"
      });

      await checkResponse(response);

      await loadPosts();
    } catch (error) {
      reportFailure(error, "Unable to delete this post. Please try again.");
    }
  }
});


// INITIAL LOAD

async function loadUserProfile(username) {
  try {
    const response = await fetch("/api/users");

    await checkResponse(response);

    const users = await response.json();

    const user = users.find(
      (item) => item.username === username
    );

    if (!user) {
      throw new InteractionError("User not found.");
    }

    profileName.textContent = user.name;
    profileUsername.textContent = user.username;
    profileBio.textContent = user.bio;
    profileLocation.textContent = user.location;
    document.querySelector("#profile-geography").textContent =
      user.location ? geographicSummary(user.locationDetails) : "";

    const initials = user.name
      .split(" ")
      .map((part) => part.charAt(0))
      .join("")
      .toUpperCase();

    profileAvatar.textContent = initials;

    if (user.username === "@mikas") {
      editProfileButton.style.display = "";

      sidebarName.textContent = user.name;
      sidebarUsername.textContent = user.username;
      sidebarAvatar.textContent = initials;

    } else {
      editProfileButton.style.display = "none";
      profileForm.classList.remove("active");
    }
    return true;
  } catch (error) {
    reportFailure(error, "Unable to load this profile. Please try again.");
    return false;
  }
}

async function loadDiscoverResults(searchTerm = "") {
  try {
    const [usersResponse, postsResponse] = await Promise.all([
      fetch("/api/users"),
      fetch("/api/posts")
    ]);

    if (!usersResponse.ok || !postsResponse.ok) {
      throw new Error("Unable to load Discover.");
    }

    const users = await usersResponse.json();
    const posts = await postsResponse.json();

    const term = searchTerm.trim().toLowerCase();

    const matchingUsers = users.filter((user) => {
      return (
        user.name.toLowerCase().includes(term) ||
        user.username.toLowerCase().includes(term) ||
        user.bio.toLowerCase().includes(term)
      );
    });

    const matchingPosts = posts.filter((post) => {
      return (
        post.content.toLowerCase().includes(term) ||
        post.author.toLowerCase().includes(term) ||
        post.username.toLowerCase().includes(term)
      );
    });

    const people = element("div", "discover-section");
    people.append(element("h2", null, "People"));
    if (!matchingUsers.length) people.append(element("p", null, "No people found."));
    for (const user of matchingUsers) {
      const row = element("div", "discover-result");
      row.append(
        userButton("discover-user", user.name, user.username),
        element("p", null, `${user.username} · ${user.bio}`)
      );
      people.append(row);
    }

    const results = element("div", "discover-section");
    results.append(element("h2", null, "Posts"));
    if (!matchingPosts.length) results.append(element("p", null, "No posts found."));
    for (const post of matchingPosts) {
      const row = element("div", "discover-result");
      row.append(element("strong", null, post.author), element("p", null, post.content));
      results.append(row);
    }
    discoverResults.replaceChildren(people, results);
  } catch (error) {
    discoverResults.replaceChildren(element("p", null, "Unable to load Discover."));

    console.error(error);
  }
}

discoverButton.addEventListener("click", async () => {
  feed.style.display = "none";
  profileView.classList.remove("active");
  discoverView.classList.add("active");

  discoverSearch.value = "";

  await loadDiscoverResults();
});

discoverSearch.addEventListener("input", () => {
  loadDiscoverResults(discoverSearch.value);
});

discoverResults.addEventListener("click", async (event) => {
  if (!event.target.classList.contains("discover-user")) {
    return;
  }

  const username = event.target.dataset.username;

  if (!await loadUserProfile(username)) return;

  discoverView.classList.remove("active");
  profileView.classList.add("active");
});

profileButton.addEventListener("click", async () => {
  if (!await loadUserProfile("@mikas")) return;

  feed.style.display = "none";
  discoverView.classList.remove("active");
  profileView.classList.add("active");
});

homeButton.addEventListener("click", () => {
  profileView.classList.remove("active");
  discoverView.classList.remove("active");
  feed.style.display = "";
});

const resetLocationSuggestions = setupLocationSearch(
  editLocation, document.querySelector("#location-options"), document.querySelector("#location-status")
);
const resetPostLocation = setupLocationSearch(
  postLocation, document.querySelector("#post-location-options"), document.querySelector("#post-location-status")
);

function setupLocationSearch(input, locationOptions, locationStatus) {
  let locationTimer;
  let locationRequest;

  function resetLocationSuggestions() {
    clearTimeout(locationTimer);
    locationRequest?.abort();
    locationOptions.replaceChildren();
    locationStatus.textContent = "Type 3 characters for city suggestions.";
  }

  input.addEventListener("input", () => {
    const query = input.value.trim();
    const selected = Array.from(locationOptions.options).some(option => option.value === query);
    resetLocationSuggestions();
    if (query.length > 100) {
      locationStatus.textContent = "Search using up to 100 characters.";
      return;
    }
    if (selected) {
      locationStatus.textContent = "City and coordinates will be checked when you save.";
      return;
    }
    if (query.length < 3) return;

    locationTimer = setTimeout(async () => {
      locationRequest = new AbortController();
      const { signal } = locationRequest;
      locationStatus.textContent = "Searching cities…";
      try {
        const response = await fetch(`/api/locations?q=${encodeURIComponent(query)}`, { signal });
        if (!response.ok) throw new Error("Location lookup failed");
        const cities = (await response.json()).filter(city => city.length <= (input.maxLength > 0 ? input.maxLength : Infinity));
        if (signal.aborted) return;
        locationOptions.replaceChildren(...cities.map(city => new Option(city, city)));
        locationStatus.textContent = cities.length
          ? "Choose a city or enter your own location."
          : "No cities found. You can enter your own location.";
      } catch {
        if (!signal.aborted) {
          locationStatus.textContent = "Suggestions unavailable. Enter your location manually.";
        }
      }
    }, 350);
  });
  return resetLocationSuggestions;
}

editProfileButton.addEventListener("click", () => {
  resetLocationSuggestions();
  editName.value = profileName.textContent;
  editBio.value = profileBio.textContent;
  editLocation.value = profileLocation.textContent;

  profileForm.classList.add("active");
  editProfileButton.style.display = "none";
});

cancelProfileEdit.addEventListener("click", () => {
  resetLocationSuggestions();
  profileForm.classList.remove("active");
  editProfileButton.style.display = "";
});

profileForm.addEventListener("submit", async (event) => {
  event.preventDefault();

  const name = editName.value.trim();
  const bio = editBio.value.trim();
  const location = editLocation.value.trim();

  if (!name || !bio || !location) {
    window.alert("Enter your name, bio, and location before saving.");
    (!name ? editName : !bio ? editBio : editLocation).focus();
    return;
  }

  try {
    const response = await fetch("/api/users/@mikas", {
      method: "PUT",
      headers: {
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        name: name,
        bio: bio,
        location: location
      })
    });

    await checkResponse(response);

    profileForm.classList.remove("active");
    editProfileButton.style.display = "";

    resetLocationSuggestions();
    await loadUserProfile("@mikas");
  } catch (error) {
    reportFailure(error, "Unable to save your profile. Please try again.");
  }
});

loadPosts();
loadUserProfile("@mikas");
