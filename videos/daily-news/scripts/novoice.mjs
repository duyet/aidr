export const partsOf = (line) =>
  typeof line === "string" ? [{ text: line }] : line;

export function estimateWords(parts, { wordsPerSecond, gap }, lang) {
  const rate = wordsPerSecond[lang];
  if (!rate)
    throw new Error(`config.timing.noVoice.wordsPerSecond has no "${lang}"`);
  const words = [];
  let offset = 0;
  for (const p of parts) {
    const tokens = p.text.split(/\s+/).filter(Boolean);
    const per = 1 / rate;
    for (const [i, text] of tokens.entries())
      words.push({
        id: `w${words.length}`,
        text,
        start: offset + i * per,
        end: offset + (i + 1) * per,
        anchor: p.anchor,
      });
    offset += tokens.length * per + gap;
  }
  return words;
}

export function quotaShortfall(needed, subscription) {
  const remaining =
    Number(subscription.character_limit) - Number(subscription.character_count);
  if (!Number.isFinite(remaining))
    throw new Error("subscription has no character_limit / character_count");
  return remaining < needed
    ? `ElevenLabs quota short: ${needed} characters to voice, ${Math.max(0, remaining)} left`
    : null;
}

export class QuotaError extends Error {}
