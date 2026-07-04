import type { Channel } from "./config.js";

export interface NotificationRequest {
  recipient: string;
  message: string;
  channels: Channel[];
}

export interface NotificationEvent {
  id: string;
  channel: Channel;
  recipient: string;
  message: string;
  attempt: number;
  createdAt: string;
  lastError?: string;
}
