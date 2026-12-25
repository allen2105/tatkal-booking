// Small helpers shared by every page.

// ---- Safe HTML ----
// html`...` escapes every inserted value, so names typed by users can't add
// their own HTML. Only results of html`...` itself are inserted unescaped.

class SafeHtml {
  constructor(text) { this.text = text; }
}

function toText(value) {
  if (value instanceof SafeHtml) return value.text;
  if (Array.isArray(value)) return value.map(toText).join('');
  if (value === null || value === undefined || value === false) return '';
  return String(value).replace(/[&<>"']/g, (character) => `&#${character.charCodeAt(0)};`);
}

export function html(strings, ...values) {
  return new SafeHtml(strings.reduce((text, part, i) => text + toText(values[i - 1]) + part));
}

export function render(element, content) {
  element.innerHTML = toText(content);
}

// ---- Formatting ----

export const rupees = (amount) => `₹${amount.toLocaleString('en-IN')}`;

export function formatDate(date) {
  return new Date(`${date}T00:00:00Z`).toLocaleDateString('en-IN', {
    weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC',
  });
}

export function formatTime(iso) {
  return new Date(iso).toLocaleString('en-IN', {
    dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Kolkata',
  });
}

export const formatDuration = (minutes) => `${Math.floor(minutes / 60)}h ${minutes % 60}m`;

export const count = (number, word) => `${number} ${word}${number === 1 ? '' : 's'}`;

// ---- Requests ----

export const requestLog = []; // Shown on the Demo page, newest first.

// Sends a request, logs it, and returns the data or throws a readable error.
export async function callApi(method, url, { body, headers } = {}) {
  const start = performance.now();
  let status = 0;
  let data = null;
  let problem = '';
  try {
    const response = await fetch(url, {
      method,
      headers: { 'Content-Type': 'application/json', ...headers },
      body: body && JSON.stringify(body),
    });
    status = response.status;
    data = await response.json().catch(() => null);
    if (!response.ok || !data) problem = data?.error || 'The server sent an unexpected reply.';
  } catch {
    problem = "Can't reach the server. Check your connection and try again.";
  }
  requestLog.unshift({
    time: new Date().toLocaleTimeString('en-IN'),
    method, url, status, problem,
    ms: Math.round(performance.now() - start),
  });
  requestLog.length = Math.min(requestLog.length, 30);
  if (problem) throw Object.assign(new Error(problem), { status });
  return data;
}

// ---- Feedback ----

export function toast(message, type = 'info') {
  const element = document.createElement('div');
  element.className = `toast ${type}`;
  element.textContent = message;
  document.getElementById('toasts').append(element);
  setTimeout(() => element.remove(), 4000);
}

// Shows a spinner and blocks repeat clicks while work runs.
export async function whileBusy(button, label, work) {
  const original = button.textContent;
  button.disabled = true;
  button.classList.add('busy');
  button.textContent = label;
  try {
    return await work();
  } finally {
    button.disabled = false;
    button.classList.remove('busy');
    button.textContent = original;
  }
}

export function askToConfirm({ title, text, yes }) {
  const dialog = document.getElementById('dialog');
  document.getElementById('dialog-title').textContent = title;
  document.getElementById('dialog-text').textContent = text;
  document.getElementById('dialog-yes').textContent = yes;
  dialog.showModal();
  return new Promise((resolve) => {
    // Each question listens only until its own answer, so an earlier "Go back"
    // can never be mistaken for a later "yes".
    const listening = new AbortController();
    const answer = (value) => {
      listening.abort();
      resolve(value);
    };
    const { signal } = listening;
    dialog.addEventListener('submit', (event) => answer(event.submitter?.value === 'yes'), { signal });
    dialog.addEventListener('cancel', () => answer(false), { signal }); // The Esc key.
  });
}
