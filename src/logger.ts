type Fields = Record<string, unknown>;

function line(level: string, scope: string, message: string, fields?: Fields): string {
  const time = new Date().toISOString();
  const extra = fields && Object.keys(fields).length ? " " + JSON.stringify(fields) : "";
  return `${time} ${level} [${scope}] ${message}${extra}`;
}

export function createLogger(scope: string) {
  return {
    info: (message: string, fields?: Fields) => console.log(line("INFO", scope, message, fields)),
    warn: (message: string, fields?: Fields) => console.warn(line("WARN", scope, message, fields)),
    error: (message: string, fields?: Fields) => console.error(line("ERROR", scope, message, fields)),
  };
}
