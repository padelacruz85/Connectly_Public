async function getLocations(req, res) {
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
}

module.exports = getLocations;
