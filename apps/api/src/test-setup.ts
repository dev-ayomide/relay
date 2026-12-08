// Tests never call Voyage, even where the key is set: it would be slow and use up a small rate limit.
delete process.env.VOYAGE_API_KEY;
