package com.dhtracker.app.gopro;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.os.Build;
import android.os.IBinder;
import androidx.core.app.NotificationCompat;
import com.dhtracker.app.MainActivity;
import com.dhtracker.app.R;

/** Mantiene visible la sesión GoPro con pantalla apagada (FGS connectedDevice). */
public class GoProRideForegroundService extends Service {
  public static final String CHANNEL_ID = "patt_gopro_ride";
  public static final int NOTIFICATION_ID = 4108;
  public static final String ACTION_START = "com.dhtracker.app.gopro.START_FG";
  public static final String ACTION_STOP = "com.dhtracker.app.gopro.STOP_FG";
  public static final String ACTION_UPDATE = "com.dhtracker.app.gopro.UPDATE_FG";
  public static final String EXTRA_TITLE = "title";
  public static final String EXTRA_TEXT = "text";

  private static volatile String lastTitle = "GoPro conectada";
  private static volatile String lastText = "Sesión activa — la pantalla puede apagarse";

  public static void start(Context ctx) {
    Intent i = new Intent(ctx, GoProRideForegroundService.class);
    i.setAction(ACTION_START);
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
      ctx.startForegroundService(i);
    } else {
      ctx.startService(i);
    }
  }

  public static void stop(Context ctx) {
    Intent i = new Intent(ctx, GoProRideForegroundService.class);
    i.setAction(ACTION_STOP);
    ctx.startService(i);
  }

  /** Actualiza título/texto de la notificación (batería, REC, nombre). */
  public static void update(Context ctx, String title, String text) {
    if (title != null && !title.isEmpty()) lastTitle = title;
    if (text != null && !text.isEmpty()) lastText = text;
    Intent i = new Intent(ctx, GoProRideForegroundService.class);
    i.setAction(ACTION_UPDATE);
    i.putExtra(EXTRA_TITLE, lastTitle);
    i.putExtra(EXTRA_TEXT, lastText);
    try {
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
        ctx.startForegroundService(i);
      } else {
        ctx.startService(i);
      }
    } catch (Exception ignored) {
      /* FGS aún no arrancado */
    }
  }

  @Override
  public int onStartCommand(Intent intent, int flags, int startId) {
    if (intent != null && ACTION_STOP.equals(intent.getAction())) {
      stopForeground(STOP_FOREGROUND_REMOVE);
      stopSelf();
      return START_NOT_STICKY;
    }
    if (intent != null) {
      String t = intent.getStringExtra(EXTRA_TITLE);
      String b = intent.getStringExtra(EXTRA_TEXT);
      if (t != null && !t.isEmpty()) lastTitle = t;
      if (b != null && !b.isEmpty()) lastText = b;
    }
    createChannel();
    startForeground(NOTIFICATION_ID, buildNotification(lastTitle, lastText));
    return START_STICKY;
  }

  private void createChannel() {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return;
    NotificationChannel ch =
        new NotificationChannel(
            CHANNEL_ID, "GoPro en bajada", NotificationManager.IMPORTANCE_LOW);
    ch.setDescription("Mantiene la conexión con la GoPro con la pantalla apagada.");
    NotificationManager nm = getSystemService(NotificationManager.class);
    if (nm != null) nm.createNotificationChannel(ch);
  }

  private Notification buildNotification(String title, String text) {
    Intent launch = new Intent(this, MainActivity.class);
    launch.setFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP);
    PendingIntent pi =
        PendingIntent.getActivity(
            this, 0, launch, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    return new NotificationCompat.Builder(this, CHANNEL_ID)
        .setContentTitle(title != null ? title : "GoPro conectada")
        .setContentText(text != null ? text : "Sesión activa")
        .setStyle(
            new NotificationCompat.BigTextStyle()
                .bigText(text != null ? text : "Sesión activa"))
        .setSmallIcon(R.mipmap.ic_launcher)
        .setOngoing(true)
        .setOnlyAlertOnce(true)
        .setContentIntent(pi)
        .build();
  }

  @Override
  public IBinder onBind(Intent intent) {
    return null;
  }
}
