import { env } from "./config.js";
import { createApp } from "./app.js";

createApp().listen(env.PORT, () => {
  console.log(`API listening on http://localhost:${env.PORT} (${env.NODE_ENV})`);
});
