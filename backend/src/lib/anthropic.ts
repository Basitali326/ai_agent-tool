import Anthropic from "@anthropic-ai/sdk";

let client: Anthropic | null = null;
/** Reads ANTHROPIC_API_KEY (or an `ant auth login` profile on a dev machine). */
export const anthropic = () => (client ??= new Anthropic());
export { Anthropic };
