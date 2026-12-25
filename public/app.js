// Decides which page to show and responds to clicks and forms.
import { askToConfirm, callApi, render, toast, whileBusy } from './ui.js';
import * as views from './views.js';

const main = document.getElementById('main');
const nav = document.getElementById('nav');
const menuButton = document.getElementById('menu-button');

let user = null;
let catalog = null; // Stations, classes, quotas and booking dates.
let trains = []; // The latest search results.
let draft = JSON.parse(sessionStorage.getItem('draft')); // The booking being made.
let newPnr = ''; // Set just after booking, to show the last step.
let returnTo = ''; // Where to go after signing in.
let simulations = [];
let adminSummary = null;
let pageNumber = 0;

function saveDraft(value) {
  draft = value;
  if (draft) sessionStorage.setItem('draft', JSON.stringify(draft));
  else sessionStorage.removeItem('draft');
}

const emptyPassenger = () => ({ name: '', age: '', gender: '', preference: '' });

// ---- Pages ----
// The address after "#" picks the page, for example #/ticket/1234567890.

function goTo(hash) {
  if (location.hash === hash) showPage();
  else location.hash = hash;
}

function readSearch(params) {
  return {
    from: params.get('from') || 'NDLS',
    to: params.get('to') || 'MMCT',
    date: params.get('date') || catalog.lastTatkalDate,
    classCode: params.get('classCode') || '',
    quota: params.get('quota') || 'TQ',
  };
}

const PAGES = {
  '/login': { open: true, load: () => views.loginPage() },
  '/register': { open: true, load: () => views.registerPage() },
  '/dashboard': {
    load: async () => views.dashboardPage(
      user, catalog, readSearch(new URLSearchParams()), await callApi('GET', '/api/bookings')
    ),
  },
  '/search': {
    open: true,
    load: async (params) => {
      const values = readSearch(params);
      if (!params.has('from')) return views.searchPage(catalog, values, views.searchPrompt());
      const { from, to, date, quota } = values;
      trains = await callApi('GET', `/api/trains?${new URLSearchParams({ from, to, date, quota })}`);
      return views.searchPage(catalog, values, views.trainResults(trains, values, catalog));
    },
  },
  '/passengers': {
    load: () => (draft ? views.passengersPage(draft, catalog.maxPassengers[draft.quota]) : goTo('#/search')),
  },
  '/review': {
    load: () => (draft?.requestId ? views.reviewPage(draft) : goTo('#/search')),
  },
  '/ticket': {
    load: async (params, pnr) => views.ticketPage(await callApi('GET', `/api/bookings/${pnr}`), pnr === newPnr),
  },
  '/bookings': {
    load: async () => views.bookingsPage(
      'My Bookings', (await callApi('GET', '/api/bookings')).filter(views.isUpcoming),
      'Your upcoming trips will appear here.'
    ),
  },
  '/history': {
    load: async () => views.bookingsPage(
      'Booking History', (await callApi('GET', '/api/bookings')).filter((item) => !views.isUpcoming(item)),
      'Cancelled and completed trips will appear here.'
    ),
  },
  '/demo': { load: () => views.demoPage(simulations, adminSummary) },
};

function sessionEnded() {
  user = null;
  returnTo = location.hash;
  toast('Please sign in to continue.');
  goTo('#/login');
}

async function showPage({ keepPosition = false } = {}) {
  const thisPage = ++pageNumber;
  const [fullPath, query] = location.hash.slice(1).split('?');
  const [, name, detail] = fullPath.split('/');
  const path = `/${name || (user ? 'dashboard' : 'login')}`;
  const page = PAGES[path];

  if (!page) return goTo('#/');
  if (!page.open && !user) return sessionEnded();
  if (user && (path === '/login' || path === '/register')) return goTo('#/dashboard');

  render(nav, views.navigation(user, path));
  closeMenu();
  // Only show the loading message if the server takes a moment.
  const slow = setTimeout(() => render(main, views.loading()), 200);
  let content;
  try {
    // Fetched every time so that the booking dates are right after midnight.
    catalog = await callApi('GET', '/api/catalog');
    content = await page.load(new URLSearchParams(query), detail);
  } catch (error) {
    if (error.status === 401 && thisPage === pageNumber) return sessionEnded();
    content = views.problem(error.message);
  } finally {
    clearTimeout(slow);
  }
  if (thisPage !== pageNumber || !content) return; // The user has moved on.

  render(main, content);
  document.title = `${main.querySelector('h1')?.textContent.trim() || 'Booking'} | TatkalRail`;
  if (!keepPosition) {
    window.scrollTo(0, 0);
    main.focus({ preventScroll: true });
  }
}

function closeMenu() {
  nav.classList.remove('open');
  menuButton.setAttribute('aria-expanded', 'false');
}

function signedIn(data) {
  user = data.user;
  const next = returnTo || '#/dashboard';
  returnTo = '';
  goTo(next);
}

// Shows a problem from a click. Signing in again fixes an ended session.
function showProblem(error) {
  if (error.status === 401) sessionEnded();
  else toast(error.message, 'error');
}

// ---- Forms ----

function readPassengers() {
  const form = main.querySelector('[data-form="passengers"]');
  draft.passengers = [...form.querySelectorAll('.passenger')].map((row) => {
    const value = (name) => row.querySelector(`[name="${name}"]`).value;
    return { name: value('name').trim(), age: value('age'), gender: value('gender'), preference: value('preference') };
  });
  draft.confirmedOnly = form.confirmedOnly.checked;
  saveDraft(draft);
}

const adminHeaders = () => ({
  Authorization: `Bearer ${main.querySelector('[data-form="admin"]').password.value}`,
});

const FORMS = {
  login: async (values) => signedIn(await callApi('POST', '/api/auth/login', { body: values })),

  register: async ({ confirm, ...values }) => {
    if (confirm !== values.password) throw new Error('The two passwords are different.');
    signedIn(await callApi('POST', '/api/auth/register', { body: values }));
    toast('Account created. Welcome aboard!', 'success');
  },

  search: (values) => goTo(`#/search?${new URLSearchParams(values)}`),

  passengers: () => {
    readPassengers();
    // One ID per reviewed booking, so a repeated click can't book twice.
    const bytes = crypto.getRandomValues(new Uint8Array(16));
    saveDraft({ ...draft, requestId: [...bytes].map((byte) => byte.toString(16).padStart(2, '0')).join('') });
    goTo('#/review');
  },

  admin: async () => {
    adminSummary = await callApi('GET', '/api/admin/summary', { headers: adminHeaders() });
    await showAdminPage();
  },
};

// Redraws the Demo page but keeps the typed admin password.
async function showAdminPage() {
  const password = main.querySelector('[data-form="admin"]')?.password.value;
  await showPage({ keepPosition: true });
  const form = main.querySelector('[data-form="admin"]');
  if (form) form.password.value = password;
}

document.addEventListener('submit', async (event) => {
  const form = event.target;
  const submit = FORMS[form.dataset.form];
  if (!submit) return;
  event.preventDefault();
  const errorBox = form.querySelector('.form-error') || form.parentElement.querySelector('.form-error');
  if (errorBox) errorBox.textContent = '';
  try {
    await whileBusy(event.submitter || form.querySelector('.button:not([type="button"])'), 'Please wait…',
      () => submit(Object.fromEntries(new FormData(form))));
  } catch (error) {
    if (errorBox) errorBox.textContent = error.message;
    else showProblem(error);
  }
});

// Keep the destination and date choices in step with the rest of the form.
document.addEventListener('change', (event) => {
  const form = event.target.closest('[data-form="search"]');
  if (!form) return;
  if (event.target.name === 'from') {
    render(form.to, views.destinationOptions(catalog, form.from.value, form.to.value));
  }
  if (event.target.name === 'quota') {
    form.date.max = form.quota.value === 'TQ' ? catalog.lastTatkalDate : catalog.lastDate;
    if (form.date.value > form.date.max) {
      form.date.value = form.date.max;
      toast('Date changed to tomorrow, the last day open for Tatkal.');
    }
  }
});

// ---- Clicks ----

const ACTIONS = {
  skip: () => main.focus(),
  reload: () => showPage({ keepPosition: true }),
  print: () => window.print(),

  guest: (button) => whileBusy(button, 'Please wait…', async () =>
    signedIn(await callApi('POST', '/api/auth/guest'))),

  logout: async () => {
    await callApi('POST', '/api/auth/logout');
    user = null;
    adminSummary = null;
    saveDraft(null);
    toast('You are logged out.');
    goTo('#/login');
  },

  swap: (button) => {
    const { from, to } = button.form;
    const [oldFrom, oldTo] = [from.value, to.value];
    from.value = oldTo;
    render(to, views.destinationOptions(catalog, oldTo, oldFrom));
  },

  'choose-train': (button) => {
    const { date, quota } = readSearch(new URLSearchParams(location.hash.split('?')[1]));
    const train = trains.find(({ number }) => number === button.dataset.train);
    const option = train.classes.find(({ code }) => code === button.dataset.class);
    saveDraft({
      train, option, date, quota,
      quotaName: catalog.quotas[quota],
      searchHash: location.hash,
      passengers: [emptyPassenger()],
      confirmedOnly: false,
    });
    goTo('#/passengers');
  },

  'add-passenger': async () => {
    readPassengers();
    saveDraft({ ...draft, passengers: [...draft.passengers, emptyPassenger()] });
    await showPage({ keepPosition: true });
    main.querySelector('.passenger:last-of-type [name="name"]')?.focus();
  },

  'remove-passenger': async (button) => {
    readPassengers();
    const index = Number(button.dataset.index);
    saveDraft({ ...draft, passengers: draft.passengers.filter((_, i) => i !== index) });
    await showPage({ keepPosition: true });
  },

  'confirm-booking': async (button) => {
    const errorBox = document.getElementById('review-error');
    errorBox.textContent = '';
    try {
      await whileBusy(button, 'Booking your seats…', async () => {
        const { train, option, date, quota, passengers, confirmedOnly, requestId } = draft;
        const booking = await callApi('POST', '/api/bookings', {
          body: {
            trainNumber: train.number, classCode: option.code, date, quota, confirmedOnly, requestId,
            passengers: passengers.map((passenger) => ({ ...passenger, age: Number(passenger.age) })),
          },
        });
        saveDraft(null);
        newPnr = booking.pnr;
        toast(`Booking complete. PNR ${booking.pnr}`, 'success');
        // Replace the review page, so Back doesn't return to a finished booking.
        location.replace(`#/ticket/${booking.pnr}`);
      });
    } catch (error) {
      if (error.status === 401) sessionEnded();
      else errorBox.textContent = error.message;
    }
  },

  'cancel-booking': async (button) => {
    const { pnr, refund } = button.dataset;
    const agreed = await askToConfirm({
      title: 'Cancel this booking?',
      text: `PNR ${pnr} will be cancelled for all passengers and the seats released. Practice refund: ₹${refund}. This can't be undone.`,
      yes: 'Cancel booking',
    });
    if (!agreed) return;
    await whileBusy(button, 'Cancelling…', () => callApi('POST', `/api/bookings/${pnr}/cancel`));
    toast(`PNR ${pnr} is cancelled and its seats are released.`, 'success');
    await showPage({ keepPosition: true });
  },

  simulate: async (button) => {
    const safe = button.dataset.safe === 'yes';
    await whileBusy(button, 'Sending 500 users…', async () => {
      const result = await callApi('POST', '/api/simulate', { body: { safe } });
      simulations = [...simulations.filter((run) => run.safe !== safe), { ...result, safe }]
        .sort((a, b) => a.safe - b.safe);
    });
    await showAdminPage();
  },

  reset: async (button) => {
    const form = button.form;
    if (!form.reportValidity()) return;
    const headers = adminHeaders();
    const agreed = await askToConfirm({
      title: 'Reset all seats?',
      text: "This deletes every user's bookings and waiting lists. It can't be undone.",
      yes: 'Reset all seats',
    });
    if (!agreed) return;
    adminSummary = await whileBusy(button, 'Resetting…', () => callApi('POST', '/api/admin/reset', { headers }));
    toast('All seats are available again.', 'success');
    await showAdminPage();
  },
};

document.addEventListener('click', async (event) => {
  const button = event.target.closest('[data-action]');
  if (!button) return;
  event.preventDefault();
  try {
    await ACTIONS[button.dataset.action](button);
  } catch (error) {
    showProblem(error);
  }
});

menuButton.addEventListener('click', () => {
  const open = nav.classList.toggle('open');
  menuButton.setAttribute('aria-expanded', String(open));
});

// ---- Start ----

function showClock() {
  document.getElementById('clock').textContent = `${new Date().toLocaleString('en-IN', {
    day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', second: '2-digit',
    hour12: false, timeZone: 'Asia/Kolkata',
  })} IST`;
}

async function start() {
  showClock();
  setInterval(showClock, 1000);
  render(main, views.loading('Starting up…'));
  try {
    user = (await callApi('GET', '/api/auth/me')).user;
  } catch {
    // showPage reports the problem if the server is still unreachable.
  }
  window.addEventListener('hashchange', () => showPage());
  await showPage();
}

start();
