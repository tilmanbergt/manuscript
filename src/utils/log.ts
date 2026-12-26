/**
 * The plugin's one way to write to the log: a line starts with the module it comes from
 * ("[PenEdit] tag failed"), then the details. Errors are written as their message, objects as JSON.
 * Warnings and errors also reach the session's ring for Write Diagnostic Data (`errorLog.ts`, which
 * listens on the console, so React Native's own warnings are in it too). Never log the user's text.
 */

function detailText(detail: unknown): string {
  if (typeof detail === 'string') {
    return detail;
  }
  if (detail instanceof Error || typeof detail !== 'object' || detail === null) {
    return String(detail);
  }
  try {
    return JSON.stringify(detail);
  } catch {
    return String(detail);
  }
}

function write(level: 'log' | 'warn' | 'error', module: string, text: string, details: unknown[]): void {
  console[level](`[${module}] ${text}`, ...details.map(detailText));
}

/** Something worth knowing when a problem is looked into: a step done, counts, times. */
export function logInfo(module: string, text: string, ...details: unknown[]): void {
  write('log', module, text, details);
}

/** Something failed and the plugin went on. */
export function logWarn(module: string, text: string, ...details: unknown[]): void {
  write('warn', module, text, details);
}

/** Something failed and the user's action stopped. */
export function logError(module: string, text: string, ...details: unknown[]): void {
  write('error', module, text, details);
}
