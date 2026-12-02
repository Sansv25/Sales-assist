export function tokenize(text) {
  if (!text || typeof text !== 'string') return new Set();
  const words = text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 2);
  return new Set(words);
}

export function jaccardSimilarity(textA, textB) {
  const setA = tokenize(textA);
  const setB = tokenize(textB);
  if (setA.size === 0 && setB.size === 0) return 0;
  if (setA.size === 0 || setB.size === 0) return 0;

  let intersection = 0;
  for (const token of setA) {
    if (setB.has(token)) intersection += 1;
  }
  const union = setA.size + setB.size - intersection;
  return union === 0 ? 0 : intersection / union;
}

export function checkDescriptionSimilarity(candidateText, activeCards = [], threshold = 0.6) {
  let maxSimilarity = 0;
  let matchedCard = null;

  for (const card of activeCards) {
    if (!card?.description) continue;
    const score = jaccardSimilarity(candidateText, card.description);
    if (score > maxSimilarity) {
      maxSimilarity = score;
      matchedCard = card;
    }
  }

  return {
    maxSimilarity,
    matchedCardId: matchedCard?.id ?? null,
    matchedDescription: matchedCard?.description ?? null,
    isTooSimilar: maxSimilarity > threshold,
  };
}
