import {createDiagnosticLog} from '../domain/diagnosticLog';
import {logInfo} from './log';

/**
 * Every stage of the last edit-marker preview, for Write Diagnostic Data (Settings → Diagnostics). Each
 * marker needs about ten entries, so 4,000 cover a full page of markers.
 */
export const markerDiagnostics = createDiagnosticLog(4000);

export function logEditMarker(stage: string, payload?: unknown): void {
  markerDiagnostics.add(stage, payload);
  logInfo('EditMarkerActions', stage, ...(payload === undefined ? [] : [payload]));
}
