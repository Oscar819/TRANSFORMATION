const { initDb, isUsingMemoryDb } = require('./db');
const { seedIfEmpty } = require('./db/seed');
const { createApp } = require('./app');

const PORT = process.env.PORT || 4000;

async function start() {
  await initDb();
  await seedIfEmpty();
  const app = createApp();
  app.listen(PORT, () => {
    console.log(
      `Transformation Ashanti Welfare API running on http://localhost:${PORT} (${
        isUsingMemoryDb() ? 'In-Memory PostgreSQL' : 'External PostgreSQL / Neon'
      })`
    );
  });
}

start().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
