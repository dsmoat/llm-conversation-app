// Replace this with your exact GitHub Pages origin, for example:
// const ALLOWED_ORIGIN = "https://your-github-username.github.io";
const ALLOWED_ORIGIN = "https://YOUR-GITHUB-USERNAME.github.io";

// Curated Cloudflare Workers AI text-generation models that the frontend may request.
// Keep this allowlist on the backend so visitors cannot submit arbitrary model IDs.
// Update this list from the Cloudflare Workers AI model catalog when models change.
const AVAILABLE_MODELS = [
  { id: "@cf/meta/llama-3.1-8b-instruct-fast", label: "Llama 3.1 8B Instruct Fast" },
  { id: "@cf/meta/llama-3.2-3b-instruct", label: "Llama 3.2 3B Instruct" },
  { id: "@cf/meta/llama-3.2-1b-instruct", label: "Llama 3.2 1B Instruct" },
  { id: "@cf/meta/llama-3.3-70b-instruct-fp8-fast", label: "Llama 3.3 70B Instruct FP8 Fast" },
  { id: "@cf/deepseek-ai/deepseek-r1-distill-qwen-32b", label: "DeepSeek R1 Distill Qwen 32B" }
];

const DEFAULT_AGENT_A_MODEL = "@cf/meta/llama-3.1-8b-instruct-fast";
const DEFAULT_AGENT_B_MODEL = "@cf/meta/llama-3.1-8b-instruct-fast";

const MAX_TOPIC_LENGTH = 500;
const MIN_ROUNDS = 1;
const MAX_ROUNDS = 3;
const MIN_TOKENS_PER_RESPONSE = 20;
const MAX_TOKENS_PER_RESPONSE = 1000;
const MAX_HISTORY_CHARS = 6000;
const AI_TIMEOUT_MS = 45000;

const AGENT_A_PROMPT = "You are Agent A, an optimistic business strategist. Propose practical ideas, explain potential benefits, and defend the strongest reasonable version of the topic. Respond directly to the previous discussion. Be concise, specific, and constructive. Always provide a non-empty response of at least 20 tokens.";
const AGENT_B_PROMPT = "You are Agent B, a skeptical risk analyst. Critically examine the proposal, identify hidden assumptions and risks, and suggest practical improvements. Respond directly to Agent A. Be concise, specific, and constructive. Always provide a non-empty response of at least 20 tokens.";

export default {
  async fetch(request, env) {
    if (request.method === "OPTIONS") {
      return handleOptions(request);
    }

    const url = new URL(request.url);

    try {
      if (url.pathname === "/health") {
        if (request.method !== "GET") {
          return jsonResponse(request, { error: "Method not allowed." }, 405);
        }
        return jsonResponse(request, { status: "ok" });
      }

      if (url.pathname === "/models") {
        if (request.method !== "GET") {
          return jsonResponse(request, { error: "Method not allowed." }, 405);
        }
        return jsonResponse(request, {
          models: AVAILABLE_MODELS,
          defaults: { agentA: DEFAULT_AGENT_A_MODEL, agentB: DEFAULT_AGENT_B_MODEL }
        });
      }

      if (url.pathname === "/debate") {
        if (request.method !== "POST") {
          return jsonResponse(request, { error: "Method not allowed." }, 405);
        }
        return handleDebate(request, env);
      }

      return jsonResponse(request, { error: "Route not found." }, 404);
    } catch (_error) {
      return jsonResponse(request, { error: "An unexpected server error occurred." }, 500);
    }
  }
};

function handleOptions(request) {
  return new Response(null, {
    status: 204,
    headers: corsHeaders(request)
  });
}

async function handleDebate(request, env) {
  let body;

  try {
    body = await request.json();
  } catch (_error) {
    return jsonResponse(request, { error: "Malformed JSON request body." }, 400);
  }

  const validation = validateDebateInput(body);
  if (validation.error) {
    return jsonResponse(request, { error: validation.error }, 400);
  }

  if (!env.AI || typeof env.AI.run !== "function") {
    return jsonResponse(request, { error: "The AI service is not available. Confirm the Workers AI binding is named AI." }, 502);
  }

  if (wantsEventStream(request)) {
    return streamConversation(request, env, validation);
  }

  try {
    const messages = await runConversation(env, validation);
    return jsonResponse(request, { messages });
  } catch (_error) {
    return jsonResponse(request, { error: "The AI service could not complete the conversation." }, 502);
  }
}


function validateDebateInput(body) {
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return { error: "Request body must be a JSON object." };
  }

  if (typeof body.topic !== "string") {
    return { error: "Topic must be a string." };
  }

  const topic = body.topic.trim();
  if (!topic) {
    return { error: "Topic is required." };
  }

  if (topic.length > MAX_TOPIC_LENGTH) {
    return { error: `Topic must be ${MAX_TOPIC_LENGTH} characters or fewer.` };
  }

  if (!Number.isInteger(body.rounds)) {
    return { error: "Rounds must be an integer." };
  }

  if (body.rounds < MIN_ROUNDS || body.rounds > MAX_ROUNDS) {
    return { error: "Rounds must be between 1 and 3." };
  }

  const agentAModel = body.agentAModel || DEFAULT_AGENT_A_MODEL;
  const agentBModel = body.agentBModel || DEFAULT_AGENT_B_MODEL;

  if (!isAllowedModel(agentAModel) || !isAllowedModel(agentBModel)) {
    return { error: "Selected models must be chosen from the available model list." };
  }

  return { topic, rounds: body.rounds, agentAModel, agentBModel };
}

function isAllowedModel(modelId) {
  return AVAILABLE_MODELS.some((model) => model.id === modelId);
}

function wantsEventStream(request) {
  return (request.headers.get("Accept") || "")
    .split(",")
    .map((value) => value.trim().toLowerCase())
    .includes("text/event-stream");
}

async function runConversation(env, config, onEvent) {
  const transcript = [];

  for (let round = 1; round <= config.rounds; round += 1) {
    if (onEvent) {
      await onEvent("status", { message: "Agent A is thinking...", agent: "A", round });
    }
    if (onEvent) {
      await onEvent("message_start", { agent: "A", round, model: config.agentAModel });
    }
    const agentAContent = await callAgent(env, config.agentAModel, AGENT_A_PROMPT, config.topic, transcript, "Agent A", round, async (content) => {
      if (onEvent) {
        await onEvent("delta", { agent: "A", round, content });
      }
    });
    const agentAMessage = { agent: "A", round, content: agentAContent, model: config.agentAModel };
    transcript.push(agentAMessage);
    if (onEvent) {
      await onEvent("message", agentAMessage);
    }

    if (onEvent) {
      await onEvent("status", { message: "Agent B is thinking...", agent: "B", round });
    }
    if (onEvent) {
      await onEvent("message_start", { agent: "B", round, model: config.agentBModel });
    }
    const agentBContent = await callAgent(env, config.agentBModel, AGENT_B_PROMPT, config.topic, transcript, "Agent B", round, async (content) => {
      if (onEvent) {
        await onEvent("delta", { agent: "B", round, content });
      }
    });
    const agentBMessage = { agent: "B", round, content: agentBContent, model: config.agentBModel };
    transcript.push(agentBMessage);
    if (onEvent) {
      await onEvent("message", agentBMessage);
    }
  }

  return transcript;
}

function streamConversation(request, env, config) {
  const { readable, writable } = new TransformStream();
  const writer = writable.getWriter();
  const encoder = new TextEncoder();

  const sendEvent = async (event, data) => {
    const payload = `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
    await writer.write(encoder.encode(payload));
  };

  const closeStream = async () => {
    try {
      await writer.close();
    } catch (_error) {
      // The client may have disconnected. Nothing else is needed.
    }
  };

  (async () => {
    try {
      await sendEvent("status", { message: "Starting conversation..." });
      const messages = await runConversation(env, config, sendEvent);
      await sendEvent("complete", { messages });
    } catch (_error) {
      await sendEvent("error", { error: "The AI service could not complete the conversation." });
    } finally {
      await closeStream();
    }
  })();

  return new Response(readable, {
    status: 200,
    headers: {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache",
      "Connection": "keep-alive",
      ...corsHeaders(request)
    }
  });
}

async function callAgent(env, model, systemPrompt, topic, transcript, agentName, round, onDelta) {
  const prompt = buildUserPrompt(topic, transcript, agentName, round);

  try {
    return await runAgentPrompt(env, model, systemPrompt, prompt, onDelta);
  } catch (error) {
    if (!(error instanceof EmptyAiResponseError)) {
      throw error;
    }
  }

  // Some models occasionally return an empty text field. Ask once more before falling back.
  const retryPrompt = `${prompt}\n\nYour previous response was empty. Reply with at least 20 tokens across 2-4 concise sentences for ${agentName}.`;

  try {
    return await runAgentPrompt(env, model, systemPrompt, retryPrompt, onDelta);
  } catch (error) {
    if (error instanceof EmptyAiResponseError) {
      return fallbackAgentMessage(agentName);
    }

    throw error;
  }
}

async function runAgentPrompt(env, model, systemPrompt, prompt, onDelta) {
  const messages = [
    { role: "system", content: systemPrompt },
    { role: "user", content: prompt }
  ];

  if (onDelta) {
    return runStreamingAgentPrompt(env, model, messages, onDelta);
  }

  const aiResponse = await withTimeout(
    env.AI.run(model, {
      messages,
      min_tokens: MIN_TOKENS_PER_RESPONSE,
      max_tokens: MAX_TOKENS_PER_RESPONSE
    }),
    AI_TIMEOUT_MS
  );

  return extractAiText(aiResponse);
}

async function runStreamingAgentPrompt(env, model, messages, onDelta) {
  const stream = await withTimeout(
    env.AI.run(model, {
      messages,
      min_tokens: MIN_TOKENS_PER_RESPONSE,
      max_tokens: MAX_TOKENS_PER_RESPONSE,
      stream: true
    }),
    AI_TIMEOUT_MS
  );

  if (!stream || typeof stream.getReader !== "function") {
    return extractAiText(stream);
  }

  const reader = stream.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let content = "";

  while (true) {
    const { value, done } = await reader.read();
    if (done) {
      break;
    }

    buffer += decoder.decode(value, { stream: true });
    const blocks = buffer.split("\n\n");
    buffer = blocks.pop() || "";

    for (const block of blocks) {
      const delta = extractStreamDelta(block);
      if (delta) {
        content += delta;
        await onDelta(delta);
      }
    }
  }

  buffer += decoder.decode();
  if (buffer.trim()) {
    const delta = extractStreamDelta(buffer);
    if (delta) {
      content += delta;
      await onDelta(delta);
    }
  }

  if (!content.trim()) {
    throw new EmptyAiResponseError();
  }

  return content.trim();
}

function extractStreamDelta(block) {
  const data = block
    .split("\n")
    .filter((line) => line.startsWith("data:"))
    .map((line) => line.slice(5).trim())
    .join("\n");

  if (!data || data === "[DONE]") {
    return "";
  }

  try {
    return extractAiText(JSON.parse(data));
  } catch (_error) {
    return "";
  }
}

function fallbackAgentMessage(agentName) {
  return `${agentName} does not have a strong opinion on this turn, but can still offer a practical next step: clarify the decision criteria, compare tradeoffs, and revisit the topic with more context before making a final recommendation.`;
}

function buildUserPrompt(topic, transcript, agentName, round) {
  return [
    `Discussion topic: ${topic}`,
    `You are responding as ${agentName} in round ${round}.`,
    "Conversation so far:",
    formatTranscriptForPrompt(transcript),
    "Write the next concise, constructive response with at least 20 tokens."
  ].join("\n\n");
}

function formatTranscriptForPrompt(transcript) {
  if (transcript.length === 0) {
    return "No prior messages. Start the discussion.";
  }

  const formatted = transcript
    .map((message) => `Round ${message.round}, Agent ${message.agent}: ${message.content}`)
    .join("\n\n");

  if (formatted.length <= MAX_HISTORY_CHARS) {
    return formatted;
  }

  return formatted.slice(-MAX_HISTORY_CHARS);
}

class EmptyAiResponseError extends Error {
  constructor() {
    super("AI response did not contain usable text.");
    this.name = "EmptyAiResponseError";
  }
}

function extractAiText(response) {
  const candidates = [
    response && response.response,
    response && response.result && response.result.response,
    response && response.result && response.result.text,
    response && response.text,
    response && response.output,
    response && response.choices && response.choices[0] && response.choices[0].message && response.choices[0].message.content,
    response && response.choices && response.choices[0] && response.choices[0].text
  ];

  for (const candidate of candidates) {
    const text = normalizeAiText(candidate);
    if (text) {
      return text;
    }
  }

  throw new EmptyAiResponseError();
}

function normalizeAiText(candidate) {
  if (typeof candidate === "string") {
    return candidate.trim();
  }

  if (Array.isArray(candidate)) {
    return candidate
      .map((item) => normalizeAiText(item && item.text ? item.text : item))
      .filter(Boolean)
      .join("\n")
      .trim();
  }

  return "";
}

function withTimeout(promise, timeoutMs) {
  let timeoutId;
  const timeout = new Promise((_resolve, reject) => {
    timeoutId = setTimeout(() => reject(new Error("AI request timed out.")), timeoutMs);
  });

  return Promise.race([promise, timeout]).finally(() => clearTimeout(timeoutId));
}

function jsonResponse(request, data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      ...corsHeaders(request)
    }
  });
}

function corsHeaders(request) {
  const origin = request.headers.get("Origin");
  const headers = {
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, Accept",
    "Vary": "Origin"
  };

  if (origin === ALLOWED_ORIGIN) {
    headers["Access-Control-Allow-Origin"] = ALLOWED_ORIGIN;
  }

  return headers;
}
