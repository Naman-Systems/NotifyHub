import { CHANNELS, isChannel, type Channel } from "../config.js";
import type { NotificationRequest } from "../types.js";

export type ValidationResult =
  | { ok: true; value: NotificationRequest }
  | { ok: false; errors: string[] };

// Validates the raw JSON body of POST /notify. Kept as a pure function so the
// request-shape rules can be exercised without spinning up the server.
export function validateNotifyRequest(body: unknown): ValidationResult {
  const errors: string[] = [];

  if (typeof body !== "object" || body === null) {
    return { ok: false, errors: ["body must be a JSON object"] };
  }

  const { recipient, message, channels } = body as Record<string, unknown>;

  if (typeof recipient !== "string" || recipient.trim() === "") {
    errors.push("recipient must be a non-empty string");
  }

  if (typeof message !== "string" || message.trim() === "") {
    errors.push("message must be a non-empty string");
  }

  if (!Array.isArray(channels) || channels.length === 0) {
    errors.push("channels must be a non-empty array");
  } else {
    const unknown = channels.filter((c) => typeof c !== "string" || !isChannel(c));
    if (unknown.length > 0) {
      errors.push(`unknown channel(s): ${unknown.join(", ")}. valid: ${CHANNELS.join(", ")}`);
    }
  }

  if (errors.length > 0) return { ok: false, errors };

  return {
    ok: true,
    value: {
      recipient: (recipient as string).trim(),
      message: message as string,
      channels: [...new Set(channels as Channel[])],
    },
  };
}
