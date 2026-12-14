/* global describe, test, expect, __dirname */
const fs = require('fs');
const os = require('os');
const path = require('path');

const appJson = require('../../app.json');
const { writeNotificationIcon } = require('../../plugins/with-notification-icon');

// Sharing the screen on Android starts LiveKit's foreground service, whose
// notification asks for a drawable named ic_notification. With none in the
// app, Android rejects the notification and kills the app the moment sharing
// starts: the person lands on the screen they chose and drops out of the call.
describe('the notification icon screen sharing needs', () => {
  test('the build copies the monochrome app icon in as ic_notification', () => {
    const projectRoot = path.resolve(__dirname, '../..');
    const androidRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'nalar-android-'));

    writeNotificationIcon(projectRoot, androidRoot);

    const written = fs.readFileSync(path.join(androidRoot, 'app/src/main/res/drawable/ic_notification.png'));
    const source = fs.readFileSync(path.join(projectRoot, 'assets/images/android-icon-monochrome.png'));
    expect(written.equals(source)).toBe(true);
    fs.rmSync(androidRoot, { recursive: true, force: true });
  });

  test('the app config runs that step', () => {
    expect(appJson.expo.plugins).toContain('./plugins/with-notification-icon');
  });
});
