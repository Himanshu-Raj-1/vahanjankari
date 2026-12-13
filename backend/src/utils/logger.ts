type LogLevel = 'info' | 'warn' | 'error' | 'debug';

const SENSITIVE_KEY_PATTERN =
  /(secret|token|password|authorization|api[-_]?key|service[-_]?role|client[-_]?secret|signature|cookie)/i;

function redactValue(val: unknown, depth = 0): unknown {
  if (depth > 4) return '[TRUNCATED]';
  if (val === null || val === undefined) return val;
  if (typeof val === 'string') {
    return val.replace(/Bearer\s+\S+/gi, 'Bearer [REDACTED]');
  }
  if (typeof val !== 'object') return val;
  if (Array.isArray(val)) {
    return val.slice(0, 25).map((item) => redactValue(item, depth + 1));
  }
  const clean: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(val as Record<string, unknown>)) {
    if (SENSITIVE_KEY_PATTERN.test(key)) {
      clean[key] = '[REDACTED]';
    } else {
      clean[key] = redactValue(value, depth + 1);
    }
  }
  return clean;
}

function emit(level: LogLevel, message: string, meta?: Record<string, unknown>): void {
  if (process.env.NODE_ENV === 'test' && level === 'debug') return;
  const entry = {
    timestamp: new Date().toISOString(),
    level,
    service: 'vahanjankari-backend',
    message,
    ...(meta ? { meta: redactValue(meta) } : {}),
  };
  const line = JSON.stringify(entry);
  if (level === 'error') {
    console.error(line);
  } else if (level === 'warn') {
    console.warn(line);
  } else {
    console.log(line);
  }
}

export const logger = {
  info: (message: string, meta?: Record<string, unknown>) => emit('info', message, meta),
  warn: (message: string, meta?: Record<string, unknown>) => emit('warn', message, meta),
  error: (message: string, meta?: Record<string, unknown>) => emit('error', message, meta),
  debug: (message: string, meta?: Record<string, unknown>) => emit('debug', message, meta),
};
