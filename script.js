// Replace this placeholder with your deployed Cloudflare Worker URL, for example:
// const WORKER_URL = "https://ai-conversation-lab.your-account.workers.dev";
const WORKER_URL = "PASTE_YOUR_CLOUDFLARE_WORKER_URL_HERE";

const MAX_TOPIC_LENGTH = 500;
const MIN_ROUNDS = 1;
const MAX_ROUNDS = 3;
const REQUEST_TIMEOUT_MS = 120000;
const FALLBACK_MODELS = [
  { id: "@cf/meta/llama-3.1-8b-instruct-fast", label: "Llama 3.1 8B Instruct Fast" },
  { id: "@cf/meta/llama-3.2-3b-instruct", label: "Llama 3.2 3B Instruct" },
  { id: "@cf/meta/llama-3.2-1b-instruct", label: "Llama 3.2 1B Instruct" },
  { id: "@cf/meta/llama-3.3-70b-instruct-fp8-fast", label: "Llama 3.3 70B Instruct FP8 Fast" },
  { id: "@cf/deepseek-ai/deepseek-r1-distill-qwen-32b", label: "DeepSeek R1 Distill Qwen 32B" }
];

const form = document.querySelector("#conversation-form");
const topicInput = document.querySelector("#topic");
const roundsInput = document.querySelector("#rounds");
const agentAModelInput = document.querySelector("#agent-a-model");
const agentBModelInput = document.querySelector("#agent-b-model");
const startButton = document.querySelector("#start-button");
const clearButton = document.querySelector("#clear-button");
const charCounter = document.querySelector("#char-counter");
const statusDisplay = document.querySelector("#status");
const errorMessage = document.querySelector("#error-message");
const transcript = document.querySelector("#transcript");

let availableModels = FALLBACK_MODELS;
let hasRenderedMessages = false;
const liveMessageCards = new Map();

function updateCharacterCounter() {
  charCounter.textContent = `${topicInput.value.length}/${MAX_TOPIC_LENGTH}`;
}

function setStatus(message) {
  statusDisplay.textContent = message;
}

function showError(message) {
  errorMessage.textContent = message;
}

function clearError() {
  errorMessage.textContent = "";
}

function setRunning(isRunning) {
  startButton.disabled = isRunning;
  topicInput.disabled = isRunning;
  roundsInput.disabled = isRunning;
  agentAModelInput.disabled = isRunning;
  agentBModelInput.disabled = isRunning;
}

function populateModelSelect(select, models, selectedModel) {
  select.replaceChildren();

  for (const model of models) {
    const option = document.createElement("option");
    option.value = model.id;
    option.textContent = model.label ? `${model.label} (${model.id})` : model.id;
    if (model.id === selectedModel) {
      option.selected = true;
    }
    select.append(option);
  }
}

async function loadModelOptions() {
  populateModelSelect(agentAModelInput, FALLBACK_MODELS, FALLBACK_MODELS[0].id);
  populateModelSelect(agentBModelInput, FALLBACK_MODELS, FALLBACK_MODELS[0].id);

  if (WORKER_URL === "PASTE_YOUR_CLOUDFLARE_WORKER_URL_HERE") {
    return;
  }

  try {
    const response = await fetch(`${WORKER_URL}/models`, { method: "GET" });
    if (!response.ok) {
      return;
    }

    const data = await response.json();
    if (!Array.isArray(data.models) || data.models.length === 0) {
      return;
    }

    availableModels = data.models;
    populateModelSelect(agentAModelInput, availableModels, data.defaults && data.defaults.agentA);
    populateModelSelect(agentBModelInput, availableModels, data.defaults && data.defaults.agentB);
  } catch (_error) {
    // Keep the safe fallback list if the Worker is not configured yet.
  }
}

function getValidatedInput() {
  const topic = topicInput.value.trim();
  const rounds = Number.parseInt(roundsInput.value, 10);
  const agentAModel = agentAModelInput.value;
  const agentBModel = agentBModelInput.value;
  const modelIds = availableModels.map((model) => model.id);

  if (!topic) {
    return { error: "Please enter a discussion topic before starting." };
  }

  if (topic.length > MAX_TOPIC_LENGTH) {
    return { error: `The topic must be ${MAX_TOPIC_LENGTH} characters or fewer.` };
  }

  if (!Number.isInteger(rounds) || rounds < MIN_ROUNDS || rounds > MAX_ROUNDS) {
    return { error: "Please choose 1, 2, or 3 rounds." };
  }

  if (!modelIds.includes(agentAModel) || !modelIds.includes(agentBModel)) {
    return { error: "Please choose valid models for both agents." };
  }

  return { topic, rounds, agentAModel, agentBModel };
}

function resetTranscript() {
  hasRenderedMessages = false;
  liveMessageCards.clear();
  transcript.replaceChildren();
  const emptyState = document.createElement("p");
  emptyState.className = "empty-state";
  emptyState.textContent = "No conversation yet. Enter a topic and start the discussion.";
  transcript.append(emptyState);
}

function messageKey(message) {
  return `${message.agent}-${message.round}`;
}

function createMessageCard(message) {
  if (!hasRenderedMessages) {
    transcript.replaceChildren();
    hasRenderedMessages = true;
  }

  const card = document.createElement("article");
  card.className = message.agent === "A" ? "message-card agent-a" : "message-card agent-b";

  const meta = document.createElement("div");
  meta.className = "message-meta";

  const agentName = document.createElement("span");
  agentName.textContent = message.agent === "A"
    ? "Agent A · Optimistic business strategist"
    : "Agent B · Skeptical risk analyst";

  const round = document.createElement("span");
  round.textContent = `Round ${message.round}`;

  const model = document.createElement("span");
  model.className = "message-model";
  model.textContent = message.model ? `Model: ${message.model}` : "";

  const content = document.createElement("p");
  content.className = "message-content";
  content.textContent = typeof message.content === "string" ? message.content : "";

  meta.append(agentName, round, model);
  card.append(meta, content);
  transcript.append(card);

  const key = messageKey(message);
  liveMessageCards.set(key, { card, content });
  return liveMessageCards.get(key);
}

function startMessage(message) {
  const key = messageKey(message);
  return liveMessageCards.get(key) || createMessageCard({ ...message, content: "" });
}

function appendMessageDelta(message) {
  const liveCard = startMessage(message);
  liveCard.content.textContent += typeof message.content === "string" ? message.content : "";
}

function appendMessage(message) {
  const liveCard = startMessage(message);
  liveCard.content.textContent = typeof message.content === "string" ? message.content : liveCard.content.textContent;
}

function renderMessages(messages) {
  resetTranscript();

  if (!Array.isArray(messages) || messages.length === 0) {
    transcript.replaceChildren();
    const emptyState = document.createElement("p");
    emptyState.className = "empty-state";
    emptyState.textContent = "The Worker returned no conversation messages.";
    transcript.append(emptyState);
    return;
  }

  for (const message of messages) {
    appendMessage(message);
  }
}

function parseSseBlock(block) {
  const lines = block.split("\n");
  let event = "message";
  const dataLines = [];

  for (const line of lines) {
    if (line.startsWith("event:")) {
      event = line.slice(6).trim();
    } else if (line.startsWith("data:")) {
      dataLines.push(line.slice(5).trim());
    }
  }

  if (dataLines.length === 0) {
    return null;
  }

  return { event, data: JSON.parse(dataLines.join("\n")) };
}

async function requestConversation(input, onEvent) {
  const controller = new AbortController();
  const timeoutId = window.setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

  try {
    const response = await fetch(`${WORKER_URL}/debate`, {
      method: "POST",
      headers: {
        "Accept": "text/event-stream",
        "Content-Type": "application/json"
      },
      body: JSON.stringify(input),
      signal: controller.signal
    });

    if (!response.ok) {
      let data = null;
      try {
        data = await response.json();
      } catch (_error) {
        // A non-JSON response is handled as a generic connection/server problem below.
      }
      const safeMessage = data && typeof data.error === "string"
        ? data.error
        : "The conversation service returned an error. Check that /health works, the Worker URL is correct, the AI binding is named AI, and the selected models are allowed by the Worker.";
      throw new Error(safeMessage);
    }

    if (!response.body) {
      const result = await response.json();
      renderMessages(result.messages);
      return;
    }

    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";

    while (true) {
      const { value, done } = await reader.read();
      if (done) {
        break;
      }

      buffer += decoder.decode(value, { stream: true });
      const blocks = buffer.split("\n\n");
      buffer = blocks.pop() || "";

      for (const block of blocks) {
        if (!block.trim()) {
          continue;
        }
        onEvent(parseSseBlock(block));
      }
    }

    buffer += decoder.decode();
    if (buffer.trim()) {
      onEvent(parseSseBlock(buffer));
    }
  } catch (error) {
    if (error.name === "AbortError") {
      throw new Error("The request timed out. Please try fewer rounds or try again later.");
    }

    if (error instanceof TypeError) {
      throw new Error("Could not connect to the conversation service. Check the Worker URL and CORS settings.");
    }

    throw error;
  } finally {
    window.clearTimeout(timeoutId);
  }
}

function handleStreamEvent(payload) {
  if (!payload) {
    return;
  }

  if (payload.event === "status" && payload.data && typeof payload.data.message === "string") {
    setStatus(payload.data.message);
    return;
  }

  if (payload.event === "message_start") {
    startMessage(payload.data);
    return;
  }

  if (payload.event === "delta") {
    appendMessageDelta(payload.data);
    return;
  }

  if (payload.event === "message") {
    appendMessage(payload.data);
    return;
  }

  if (payload.event === "complete") {
    setStatus("Conversation completed");
    return;
  }

  if (payload.event === "error") {
    const message = payload.data && typeof payload.data.error === "string"
      ? payload.data.error
      : "The conversation service could not complete the request.";
    throw new Error(message);
  }
}

async function handleSubmit(event) {
  event.preventDefault();
  clearError();

  const validated = getValidatedInput();
  if (validated.error) {
    setStatus("An error occurred");
    showError(validated.error);
    return;
  }

  setRunning(true);
  setStatus("Starting conversation...");
  transcript.replaceChildren();
  hasRenderedMessages = false;
  liveMessageCards.clear();

  try {
    await requestConversation(validated, handleStreamEvent);
    setStatus("Conversation completed");
  } catch (error) {
    if (!hasRenderedMessages) {
      resetTranscript();
    }
    setStatus("An error occurred");
    showError(error.message || "Something went wrong. Please try again.");
  } finally {
    setRunning(false);
  }
}

function handleClear() {
  topicInput.value = "";
  roundsInput.value = "2";
  updateCharacterCounter();
  resetTranscript();
  clearError();
  setStatus("Ready");
  topicInput.focus();
}

topicInput.addEventListener("input", updateCharacterCounter);
form.addEventListener("submit", handleSubmit);
clearButton.addEventListener("click", handleClear);

updateCharacterCounter();
loadModelOptions();
