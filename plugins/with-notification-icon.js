const fs = require('fs');
const path = require('path');
const { withDangerousMod } = require('expo/config-plugins');

// Sharing the screen on Android runs LiveKit's foreground service
// (@livekit/react-native-webrtc MediaProjectionNotification), whose
// notification takes its small icon from a drawable named ic_notification.
// Without one Android rejects the notification and kills the app as soon as
// sharing starts. The monochrome launcher icon is the app's silhouette, which
// is what Android draws in the status bar.
const SOURCE = 'assets/images/android-icon-monochrome.png';

function writeNotificationIcon(projectRoot, platformProjectRoot) {
  const drawable = path.join(platformProjectRoot, 'app/src/main/res/drawable');
  fs.mkdirSync(drawable, { recursive: true });
  fs.copyFileSync(path.join(projectRoot, SOURCE), path.join(drawable, 'ic_notification.png'));
}

const withNotificationIcon = (config) =>
  withDangerousMod(config, [
    'android',
    async (config) => {
      writeNotificationIcon(config.modRequest.projectRoot, config.modRequest.platformProjectRoot);
      return config;
    },
  ]);

module.exports = withNotificationIcon;
module.exports.writeNotificationIcon = writeNotificationIcon;
