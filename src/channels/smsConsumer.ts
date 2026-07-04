import { runChannel } from "./channelConsumer.js";

runChannel("sms").catch((err) => {
  console.error(err);
  process.exit(1);
});
