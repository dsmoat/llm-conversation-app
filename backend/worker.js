// Replace this with your exact GitHub Pages origin, for example:
// const ALLOWED_ORIGIN = "https://your-github-username.github.io";
const ALLOWED_ORIGIN = "https://YOUR-GITHUB-USERNAME.github.io";

// Replace these placeholders with current Cloudflare Workers AI model IDs from the Cloudflare dashboard/docs.
// Keep them hard-coded here; do not accept model names from the frontend.
const AGENT_A_MODEL = "REPLACE_WITH_WORKERS_AI_MODEL_ID";
const AGENT_B_MODEL = "REPLACE_WITH_WORKERS_AI_MODEL_ID";

const MAX_TOPIC_LENGTH = 500;
const MIN_ROUNDS = 1;
const MAX_ROUNDS = 3;
const MAX_TOKENS_PER_RESPONSE = 200;
const MAX_HISTORY_CHARS = 6000;
const AI_TIMEOUT_MS = 45000;

const AGENT_A_PROMPT = "You are Agent A, an optimistic business strategist. Propose practical ideas, explain potential benefits, and defend the strongest reasonable version of the topic. Respond directly to the previous discussion. Be concise, specific, and constructive. Always provide a non-empty response.";
const AGENT_B_PROMPT = "You are Agent B, a skeptical risk analyst. Critically examine the proposal, identify hidden assumptions and risks, and suggest practical improvements. Respond directly to Agent A. Be concise, specific, and constructive. Always provide a non-empty response.";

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

  if (hasPlaceholderModel()) {
    return jsonResponse(request, { error: "The AI service is not configured. Replace both Workers AI model placeholders." }, 500);
  }

  try {
    const messages = await runConversation(env, validation.topic, validation.rounds);
    return jsonResponse(request, { messages });
  } catch (_error) {
    return jsonResponse(request, { error: "The AI service could not complete the conversation." }, 502);
  }
}

function hasPlaceholderModel() {
  return AGENT_A_MODEL === "REPLACE_WITH_WORKERS_AI_MODEL_ID"
    || AGENT_B_MODEL === "REPLACE_WITH_WORKERS_AI_MODEL_ID";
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

  return { topic, rounds: body.rounds };
}

async function runConversation(env, topic, rounds) {
  const transcript = [];

  for (let round = 1; round <= rounds; round += 1) {
    const agentAContent = await callAgent(env, AGENT_A_MODEL, AGENT_A_PROMPT, topic, transcript, "Agent A", round);
    transcript.push({ agent: "A", round, content: agentAContent });

    const agentBContent = await callAgent(env, AGENT_B_MODEL, AGENT_B_PROMPT, topic, transcript, "Agent B", round);
    transcript.push({ agent: "B", round, content: agentBContent });
  }

  return transcript;
}

async function callAgent(env, model, systemPrompt, topic, transcript, agentName, round) {
  const prompt = buildUserPrompt(topic, transcript, agentName, round);

  try {
    return await runAgentPrompt(env, model, systemPrompt, prompt);
  } catch (error) {
    if (!(error instanceof EmptyAiResponseError)) {
      throw error;
    }
  }

  // Some models occasionally return an empty text field. Ask once more before falling back.
  const retryPrompt = `${prompt}\n\nYour previous response was empty. Reply with 2-4 concise sentences for ${agentName}.`;

  try {
    return await runAgentPrompt(env, model, systemPrompt, retryPrompt);
  } catch (error) {
    if (error instanceof EmptyAiResponseError) {
      return fallbackAgentMessage(agentName);
    }

    throw error;
  }
}

async function runAgentPrompt(env, model, systemPrompt, prompt) {
  const aiResponse = await withTimeout(
    env.AI.run(model, {
      messages: [
        { role: "system", content: systemPrompt },
        { role: "user", content: prompt }
      ],
      max_tokens: MAX_TOKENS_PER_RESPONSE
    }),
    AI_TIMEOUT_MS
  );

  return extractAiText(aiResponse);
}

function fallbackAgentMessage(agentName) {
  return `${agentName} could not generate a complete response for this turn. Please try again, or use fewer rounds if the problem continues.`;
}

function buildUserPrompt(topic, transcript, agentName, round) {
  return [
    `Discussion topic: ${topic}`,
    `You are responding as ${agentName} in round ${round}.`,
    "Conversation so far:",
    formatTranscriptForPrompt(transcript),
    "Write the next concise, constructive response."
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
    "Access-Control-Allow-Headers": "Content-Type",
    "Vary": "Origin"
  };

  if (origin === ALLOWED_ORIGIN) {
    headers["Access-Control-Allow-Origin"] = ALLOWED_ORIGIN;
  }

  return headers;
}
