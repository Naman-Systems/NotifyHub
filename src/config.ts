import "dotenv/config";

export const CHANNELS = ["email", "sms", "push"] as const;
export type Channel = (typeof CHANNELS)[number];

export function isChannel(value: string): value is Channel {
  return (CHANNELS as readonly string[]).includes(value);
}

interface ChannelConfig {
  failureRate: number;
  minLatencyMs: number;
  maxLatencyMs: number;
}

function num(name: string, fallback: number): number {
  const raw = process.env[name];
  if (raw === undefined || raw === "") return fallback;
  const parsed = Number(raw);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function channelConfig(channel: Channel): ChannelConfig {
  const prefix = channel.toUpperCase();
  return {
    failureRate: num(`${prefix}_FAILURE_RATE`, 0.2),
    minLatencyMs: num(`${prefix}_MIN_LATENCY_MS`, 50),
    maxLatencyMs: num(`${prefix}_MAX_LATENCY_MS`, 300),
  };
}

export const config = {
  amqpUrl: process.env.AMQP_URL ?? "amqp://guest:guest@localhost:5673",
  port: num("PORT", 3000),
  maxAttempts: num("MAX_ATTEMPTS", 3),
  channels: Object.fromEntries(
    CHANNELS.map((channel) => [channel, channelConfig(channel)]),
  ) as Record<Channel, ChannelConfig>,
};
