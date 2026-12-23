-- Discovery read AnyRouter's price per 1M tokens as a price per token and
-- multiplied it by 1,000,000, so MiniMax M4 Highspeed was stored at
-- $1,600,000 per 1M tokens. AnyRouter's prices are not a lab's list price
-- (ALGORITHM.md, "Context window and price"), so the wrong ones are cleared.
-- The model-specs step fills a cleared price when OpenRouter lists the model.
-- No real price is above $500 in or $1,000 out per 1M tokens.
UPDATE model_releases
SET price_in_per_m = NULL, price_out_per_m = NULL
WHERE key LIKE 'anyrouter:%'
  AND (price_in_per_m > 500 OR price_out_per_m > 1000);
