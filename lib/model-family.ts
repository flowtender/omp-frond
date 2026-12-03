/**
 * The vendor whose model this is, read off the model id, as the provider id
 * whose icon stands for that vendor. Resellers and gateways (OpenRouter,
 * Copilot, Bedrock, a local Strata server, ...) serve other vendors' models, so
 * the provider alone does not say whose model answers.
 *
 * Ids arrive bare (`claude-opus-5-5`), path-prefixed (`anthropic/claude-opus-5-5`)
 * or dot-prefixed (`us.anthropic.claude-opus-5-5`); a family name counts only at
 * the start of one of those segments.
 *
 * A family may have an icon of its own (Claude's burst, not Anthropic's A); it
 * is the third entry, and the vendor's icon stands in when it is absent.
 */
const MODEL_FAMILIES: ReadonlyArray<readonly [family: string, vendor: string, icon?: string]> = [
  ["claude", "anthropic", "claude"],
  ["(?:gpt|chatgpt|codex|o\\d(?:-|$))", "openai"],
  ["gemini", "google", "gemini"],
  ["gemma", "google", "gemma"],
  ["grok", "xai", "grok"],
  ["deepseek", "deepseek"],
  ["(?:qwen|qwq)", "qwen"],
  ["kimi", "kimi-coding"],
  ["glm", "zai"],
  ["(?:mistral|mixtral|codestral|devstral|magistral|ministral|pixtral)", "mistral"],
  ["minimax", "minimax"],
  ["mimo", "xiaomi"],
  ["command-", "cohere"],
  ["nemotron", "nvidia"],
  ["sonar", "perplexity"],
  ["(?:llama|meta-llama|muse-spark|muse-wonder|muse-ember)", "meta"],
];

const FAMILY_MATCHERS = MODEL_FAMILIES.map(
  ([family, vendor, icon]) => ({ matcher: new RegExp(`(?:^|[/.:])${family}`), vendor, icon: icon ?? vendor }),
);

function modelFamily(modelId: string) {
  const id = modelId.toLowerCase();
  return FAMILY_MATCHERS.find(({ matcher }) => matcher.test(id));
}

export function modelFamilyProvider(modelId: string): string | undefined {
  return modelFamily(modelId)?.vendor;
}

/** The icon id for the model itself: its family's own icon, else its vendor's. */
export function modelFamilyIcon(modelId: string): string | undefined {
  return modelFamily(modelId)?.icon;
}
