async function moderateContent(content) {
  const response = await fetch(
    "https://api.openai.com/v1/moderations",
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Authorization":
          `Bearer ${process.env.OPENAI_API_KEY}`
      },
      body: JSON.stringify({
        model: "omni-moderation-latest",
        input: content
      }),
      signal: AbortSignal.timeout(5000)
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

function validateModeration(data) {
  if (
    !Array.isArray(data?.results) ||
    data.results.length !== 1 ||
    typeof data.results[0]?.flagged !== "boolean"
  ) {
    throw new Error("Invalid moderation response.");
  }

  return data.results[0];
}

function transformModeration(result) {
  return {
    flagged: result.flagged,
    allowed: !result.flagged
  };
}

async function moderationMiddleware(req, res, next) {
  const input = typeof req.body?.content === "string" ? req.body.content.trim() : "";
  if (!input) {
    const label = /\/comments\/?$/.test(req.path) ? "Comment" : "Post";
    return res.status(400).json({ message: label + " content is required." });
  }

  if (!process.env.OPENAI_API_KEY) {
    return res.status(503).json({
      message: "Moderation service unavailable."
    });
  }

  try {
    const moderation = await moderateContent(input);

    if (!moderation.allowed) {
      return res.status(422).json({
        message: "Content flagged. Please revise your submission."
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
