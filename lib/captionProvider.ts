/** Which caption service to use: Gemini (free) by default, Claude if that's the only key, or CAPTION_PROVIDER to choose. */
export function captionProvider(): "gemini" | "claude" | null {
  const gemini = Boolean(process.env.GEMINI_API_KEY);
  const claude = Boolean(process.env.ANTHROPIC_API_KEY);
  const preferred = process.env.CAPTION_PROVIDER;
  if (preferred === "claude" && claude) return "claude";
  if (preferred === "gemini" && gemini) return "gemini";
  return gemini ? "gemini" : claude ? "claude" : null;
}
