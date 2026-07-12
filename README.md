# AI Conversation Lab

AI Conversation Lab is a browser-based web application where two LLM agents automatically discuss a topic entered by the user.

- **Agent A** is an optimistic business strategist.
- **Agent B** is a skeptical risk analyst.
- The user selects 1, 2, or 3 rounds.
- One round means one response from Agent A and one response from Agent B.

The project uses only plain HTML, CSS, JavaScript, and a Cloudflare Worker. There are no frameworks, package managers, build steps, databases, external libraries, or frontend API keys.

## 1. Architecture explanation

The request flow is:

```text
GitHub Pages frontend
→ Cloudflare Worker backend
→ Cloudflare Workers AI
```

1. **GitHub Pages** hosts `index.html`, `style.css`, and `script.js` as static files.
2. The browser sends a JSON `POST` request from `script.js` to the Cloudflare Worker route `/debate`.
3. The **Cloudflare Worker** validates the input, runs the two agents in order, and calls **Cloudflare Workers AI** through an AI binding named `AI`.
4. The Worker returns the completed transcript to the browser.
5. The frontend safely renders the transcript using DOM methods and `textContent`.

## 2. GitHub Pages deployment

To deploy the frontend with GitHub Pages:

1. Open your GitHub repository in a browser.
2. Go to **Settings**.
3. Select **Pages** in the left sidebar.
4. Under **Build and deployment**, choose **Deploy from a branch**.
5. Set:
   - **Branch:** `main`
   - **Folder:** `/ (root)`
6. Click **Save**.
7. Wait for GitHub Pages to publish the site.
8. Copy your GitHub Pages origin. It will look similar to:

```text
https://YOUR-GITHUB-USERNAME.github.io
```

If your project is served from a repository path, the origin is still only the scheme and host, for example `https://YOUR-GITHUB-USERNAME.github.io`.

### If the GitHub Pages Save button is disabled

If you do not see **Your site is live at ...** and the **Save** button under **Branch** is inactive, use this checklist:

1. **Confirm you are on the repository, not your profile settings.** The URL should look like `github.com/YOUR-USERNAME/YOUR-REPOSITORY/settings/pages`.
2. **Confirm you have permission to manage Pages.** If this repository belongs to another user or organization, ask an owner/admin to enable Pages or give you the required repository permission.
3. **Confirm the `main` branch exists on GitHub.** Open the repository **Code** tab, use the branch dropdown, and verify that `main` appears. If your default branch is named `master`, choose `master` instead or rename the default branch to `main`.
4. **Confirm `index.html` is in the selected branch root.** GitHub Pages needs `index.html` at the root when you select `/ (root)`.
5. **If GitHub says the site is currently being built from `main`, leave `main` selected.** A disabled **Save** button with `main` and `/ (root)` selected usually means those settings are already saved. Do not switch to a temporary `codex/...` branch for the production site unless you only want to preview that branch.
6. **Make a real selection change only if the settings are wrong.** If you truly need to re-save the Pages source, temporarily choose **None** or a different folder if available, wait a moment, then choose `main` and `/ (root)` again.
7. **Check for a build in progress or failure.** Open the repository **Actions** tab and look for a workflow named **pages build and deployment**. If it is running, wait for it to finish. If it failed, open the failed run to read the error.
8. **Refresh after a few minutes.** GitHub Pages can take a short time to show the live-site banner after the first publish.

If the button is still disabled while GitHub says the site is being built from `main`, the Pages source is already configured. The next step is to make sure the app files have been merged into `main`, then check the **Actions** tab for the Pages deployment result.

## 3. Cloudflare account setup

To create the backend without installing local tools:

1. Create or sign in to a free Cloudflare account at [https://dash.cloudflare.com](https://dash.cloudflare.com).
2. In the Cloudflare dashboard, open **Workers & Pages**.
3. Click **Create application** or **Create Worker**.
4. If Cloudflare offers **Connect to Git**, skip it for this beginner setup. The frontend is already hosted by GitHub Pages, and the Worker backend should be created with the browser editor.
5. Choose a Worker starter, such as a basic Hello World Worker, if Cloudflare asks for a template.
6. Open the browser-based Worker code editor.
7. Delete the default Worker code.
8. Copy the full contents of `backend/worker.js` from this repository.
9. Paste it into the Cloudflare Worker editor.
10. Do not paste `index.html`, `style.css`, or `script.js` into the Worker. Those files stay on GitHub Pages.

## 4. Workers AI binding

The Worker expects a Cloudflare Workers AI binding named exactly:

```text
AI
```

In the Cloudflare Worker dashboard:

1. Open your Worker.
2. Go to **Settings**.
3. Find **Bindings**.
4. Add a **Workers AI** binding.
5. Set the binding name to:

```text
AI
```

The Worker code accesses the binding as:

```js
env.AI
```

No external API key is required in the frontend or Worker code.

## 5. Required placeholders

Before the application can run against real services, replace these placeholders:

| File | Placeholder | What to enter |
| --- | --- | --- |
| `script.js` | `WORKER_URL` | Your deployed Cloudflare Worker URL, such as `https://ai-conversation-lab.your-account.workers.dev` |
| `backend/worker.js` | `ALLOWED_ORIGIN` | Your GitHub Pages origin, such as `https://YOUR-GITHUB-USERNAME.github.io` |
| `backend/worker.js` | `AGENT_A_MODEL` | A current Cloudflare Workers AI model ID that supports chat-style messages |
| `backend/worker.js` | `AGENT_B_MODEL` | A current Cloudflare Workers AI model ID that supports chat-style messages |

Keep model IDs hard-coded in the Worker. Do not allow website visitors to choose model names.

## 6. Backend deployment

After editing `backend/worker.js` in the Cloudflare browser editor:

1. Confirm `ALLOWED_ORIGIN` is set to your GitHub Pages origin.
2. Confirm `AGENT_A_MODEL` and `AGENT_B_MODEL` are set to valid Workers AI model IDs.
3. Confirm the Workers AI binding is named `AI`.
4. Click **Save and deploy**.
5. Copy the deployed Worker URL. It usually looks like:

```text
https://YOUR-WORKER-NAME.YOUR-SUBDOMAIN.workers.dev
```

6. Test the health endpoint in your browser by opening:

```text
https://YOUR-WORKER-NAME.YOUR-SUBDOMAIN.workers.dev/health
```

You should see:

```json
{"status":"ok"}
```

## 7. Frontend connection

To connect the frontend to the Worker:

1. Open `script.js` in GitHub's browser editor.
2. Replace:

```js
const WORKER_URL = "PASTE_YOUR_CLOUDFLARE_WORKER_URL_HERE";
```

with your deployed Worker URL, for example:

```js
const WORKER_URL = "https://YOUR-WORKER-NAME.YOUR-SUBDOMAIN.workers.dev";
```

3. Commit the change to a branch.
4. Create a pull request.
5. Review and merge the pull request into `main`.
6. Wait for GitHub Pages to redeploy.
7. Open the GitHub Pages site and start a one-round discussion.

## 8. Testing

Use these checks after deployment:

- Open `/health` in the browser and confirm it returns `{"status":"ok"}`.
- Submit a one-round discussion with a topic such as `Should companies adopt a four-day workweek?`.
- Try an empty topic and confirm the frontend shows a friendly validation message.
- Try more than 500 characters and confirm the frontend blocks submission.
- Test from a phone or a narrow browser window and confirm the transcript is readable.
- Open the browser developer console and confirm there is no OpenAI, Anthropic, Groq, OpenRouter, or other external API key exposed.
- Temporarily test from an unapproved browser origin and confirm the Worker does not include an approving `Access-Control-Allow-Origin` response for that origin.

## Troubleshooting: frontend shows "An error occurred"

If the page shows **An error occurred** when you start a conversation, check these items in order:

1. Open the Worker health URL in a browser: `https://YOUR-WORKER-NAME.YOUR-SUBDOMAIN.workers.dev/health`. If this does not return `{"status":"ok"}`, the Worker URL or deployment is wrong.
2. Confirm `WORKER_URL` in `script.js` is your Worker URL with no path at the end. Use `https://example.workers.dev`, not `https://example.workers.dev/debate`.
3. Confirm `ALLOWED_ORIGIN` in `backend/worker.js` is your GitHub Pages origin only, such as `https://YOUR-GITHUB-USERNAME.github.io`, with no repository path.
4. Confirm the Workers AI binding is named exactly `AI`.
5. Confirm `AGENT_A_MODEL` and `AGENT_B_MODEL` no longer say `REPLACE_WITH_WORKERS_AI_MODEL_ID`.
6. Open the browser developer tools **Network** tab, submit a one-round conversation, click the `/debate` request, and read the response message. The app returns safe setup-oriented errors instead of stack traces.
7. If a model returns an empty text response, the Worker retries that agent once with a stricter prompt. If the retry is also empty, the transcript includes a short fallback message for that agent instead of failing the whole conversation.

## 9. Security explanation

- No external API key is stored in the frontend.
- Cloudflare Workers AI is accessed through the Cloudflare binding `env.AI`.
- The frontend cannot submit model names, API keys, system prompts, token limits, or external URLs.
- CORS helps browsers block requests from unapproved web origins, but **CORS is not full authentication**.
- A public Worker can still be called outside a browser by scripts or command-line tools.
- Add rate limiting, abuse protection, logging, and user authentication before using this for paid services or public large-scale traffic.
- The Worker returns generic errors and avoids exposing stack traces, binding details, environment values, or internal configuration.

## 10. Future improvements

Possible future enhancements include:

- Streaming responses as each agent finishes.
- Login and authentication.
- Rate limiting.
- Saved conversations.
- Editable agent roles.
- OpenRouter or Groq integration.
- More than two agents.
- A final summarizer agent.

## File overview

- `index.html` contains the accessible page structure and form.
- `style.css` contains the responsive design and agent card styling.
- `script.js` validates input, calls the Worker, handles timeouts, and renders messages safely.
- `backend/worker.js` contains the Cloudflare Worker routes, CORS handling, backend validation, and Workers AI orchestration.
