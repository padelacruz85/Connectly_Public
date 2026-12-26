// Independent example of the provider response shared by unit and HTTP tests.
module.exports = function moderationResult(flagged) {
  const categories = {
    sexual: false, "sexual/minors": false, harassment: flagged === true,
    "harassment/threatening": false, hate: false, "hate/threatening": false,
    illicit: false, "illicit/violent": false, "self-harm": false,
    "self-harm/intent": false, "self-harm/instructions": false,
    violence: false, "violence/graphic": false
  };
  const category_scores = Object.fromEntries(
    Object.entries(categories).map(([name, hit]) => [name, hit ? 0.99 : 0.001])
  );
  return { flagged, categories, category_scores };
};
