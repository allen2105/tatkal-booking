# TatkalRail: Railway Tatkal Booking

A railway booking portal that **never gives two people the same seat**, even
when 500 users book at the same moment.

**Stack:** HTML, CSS, JavaScript, Node.js, Express. Data is kept in memory.

This is a student project inspired by Indian railway booking sites. Trains,
times and fares are samples. It is not connected to IRCTC or Indian Railways.

## The problem

When Tatkal booking opens, thousands of people want a few seats in the same
second. If two requests both see that a seat is free, a careless system gives
it to both. This is a **race condition**.

## Results

500 users booking one Tatkal coach with 50 seats at once:

| Version | Tickets confirmed | Seats shared |
| --- | --- | --- |
| Finds a seat, pauses, then takes it | 500 | Almost all |
| **This project** | **50** | **None** |

The next 10 users join the waiting list and the other 440 are refused. You can
run both versions from the **Demo & Admin** page.

## Features

- Register, sign in, or continue as a guest
- Search by station, date, class, and General or Tatkal quota
- Live seats, fares and waiting list for each train and class
- Up to 4 Tatkal or 6 General passengers, with berth preferences
- Simulated PNR, seat numbers and a printable ticket
- My Bookings, Booking History and cancellation
- Waiting list that moves up automatically when someone cancels
- Admin totals and reset, protected by a password
- A log of every request the page sends

## Run it

Needs Node.js 20 or newer.

    npm install
    npm start

Open http://localhost:3000. The admin password on your own computer is `admin`.
To restart automatically when the code changes, use `npm run dev`.

## Test it

    npm test

This runs 18 tests on a separate server. For the load test, keep the app
running and use a second terminal. It **clears all bookings** first:

    npm run load-test

## How it prevents double booking

All booking decisions are made on the server, in `book` in
[booking.js](booking.js). It checks for a free seat and takes it in one
synchronous function with no `await`. Node runs JavaScript on one thread and
finishes that function before starting another request, so nothing can happen
between the check and the write.

Other rules:

- **Waiting list:** if seats run out, passengers join a queue. A cancelled seat
  goes straight to the first person waiting, so new bookings can't jump ahead.
- **Repeated clicks:** each booking has a request ID. Sending it again returns
  the same ticket.
- **Duplicate passengers:** a user can't book the same passenger twice on one
  train and date.

### When it could go wrong

- **An `await` inside the check-and-take step** would let other requests in.
  The "without protection" demo shows this.
- **More than one server.** Each would have its own seats in memory. The fix is
  a shared database with transactions and a unique rule on each seat.
- **A restart** clears all accounts and bookings.

## Files

| File | Purpose |
| --- | --- |
| [booking.js](booking.js) | Seats, bookings, waiting lists and cancellation |
| [trains.js](trains.js) | Sample stations, trains, coaches and fares |
| [auth.js](auth.js) | Accounts and sessions |
| [app.js](app.js) | API routes |
| [server.js](server.js) | Starts the app |
| [simulation.js](simulation.js) | The 500-user demo |
| [public/](public/) | The website |
| [scripts/load-test.js](scripts/load-test.js) | 500 real requests to a running server |

## API

| Method | Path | Needs | Purpose |
| --- | --- | --- | --- |
| POST | `/api/auth/register`, `/login`, `/guest`, `/logout` | | Accounts |
| GET | `/api/auth/me` | | Who is signed in |
| GET | `/api/catalog` | | Stations, classes and booking dates |
| GET | `/api/trains?from&to&date&quota` | | Trains and seats |
| GET, POST | `/api/bookings` | Sign-in | List or create bookings |
| GET | `/api/bookings/:pnr` | Sign-in | One ticket |
| POST | `/api/bookings/:pnr/cancel` | Sign-in | Cancel and release seats |
| POST | `/api/simulate` | Sign-in | Run the 500-user demo |
| GET | `/api/admin/summary` | Admin | Totals |
| POST | `/api/admin/reset` | Admin | Clear all bookings |

Errors: `400` bad input, `401` sign in first, `403` wrong admin password, `404`
not found, `409` fully booked or duplicate, `429` demo already running.

## Deploy on Render (free)

1. Push this folder to a GitHub repository.
2. In the Render Dashboard, choose **New > Blueprint** and connect the repo.
   Render reads the settings from [render.yaml](render.yaml).
3. Enter a long, random `ADMIN_PASSWORD` when asked, then deploy.

To set it up by hand instead, choose **New > Web Service** and use:

- Language: `Node`
- Build Command: `npm ci`
- Start Command: `npm start`
- Compute plan: `Free`
- Environment variable: `ADMIN_PASSWORD`

Keep it to one instance (the free plan allows only one). The free app sleeps
after 15 minutes without traffic, takes about a minute to wake up, and **loses
all accounts and bookings** each time.

## Limitations

- Payments and refunds are simulated, and emails aren't verified.
- There is no limit on sign-in attempts or requests.
- Each train runs between two stations, with no stops in between.
- Tatkal is open all day for today and tomorrow, not from 10 or 11 am.
