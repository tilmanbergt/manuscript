/**
 * Letters typed on a Bluetooth keyboard, through the plugin's Android module (`HardwareKeysModule.kt`):
 * y and z change places in one text field, as on a German keyboard.
 */
import {NativeModules} from 'react-native';
import {logWarn} from '../utils/log';

const hardwareKeys = NativeModules.HardwareKeys as
  | {swapYAndZ: (field: number, on: boolean) => Promise<void>}
  | undefined;

/** `field` is the text field's React tag, as its focus event names it. */
export function swapYAndZ(field: number, on: boolean): void {
  hardwareKeys?.swapYAndZ(field, on).catch(error => logWarn('HardwareKeys', 'y and z not set', error));
}
