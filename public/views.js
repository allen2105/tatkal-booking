// Builds the HTML for each page. No requests or saved state in here.
import { count, formatDate, formatDuration, formatTime, html, requestLog, rupees } from './ui.js';

const options = (items, selected) => items.map(([value, label]) =>
  html`<option value="${value}" ${value === selected && 'selected'}>${label}</option>`);

export const loading = (text = 'Loading…') => html`
  <div class="wrap page"><p class="loading"><span class="spinner"></span>${text}</p></div>`;

export const problem = (message) => html`
  <div class="wrap page">
    <section class="card empty">
      <h1>Something went wrong</h1>
      <p>${message}</p>
      <button class="button primary" type="button" data-action="reload">Try again</button>
    </section>
  </div>`;

export function navigation(user, path) {
  const links = user
    ? [['/dashboard', 'Dashboard'], ['/search', 'Book Ticket'], ['/bookings', 'My Bookings'],
      ['/history', 'Booking History'], ['/demo', 'Demo & Admin']]
    : [['/search', 'Search Trains'], ['/login', 'Sign in'], ['/register', 'Register']];
  return html`
    ${links.map(([href, label]) => html`
      <a href="#${href}" ${href === path && html`aria-current="page"`}>${label}</a>`)}
    ${user && html`<button class="button ghost" type="button" data-action="logout">Logout</button>`}`;
}

// ---- Sign in and register ----

function accountPage(content) {
  return html`
    <div class="wrap page account">
      <section class="pitch">
        <h1>Tatkal tickets, without the double booking</h1>
        <p>Search trains, book up to 4 Tatkal passengers, and get your seat numbers straight away.</p>
        <ul class="ticks">
          <li>Seats are allotted by the server, one booking at a time</li>
          <li>Waiting lists move up automatically when someone cancels</li>
          <li>Try a rush of 500 users on the Demo page</li>
        </ul>
      </section>
      <section class="card">${content}
        <div class="divider">or</div>
        <button class="button block" type="button" data-action="guest">Continue as guest</button>
        <p class="hint">Guest accounts end when you log out.</p>
      </section>
    </div>`;
}

export const loginPage = () => accountPage(html`
  <h2>Sign in</h2>
  <form data-form="login">
    <label>User ID or email
      <input name="identifier" autocomplete="username" required maxlength="254">
    </label>
    <label>Password
      <input name="password" type="password" autocomplete="current-password" required>
    </label>
    <p class="form-error" role="alert"></p>
    <button class="button primary block">Sign in</button>
  </form>
  <p>New here? <a href="#/register">Create an account</a></p>`);

export const registerPage = () => accountPage(html`
  <h2>Create an account</h2>
  <form data-form="register">
    <label>Full name
      <input name="name" autocomplete="name" required minlength="2" maxlength="40">
    </label>
    <label>User ID
      <input name="userId" autocomplete="username" required minlength="4" maxlength="20"
        pattern="[A-Za-z0-9_]{4,20}" title="4 to 20 letters, numbers or underscores">
      <small>4 to 20 letters, numbers or underscores</small>
    </label>
    <label>Email
      <input name="email" type="email" autocomplete="email" required maxlength="254">
    </label>
    <label>Password
      <input name="password" type="password" autocomplete="new-password" required minlength="8" maxlength="100">
      <small>At least 8 characters. Don't reuse a real password on this practice site.</small>
    </label>
    <label>Confirm password
      <input name="confirm" type="password" autocomplete="new-password" required>
    </label>
    <p class="form-error" role="alert"></p>
    <button class="button primary block">Create account</button>
  </form>
  <p>Already registered? <a href="#/login">Sign in</a></p>`);

// ---- Search ----

export function destinationOptions(catalog, from, selected) {
  const codes = [...new Set(catalog.routes.filter((route) => route.from === from).map(({ to }) => to))];
  return options(codes.map((code) => [code, `${catalog.stations[code]} (${code})`]), selected);
}

export function searchForm(catalog, { from, to, date, classCode, quota }) {
  const lastDate = quota === 'TQ' ? catalog.lastTatkalDate : catalog.lastDate;
  return html`
    <form class="card search-form" data-form="search">
      <label>From
        <select name="from" required>
          ${options(Object.entries(catalog.stations).map(([code, name]) => [code, `${name} (${code})`]), from)}
        </select>
      </label>
      <button class="button swap" type="button" data-action="swap" aria-label="Swap stations">⇄</button>
      <label>To
        <select name="to" required>${destinationOptions(catalog, from, to)}</select>
      </label>
      <label>Journey date
        <input name="date" type="date" required min="${catalog.today}" max="${lastDate}" value="${date}">
      </label>
      <label>Class
        <select name="classCode">
          ${options([['', 'All classes'], ...catalog.classes.map(({ code, name }) => [code, `${name} (${code})`])], classCode)}
        </select>
      </label>
      <fieldset class="choice">
        <legend>Quota</legend>
        ${Object.entries(catalog.quotas).map(([code, name]) => html`
          <label><input type="radio" name="quota" value="${code}" ${code === quota && 'checked'}><span>${name}</span></label>`)}
      </fieldset>
      <button class="button primary">Search trains</button>
      <p class="hint wide">Tatkal is open for today and tomorrow. General is open for 60 days.</p>
    </form>`;
}

export function searchPage(catalog, values, results) {
  return html`
    <div class="wrap page">
      <h1>Book a ticket</h1>
      ${searchForm(catalog, values)}
      <div id="results">${results}</div>
    </div>`;
}

export const searchPrompt = () => html`
  <section class="empty"><h2>Where to?</h2><p>Choose your journey above to see trains and seats.</p></section>`;

export function availabilityText({ available, waiting, waitlistOpen }) {
  if (available > 0) return { text: `Available ${available}`, type: 'good' };
  if (waitlistOpen) return { text: `Waiting list ${waiting + 1}`, type: 'warn' };
  return { text: 'Fully booked', type: 'bad' };
}

const routeLine = (train, date) => html`
  <div class="route">
    <div><strong>${train.departure}</strong><span>${train.from.name}</span><small>${formatDate(date)}</small></div>
    <div class="route-middle"><span>${formatDuration(train.minutes)}</span></div>
    <div><strong>${train.arrival}</strong><span>${train.to.name}</span>
      <small>${train.arrivalDayOffset ? 'Next day' : 'Same day'}</small></div>
  </div>`;

export function trainResults(trains, { date, quota, classCode }, catalog) {
  const shown = trains
    .map((train) => ({ ...train, classes: train.classes.filter(({ code }) => !classCode || code === classCode) }))
    .filter((train) => train.classes.length > 0);
  if (shown.length === 0) {
    return html`
      <section class="empty">
        <h2>No trains with this class and quota</h2>
        <p>Choose “All classes” to see every train on this route.</p>
      </section>`;
  }
  return html`
    <div class="results-head">
      <h2>${count(shown.length, 'train')} on ${formatDate(date)}</h2>
      <button class="button" type="button" data-action="reload">Refresh seats</button>
    </div>
    ${shown.map((train) => html`
      <article class="card train">
        <header>
          <h3>${train.name} <span class="number">${train.number}</span></h3>
          <span class="tag">${catalog.quotas[quota]} quota</span>
        </header>
        ${routeLine(train, date)}
        <div class="classes">
          ${train.classes.map((item) => {
    const { text, type } = availabilityText(item);
    const closed = train.departed || type === 'bad';
    return html`
            <div class="class-tile">
              <div><strong>${item.name}</strong> <span class="muted">${item.code}</span></div>
              <div class="fare">${rupees(item.fare)}</div>
              <div class="status ${train.departed ? 'bad' : type}">${train.departed ? 'Departed' : text}</div>
              <button class="button primary" type="button" data-action="choose-train"
                data-train="${train.number}" data-class="${item.code}" ${closed && 'disabled'}
                aria-label="Book ${item.name} on ${train.name}">
                ${type === 'warn' && !train.departed ? 'Join waiting list' : 'Book Now'}
              </button>
            </div>`;
  })}
        </div>
      </article>`)}`;
}

// ---- Dashboard ----

export function dashboardPage(user, catalog, values, bookings) {
  const upcoming = bookings.filter(isUpcoming);
  const next = [...upcoming].sort((a, b) =>
    (a.date + a.train.departure).localeCompare(b.date + b.train.departure))[0];
  const seats = upcoming.flatMap(({ passengers }) => passengers);
  const tiles = [
    ['#/search', 'Book Ticket', 'Search trains and book seats'],
    ['#/bookings', 'My Bookings', 'See upcoming trips or cancel'],
    ['#/history', 'Booking History', 'Past and cancelled trips'],
    ['#/demo', 'Demo & Admin', 'Send a rush of 500 users'],
  ];
  return html`
    <section class="hero">
      <div class="wrap">
        <h1>Welcome, ${user.name}</h1>
        <p>Signed in as ${user.userId}</p>
        ${searchForm(catalog, values)}
      </div>
    </section>
    <div class="wrap page">
      <dl class="stats">
        <div><dt>Upcoming trips</dt><dd>${upcoming.length}</dd></div>
        <div><dt>Confirmed seats</dt><dd>${seats.filter(({ status }) => status === 'CNF').length}</dd></div>
        <div><dt>On waiting list</dt><dd>${seats.filter(({ status }) => status === 'WL').length}</dd></div>
      </dl>
      ${next && html`<h2>Next trip</h2>${bookingCard(next)}`}
      <h2>Quick links</h2>
      <div class="tiles">
        ${tiles.map(([href, title, text]) => html`
          <a class="card tile" href="${href}"><strong>${title}</strong><span>${text}</span></a>`)}
        <button class="card tile" type="button" data-action="logout"><strong>Logout</strong><span>End this session</span></button>
      </div>
    </div>`;
}

// ---- Passengers and review ----

const steps = (current) => html`
  <ol class="steps">
    ${['Passengers', 'Review', 'Ticket'].map((label, index) => html`
      <li class="${index < current && 'done'}" ${index === current && html`aria-current="step"`}>${label}</li>`)}
  </ol>`;

const journeySummary = ({ train, date, option, quotaName }) => html`
  <section class="card">
    <header class="split">
      <h2>${train.name} <span class="number">${train.number}</span></h2>
      <span class="tag">${option.name}, ${quotaName}</span>
    </header>
    ${routeLine(train, date)}
  </section>`;

export function passengersPage(draft, limit) {
  const { option, passengers } = draft;
  const { text, type } = availabilityText(option);
  return html`
    <div class="wrap page narrow">
      ${steps(0)}
      <h1>Passenger details</h1>
      ${journeySummary(draft)}
      <form data-form="passengers">
        ${passengers.map((passenger, index) => html`
          <fieldset class="card passenger">
            <legend>Passenger ${index + 1}</legend>
            <label>Full name
              <input name="name" value="${passenger.name}" required minlength="2" maxlength="40"
                pattern="\\p{L}[\\p{L} .']+" title="Letters, spaces, dots and apostrophes only" autocomplete="off">
            </label>
            <label>Age
              <input name="age" type="number" min="1" max="120" value="${passenger.age}" required>
            </label>
            <label>Gender
              <select name="gender" required>
                ${options([['', 'Choose'], ['Male', 'Male'], ['Female', 'Female'], ['Other', 'Other']], passenger.gender)}
              </select>
            </label>
            <label>${option.berths.includes('Window') ? 'Seat' : 'Berth'} preference
              <select name="preference">
                ${options([['', 'No preference'], ...option.berths.map((berth) => [berth, berth])], passenger.preference)}
              </select>
            </label>
            ${passengers.length > 1 && html`
              <button class="button link" type="button" data-action="remove-passenger" data-index="${index}">
                Remove passenger ${index + 1}</button>`}
          </fieldset>`)}
        <button class="button" type="button" data-action="add-passenger" ${passengers.length >= limit && 'disabled'}>
          Add passenger</button>
        <p class="hint">Up to ${limit} passengers per ${draft.quotaName} booking.
          Preferences are met when a matching seat is free.</p>
        <label class="check">
          <input type="checkbox" name="confirmedOnly" ${draft.confirmedOnly && 'checked'}>
          Book only if every passenger gets a confirmed seat
        </label>
        <p>Seats when you searched: <span class="status ${type}">${text}</span></p>
        <div class="actions">
          <a class="button" href="${draft.searchHash}">Back to trains</a>
          <button class="button primary">Review booking</button>
        </div>
      </form>
    </div>`;
}

export function reviewPage(draft) {
  const { option, passengers } = draft;
  return html`
    <div class="wrap page narrow">
      ${steps(1)}
      <h1>Review your booking</h1>
      ${journeySummary(draft)}
      <section class="card">
        <h2>Passengers</h2>
        <div class="table"><table>
          <thead><tr><th>Name</th><th>Age</th><th>Gender</th><th>Preference</th></tr></thead>
          <tbody>${passengers.map(({ name, age, gender, preference }) => html`
            <tr><td>${name}</td><td>${age}</td><td>${gender}</td><td>${preference || 'None'}</td></tr>`)}
          </tbody>
        </table></div>
      </section>
      <section class="card">
        <h2>Fare</h2>
        <dl class="fare-lines">
          <div><dt>${count(passengers.length, 'passenger')} × ${rupees(option.fare)}</dt>
            <dd>${rupees(option.fare * passengers.length)}</dd></div>
          <div class="total"><dt>Total</dt><dd>${rupees(option.fare * passengers.length)}</dd></div>
        </dl>
        <p class="hint">This is a practice site, so you won't be asked to pay.
          ${draft.quota === 'TQ' && 'Confirmed Tatkal tickets are not refunded if cancelled.'}</p>
      </section>
      <p>${draft.confirmedOnly
    ? 'If there are too few seats left, nothing will be booked.'
    : 'If seats run out before you confirm, passengers without a seat join the waiting list.'}</p>
      <p class="form-error" role="alert" id="review-error"></p>
      <div class="actions">
        <a class="button" href="#/passengers">Edit passengers</a>
        <button class="button primary" type="button" data-action="confirm-booking">Confirm booking</button>
      </div>
    </div>`;
}

// ---- Bookings ----

export const isUpcoming = ({ status, departed }) => status !== 'CANCELLED' && !departed;

const STATUS = {
  CONFIRMED: ['Confirmed', 'good'],
  PARTIAL: ['Partly confirmed', 'warn'],
  WAITLISTED: ['Waiting list', 'warn'],
  CANCELLED: ['Cancelled', 'bad'],
};

const statusBadge = ({ status }) => html`<span class="badge ${STATUS[status][1]}">${STATUS[status][0]}</span>`;

const cancelButton = (booking) => booking.canCancel && html`
  <button class="button danger" type="button" data-action="cancel-booking"
    data-pnr="${booking.pnr}" data-refund="${booking.refund}">Cancel booking</button>`;

function bookingCard(booking) {
  return html`
    <article class="card booking">
      <header class="split">
        <h3>${booking.train.name} <span class="number">${booking.train.number}</span></h3>
        ${statusBadge(booking)}
      </header>
      ${routeLine(booking.train, booking.date)}
      <footer class="split">
        <span>PNR <strong>${booking.pnr}</strong><span class="muted">
          ${booking.class.name}, ${count(booking.passengers.length, 'passenger')}</span></span>
        <span class="actions">
          <a class="button" href="#/ticket/${booking.pnr}">View ticket</a>
          ${cancelButton(booking)}
        </span>
      </footer>
    </article>`;
}

export function bookingsPage(title, bookings, emptyText) {
  return html`
    <div class="wrap page">
      <h1>${title}</h1>
      ${bookings.length > 0 ? bookings.map(bookingCard) : html`
        <section class="card empty">
          <h2>Nothing here yet</h2>
          <p>${emptyText}</p>
          <a class="button primary" href="#/search">Book a ticket</a>
        </section>`}
    </div>`;
}

function passengerSeat({ status, seat, waitlistPosition }) {
  if (status === 'CNF') return `${seat.coach}, seat ${seat.number} (${seat.berth})`;
  return status === 'WL' ? `Waiting list ${waitlistPosition}` : 'Released';
}

const PASSENGER_STATUS = { CNF: ['Confirmed', 'good'], WL: ['Waiting', 'warn'], CAN: ['Cancelled', 'bad'] };

export function ticketPage(booking, isNew) {
  const messages = {
    CONFIRMED: 'All seats are confirmed.',
    PARTIAL: 'Some passengers have seats. The others move up if someone cancels.',
    WAITLISTED: 'No seats were free. You move up if someone cancels.',
    CANCELLED: `Cancelled on ${booking.cancelledAt && formatTime(booking.cancelledAt)}. Practice refund: ${rupees(booking.refund)}.`,
  };
  return html`
    <div class="wrap page narrow">
      ${isNew && steps(2)}
      <section class="card ticket">
        <header class="ticket-head">
          <div><span>PNR</span><strong class="pnr">${booking.pnr}</strong></div>
          ${statusBadge(booking)}
        </header>
        <h1>${booking.train.name} <span class="number">${booking.train.number}</span></h1>
        <p>${messages[booking.status]}</p>
        ${routeLine(booking.train, booking.date)}
        <dl class="facts">
          <div><dt>Class</dt><dd>${booking.class.name} (${booking.class.code})</dd></div>
          <div><dt>Quota</dt><dd>${booking.quotaName}</dd></div>
          <div><dt>Total fare</dt><dd>${rupees(booking.totalFare)}</dd></div>
          <div><dt>Booked</dt><dd>${formatTime(booking.bookedAt)}</dd></div>
        </dl>
        <div class="table"><table>
          <thead><tr><th>Passenger</th><th>Age</th><th>Gender</th><th>Status</th><th>Seat</th></tr></thead>
          <tbody>${booking.passengers.map((passenger) => html`
            <tr><td>${passenger.name}</td><td>${passenger.age}</td><td>${passenger.gender}</td>
              <td class="status ${PASSENGER_STATUS[passenger.status][1]}">${PASSENGER_STATUS[passenger.status][0]}</td>
              <td>${passengerSeat(passenger)}</td></tr>`)}
          </tbody>
        </table></div>
        <p class="hint">Practice ticket. Not valid for travel.</p>
      </section>
      <div class="actions no-print">
        <a class="button" href="#/bookings">My Bookings</a>
        <button class="button" type="button" data-action="print">Print ticket</button>
        ${cancelButton(booking)}
      </div>
    </div>`;
}

// ---- Demo and admin ----

export function demoPage(simulations, summary) {
  return html`
    <div class="wrap page">
      <h1>Demo & Admin</h1>
      <section class="card">
        <h2>500 users, 50 Tatkal seats</h2>
        <p>Send a rush of users to a separate practice train. Your bookings aren't affected.</p>
        <div class="actions">
          <button class="button" type="button" data-action="simulate" data-safe="no">Run without protection</button>
          <button class="button primary" type="button" data-action="simulate" data-safe="yes">Run with protection</button>
        </div>
        ${simulations.length > 0 && html`
          <div class="table"><table>
            <thead><tr><th>Version</th><th>Seats</th><th>Tickets confirmed</th><th>Waiting</th><th>Refused</th><th>Result</th></tr></thead>
            <tbody>${simulations.map((run) => html`
              <tr><td>${run.safe ? 'With protection' : 'Without protection'}</td><td>${run.seats}</td>
                <td>${run.confirmed}</td><td>${run.waitlisted}</td><td>${run.turnedAway}</td>
                <td class="status ${run.doubleBooked ? 'bad' : 'good'}">
                  ${run.doubleBooked ? `${run.doubleBooked} tickets share a seat` : 'Every seat used once'}</td></tr>`)}
            </tbody>
          </table></div>`}
        <details>
          <summary>Why the results differ</summary>
          <p><strong>Without protection,</strong> the server finds a free seat, pauses, then takes it.
            During that pause, other users are given the same seat.</p>
          <p><strong>With protection,</strong> finding and taking the seat happen in one step with no pause,
            so the next user always sees the updated seats.</p>
        </details>
      </section>
      <section class="card">
        <h2>Admin controls</h2>
        <p>Resetting deletes everyone's bookings and makes all seats available again. Accounts are kept.</p>
        <form class="inline-form" data-form="admin">
          <label>Admin password
            <input name="password" type="password" autocomplete="off" required>
          </label>
          <button class="button">Show totals</button>
          <button class="button danger" type="button" data-action="reset">Reset all seats</button>
        </form>
        <p class="form-error" role="alert"></p>
        ${summary && html`
          <dl class="stats">
            ${[['Accounts', 'users'], ['Bookings', 'bookings'], ['Confirmed seats', 'confirmed'],
    ['Waiting', 'waitlisted'], ['Cancelled', 'cancelled']].map(([label, key]) =>
    html`<div><dt>${label}</dt><dd>${summary[key]}</dd></div>`)}
          </dl>`}
      </section>
      <section class="card">
        <h2>What the server is doing</h2>
        <p>Requests this page has sent, newest first.</p>
        <ol class="log">${requestLog.map(({ time, method, url, status, ms, problem: error }) => html`
          <li><code>${time} ${method} ${url}</code>
            <span class="status ${error ? 'bad' : 'good'}">${status || 'No reply'}</span>
            <span class="muted">${ms} ms ${error}</span></li>`)}
        </ol>
      </section>
    </div>`;
}
