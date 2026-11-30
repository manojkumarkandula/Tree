// Minimal structured logger (JSON lines in production — readable in Render logs).
const isProd = process.env.NODE_ENV === 'production';

function log(level, msg, meta = {}) {
  if (isProd) {
    const line = JSON.stringify({ t: new Date().toISOString(), level, msg, ...meta });
    (level === 'error' ? console.error : console.log)(line);
  } else {
    const extra = Object.keys(meta).length ? ' ' + JSON.stringify(meta) : '';
    (level === 'error' ? console.error : console.log)(`[${level}] ${msg}${extra}`);
  }
}

export const logger = {
  info: (m, meta) => log('info', m, meta),
  warn: (m, meta) => log('warn', m, meta),
  error: (m, meta) => log('error', m, meta),
};
