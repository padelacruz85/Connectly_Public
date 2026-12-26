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

const MIN_CONFIDENCE = 0.8;

async function forwardGeocode(text) {
  const apiKey = process.env.GEOAPIFY_API_KEY;
  if (!apiKey) throw new Error("Missing Geoapify key");
  const params = new URLSearchParams({
    text, type: "city", format: "json", limit: "5", bias: "countrycode:none", apiKey
  });
  const response = await fetch(`https://api.geoapify.com/v1/geocode/search?${params}`, {
    signal: AbortSignal.timeout(5000)
  });
  if (!response.ok) throw new Error("Location search failed");
  const { results } = await response.json();
  if (!Array.isArray(results)) throw new Error("Invalid search response");
  const matches = [];
  for (const place of results) {
    const { lat, lon, formatted, rank, result_type } = place;
    const confidence = rank?.confidence;
    if (typeof formatted !== "string" || !formatted.trim() ||
        typeof result_type !== "string" ||
        !Number.isFinite(lat) || Math.abs(lat) > 90 ||
        !Number.isFinite(lon) || Math.abs(lon) > 180 ||
        !Number.isFinite(confidence) || confidence < 0 || confidence > 1) {
      throw new Error("Invalid geographic data");
    }
    if (result_type === "city" && confidence >= MIN_CONFIDENCE) {
      matches.push({ formatted: formatted.trim(), latitude: lat, longitude: lon, confidence });
    }
  }
  matches.sort((a, b) => b.confidence - a.confidence);
  if (!matches.length || matches.some(other =>
    other.confidence === matches[0].confidence && other.formatted !== matches[0].formatted
  )) return null;
  return matches[0];
}

module.exports.forwardGeocode = forwardGeocode;
