const { createApp } = require('./app');

const { PORT = 3000, NODE_ENV, RENDER } = process.env;
const isLive = NODE_ENV === 'production' || Boolean(RENDER);

// "admin" is only for your own computer. A live site must set its own.
const adminPassword = process.env.ADMIN_PASSWORD || (isLive ? '' : 'admin');
if (!adminPassword) {
  console.error('Could not start: set the ADMIN_PASSWORD environment variable.');
  process.exit(1);
}

const server = createApp({ adminPassword, secureCookies: isLive }).listen(PORT, (error) => {
  if (error) {
    console.error(`Could not start: ${error.message}`);
    process.exit(1);
  }
  console.log(`Railway booking running on http://localhost:${PORT}`);
});

// On a deploy, finish requests in progress before stopping.
process.on('SIGTERM', () => server.close(() => process.exit(0)));
