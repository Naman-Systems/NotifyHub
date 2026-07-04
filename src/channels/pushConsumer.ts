import { runChannel } from "./channelConsumer.js";

runChannel("push").catch((err) => {
  console.error(err);
  process.exit(1);
});
