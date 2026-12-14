package africa.nalar.callservice

import android.Manifest
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.content.pm.ServiceInfo
import android.os.Build
import android.os.IBinder
import android.util.Log

/**
 * "Call in progress" while a call is live. Android pauses an app in the
 * background, and a paused call stops answering LiveKit and drops within 15
 * seconds; Android's own screen share prompt sends Nalar to the background,
 * as does switching apps. A foreground service of the camera and microphone
 * types is how calling apps stay running.
 */
class CallForegroundService : Service() {
  override fun onBind(intent: Intent?): IBinder? = null

  override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
    val title = intent?.getStringExtra(EXTRA_TITLE).orEmpty()

    try {
      val notification = buildNotification(title)
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
        startForeground(NOTIFICATION_ID, notification, serviceTypes(this))
      } else {
        startForeground(NOTIFICATION_ID, notification)
      }
    } catch (e: Exception) {
      Log.w(TAG, "Call service not started", e)
      stopSelf()
    }

    return START_NOT_STICKY
  }

  // Swiping Nalar away ends the call, so the notification goes with it.
  override fun onTaskRemoved(rootIntent: Intent?) {
    stopSelf()
  }

  private fun buildNotification(title: String): Notification {
    val manager = getSystemService(NotificationManager::class.java)
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && manager.getNotificationChannel(CHANNEL_ID) == null) {
      manager.createNotificationChannel(
        NotificationChannel(CHANNEL_ID, "Calls in progress", NotificationManager.IMPORTANCE_LOW).apply {
          setShowBadge(false)
        },
      )
    }

    val builder =
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
        Notification.Builder(this, CHANNEL_ID)
      } else {
        @Suppress("DEPRECATION")
        Notification.Builder(this)
      }

    // The same status bar icon as LiveKit's screen share notice (plugins/with-notification-icon).
    val icon = resources.getIdentifier("ic_notification", "drawable", packageName).takeIf { it != 0 }
      ?: applicationInfo.icon

    val open = packageManager.getLaunchIntentForPackage(packageName)?.let {
      PendingIntent.getActivity(this, 0, it, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
    }

    return builder
      .setSmallIcon(icon)
      .setContentTitle("Call in progress")
      .setContentText(title.ifBlank { "Tap to go back to your call" })
      .setCategory(Notification.CATEGORY_CALL)
      .setOngoing(true)
      .setContentIntent(open)
      .build()
  }

  companion object {
    private const val TAG = "NalarCallService"
    private const val CHANNEL_ID = "nalar_calls"
    private const val NOTIFICATION_ID = 7031
    private const val EXTRA_TITLE = "title"

    /**
     * The types this call may run as: Android refuses a camera or microphone
     * service without that permission, so only granted ones are asked for.
     */
    private fun serviceTypes(context: Context): Int {
      var types = 0
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
        if (granted(context, Manifest.permission.RECORD_AUDIO)) types = types or ServiceInfo.FOREGROUND_SERVICE_TYPE_MICROPHONE
        if (granted(context, Manifest.permission.CAMERA)) types = types or ServiceInfo.FOREGROUND_SERVICE_TYPE_CAMERA
      }
      return types
    }

    private fun granted(context: Context, permission: String) =
      context.checkSelfPermission(permission) == PackageManager.PERMISSION_GRANTED

    fun start(context: Context, title: String) {
      // With neither permission there is no type to run as; the call goes on in the foreground only.
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R && serviceTypes(context) == 0) return

      val intent = Intent(context, CallForegroundService::class.java).putExtra(EXTRA_TITLE, title)
      try {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
          context.startForegroundService(intent)
        } else {
          context.startService(intent)
        }
      } catch (e: Exception) {
        // Refused from the background (Android 12 and later); the call carries on.
        Log.w(TAG, "Call service not started", e)
      }
    }

    fun stop(context: Context) {
      context.stopService(Intent(context, CallForegroundService::class.java))
    }
  }
}
