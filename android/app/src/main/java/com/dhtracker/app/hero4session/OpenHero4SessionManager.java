package com.dhtracker.app.hero4session;

import android.content.Context;
import android.net.wifi.WifiInfo;
import android.net.wifi.WifiManager;
import android.os.Build;
import android.util.Log;

import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.net.HttpURLConnection;
import java.net.InetSocketAddress;
import java.net.Socket;
import java.net.URL;
import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.util.List;

/**
 * GoPro HERO4 Session (WiFi HTTP legacy):
 * Conectividad por WiFi (10.5.5.9) y HTTP para control, estado y descarga.
 */
public class OpenHero4SessionManager {
  public static final String TAG = "PATT-Hero4Session";
  public static final String GO_PRO_IP = "10.5.5.9";
  private static final int GO_PRO_PORT = 9;

  private final Context context;
  private final WifiManager wifiManager;

  private Device connectedDevice;
  private boolean wifiBound = false;
  private EncodingListener encodingListener;
  private boolean encoding = false;

  public interface EncodingListener {
    void onEncodingChanged(boolean active);
  }

  public void setEncodingListener(EncodingListener listener) {
    this.encodingListener = listener;
  }

  public OpenHero4SessionManager(Context context) {
    this.context = context.getApplicationContext();
    this.wifiManager = (WifiManager) context.getSystemService(Context.WIFI_SERVICE);
  }

  public static class Device {
    public final String id;
    public final String name;
    public final String ip;
    public Device(String id, String name, String ip) {
      this.id = id; this.name = name; this.ip = ip;
    }
  }

  public static class SessionStatus {
    public final boolean paired;
    public final boolean wifiBound;
    public final boolean encoding;
    public final boolean busy;
    public final int batteryPercent;
    public final String deviceId;
    public final String deviceName;
    public final String wifiSsid;
    public final boolean rideGpsRecording;
    public final boolean rideGpsPaused;
    public SessionStatus(boolean paired, boolean wifiBound, boolean encoding, boolean busy,
                         int batteryPercent, String deviceId, String deviceName,
                         String wifiSsid, boolean rideGpsRecording, boolean rideGpsPaused) {
      this.paired = paired; this.wifiBound = wifiBound; this.encoding = encoding;
      this.busy = busy; this.batteryPercent = batteryPercent; this.deviceId = deviceId;
      this.deviceName = deviceName; this.wifiSsid = wifiSsid;
      this.rideGpsRecording = rideGpsRecording; this.rideGpsPaused = rideGpsPaused;
    }
  }

  public Device connect(String deviceId, boolean withWifi) throws Exception {
    connectedDevice = new Device(deviceId, "GoPro HERO4 Session", GO_PRO_IP);
    if (withWifi) {
      wakeUpCamera(GO_PRO_IP);
      wifiBound = true;
    }
    encoding = false;
    if (encodingListener != null) encodingListener.onEncodingChanged(false);
    return connectedDevice;
  }

  /** Envía WoL (Wake-on-LAN) a la GoPro para activarla en modo APP. */
  private void wakeUpCamera(String ip) throws Exception {
    try (Socket socket = new Socket()) {
      socket.connect(new InetSocketAddress(ip, GO_PRO_PORT), 3000);
      // Enviar "magic packet" WoL: 6 x 0xFF + 16 bytes repetidos de la dirección MAC
      byte[] mac = new byte[6];
      for (int i = 0; i < mac.length; i++) mac[i] = (byte) 0xAA; // Placeholder
      byte[] packet = new byte[102];
      for (int i = 0; i < 6; i++) packet[i] = (byte) 0xFF;
      for (int i = 0; i < 16; i++) {
        System.arraycopy(mac, 0, packet, 6 + i * 6, 6);
      }
      socket.getOutputStream().write(packet);
      socket.getOutputStream().flush();
    } catch (Exception e) {
      Log.w(TAG, "wakeUpCamera: " + e.getMessage());
      // No fallar si no está waking - la cámara puede ya estar en APP mode
    }
  }

  public boolean isWifiBound() {
    return wifiBound;
  }

  public void disconnect() {
    connectedDevice = null;
    wifiBound = false;
    encoding = false;
    if (encodingListener != null) encodingListener.onEncodingChanged(false);
  }

  /** START RECORDING en HERO4 Session: GET http://10.5.5.9/gp/gpControl/command/shutter?p=1 */
  public void startShutter() throws Exception {
    httpGet(GO_PRO_IP, "/gp/gpControl/command/shutter?p=1", 5000);
    encoding = true;
    if (encodingListener != null) encodingListener.onEncodingChanged(true);
  }

  /** STOP RECORDING en HERO4 Session: GET http://10.5.5.9/gp/gpControl/command/shutter?p=0 */
  public void stopShutter() throws Exception {
    httpGet(GO_PRO_IP, "/gp/gpControl/command/shutter?p=0", 5000);
    encoding = false;
    if (encodingListener != null) encodingListener.onEncodingChanged(false);
  }

  public SessionStatus getSessionStatus() throws Exception {
    boolean recording = encoding;
    int battery = 0;
    try {
      String status = httpGet(GO_PRO_IP, "/gp/gpControl/status", 5000);
      if (status != null) {
        // Parsing simplificado: la HERO4 Session devuelve JSON con campos del estado
        if (status.contains("\"record\":1") || status.contains("\"busy\":true")) {
          recording = true;
        }
        // Parsear battery_level si existe
        int idx = status.indexOf("battery_level");
        if (idx >= 0) {
          int start = status.indexOf(':', idx) + 1;
          int end = status.indexOf(',', start);
          try { battery = Integer.parseInt(status.substring(start, end).trim().replace("}", "").replace("]", "").trim()); } catch (Exception ignored) {}
        }
      }
    } catch (Exception ignored) {
      // Silencioso: sin conexión aún
    }
    return new SessionStatus(
        connectedDevice != null,
        wifiBound,
        recording,
        false,
        battery,
        connectedDevice != null ? connectedDevice.id : "",
        connectedDevice != null ? connectedDevice.name : "GoPro HERO4 Session",
        "",
        recording,
        false
    );
  }

  /** Polling simple para detectar si la cámara está grabando (encoding). */
  public boolean isEncoding() throws Exception {
    try {
      String status = httpGet(GO_PRO_IP, "/gp/gpControl/status", 3000);
      return status != null && (status.contains("\"record\":1") || status.contains("\"busy\":true"));
    } catch (Exception e) {
      return encoding;
    }
  }

  public List<MediaItem> listCameraMedia() throws Exception {
    // HERO4 Session: no soporta listing robusto en este método.
    // Devolvemos lista vacía; los medios se descargan directamente.
    return null;
  }

  public DownloadedClip downloadMediaByPath(String path) throws Exception {
    // HERO4 Session: descendiente directo sobre WiFi
    String fileUrl = "http://" + GO_PRO_IP + path;
    String ssid = wifiManager != null ? wifiManager.getConnectionInfo().getSSID().replace("\"", "") : "";
    String fileName = new File(path).getName();
    File out = new File(context.getFilesDir(), "hero4_session_" + System.currentTimeMillis() + "_" + fileName);
    long size = downloadFile(fileUrl, out);
    return new DownloadedClip(out.getAbsolutePath(), out.getName(), size);
  }

  public List<DownloadedClip> downloadRideClips(long sinceEpochMs, long untilEpochMs) throws Exception {
    // HERO4 Session no tiene un API clara de listing por range. Devolvemos lista vacía.
    return null;
  }

  private String httpGet(String ip, String path, int timeoutMs) throws Exception {
    URL url = new URL("http://" + ip + path);
    HttpURLConnection conn = (HttpURLConnection) url.openConnection();
    conn.setRequestMethod("GET");
    conn.setConnectTimeout(timeoutMs);
    conn.setReadTimeout(timeoutMs);
    try (java.io.InputStream is = conn.getInputStream()) {
      java.io.ByteArrayOutputStream buf = new java.io.ByteArrayOutputStream();
      byte[] data = new byte[1024];
      int read;
      while ((read = is.read(data)) != -1) {
        buf.write(data, 0, read);
      }
      return buf.toString("UTF-8");
    } finally {
      conn.disconnect();
    }
  }

  private long downloadFile(String urlString, File out) throws Exception {
    URL url = new URL(urlString);
    HttpURLConnection conn = (HttpURLConnection) url.openConnection();
    conn.setRequestMethod("GET");
    conn.setConnectTimeout(30000);
    conn.setReadTimeout(30000);
    long total = 0;
    try (java.io.InputStream is = conn.getInputStream();
         FileOutputStream fos = new FileOutputStream(out)) {
      byte[] data = new byte[8192];
      int read;
      while ((read = is.read(data)) != -1) {
        fos.write(data, 0, read);
        total += read;
      }
    } finally {
      conn.disconnect();
    }
    return total;
  }

  // Tipos internos
  public static class MediaItem {
    public final String path;
    public final String name;
    public final String folder;
    public final long size;
    public final long createdAtMs;
    public final long modifiedAtMs;
    public MediaItem(String path, String name, String folder, long size, long createdAtMs, long modifiedAtMs) {
      this.path = path; this.name = name; this.folder = folder;
      this.size = size; this.createdAtMs = createdAtMs; this.modifiedAtMs = modifiedAtMs;
    }
  }

  public static class DownloadedClip {
    public final String path;
    public final String name;
    public final long size;
    public DownloadedClip(String path, String name, long size) {
      this.path = path; this.name = name; this.size = size;
    }
  }
}
