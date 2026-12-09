import { sys } from 'cc';
import { DEBUG, PREVIEW } from 'cc/env';

/**
 * Test mode fakes the Android ad and billing calls, so the ad label and the shop
 * purchases can be checked in the editor preview or a debug web build.
 * Always off in native builds and release builds.
 */
export const TEST_MODE: boolean = !sys.isNative && (PREVIEW || DEBUG);
