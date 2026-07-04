import { CHANNELS, isChannel, type Channel } from "./config.js";
import { readDlq } from "./dlq/dlqInspector.js";

function parseChannels(arg: string | undefined): readonly Channel[] {
  if (!arg) return CHANNELS;
  if (!isChannel(arg)) {
    console.error(`Unknown channel "${arg}". Expected one of: ${CHANNELS.join(", ")}`);
    process.exit(1);
  }
  return [arg];
}

const channels = parseChannels(process.argv[2]);
const entries = await readDlq(channels);

if (entries.length === 0) {
  console.log("Dead-letter queue is empty.");
  process.exit(0);
}

console.log(`${entries.length} message(s) in the dead-letter queue:\n`);
for (const entry of entries) {
  console.log(`  id:        ${entry.id}`);
  console.log(`  channel:   ${entry.channel}`);
  console.log(`  recipient: ${entry.recipient}`);
  console.log(`  message:   ${entry.message}`);
  console.log(`  attempts:  ${entry.retryCount}`);
  console.log(`  reason:    ${entry.failureReason}`);
  console.log("");
}
