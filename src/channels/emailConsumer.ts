import { runChannel } from "./channelConsumer.js";

runChannel("email").catch((err) => {
  console.error(err);
  process.exit(1);
});
