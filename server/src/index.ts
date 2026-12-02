import { loadEnv } from "./config.js";
import { createApp } from "./app.js";
import { connect } from "./db/client.js";

const env = loadEnv();
const { db } = connect(env.DATABASE_URL);

createApp({ db, secureCookies: env.NODE_ENV === "production" }).listen(env.PORT, () => {
  console.log(`API listening on http://localhost:${env.PORT} (${env.NODE_ENV})`);
});
