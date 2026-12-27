async function moderateContent(content, image) {
  const requestBody = JSON.stringify({
    model: "omni-moderation-latest",
    input: image ? [
      { type: "text", text: content },
      {
        type: "image_url",
        image_url: {
          url: "data:image/jpeg;base64," + image.toString("base64")
        }
      }
    ] : content
  });

  const response = await fetch(
    "https://api.openai.com/v1/moderations",
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Authorization":
          `Bearer ${process.env.OPENAI_API_KEY}`
      },
      body: requestBody,
      signal: AbortSignal.timeout(image ? 20000 : 5000)
    }
  );

  if (!response.ok) {
    throw new Error("Moderation API request failed.");
  }

  const data = await response.json();

  return transformModeration(
    validateModeration(data)
  );
}

const requiredCategories = [
  "harassment", "harassment/threatening", "hate", "hate/threatening",
  "illicit", "illicit/violent", "self-harm", "self-harm/intent",
  "self-harm/instructions", "sexual", "sexual/minors", "violence", "violence/graphic"
];

function validateModeration(data) {
  if (
    !Array.isArray(data?.results) ||
    data.results.length !== 1 ||
    typeof data.results[0]?.flagged !== "boolean"
  ) {
    throw new Error("Invalid moderation response.");
  }

  const result = data.results[0];
  const { categories, category_scores: scores } = result;
  for (const map of [categories, scores]) {
    if (!map || typeof map !== "object" || Array.isArray(map)) {
      throw new Error("Missing moderation categories or scores.");
    }
  }
  // Validate future categories too, including keys present in only one map.
  const names = new Set([...requiredCategories, ...Object.keys(categories), ...Object.keys(scores)]);
  for (const name of names) {
    const score = scores[name];
    if (!name.trim() || !Object.hasOwn(categories, name) || typeof categories[name] !== "boolean" ||
        !Object.hasOwn(scores, name) || !Number.isFinite(score) || score < 0 || score > 1) {
      throw new Error("Invalid moderation category or score.");
    }
  }
  return result;
}

function transformModeration(result) {
  const flagged = result.flagged || Object.values(result.categories).some(Boolean);
  return {
    flagged,
    allowed: !flagged
  };
}

async function moderationMiddleware(req, res, next) {
  const input = typeof req.body?.content === "string" ? req.body.content.trim() : "";
  if (!input) {
    const label = /\/comments(?:\/[^/]+)?\/?$/.test(req.path) ? "Comment" : "Post";
    return res.status(400).json({ message: label + " content is required." });
  }

  if (!process.env.OPENAI_API_KEY) {
    return res.status(503).json({
      message: "Moderation service unavailable."
    });
  }

  try {
    const moderation = await moderateContent(input, res.locals.image);

    if (!moderation.allowed) {
      return res.status(422).json({
        message: res.locals.image
          ? "Content flagged. Revise your text or replace the image."
          : "Content flagged. Please revise your submission."
      });
    }
  } catch (error) {
    return res.status(error.name === "TimeoutError" ? 504 : 502)
      .json({
        message: "Unable to verify content. Please try again."
      });
  }

  res.locals.content = input;
  next();
}

module.exports = moderationMiddleware;
