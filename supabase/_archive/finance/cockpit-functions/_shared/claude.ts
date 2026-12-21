const ANTHROPIC_BASE = "https://api.anthropic.com/v1";

export type Message = {
  role: "user" | "assistant";
  content: string | ContentBlock[];
};

export type ContentBlock =
  | { type: "text"; text: string }
  | { type: "tool_use"; id: string; name: string; input: Record<string, unknown> }
  | { type: "tool_result"; tool_use_id: string; content: string };

export type ToolDef = {
  name: string;
  description: string;
  input_schema: Record<string, unknown>;
};

export type ClaudeOptions = {
  model?: string;
  maxTokens?: number;
  system?: string;
  temperature?: number;
  tools?: ToolDef[];
};

export type ClaudeResponse = {
  id: string;
  content: ContentBlock[];
  stop_reason: string;
  usage: { input_tokens: number; output_tokens: number };
};

export async function askClaude(
  messages: Message[],
  options: ClaudeOptions = {},
): Promise<string> {
  const resp = await callClaude(messages, options);
  const textBlock = resp.content.find(
    (b) => b.type === "text",
  ) as { type: "text"; text: string } | undefined;
  return textBlock?.text ?? "";
}

export async function callClaude(
  messages: Message[],
  options: ClaudeOptions = {},
): Promise<ClaudeResponse> {
  const apiKey = Deno.env.get("ANTHROPIC_API_KEY");
  if (!apiKey) throw new Error("ANTHROPIC_API_KEY missing");

  const model = options.model ?? "claude-sonnet-5";
  const maxTokens = options.maxTokens ?? 2048;

  const body: Record<string, unknown> = {
    model,
    max_tokens: maxTokens,
    messages,
  };
  if (options.system) body.system = options.system;
  if (options.temperature !== undefined) body.temperature = options.temperature;
  if (options.tools && options.tools.length > 0) body.tools = options.tools;

  const resp = await fetch(`${ANTHROPIC_BASE}/messages`, {
    method: "POST",
    headers: {
      "x-api-key": apiKey,
      "anthropic-version": "2023-06-01",
      "content-type": "application/json",
    },
    body: JSON.stringify(body),
  });

  if (!resp.ok) {
    const err = await resp.text();
    throw new Error(`Claude API ${resp.status}: ${err.slice(0, 400)}`);
  }

  return await resp.json();
}
