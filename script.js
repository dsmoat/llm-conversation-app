// Replace this placeholder with your deployed Cloudflare Worker URL, for example:
// const WORKER_URL = "https://ai-conversation-lab.your-account.workers.dev";
const WORKER_URL = "PASTE_YOUR_CLOUDFLARE_WORKER_URL_HERE";

const MAX_TOPIC_LENGTH = 500;
const MIN_ROUNDS = 1;
const MAX_ROUNDS = 3;
const REQUEST_TIMEOUT_MS = 60000;

const form = document.querySelector("#conversation-form");
const topicInput = document.querySelector("#topic");
const roundsInput = document.querySelector("#rounds");
const startButton = document.querySelector("#start-button");
const clearButton = document.querySelector("#clear-button");
const charCounter = document.querySelector("#char-counter");
const statusDisplay = document.querySelector("#status");
const errorMessage = document.querySelector("#error-message");
const transcript = document.querySelector("#transcript");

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
}

function getValidatedInput() {
  const topic = topicInput.value.trim();
  const rounds = Number.parseInt(roundsInput.value, 10);

  if (!topic) {
    return { error: "Please enter a discussion topic before starting." };
  }

  if (topic.length > MAX_TOPIC_LENGTH) {
    return { error: `The topic must be ${MAX_TOPIC_LENGTH} characters or fewer.` };
  }

  if (!Number.isInteger(rounds) || rounds < MIN_ROUNDS || rounds > MAX_ROUNDS) {
    return { error: "Please choose 1, 2, or 3 rounds." };
  }

  return { topic, rounds };
}

function resetTranscript() {
  transcript.replaceChildren();
  const emptyState = document.createElement("p");
  emptyState.className = "empty-state";
  emptyState.textContent = "No conversation yet. Enter a topic and start the discussion.";
  transcript.append(emptyState);
}

function renderMessages(messages) {
  transcript.replaceChildren();

  if (!Array.isArray(messages) || messages.length === 0) {
    const emptyState = document.createElement("p");
    emptyState.className = "empty-state";
    emptyState.textContent = "The Worker returned no conversation messages.";
    transcript.append(emptyState);
    return;
  }

  for (const message of messages) {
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

    const content = document.createElement("p");
    content.className = "message-content";
    content.textContent = typeof message.content === "string" ? message.content : "";

    meta.append(agentName, round);
    card.append(meta, content);
    transcript.append(card);
  }
}

async function requestConversation(topic, rounds) {
  const controller = new AbortController();
  const timeoutId = window.setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

  try {
    const response = await fetch(`${WORKER_URL}/debate`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ topic, rounds }),
      signal: controller.signal
    });

    let data = null;
    try {
      data = await response.json();
    } catch (_error) {
      // A non-JSON response is handled as a generic connection/server problem below.
    }

    if (!response.ok) {
      const safeMessage = data && typeof data.error === "string"
        ? data.error
        : "The conversation service returned an error. Check that /health works, the Worker URL is correct, the AI binding is named AI, and the model placeholders are replaced.";
      throw new Error(safeMessage);
    }

    return data;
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

  try {
    setStatus("Agent A is thinking...");
    const result = await requestConversation(validated.topic, validated.rounds);
    setStatus("Agent B is thinking...");
    renderMessages(result.messages);
    setStatus("Conversation completed");
  } catch (error) {
    resetTranscript();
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
