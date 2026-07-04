import amqp, { type ChannelModel, type Channel } from "amqplib";

import { config } from "../config.js";
import { createLogger } from "../logger.js";
import { assertTopology } from "./topology.js";

const log = createLogger("broker");

export interface Broker {
  connection: ChannelModel;
  channel: Channel;
  close: () => Promise<void>;
}

// Opens a connection + channel and makes sure the topology exists. Retries a
// few times so a fresh `docker compose up` (broker still booting) doesn't make
// the whole app fall over on the first try.
export async function connect(retries = 10, delayMs = 2000): Promise<Broker> {
  for (let attempt = 1; ; attempt++) {
    try {
      const connection = await amqp.connect(config.amqpUrl);
      const channel = await connection.createChannel();
      await assertTopology(channel);
      log.info("connected", { url: config.amqpUrl });
      return {
        connection,
        channel,
        close: async () => {
          await channel.close();
          await connection.close();
        },
      };
    } catch (err) {
      if (attempt >= retries) throw err;
      log.warn("connection failed, retrying", {
        attempt,
        of: retries,
        error: (err as Error).message,
      });
      await new Promise((resolve) => setTimeout(resolve, delayMs));
    }
  }
}
