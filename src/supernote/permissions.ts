/**
 * Asks for the plugin's file permissions (read and write) before any button is wired: every screen
 * reads or writes note elements. Returns false as soon as one is not granted: declined, or the
 * dialog closed without a choice (`domain/permissionResult.ts`); App then shows the permission
 * screen, which names the missing permission.
 *
 * The host's permission bridge can hang without answering (Kept GTD host facts §4), so every check
 * is bounded: a check that doesn't answer lets the dialog decide, a dialog that doesn't answer
 * counts as not granted. INTERNET is asked separately, only when Import from URL downloads
 * (`ensureInternetPermission`).
 */
import {PluginManager} from 'sn-plugin-lib';
import {isPermissionGranted} from '../domain/permissionResult';
import {withTimeout} from './sdkResult';

const REQUIRED_PERMISSIONS: string[] = [
  'plugin.permission.FILE:READ',
  'plugin.permission.FILE:WRITE',
];

const PERMISSION_REASON = 'Manuscript reads and changes the textboxes of your notes and imports text files.';

const HAS_PERMISSION_TIMEOUT_MS = 8000;
const REQUEST_TIMEOUT_MS = 120000;

/** Asks for one permission within the bounds above; true when it is granted. */
async function askPermission(permission: string, reason: string): Promise<boolean> {
  try {
    const status = await withTimeout(
      PluginManager.hasPermission(permission),
      HAS_PERMISSION_TIMEOUT_MS,
      'The permission check did not answer.',
    );
    if (isPermissionGranted(status)) {
      return true;
    }
  } catch (error) {
    // A check that hangs or fails still lets the dialog decide.
    console.warn(`[Permissions] ${permission} check failed:`, String(error));
  }
  try {
    const answer = await withTimeout(
      PluginManager.requestPermission(permission, reason),
      REQUEST_TIMEOUT_MS,
      'The permission dialog did not answer.',
    );
    if (!isPermissionGranted(answer)) {
      console.warn(`[Permissions] ${permission} was not granted (answer ${answer})`);
      return false;
    }
    return true;
  } catch (error) {
    console.warn(`[Permissions] ${permission} request failed:`, String(error));
    return false;
  }
}

export async function ensurePermissions(permissions: string[] = REQUIRED_PERMISSIONS): Promise<boolean> {
  for (const permission of permissions) {
    if (!(await askPermission(permission, PERMISSION_REASON))) {
      return false;
    }
  }
  return true;
}

const INTERNET = 'plugin.permission.INTERNET';
const INTERNET_REASON = 'Manuscript downloads the one address you entered. Nothing from your device is sent.';

/** A grant is remembered for the plugin process, so the dialog comes at most once per session. */
let internetGranted = false;
/** A request already waiting for the user is shared, never asked twice at once. */
let internetRequest: Promise<boolean> | null = null;

/** True when the plugin may download now; asks the user right before the first download. */
export async function ensureInternetPermission(): Promise<boolean> {
  if (internetGranted) {
    return true;
  }
  if (!internetRequest) {
    internetRequest = askPermission(INTERNET, INTERNET_REASON).finally(() => {
      internetRequest = null;
    });
  }
  internetGranted = await internetRequest;
  return internetGranted;
}
