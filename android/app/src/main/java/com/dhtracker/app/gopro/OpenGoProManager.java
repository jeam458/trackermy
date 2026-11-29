package com.dhtracker.app.gopro;

import android.annotation.SuppressLint;
import android.bluetooth.BluetoothAdapter;
import android.bluetooth.BluetoothDevice;
import android.bluetooth.BluetoothGatt;
import android.bluetooth.BluetoothGattCallback;
import android.bluetooth.BluetoothGattCharacteristic;
import android.bluetooth.BluetoothGattDescriptor;
import android.bluetooth.BluetoothGattService;
import android.bluetooth.BluetoothManager;
import android.bluetooth.BluetoothProfile;
import android.bluetooth.le.BluetoothLeScanner;
import android.bluetooth.le.ScanCallback;
import android.bluetooth.le.ScanFilter;
import android.bluetooth.le.ScanResult;
import android.bluetooth.le.ScanSettings;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.content.SharedPreferences;
import android.net.ConnectivityManager;
import android.net.LinkAddress;
import android.net.LinkProperties;
import android.net.Network;
import android.net.NetworkCapabilities;
import android.net.NetworkRequest;
import android.net.wifi.WifiInfo;
import android.net.wifi.WifiManager;
import android.net.wifi.WifiNetworkSpecifier;
import android.os.Build;
import android.os.Handler;
import android.os.HandlerThread;
import android.os.ParcelFileDescriptor;
import android.os.ParcelUuid;
import android.os.PowerManager;
import android.util.Log;

import org.bouncycastle.jce.provider.BouncyCastleProvider;
import org.bouncycastle.jsse.provider.BouncyCastleJsseProvider;
import org.json.JSONArray;
import org.json.JSONObject;

import java.io.BufferedReader;
import java.io.BufferedInputStream;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileDescriptor;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.io.OutputStream;
import java.net.DatagramPacket;
import java.net.DatagramSocket;
import java.net.HttpURLConnection;
import java.net.InetAddress;
import java.net.InetSocketAddress;
import java.net.Socket;
import java.net.URL;
import java.net.URLEncoder;
import java.nio.ByteBuffer;

import android.net.Uri;
import android.os.Handler;
import android.os.Looper;

import androidx.media3.common.Effect;
import androidx.media3.common.MediaItem;
import androidx.media3.effect.Brightness;
import androidx.media3.effect.Contrast;
import androidx.media3.effect.HslAdjustment;
import androidx.media3.effect.ScaleAndRotateTransformation;
import androidx.media3.transformer.EditedMediaItem;
import androidx.media3.transformer.ExportException;
import androidx.media3.transformer.Transformer;

import android.media.MediaCodec;
import android.media.MediaExtractor;
import android.media.MediaFormat;
import android.media.MediaMuxer;
import java.nio.charset.StandardCharsets;
import java.security.SecureRandom;
import java.security.Security;
import java.security.cert.X509Certificate;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;
import java.util.Locale;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicBoolean;

import javax.net.ssl.HostnameVerifier;
import javax.net.ssl.HttpsURLConnection;
import javax.net.ssl.SSLContext;
import javax.net.ssl.SSLSocket;
import javax.net.ssl.TrustManager;
import javax.net.ssl.X509TrustManager;

/**
 * OpenGoPro v2 + GoPro Legacy (HERO4 Session..HERO8 gpControl) + Insta360 (OSC WiFi):
 * BLE/WiFi scan → pair → AP WiFi → HTTP shutter/status/media.
 * Abre HTTP sobre la Network de la cámara (sin bindProcessToNetwork).
 */
public class OpenGoProManager {
  public static final String TAG = "PATT-GoPro";

  /**
   * UUID corto en anuncios BLE (scan). El servicio GATT real de OpenGoPro es
   * {@link #SERVICE_UUID} (base b5f9…), no el 16-bit genérico.
   */
  private static final UUID SCAN_SERVICE_UUID =
      UUID.fromString("0000FEA6-0000-1000-8000-00805f9b34fb");
  /** HERO4 / HERO4 Session / HERO5 Session también anuncian 0000FEA5. */
  private static final UUID FEA5_SERVICE_UUID =
      UUID.fromString("0000FEA5-0000-1000-8000-00805f9b34fb");
  /** GoPro App Controller legacy (HERO4/5/6/7): BR/EDR / GATT Apero protocol. */
  private static final UUID GP_APPC_SERVICE_UUID =
      UUID.fromString("b5f90000-aa8d-11e3-9046-0002a5d5c51b");
  private static final UUID INSTA360_BLE_UUID =
      UUID.fromString("0000BE80-0000-1000-8000-00805f9b34fb");
  /** Bluetooth SIG Company ID de GoPro, Inc. (0x02F2 = 754). */
  private static final int GOPRO_MANUFACTURER_ID = 754;
  /** Control & Query (comandos / obturador BLE). */
  private static final UUID SERVICE_UUID =
      UUID.fromString("b5f9fea6-aa8d-11e3-9046-0002a5d5c51b");
  /** WiFi Access Point: SSID + password (NO están en FEA6). */
  private static final UUID WIFI_AP_SERVICE_UUID =
      UUID.fromString("b5f90001-aa8d-11e3-9046-0002a5d5c51b");
  private static final String BASE = "b5f9%s-aa8d-11e3-9046-0002a5d5c51b";
  private static final UUID UUID_SSID = uuid("0002");
  private static final UUID UUID_PASSWORD = uuid("0003");
  private static final UUID UUID_WIFI_AP_SWITCH = uuid("0004");
  private static final UUID UUID_CMD_REQ = uuid("0072");
  private static final UUID UUID_CMD_RSP = uuid("0073");
  private static final UUID UUID_QUERY_REQ = uuid("0076");
  private static final UUID UUID_QUERY_RSP = uuid("0077");
  private static final UUID CCCD = UUID.fromString("00002902-0000-1000-8000-00805f9b34fb");

  private static final String QUIK_HINT =
      " Si sigue fallando: reinicia la cámara, ponla en modo App/Pairing y vuelve a buscar desde BLU3.";

  private static final byte[] AP_ENABLE = new byte[] {0x03, 0x17, 0x01, 0x01};
  private static final byte[] AP_DISABLE = new byte[] {0x03, 0x17, 0x01, 0x00};
  private static final byte[] REGISTER_ENCODING = new byte[] {0x02, 0x53, 0x0A};
  private static final byte[] REGISTER_ENCODING_LEGACY = new byte[] {0x02, 0x53, 0x08};
  private static final byte[] ACTIVATE_INFO_UPDATES_LEGACY = new byte[] {0x01, 0x53};
  /** CmdId.SET_THIRD_PARTY_CLIENT_INFO = 0x50 */
  private static final byte[] SET_THIRD_PARTY = new byte[] {0x01, 0x50};
  /** OpenGoPro BLE Set Shutter (TLV): start / stop encoding. */
  private static final byte[] SHUTTER_START = new byte[] {0x03, 0x01, 0x01, 0x01};
  private static final byte[] SHUTTER_STOP = new byte[] {0x03, 0x01, 0x01, 0x00};

  private static final String GOPRO_HOST_8080 = "http://10.5.5.9:8080";
  private static final String GOPRO_HOST_80 = "http://10.5.5.9";
  private static final String INSTA360_HOST_80 = "http://192.168.42.1";

  private static final int HTTP_MODE_OPENGOPRO = 0;
  private static final int HTTP_MODE_LEGACY_GPCONTROL = 1;
  private static final int HTTP_MODE_INSTA360_OSC = 2;

  public interface EncodingListener {
    void onEncoding(boolean active);
  }

  public interface DownloadProgressListener {
    void onProgress(String phase, long current, long total);
  }

  /** La HERO4 Session está esperando el PIN WiFi de primer emparejamiento. */
  public static class PairingPinRequiredException extends Exception {
    public PairingPinRequiredException() {
      super("La GoPro Session está pidiendo su PIN de emparejamiento.");
    }
  }

  public static class BleDevice {
    public final String id;
    public final String name;
    public final int rssi;

    public BleDevice(String id, String name, int rssi) {
      this.id = id;
      this.name = name;
      this.rssi = rssi;
    }
  }

  public static class DownloadedClip {
    public final String path;
    public final String name;
    public final long size;

    DownloadedClip(String path, String name, long size) {
      this.path = path;
      this.name = name;
      this.size = size;
    }
  }

  /** Entrada de la galería de la cámara (SD). */
  public static class MediaItem {
    public final String path;
    public final String name;
    public final String folder;
    public final long size;
    public final long createdAtMs;
    public final long modifiedAtMs;

    MediaItem(
        String path, String name, String folder, long size, long createdAtMs, long modifiedAtMs) {
      this.path = path;
      this.name = name;
      this.folder = folder;
      this.size = size;
      this.createdAtMs = createdAtMs;
      this.modifiedAtMs = modifiedAtMs;
    }
  }

  /** Snapshot para UI / notificación (BLE+Wi‑Fi+HTTP). */
  public static class SessionStatus {
    public boolean paired;
    public boolean wifiBound;
    public boolean encoding;
    public boolean busy;
    public int batteryPercent = -1;
    public String deviceId = "";
    public String deviceName = "";
    public String wifiSsid = "";
    public boolean rideGpsRecording;
    public boolean rideGpsPaused;
  }

  private static UUID uuid(String shortId) {
    return UUID.fromString(String.format(BASE, shortId));
  }

  private final Context appContext;
  private final HandlerThread gattThread;
  private final Handler gattHandler;

  private BluetoothGatt gatt;
  private BluetoothDevice connectedDevice;
  private String connectedIdOverride = "";
  private String connectedName = "";
  private Network goproNetwork;
  private boolean appTrafficBoundToCellular = false;
  private ConnectivityManager.NetworkCallback wifiCallback;
  private String httpBase = GOPRO_HOST_8080;
  private volatile int httpMode = HTTP_MODE_OPENGOPRO;
  private volatile boolean isInsta360Session = false;
  private volatile boolean hasBleCommandChar = false;
  private volatile boolean requiresWifiControl = false;
  private final ConcurrentHashMap<String, String> wifiBssidBySsid = new ConcurrentHashMap<>();
  private final AtomicBoolean keepAliveOn = new AtomicBoolean(false);
  private PowerManager.WakeLock rideWakeLock;
  private EncodingListener encodingListener;
  private DownloadProgressListener downloadProgressListener;
  private boolean lastEncoding = false;
  private volatile int lastBatteryPercent = -1;
  private volatile boolean lastBusy = false;
  private String lastWifiSsid = "";
  /** Credenciales AP cacheadas tras BLE (para unir Wi‑Fi solo al descargar). */
  private String cachedWifiSsid = "";
  private String cachedWifiPassword = "";
  private String pendingPairingPin = "";
  private String legacyFirmwareVersion = "";
  private String legacyStatusJson = "";
  private String legacyPairEndpoint = "";
  private String legacyCameraKey = "";
  private SharedPreferences legacyPairingPrefs;
  private SharedPreferences legacyWifiPrefs;
  private volatile boolean legacyWifiPasswordKnown = false;
  private volatile boolean legacyHttpReady = false;
  private final Runnable statusPollRunnable =
      new Runnable() {
        @Override
        public void run() {
          if (!keepAliveOn.get()) return;
          try {
            refreshStatusFromHttp();
          } catch (Exception e) {
            Log.w(TAG, "statusPoll: " + e.getMessage());
          }
          long delay = requiresWifiControl && rideGpsRecording ? 500 : 2000;
          if (keepAliveOn.get()) gattHandler.postDelayed(this, delay);
        }
      };

  private volatile boolean rideGpsRecording = false;
  private volatile boolean rideGpsPaused = false;
  private volatile boolean rideStartGateCrossed = false;
  private volatile boolean rideHasPublishedGates = false;
  private volatile boolean shutterDesired = false;
  private final AtomicBoolean shutterSyncInFlight = new AtomicBoolean(false);

  private CountDownLatch opLatch;
  private Exception opError;
  private byte[] opReadValue;

  private final ConcurrentHashMap<String, BleDevice> found = new ConcurrentHashMap<>();
  private final java.util.Set<String> legacyClassicMacs = java.util.concurrent.ConcurrentHashMap.newKeySet();
  private final java.util.Set<String> modernBleMacs = java.util.concurrent.ConcurrentHashMap.newKeySet();
  private BluetoothLeScanner scanner;
  private ScanCallback scanCallback;
  private BroadcastReceiver classicDiscoveryReceiver;

  public OpenGoProManager(Context context) {
    this.appContext = context.getApplicationContext();
    this.legacyPairingPrefs =
        appContext.getSharedPreferences("patt-gopro-legacy-pairing", Context.MODE_PRIVATE);
    this.legacyWifiPrefs =
        appContext.getSharedPreferences("patt-gopro-legacy-wifi", Context.MODE_PRIVATE);
    gattThread = new HandlerThread("patt-gopro-gatt");
    gattThread.start();
    gattHandler = new Handler(gattThread.getLooper());
  }

  public void setEncodingListener(EncodingListener listener) {
    this.encodingListener = listener;
  }

  public void setDownloadProgressListener(DownloadProgressListener listener) {
    this.downloadProgressListener = listener;
  }

  public String connectedName() {
    return connectedName;
  }

  public String connectedId() {
    if (connectedDevice != null) return connectedDevice.getAddress();
    return connectedIdOverride != null ? connectedIdOverride : "";
  }

  public SessionStatus getSessionStatus() {
    SessionStatus s = new SessionStatus();
    boolean bleReady = gatt != null && connectedDevice != null;
    // En Session/legacy el BLE solo prepara el AP: no mostrar "lista" sin HTTP verificado.
    s.paired = requiresWifiControl ? legacyHttpReady : bleReady;
    s.wifiBound = requiresWifiControl ? legacyHttpReady : goproNetwork != null;
    s.encoding = lastEncoding;
    s.busy = lastBusy;
    s.batteryPercent = lastBatteryPercent;
    s.deviceId = connectedId();
    s.deviceName = connectedName != null ? connectedName : "";
    s.wifiSsid = lastWifiSsid != null ? lastWifiSsid : "";
    s.rideGpsRecording = rideGpsRecording;
    s.rideGpsPaused = rideGpsPaused;
    return s;
  }

  /** Fuerza lectura HTTP de estado (batería / encoding / busy) en GoPro 12, Session 4 o Insta360. */
  public SessionStatus refreshStatusFromHttp() throws Exception {
    if (goproNetwork == null) return getSessionStatus();
    if (httpMode == HTTP_MODE_INSTA360_OSC || isInsta360Session) {
      String raw = httpPostJson("/osc/state", "{}");
      JSONObject root = new JSONObject(raw);
      JSONObject stateObj = root.optJSONObject("state");
      if (stateObj == null) stateObj = root;
      String stateStr = stateObj.toString().toLowerCase(Locale.US);
      boolean rec =
          stateStr.contains("\"recording\"")
              || stateStr.contains("\"capturing\"")
              || stateObj.optBoolean("_ recording", false);
      emitEncoding(rec);
      if (stateObj.has("batteryLevel")) {
        double b = stateObj.optDouble("batteryLevel", -1);
        if (b >= 0 && b <= 1.0) lastBatteryPercent = (int) Math.round(b * 100.0);
        else if (b > 1 && b <= 100) lastBatteryPercent = (int) Math.round(b);
      }
      publishRideNotification();
      return getSessionStatus();
    }

    String stateJson;
    if (httpMode == HTTP_MODE_LEGACY_GPCONTROL) {
      try {
        stateJson = httpGet("/gp/gpControl/status");
        legacyHttpReady = true;
      } catch (Exception e) {
        legacyHttpReady = false;
        throw e;
      }
    } else {
      try {
        stateJson = httpGet("/gopro/camera/state");
      } catch (Exception e) {
        stateJson = httpGet("/gp/gpControl/status");
        httpMode = HTTP_MODE_LEGACY_GPCONTROL;
        legacyHttpReady = true;
      }
    }
    JSONObject root = new JSONObject(stateJson);
    JSONObject status = root.optJSONObject("status");
    if (status == null) status = root;
    // HTTP Status IDs: 8=encoding (HERO4 Session..HERO13), 10=encoding system, 33=busy, 2=batterybars, 70=battery%
    if (status.has("8") || status.has("10")) {
      boolean rec = status.optInt("8", 0) != 0 || status.optInt("10", 0) != 0;
      if (rec != lastEncoding) {
        Log.d(TAG, "HERO4 status recording=" + rec + " raw8=" + status.optInt("8", -1));
      }
      emitEncoding(rec);
    }
    if (status.has("33")) {
      lastBusy = status.optInt("33", 0) != 0;
    }
    if (status.has("70")) {
      int pct = status.optInt("70", -1);
      if (pct >= 0 && pct <= 100) lastBatteryPercent = pct;
    } else if (status.has("2")) {
      int bat = status.optInt("2", -1);
      // Legacy 0–3 bars (HERO4 Session) → approx %; HERO11+ a veces 0–100
      if (bat >= 0 && bat <= 3) {
        lastBatteryPercent = bat == 0 ? 5 : bat == 1 ? 25 : bat == 2 ? 60 : 95;
      } else if (bat >= 0 && bat <= 100) {
        lastBatteryPercent = bat;
      }
    }
    publishRideNotification();
    return getSessionStatus();
  }

  private void publishRideNotification() {
    SessionStatus s = getSessionStatus();
    String name =
        (s.wifiSsid != null && !s.wifiSsid.isEmpty())
            ? s.wifiSsid
            : (s.deviceName != null && !s.deviceName.isEmpty() ? s.deviceName : "GoPro");
    String title;
    String text;
    if (!s.paired && !s.wifiBound) {
      title = "GoPro desconectada";
      text = "Sin vínculo BLE/Wi‑Fi";
    } else if (s.encoding) {
      title = "Grabando con GoPro";
      text =
          name
              + (s.rideGpsRecording
                  ? " · bajada sincronizada"
                  : " · REC activo")
              + (s.batteryPercent >= 0 ? " · bat " + s.batteryPercent + "%" : "");
    } else if (s.rideGpsRecording && !s.rideGpsPaused) {
      title = "Bajada + GoPro lista";
      text =
          name
              + " · emparejada, esperando REC"
              + (s.batteryPercent >= 0 ? " · bat " + s.batteryPercent + "%" : "");
    } else {
      title = "GoPro conectada";
      text =
          name
              + (s.wifiBound ? " · Wi‑Fi AP OK" : " · solo BLE")
              + (s.batteryPercent >= 0 ? " · bat " + s.batteryPercent + "%" : "");
    }
    GoProRideForegroundService.update(appContext, title, text);
  }

  @SuppressLint("MissingPermission")
  public List<BleDevice> scan(long durationMs) throws Exception {
    found.clear();
    legacyClassicMacs.clear();
    modernBleMacs.clear();
    triggerWifiScanQuiet();
    collectWifiCameras();

    BluetoothManager bm = (BluetoothManager) appContext.getSystemService(Context.BLUETOOTH_SERVICE);
    BluetoothAdapter adapter = bm != null ? bm.getAdapter() : null;
    boolean btEnabled = adapter != null && adapter.isEnabled();

    if (btEnabled) {
      rememberBondedCameras(adapter);
      startClassicDiscovery(adapter);
      scanner = adapter.getBluetoothLeScanner();
      if (scanner != null) {
        ScanSettings settings =
            new ScanSettings.Builder().setScanMode(ScanSettings.SCAN_MODE_LOW_LATENCY).build();

        scanCallback =
            new ScanCallback() {
              @Override
              public void onScanResult(int callbackType, ScanResult result) {
                remember(result);
              }

              @Override
              public void onBatchScanResults(List<ScanResult> results) {
                for (ScanResult r : results) remember(r);
              }
            };

        try {
          // Sin ScanFilter de hardware restrictivo: HERO4 Session anuncia 0000FEA5 / b5f90001 /
          // ManufacturerId 754 o nombres GP… que el filtro de 0000FEA6 descartaba.
          scanner.startScan(null, settings, scanCallback);
        } catch (Exception e) {
          try {
            scanner.startScan(scanCallback);
          } catch (Exception ignored) {
          }
        }
      }
    }

    try {
      Thread.sleep(Math.max(1500, durationMs));
    } finally {
      stopScan();
    }

    collectWifiCameras();

    if (found.isEmpty() && !btEnabled) {
      throw new Exception("Activa el Bluetooth y el Wi‑Fi del teléfono.");
    }
    return new ArrayList<>(found.values());
  }

  @SuppressLint("MissingPermission")
  private void startClassicDiscovery(BluetoothAdapter adapter) {
    try {
      if (adapter.isDiscovering()) adapter.cancelDiscovery();
      IntentFilter filter = new IntentFilter();
      filter.addAction(BluetoothDevice.ACTION_FOUND);
      filter.addAction(BluetoothAdapter.ACTION_DISCOVERY_FINISHED);
      classicDiscoveryReceiver =
          new BroadcastReceiver() {
            @Override
            public void onReceive(Context context, Intent intent) {
              if (BluetoothDevice.ACTION_FOUND.equals(intent.getAction())) {
                BluetoothDevice d = intent.getParcelableExtra(BluetoothDevice.EXTRA_DEVICE);
                if (d == null) return;
                String name = d.getName();
                if ((name == null || name.trim().isEmpty()) && Build.VERSION.SDK_INT >= 30) {
                  name = d.getAlias();
                }
                // No inventar "GoPro" para dispositivos desconocidos: una laptop/teléfono sin nombre
                // no debe aparecer nunca en la lista de cámaras.
                if (name == null || name.trim().isEmpty()) name = d.getAddress();
                if (isGoProCameraName(name)) {
                  legacyClassicMacs.add(d.getAddress());
                  found.put(d.getAddress(), new BleDevice(d.getAddress(), name, -55));
                } else if (isInsta360CameraName(name)) {
                  found.put(d.getAddress(), new BleDevice(d.getAddress(), name, -55));
                }
              }
            }
          };
      if (Build.VERSION.SDK_INT >= 33) {
        appContext.registerReceiver(classicDiscoveryReceiver, filter, Context.RECEIVER_EXPORTED);
      } else {
        appContext.registerReceiver(classicDiscoveryReceiver, filter);
      }
      adapter.startDiscovery();
    } catch (Exception e) {
      Log.w(TAG, "startClassicDiscovery: " + e.getMessage());
    }
  }

  private void triggerWifiScanQuiet() {
    try {
      WifiManager wm =
          (WifiManager) appContext.getApplicationContext().getSystemService(Context.WIFI_SERVICE);
      if (wm != null && wm.isWifiEnabled()) {
        wm.startScan();
      }
    } catch (Exception ignored) {
    }
  }

  private static boolean isGoProCameraName(String name) {
    if (name == null) return false;
    String u = name.trim().toUpperCase(Locale.US);
    if (u.isEmpty() || u.equals("GOPRO")) return false;
    return u.contains("GOPRO")
        || u.contains("HERO")
        || u.contains("SESSION")
        || u.matches("^GP[0-9A-Z_-]{3,}.*");
  }

  private static boolean isModernGoProName(String name) {
    if (name == null) return false;
    String u = name.trim().toUpperCase(Locale.US);
    return u.contains("4544")
        || u.contains("HERO12")
        || u.contains("HERO 12")
        || u.contains("HERO13")
        || u.contains("HERO 13");
  }

  private static boolean isInsta360CameraName(String name) {
    if (name == null) return false;
    String u = name.trim().toUpperCase(Locale.US);
    if (u.isEmpty()) return false;
    return u.contains("INSTA360")
        || u.contains("ONE X")
        || u.contains("ONE RS")
        || u.contains("ONE R ")
        || u.startsWith("ONE R")
        || u.contains("ACE PRO")
        || u.startsWith("GO 3")
        || u.endsWith(".OSC");
  }

  @SuppressLint("MissingPermission")
  private void rememberBondedCameras(BluetoothAdapter adapter) {
    try {
      Set<BluetoothDevice> bonded = adapter.getBondedDevices();
      if (bonded == null) return;
      for (BluetoothDevice d : bonded) {
        if (d == null) continue;
        String name = d.getName();
        if (isGoProCameraName(name) || isInsta360CameraName(name)) {
          found.put(d.getAddress(), new BleDevice(d.getAddress(), name, -55));
        }
      }
    } catch (Exception e) {
      Log.w(TAG, "rememberBonded: " + e.getMessage());
    }
  }

  private String detectActiveWifiCameraName() {
    Network network = findActiveCameraNetwork();
    if (network == null) {
      Log.w(TAG, "detectActive: sin red activa de cámara.");
      return null;
    }
    Log.i(TAG, "detectActive: red=" + network);
    try (Socket socket = network.getSocketFactory().createSocket()) {
      socket.connect(new InetSocketAddress("10.5.5.9", 80), 2500);
      socket.setSoTimeout(2500);
      OutputStream out = socket.getOutputStream();
      out.write(
          "GET /gp/gpControl HTTP/1.1\r\nHost: 10.5.5.9\r\nConnection: close\r\n\r\n"
              .getBytes(StandardCharsets.US_ASCII));
      out.flush();
      InputStream in = new BufferedInputStream(socket.getInputStream());
      String statusLine = readHttpLine(in);
      if (statusLine == null || !statusLine.contains(" 200")) return null;
      boolean chunked = false;
      long contentLength = -1;
      String line;
      while ((line = readHttpLine(in)) != null && !line.isEmpty()) {
        int colon = line.indexOf(':');
        if (colon <= 0) continue;
        String key = line.substring(0, colon).trim().toLowerCase(Locale.US);
        String value = line.substring(colon + 1).trim();
        if ("transfer-encoding".equals(key) && value.toLowerCase(Locale.US).contains("chunked")) {
          chunked = true;
        } else if ("content-length".equals(key)) {
          try {
            contentLength = Long.parseLong(value);
          } catch (NumberFormatException ignored) {
          }
        }
      }
      ByteArrayOutputStream body = new ByteArrayOutputStream();
      copyHttpBody(in, body, chunked, contentLength);
      JSONObject root = new JSONObject(body.toString(StandardCharsets.UTF_8.name()));
      JSONObject info = root.optJSONObject("info");
      String firmware = info != null ? info.optString("firmware_version", "") : "";
      if (firmware.toUpperCase(Locale.US).contains("HX")) {
        return "GoPro 6491 (WiFi activo)";
      }
      return "GoPro WiFi (10.5.5.9)";
    } catch (Exception e) {
      Log.w(TAG, "detectActive: " + e.getMessage());
    }
    return null;
  }

  @SuppressLint("MissingPermission")
  private void collectWifiCameras() {
    try {
      WifiManager wm =
          (WifiManager) appContext.getApplicationContext().getSystemService(Context.WIFI_SERVICE);
      if (wm == null) return;

      // 1) Red Wi‑Fi actual del teléfono (por si ya está conectado a la Session 4 o Insta360)
      try {
        WifiInfo info = wm.getConnectionInfo();
        if (info != null) {
          String rawSsid = info.getSSID();
          String ssid = rawSsid != null ? rawSsid.replace("\"", "").trim() : "";
          String bssid = info.getBSSID();
          if (bssid != null && !ssid.isEmpty() && !"<unknown ssid>".equalsIgnoreCase(ssid)) {
            wifiBssidBySsid.put(ssid, bssid);
          }
          if (!ssid.isEmpty() && !"<unknown ssid>".equalsIgnoreCase(ssid)) {
            if (isInsta360CameraName(ssid)) {
              String id = "wifi-insta360:" + ssid;
              found.put(id, new BleDevice(id, ssid + " (Insta360)", info.getRssi()));
            } else if (isGoProCameraName(ssid)) {
              String id = "wifi-gopro:" + ssid;
              found.put(id, new BleDevice(id, ssid + " (GoPro Wi‑Fi)", info.getRssi()));
            }
          }
        }
      } catch (Exception ignored) {
      }

      // 2) Escaneo de redes Wi‑Fi visibles (HERO4 Session en modo App enciende su AP Wi‑Fi)
      List<android.net.wifi.ScanResult> results = wm.getScanResults();
      if (results != null) {
        for (android.net.wifi.ScanResult r : results) {
          if (r == null || r.SSID == null) continue;
          String ssid = r.SSID.replace("\"", "").trim();
          if (ssid.isEmpty()) continue;
          if (r.BSSID != null && !r.BSSID.isEmpty()) {
            wifiBssidBySsid.put(ssid, r.BSSID);
          }
          if (isInsta360CameraName(ssid)) {
            String id = "wifi-insta360:" + ssid;
            found.put(id, new BleDevice(id, ssid + " (Insta360)", r.level));
          } else if (isGoProCameraName(ssid)) {
            String id = "wifi-gopro:" + ssid;
            found.put(id, new BleDevice(id, ssid + " (GoPro Wi‑Fi)", r.level));
          }
        }
      }

      // 3) Si Localización está desactivada Android puede ocultar SSID/BSSID. El firmware HX
      // confirma que la red 10.5.5.x activa es una HERO4 Session real.
      String activeName = detectActiveWifiCameraName();
      Log.i(TAG, "collectWifiCameras activeNetwork=" + findActiveCameraNetwork() + " detect=" + activeName);
      if (activeName != null) {
        boolean alreadyListed = false;
        for (BleDevice device : found.values()) {
          String upper = device.name.toUpperCase(Locale.US);
          if (upper.contains("6491") || upper.contains("SESSION")) {
            alreadyListed = true;
            break;
          }
        }
        if (!alreadyListed) {
          found.put("wifi-gopro:active", new BleDevice("wifi-gopro:active", activeName, -55));
        }
      }
    } catch (Exception e) {
      Log.w(TAG, "collectWifiCameras: " + e.getMessage());
    }
  }

  @SuppressLint("MissingPermission")
  private void remember(ScanResult result) {
    BluetoothDevice d = result.getDevice();
    if (d == null) return;
    String name = d.getName();
    if ((name == null || name.trim().isEmpty()) && result.getScanRecord() != null) {
      name = result.getScanRecord().getDeviceName();
    }

    boolean mfgGoPro = false;
    boolean svcGoPro = false;
    boolean svcInsta = false;
    boolean modernGoProBle = false;

    if (result.getScanRecord() != null) {
      try {
        if (result.getScanRecord().getManufacturerSpecificData(GOPRO_MANUFACTURER_ID) != null) {
          mfgGoPro = true;
        }
      } catch (Exception ignored) {
      }
      List<ParcelUuid> uuids = result.getScanRecord().getServiceUuids();
      if (uuids != null) {
        for (int i = 0; i < uuids.size(); i++) {
          ParcelUuid pu = uuids.get(i);
          if (pu == null || pu.getUuid() == null) continue;
          UUID u = pu.getUuid();
          String us = u.toString().toLowerCase(Locale.US);
          if (u.equals(SCAN_SERVICE_UUID)
              || u.equals(FEA5_SERVICE_UUID)
              || u.equals(SERVICE_UUID)
              || u.equals(WIFI_AP_SERVICE_UUID)
              || us.startsWith("b5f9")
              || us.startsWith("0000fea6")
              || us.startsWith("0000fea5")) {
            svcGoPro = true;
            if (u.equals(SCAN_SERVICE_UUID)
                || u.equals(SERVICE_UUID)
                || us.startsWith("0000fea6")
                || us.startsWith("b5f9fea6")) {
              modernGoProBle = true;
            }
          } else if (u.equals(INSTA360_BLE_UUID) || us.startsWith("0000be80")) {
            svcInsta = true;
          }
        }
      }
      try {
        if (result.getScanRecord().getServiceData(new ParcelUuid(SCAN_SERVICE_UUID)) != null
            || result.getScanRecord().getServiceData(new ParcelUuid(FEA5_SERVICE_UUID)) != null) {
          svcGoPro = true;
          if (result.getScanRecord().getServiceData(new ParcelUuid(SCAN_SERVICE_UUID)) != null) {
            modernGoProBle = true;
          }
        }
      } catch (Exception ignored) {
      }
    }

    boolean namedGoPro = isGoProCameraName(name);
    boolean namedInsta = isInsta360CameraName(name);

    if (!namedGoPro && !namedInsta && !svcGoPro && !svcInsta && !mfgGoPro) return;

    if (name == null || name.trim().isEmpty()) {
      String tail = d.getAddress() != null && d.getAddress().length() >= 5
          ? d.getAddress().substring(d.getAddress().length() - 5)
          : "";
      name = (svcInsta || namedInsta) ? ("Insta360 " + tail).trim() : ("GoPro " + tail).trim();
    }
    if (modernGoProBle) modernBleMacs.add(d.getAddress());
    found.put(d.getAddress(), new BleDevice(d.getAddress(), name, result.getRssi()));
  }

  @SuppressLint("MissingPermission")
  public void stopScan() {
    try {
      if (scanner != null && scanCallback != null) scanner.stopScan(scanCallback);
    } catch (Exception ignored) {
    }
    try {
      BluetoothManager bm = (BluetoothManager) appContext.getSystemService(Context.BLUETOOTH_SERVICE);
      BluetoothAdapter adapter = bm != null ? bm.getAdapter() : null;
      if (adapter != null && adapter.isDiscovering()) adapter.cancelDiscovery();
    } catch (Exception ignored) {
    }
    if (classicDiscoveryReceiver != null) {
      try {
        appContext.unregisterReceiver(classicDiscoveryReceiver);
      } catch (Exception ignored) {
      }
      classicDiscoveryReceiver = null;
    }
  }

  public static class ConnectPrep {
    public final BleDevice device;
    public final String wifiSsid;
    public final String wifiPassword;
    public final boolean requiresWifiControl;

    public ConnectPrep(BleDevice device, String wifiSsid, String wifiPassword) {
      this(device, wifiSsid, wifiPassword, false);
    }

    public ConnectPrep(
        BleDevice device, String wifiSsid, String wifiPassword, boolean requiresWifiControl) {
      this.device = device;
      this.wifiSsid = wifiSsid;
      this.wifiPassword = wifiPassword;
      this.requiresWifiControl = requiresWifiControl;
    }
  }

  /**
   * BLE + enciende AP + lee SSID/password (o prepara sesión Wi‑Fi directa para HERO4 Session / Insta360).
   */
  public ConnectPrep connectBleAndEnableAp(String address) throws Exception {
    return connectBleAndEnableAp(address, null);
  }

  @SuppressLint("MissingPermission")
  public ConnectPrep connectBleAndEnableAp(String address, String pairingPin) throws Exception {
    pendingPairingPin = pairingPin != null ? pairingPin.replaceAll("[^0-9]", "") : "";
    stopScan();
    disconnectQuiet();
    pendingPairingPin = pairingPin != null ? pairingPin.replaceAll("[^0-9]", "") : "";

    if (address != null && address.startsWith("wifi-insta360:")) {
      String ssid = address.substring("wifi-insta360:".length()).trim();
      isInsta360Session = true;
      httpMode = HTTP_MODE_INSTA360_OSC;
      requiresWifiControl = true;
      connectedIdOverride = address;
      connectedName = ssid;
      cachedWifiSsid = ssid;
      cachedWifiPassword = "88888888";
      lastWifiSsid = ssid;
      return new ConnectPrep(new BleDevice(address, ssid, 0), ssid, cachedWifiPassword, true);
    }

    if (address != null && address.startsWith("wifi-gopro:")) {
      String ssid = address.substring("wifi-gopro:".length()).trim();
      boolean activeOnly = "active".equalsIgnoreCase(ssid);
      isInsta360Session = false;
      httpMode = HTTP_MODE_LEGACY_GPCONTROL;
      requiresWifiControl = true;
      connectedIdOverride = address;
      connectedName = activeOnly ? "GoPro HERO4 Session" : ssid;
      String savedSsid = legacyWifiPrefs.getString("ssid", "").trim();
      String savedPassword = legacyWifiPrefs.getString("password", "");
      cachedWifiSsid = activeOnly ? savedSsid : ssid;
      legacyWifiPasswordKnown =
          legacyWifiPrefs.contains("password") && savedPassword != null && savedPassword.length() >= 8;
      cachedWifiPassword = legacyWifiPasswordKnown ? savedPassword : "";
      lastWifiSsid = cachedWifiSsid;
      return new ConnectPrep(
          new BleDevice(address, connectedName, 0),
          cachedWifiSsid,
          cachedWifiPassword,
          true);
    }

    // HERO4 Session / Legacy: el control real es WiFi HTTP (10.5.5.9), igual que OldGoProConnect.
    // No crear bond BLE para Session: el diálogo PIN de BR/EDR no completa el pairing y provoca FAILED.
    boolean detectedModernBle = modernBleMacs.contains(address);
    boolean detectedLegacyClassic = legacyClassicMacs.contains(address) && !detectedModernBle;
    String legacySsid = findLegacyGoProWifiSsidForBleAddress(address);
    boolean hasLegacySsid = legacySsid != null && !legacySsid.trim().isEmpty();
    boolean activeCameraWifi = hasActiveCameraWifiNetwork();
    boolean hasPairingPin = !pendingPairingPin.isEmpty();
    String selectedBleName = "";
    try {
      BluetoothManager nameBm =
          (BluetoothManager) appContext.getSystemService(Context.BLUETOOTH_SERVICE);
      BluetoothAdapter nameAdapter = nameBm != null ? nameBm.getAdapter() : null;
      if (nameAdapter != null) {
        BluetoothDevice selected = nameAdapter.getRemoteDevice(address);
        if (selected.getName() != null) selectedBleName = selected.getName();
        else if (Build.VERSION.SDK_INT >= 30 && selected.getAlias() != null) {
          selectedBleName = selected.getAlias();
        }
      }
    } catch (Exception ignored) {
    }
    boolean knownModernByName = isModernGoProName(selectedBleName);
    String selectedUpper = selectedBleName.toUpperCase(Locale.US);
    boolean knownLegacyByName = selectedUpper.contains("6491") || selectedUpper.contains("SESSION");
    String savedWifiSsid = legacyWifiPrefs.getString("ssid", "").trim();
    String savedWifiPassword = legacyWifiPrefs.getString("password", "");
    legacyWifiPasswordKnown =
        legacyWifiPrefs.contains("password") && savedWifiPassword != null && savedWifiPassword.length() >= 8;
    boolean useLegacyWifi =
        !knownModernByName
            && (knownLegacyByName
                || detectedLegacyClassic
                || (!detectedModernBle
                    && (hasPairingPin || hasLegacySsid || activeCameraWifi || !savedWifiSsid.isEmpty())));
    Log.i(
        TAG,
        "Connect seleccionado=" + address
            + " name=" + selectedBleName
            + " modernBle=" + detectedModernBle
            + " legacyClassic=" + detectedLegacyClassic
            + " ssid=" + legacySsid
            + " savedSsid=" + savedWifiSsid
            + " activeWifi=" + activeCameraWifi
            + " useLegacyWifi=" + useLegacyWifi);

    if (useLegacyWifi) {
      if (!hasLegacySsid && !activeCameraWifi && savedWifiSsid.isEmpty()) {
        throw new Exception(
            "GoPro Session detectada. Conecta el teléfono una vez a su red Wi‑Fi GP…/GOPRO… para guardar la red; después BLU3 podrá conectarse sola.");
      }
      isInsta360Session = false;
      httpMode = HTTP_MODE_LEGACY_GPCONTROL;
      requiresWifiControl = true;
      connectedIdOverride = address;
      String scannedName = "";
      try {
        BluetoothManager nameBm =
            (BluetoothManager) appContext.getSystemService(Context.BLUETOOTH_SERVICE);
        BluetoothAdapter nameAdapter = nameBm != null ? nameBm.getAdapter() : null;
        if (nameAdapter != null) {
          BluetoothDevice scannedDevice = nameAdapter.getRemoteDevice(address);
          if (scannedDevice.getName() != null) scannedName = scannedDevice.getName();
        }
      } catch (Exception ignored) {
      }
      connectedName =
          scannedName != null && !scannedName.trim().isEmpty()
              ? scannedName
              : "GoPro HERO4 Session";
      cachedWifiSsid = hasLegacySsid ? legacySsid.trim() : (activeCameraWifi ? "" : savedWifiSsid);
      cachedWifiPassword = legacyWifiPasswordKnown ? savedWifiPassword : "";
      lastWifiSsid = cachedWifiSsid;
      return new ConnectPrep(new BleDevice(address, connectedName, 0), cachedWifiSsid, cachedWifiPassword, true);
    }

    BluetoothManager bm = (BluetoothManager) appContext.getSystemService(Context.BLUETOOTH_SERVICE);
    BluetoothAdapter adapter = bm != null ? bm.getAdapter() : null;
    if (adapter == null) throw new Exception("Bluetooth no disponible.");

    BluetoothDevice device = adapter.getRemoteDevice(address);
    connectedDevice = device;
    connectedIdOverride = address;
    connectedName = device.getName() != null ? device.getName() : "GoPro";
    isInsta360Session = isInsta360CameraName(connectedName);

    CountDownLatch ready = new CountDownLatch(1);
    Exception[] fail = new Exception[1];
    final boolean[] modernThirdPartyOk = new boolean[] {false};

    // Igual que GoEasyPro (Android): PRIMERO bond Bluetooth clásico, DESPUÉS GATT.
    // Abrir GATT antes del bond rompe el pairing de HERO4 Session.
    if (device.getBondState() != BluetoothDevice.BOND_BONDED) {
      waitForBond(device, 45_000);
      if (device.getBondState() != BluetoothDevice.BOND_BONDED) {
        throw new Exception(
            "Emparejamiento Bluetooth no completado. Introduce el PIN de 4 dígitos que muestra la cámara y pulsa Aceptar.");
      }
    }

    // Una vez emparejada, abrir GATT sin forzar TRANSPORT_LE (HERO4 Session usa BR/EDR).
    gatt =
        device.connectGatt(
            appContext,
            false,
            new BluetoothGattCallback() {
              @Override
              public void onConnectionStateChange(BluetoothGatt g, int status, int newState) {
                if (newState == BluetoothProfile.STATE_CONNECTED) {
                  Log.i(TAG, "GATT connected, discover");
                  try {
                    g.requestConnectionPriority(BluetoothGatt.CONNECTION_PRIORITY_HIGH);
                  } catch (Exception ignored) {
                  }
                  g.discoverServices();
                } else if (newState == BluetoothProfile.STATE_DISCONNECTED) {
                  Log.w(TAG, "GATT disconnected status=" + status);
                  if (ready.getCount() > 0) {
                    fail[0] =
                        new Exception(
                            "La GoPro se desconectó (BLE)."
                                + (status == 133 ? QUIK_HINT : ""));
                    ready.countDown();
                  }
                }
              }

              @Override
              public void onServicesDiscovered(BluetoothGatt g, int status) {
                if (status != BluetoothGatt.GATT_SUCCESS) {
                  fail[0] = new Exception("No se descubrieron servicios BLE." + QUIK_HINT);
                  ready.countDown();
                  return;
                }
                try {
                  g.requestMtu(512);
                } catch (Exception ignored) {
                }
                gattHandler.post(
                    () -> {
                      try {
                        requireOpenGoProService(g);
                        hasBleCommandChar =
                            findChar(UUID_CMD_REQ) != null && findChar(UUID_CMD_RSP) != null;
                        if (hasBleCommandChar) {
                          try {
                            enableNotify(UUID_CMD_RSP);
                          } catch (Exception e) {
                            Log.w(TAG, "notify CMD_RSP: " + e.getMessage());
                          }
                          if (findChar(UUID_QUERY_RSP) != null) {
                            try {
                              enableNotify(UUID_QUERY_RSP);
                            } catch (Exception e) {
                              Log.w(TAG, "notify QUERY_RSP: " + e.getMessage());
                            }
                            if (findChar(UUID_QUERY_REQ) != null) {
                              try {
                                writeQuery(REGISTER_ENCODING);
                              } catch (Exception e) {
                                Log.w(TAG, "register_encoding 0x0A: " + e.getMessage());
                              }
                            }
                          }
                          try {
                            writeCmd(SET_THIRD_PARTY);
                            modernThirdPartyOk[0] = true;
                          } catch (Exception e) {
                            Log.w(TAG, "set_third_party: " + e.getMessage());
                          }
                        }
                        ready.countDown();
                      } catch (Exception e) {
                        fail[0] = e;
                        ready.countDown();
                      }
                    });
              }

              @Override
              public void onCharacteristicRead(
                  BluetoothGatt g, BluetoothGattCharacteristic c, int status) {
                if (status == BluetoothGatt.GATT_SUCCESS) opReadValue = c.getValue();
                else opError = new Exception("Lectura BLE fallida");
                finishOp();
              }

              @Override
              public void onCharacteristicWrite(
                  BluetoothGatt g, BluetoothGattCharacteristic c, int status) {
                if (status != BluetoothGatt.GATT_SUCCESS) {
                  opError = new Exception("Escritura BLE fallida");
                }
                finishOp();
              }

              @Override
              public void onDescriptorWrite(
                  BluetoothGatt g, BluetoothGattDescriptor d, int status) {
                if (status != BluetoothGatt.GATT_SUCCESS) {
                  opError = new Exception("No se pudieron activar notificaciones BLE.");
                }
                finishOp();
              }

              @Override
              public void onCharacteristicChanged(BluetoothGatt g, BluetoothGattCharacteristic c) {
                parseEncodingNotify(c.getValue());
                if (c.getUuid().equals(UUID_CMD_RSP) || c.getUuid().equals(UUID_QUERY_RSP)) {
                  finishOp();
                }
              }
            });

    if (gatt == null) throw new Exception("No se pudo abrir GATT.");

    if (!ready.await(25, TimeUnit.SECONDS)) {
      throw new Exception("Tiempo agotado al conectar BLE con la GoPro.");
    }
    if (fail[0] != null) throw fail[0];

    // Encender AP Wi‑Fi: comando OpenGoPro (03 17 01 01) + característica 0004 (HERO4 Session / HERO5)
    if (hasBleCommandChar) {
      try {
        writeCmd(AP_ENABLE);
      } catch (Exception e) {
        Log.w(TAG, "AP_ENABLE cmd: " + e.getMessage());
      }
    }
    try {
      BluetoothGattCharacteristic sw = findChar(UUID_WIFI_AP_SWITCH);
      if (sw != null && gatt != null) {
        sw.setWriteType(BluetoothGattCharacteristic.WRITE_TYPE_DEFAULT);
        sw.setValue(new byte[] {0x01});
        awaitOp(() -> gatt.writeCharacteristic(sw), 5_000, "wifi-switch");
      }
    } catch (Exception e) {
      Log.w(TAG, "UUID_WIFI_AP_SWITCH: " + e.getMessage());
    }

    Thread.sleep(2200);
    String ssid = "";
    String password = "";
    try {
      String[] wifi = readWifiApCredentials();
      ssid = wifi[0];
      password = wifi[1];
    } catch (Exception e) {
      Log.w(TAG, "readWifiApCredentials BLE fallback: " + e.getMessage());
      String fallbackSsid = findNearbyGoProWifiSsid();
      if (fallbackSsid != null && !fallbackSsid.isEmpty()) {
        ssid = fallbackSsid;
        password = "goprohero";
      } else {
        throw e;
      }
    }
    Log.i(TAG, "WiFi AP SSID=\"" + ssid + "\" passLen=" + (password != null ? password.length() : 0));
    if (ssid == null || ssid.trim().isEmpty()) {
      throw new Exception("SSID Wi‑Fi vacío tras BLE." + QUIK_HINT);
    }
    if (password == null || password.length() < 8) {
      password = "goprohero";
    }
    cachedWifiSsid = ssid.trim();
    cachedWifiPassword = password;
    lastWifiSsid = cachedWifiSsid;

    // En HERO9+ (OpenGoPro con SERVICE_UUID b5f9fea6 y SET_THIRD_PARTY OK), el control en bajada es
    // solo BLE. En HERO4 Session / Legacy, el control y estado se aseguran uniendo también su Wi‑Fi.
    boolean isModernOpenGoPro =
        gatt != null && gatt.getService(SERVICE_UUID) != null && hasBleCommandChar && modernThirdPartyOk[0];
    requiresWifiControl = !isModernOpenGoPro;
    if (requiresWifiControl) {
      httpMode = HTTP_MODE_LEGACY_GPCONTROL;
    } else {
      httpMode = HTTP_MODE_OPENGOPRO;
    }

    return new ConnectPrep(
        new BleDevice(address, connectedName, 0),
        cachedWifiSsid,
        cachedWifiPassword,
        requiresWifiControl);
  }

  private String currentWifiSsid() {
    try {
      WifiManager wm =
          (WifiManager) appContext.getApplicationContext().getSystemService(Context.WIFI_SERVICE);
      if (wm != null && wm.getConnectionInfo() != null && wm.getConnectionInfo().getSSID() != null) {
        String ssid = wm.getConnectionInfo().getSSID().replace("\"", "").trim();
        if (!ssid.isEmpty() && !"<unknown ssid>".equalsIgnoreCase(ssid)) return ssid;
      }
    } catch (Exception ignored) {
    }
    return "";
  }

  private String findNearbyGoProWifiSsid() {
    return findLegacyGoProWifiSsidForBleAddress(null);
  }

  private String findLegacyGoProWifiSsidForBleAddress(String bleAddress) {
    try {
      WifiManager wm =
          (WifiManager) appContext.getApplicationContext().getSystemService(Context.WIFI_SERVICE);
      if (wm == null) return null;
      String tail = null;
      if (bleAddress != null && bleAddress.length() >= 8) {
        String compact = bleAddress.replace(":", "");
        tail = compact.substring(compact.length() - 4);
      }

      WifiInfo info = wm.getConnectionInfo();
      if (info != null && info.getSSID() != null) {
        String cur = info.getSSID().replace("\"", "").trim();
        // Si el teléfono ya está conectado a un AP GoPro, esa es la cámara activa.
        // No exigir coincidencia BSSID↔MAC BLE: Session 4 puede usar MACs distintas.
        if (isGoProCameraName(cur)) return cur;
      }

      List<android.net.wifi.ScanResult> results = wm.getScanResults();
      if (results != null) {
        List<String> candidates = new ArrayList<>();
        for (android.net.wifi.ScanResult r : results) {
          if (r == null || r.SSID == null) continue;
          String s = r.SSID.replace("\"", "").trim();
          if (!isGoProCameraName(s)) continue;
          if (!candidates.contains(s)) candidates.add(s);
          // Preferir el AP cuyo BSSID coincide con la MAC BLE seleccionada (HERO4 Session).
          if (tail != null && r.BSSID != null) {
            String bssid = r.BSSID.replace(":", "");
            if (bssid.endsWith(tail)) return s;
          }
        }
        // Solo adivinar cuando hay una única red GoPro. Con dos cámaras cerca, exigir que el
        // usuario elija la entrada WiFi de la Session 4 para no conectarse a la GoPro 12.
        if (candidates.size() == 1) return candidates.get(0);
      }
    } catch (Exception ignored) {
    }
    return null;
  }

  /**
   * Bajada: solo BLE (shutter + estado en HERO9+). El AP de la cámara queda encendido y las
   * credenciales cacheadas; el teléfono no se une al Wi‑Fi hasta prepareWifiCredentialsForMedia.
   */
  public BleDevice finishBleOnlySession(ConnectPrep prep) {
    cachedWifiSsid = prep.wifiSsid != null ? prep.wifiSsid.trim() : cachedWifiSsid;
    cachedWifiPassword =
        prep.wifiPassword != null ? prep.wifiPassword : cachedWifiPassword;
    lastWifiSsid = cachedWifiSsid != null ? cachedWifiSsid : "";
    acquireRideWakeLock();
    GoProRideForegroundService.start(appContext);
    publishRideNotification();
    return prep.device;
  }

  /**
   * Si el teléfono ya está conectado a la red Wi‑Fi de la cámara (ej. Session 4 en 10.5.5.9 o
   * Insta360 en 192.168.42.1), reutiliza esa Network activa sin abrir diálogo.
   */
  @SuppressLint("MissingPermission")
  private boolean tryBindAlreadyConnectedCameraWifi(String targetSsid) {
    try {
      ConnectivityManager cm =
          (ConnectivityManager) appContext.getSystemService(Context.CONNECTIVITY_SERVICE);
      WifiManager wm =
          (WifiManager) appContext.getApplicationContext().getSystemService(Context.WIFI_SERVICE);
      if (cm == null) return false;

      String currentSsid = "";
      if (wm != null && wm.getConnectionInfo() != null && wm.getConnectionInfo().getSSID() != null) {
        currentSsid = wm.getConnectionInfo().getSSID().replace("\"", "").trim();
      }
      boolean ssidMatches =
          targetSsid != null
              && !targetSsid.isEmpty()
              && currentSsid.equalsIgnoreCase(targetSsid.trim());

      Network[] networks = cm.getAllNetworks();
      if (networks == null) return false;
      for (Network net : networks) {
        NetworkCapabilities caps = cm.getNetworkCapabilities(net);
        if (caps == null || !caps.hasTransport(NetworkCapabilities.TRANSPORT_WIFI)) continue;
        if (ssidMatches || isCameraWifiNetwork(cm, net) || isCameraReachableOnNetwork(net)) {
          goproNetwork = net;
          Log.i(TAG, "tryBind active net=" + net + " local=" + cameraLocalAddress(net) + " reachable=" + isCameraReachableOnNetwork(net));
          routeAppTrafficToCellular();
          Log.i(TAG, "WiFi cámara activa detectada por " + (ssidMatches ? "SSID" : "IP 10.5.5.x/192.168.42.x"));
          return true;
        }
      }
    } catch (Exception e) {
      Log.w(TAG, "tryBindAlreadyConnectedCameraWifi: " + e.getMessage());
    }
    return false;
  }

  private void routeAppTrafficToCellular() {
    try {
      ConnectivityManager cm =
          (ConnectivityManager) appContext.getSystemService(Context.CONNECTIVITY_SERVICE);
      if (cm == null) return;
      Network[] networks = cm.getAllNetworks();
      if (networks == null) return;
      for (Network network : networks) {
        NetworkCapabilities caps = cm.getNetworkCapabilities(network);
        if (caps == null
            || !caps.hasTransport(NetworkCapabilities.TRANSPORT_CELLULAR)
            || !caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET)
            || caps.hasTransport(NetworkCapabilities.TRANSPORT_VPN)) {
          continue;
        }
        cm.bindProcessToNetwork(network);
        appTrafficBoundToCellular = true;
        Log.i(TAG, "Tráfico de BLU3 enrutado por datos móviles; cámara en WiFi.");
        return;
      }
    } catch (Exception e) {
      Log.w(TAG, "No se pudo enrutar BLU3 por celular: " + e.getMessage());
    }
  }

  private void restoreAppTrafficToDefault() {
    if (!appTrafficBoundToCellular) return;
    try {
      ConnectivityManager cm =
          (ConnectivityManager) appContext.getSystemService(Context.CONNECTIVITY_SERVICE);
      if (cm != null) cm.bindProcessToNetwork(null);
      appTrafficBoundToCellular = false;
      Log.i(TAG, "Tráfico de BLU3 restaurado a la red predeterminada.");
    } catch (Exception e) {
      Log.w(TAG, "No se pudo restaurar la red predeterminada: " + e.getMessage());
    }
  }

  /** OldGoProConnect: detectar la Session por IP 10.5.5.x sin depender del SSID/BSSID. */
  private boolean isCameraWifiNetwork(ConnectivityManager cm, Network net) {
    try {
      LinkProperties lp = cm.getLinkProperties(net);
      if (lp == null || lp.getLinkAddresses() == null) return false;
      for (LinkAddress la : lp.getLinkAddresses()) {
        InetAddress addr = la.getAddress();
        if (addr == null || !(addr instanceof java.net.Inet4Address)) continue;
        String host = addr.getHostAddress();
        if (host == null) continue;
        if (isInsta360Session) {
          if (host.startsWith("192.168.42.")) return true;
        } else if (host.startsWith("10.5.5.")) {
          return true;
        }
      }
    } catch (Exception ignored) {
    }
    return false;
  }

  public boolean hasActiveCameraWifiNetwork() {
    return findActiveCameraNetwork() != null;
  }

  private Network findActiveCameraNetwork() {
    try {
      ConnectivityManager cm =
          (ConnectivityManager) appContext.getSystemService(Context.CONNECTIVITY_SERVICE);
      if (cm == null) return null;
      Network[] networks = cm.getAllNetworks();
      if (networks == null) return null;
      for (Network net : networks) {
        NetworkCapabilities caps = cm.getNetworkCapabilities(net);
        if (caps == null || !caps.hasTransport(NetworkCapabilities.TRANSPORT_WIFI)) continue;
        if (isCameraWifiNetwork(cm, net) || isCameraReachableOnNetwork(net)) {
          return net;
        }
      }
    } catch (Exception ignored) {
    }
    return null;
  }

  private boolean isCameraReachableOnNetwork(Network net) {
    String[] testUrls =
        isInsta360Session
            ? new String[] {INSTA360_HOST_80 + "/osc/info"}
            : new String[] {
              GOPRO_HOST_80 + "/gp/gpControl/status",
              GOPRO_HOST_8080 + "/gopro/camera/keep_alive"
            };
    for (String u : testUrls) {
      HttpURLConnection conn = null;
      try {
        conn = (HttpURLConnection) net.openConnection(new URL(u));
        conn.setConnectTimeout(1500);
        conn.setReadTimeout(1500);
        conn.setRequestMethod("GET");
        int code = conn.getResponseCode();
        if (code >= 200 && code < 400) return true;
      } catch (Exception ignored) {
      } finally {
        if (conn != null) conn.disconnect();
      }
    }
    return false;
  }

  /** Tras el diálogo Wi‑Fi del sistema: enlaza la red de la cámara y prueba HTTP. */
  public void finishWifiAndHttp(String ssid, String password) throws Exception {
    if ((ssid == null || ssid.trim().isEmpty()) && requiresWifiControl) {
      ssid = currentWifiSsid();
    }
    lastWifiSsid = ssid != null ? ssid.trim() : "";
    if (ssid != null && !ssid.trim().isEmpty()) cachedWifiSsid = ssid.trim();
    if (password != null && password.length() >= 8) {
      cachedWifiPassword = password;
      legacyWifiPasswordKnown = true;
    }

    if (!tryBindAlreadyConnectedCameraWifi(ssid)) {
      try {
        joinWifiAp(ssid, password);
      } catch (Exception first) {
        if (!tryBindAlreadyConnectedCameraWifi(ssid)) {
          Log.w(TAG, "WiFi join falló; reintento invertido: " + first.getMessage());
          try {
            joinWifiAp(password, ssid);
          } catch (Exception second) {
            if (!tryBindAlreadyConnectedCameraWifi(ssid)) {
              throw first;
            }
          }
        }
      }
    }

    Exception probeError = null;
    for (int attempt = 1; attempt <= 2; attempt++) {
      try {
        probeHttp();
        probeError = null;
        break;
      } catch (OpenGoProManager.PairingPinRequiredException e) {
        throw e;
      } catch (Exception e) {
        probeError = e;
        if (attempt == 1) {
          Log.w(TAG, "Reintentando HTTP de cámara: " + e.getMessage());
          try {
            Thread.sleep(1200);
          } catch (InterruptedException ignored) {
          }
          wakeUpLegacyGoPro();
        }
      }
    }
    if (probeError != null) throw probeError;
    if (httpMode == HTTP_MODE_OPENGOPRO) {
      try {
        httpGet("/gopro/camera/analytics/set_client_info");
      } catch (Exception e) {
        Log.w(TAG, "set_client_info HTTP: " + e.getMessage());
      }
    }
    startKeepAlive();
    try {
      refreshStatusFromHttp();
    } catch (Exception e) {
      if (requiresWifiControl) {
        legacyHttpReady = false;
        throw e;
      }
      Log.w(TAG, "status inicial: " + e.getMessage());
    }
    if (requiresWifiControl && !isInsta360Session && cachedWifiSsid != null && !cachedWifiSsid.trim().isEmpty()) {
      persistLegacyWifiCredentials();
      Log.i(TAG, "Credenciales WiFi HERO4 guardadas (clave verificada=" + legacyWifiPasswordKnown + ").");
    }
    GoProRideForegroundService.start(appContext);
    publishRideNotification();
  }

  @SuppressLint("MissingPermission")
  public BleDevice connect(String address) throws Exception {
    ConnectPrep prep = connectBleAndEnableAp(address);
    finishWifiAndHttp(prep.wifiSsid, prep.wifiPassword);
    return prep.device;
  }

  /** Credenciales AP cacheadas (para diálogo Wi‑Fi al descargar). */
  public String[] getCachedWifiCredentials() {
    return new String[] {
      cachedWifiSsid != null ? cachedWifiSsid : "",
      cachedWifiPassword != null ? cachedWifiPassword : ""
    };
  }

  public boolean hasKnownLegacyWifiCredentials() {
    return legacyWifiPasswordKnown
        && cachedWifiSsid != null
        && !cachedWifiSsid.trim().isEmpty()
        && cachedWifiPassword != null
        && cachedWifiPassword.length() >= 8;
  }

  private void persistLegacyWifiCredentials() {
    if (cachedWifiSsid == null || cachedWifiSsid.trim().isEmpty()) return;
    SharedPreferences.Editor editor = legacyWifiPrefs.edit().putString("ssid", cachedWifiSsid.trim());
    if (legacyWifiPasswordKnown
        && cachedWifiPassword != null
        && cachedWifiPassword.length() >= 8) {
      editor.putString("password", cachedWifiPassword);
    } else {
      editor.remove("password");
    }
    editor.apply();
  }

  public void clearLegacyWifiCredentials() {
    legacyWifiPrefs.edit().clear().apply();
    cachedWifiSsid = "";
    cachedWifiPassword = "";
    legacyWifiPasswordKnown = false;
  }

  public boolean isWifiBound() {
    return goproNetwork != null;
  }

  public boolean isBleConnected() {
    return gatt != null && connectedDevice != null;
  }

  /**
   * Tras descargar clips: en HERO9+ con BLE activo suelta el Wi‑Fi del teléfono y apaga el AP de la
   * cámara. En HERO4 Session o Insta360 (donde el control es por Wi‑Fi), mantiene la red Wi‑Fi activa.
   */
  public void releaseMediaWifi() {
    if (requiresWifiControl || gatt == null) {
      publishRideNotification();
      return;
    }
    keepAliveOn.set(false);
    ConnectivityManager cm =
        (ConnectivityManager) appContext.getSystemService(Context.CONNECTIVITY_SERVICE);
    if (cm != null && wifiCallback != null) {
      try {
        cm.unregisterNetworkCallback(wifiCallback);
      } catch (Exception ignored) {
      }
    }
    wifiCallback = null;
    goproNetwork = null;
    restoreAppTrafficToDefault();
    try {
      if (gatt != null && hasBleCommandChar) writeCmd(AP_DISABLE);
    } catch (Exception e) {
      Log.w(TAG, "AP disable tras media: " + e.getMessage());
    }
    publishRideNotification();
  }

  /**
   * Asegura AP + credenciales antes del diálogo Wi‑Fi (descarga / galería).
   * No une la red del teléfono; eso lo hace {@link #finishWifiAndHttp}.
   */
  public String[] prepareWifiCredentialsForMedia() throws Exception {
    if (gatt == null) {
      if (cachedWifiSsid != null && !cachedWifiSsid.trim().isEmpty()) {
        String pass =
            (cachedWifiPassword != null && cachedWifiPassword.length() >= 8)
                ? cachedWifiPassword
                : (isInsta360Session ? "88888888" : "goprohero");
        return new String[] {cachedWifiSsid.trim(), pass};
      }
      throw new Exception("Sin conexión con la cámara. Conéctala de nuevo.");
    }
    if (cachedWifiSsid == null
        || cachedWifiSsid.trim().isEmpty()
        || cachedWifiPassword == null
        || cachedWifiPassword.length() < 8) {
      if (hasBleCommandChar) {
        try {
          writeCmd(AP_ENABLE);
        } catch (Exception e) {
          Log.w(TAG, "AP_ENABLE media: " + e.getMessage());
        }
      }
      try {
        BluetoothGattCharacteristic sw = findChar(UUID_WIFI_AP_SWITCH);
        if (sw != null && gatt != null) {
          sw.setWriteType(BluetoothGattCharacteristic.WRITE_TYPE_DEFAULT);
          sw.setValue(new byte[] {0x01});
          awaitOp(() -> gatt.writeCharacteristic(sw), 5_000, "wifi-switch-media");
        }
      } catch (Exception ignored) {
      }
      Thread.sleep(2000);
      String[] wifi = readWifiApCredentials();
      if (wifi[0] == null || wifi[0].trim().isEmpty()) {
        throw new Exception("SSID Wi‑Fi vacío. Reinicia la cámara y vuelve a emparejar.");
      }
      if (wifi[1] == null || wifi[1].length() < 8) {
        wifi[1] = "goprohero";
      }
      cachedWifiSsid = wifi[0].trim();
      cachedWifiPassword = wifi[1];
      lastWifiSsid = cachedWifiSsid;
    } else {
      try {
        if (hasBleCommandChar) writeCmd(AP_ENABLE);
        Thread.sleep(800);
      } catch (Exception e) {
        Log.w(TAG, "AP enable (media): " + e.getMessage());
      }
    }
    return getCachedWifiCredentials();
  }

  /** Sincroniza obturador en hilo nativo (sigue con pantalla apagada). */
  public void syncRidePhase(
      boolean gpsRecording, boolean gpsPaused, boolean startGateCrossed, boolean hasPublishedGates) {
    rideGpsRecording = gpsRecording;
    rideGpsPaused = gpsPaused;
    rideStartGateCrossed = startGateCrossed;
    rideHasPublishedGates = hasPublishedGates;
    publishRideNotification();
    gattHandler.post(this::nativeSyncShutter);
  }

  private boolean shouldShutterBeActive() {
    if (!rideGpsRecording || rideGpsPaused) return false;
    if (rideHasPublishedGates) return rideStartGateCrossed;
    return true;
  }

  private void nativeSyncShutter() {
    if (gatt == null && goproNetwork == null) return;
    boolean want = shouldShutterBeActive();
    // No reenviar REC/STOP si la cámara ya está en el estado real pedido.
    if (want && lastEncoding) {
      shutterDesired = true;
      return;
    }
    if (!want && !lastEncoding) {
      shutterDesired = false;
      return;
    }
    if (want == shutterDesired) return;
    if (!shutterSyncInFlight.compareAndSet(false, true)) return;
    try {
      if (want) {
        startShutter();
      } else {
        stopShutter();
      }
      shutterDesired = want;
    } catch (Exception e) {
      Log.w(TAG, "nativeSyncShutter: " + e.getMessage());
    } finally {
      shutterSyncInFlight.set(false);
    }
  }

  @SuppressLint("MissingPermission")
  private void waitForBond(BluetoothDevice device, long timeoutMs) throws Exception {
    if (device.getBondState() == BluetoothDevice.BOND_BONDED) return;
    Log.i(TAG, "Bond start: " + device.getName() + " [" + device.getAddress() + "]");
    CountDownLatch bonded = new CountDownLatch(1);
    BroadcastReceiver rx =
        new BroadcastReceiver() {
          @Override
          public void onReceive(Context context, Intent intent) {
            if (!BluetoothDevice.ACTION_BOND_STATE_CHANGED.equals(intent.getAction())) return;
            BluetoothDevice d = intent.getParcelableExtra(BluetoothDevice.EXTRA_DEVICE);
            if (d == null || !d.getAddress().equals(device.getAddress())) return;
            int st = intent.getIntExtra(BluetoothDevice.EXTRA_BOND_STATE, BluetoothDevice.BOND_NONE);
            Log.i(TAG, "Bond state: " + st + " [" + device.getAddress() + "]");
            if (st == BluetoothDevice.BOND_BONDED) bonded.countDown();
          }
        };
    if (Build.VERSION.SDK_INT >= 33) {
      appContext.registerReceiver(
          rx,
          new IntentFilter(BluetoothDevice.ACTION_BOND_STATE_CHANGED),
          Context.RECEIVER_EXPORTED);
    } else {
      appContext.registerReceiver(rx, new IntentFilter(BluetoothDevice.ACTION_BOND_STATE_CHANGED));
    }
    try {
      boolean started = device.createBond();
      Log.i(TAG, "createBond result=" + started + " [" + device.getAddress() + "]");
      if (!started && device.getBondState() != BluetoothDevice.BOND_BONDED) {
        throw new Exception("Android no pudo iniciar el emparejamiento Bluetooth.");
      }
      if (!bonded.await(timeoutMs, TimeUnit.MILLISECONDS)) {
        Log.w(TAG, "Bond timeout [" + device.getAddress() + "]");
      }
    } finally {
      try {
        appContext.unregisterReceiver(rx);
      } catch (Exception ignored) {
      }
    }
  }

  public void startShutter() throws Exception {
    Exception bleErr = null;
    if (gatt != null && hasBleCommandChar && !requiresWifiControl) {
      try {
        writeCmd(SHUTTER_START);
        if (goproNetwork == null || httpMode == HTTP_MODE_OPENGOPRO) {
          shutterDesired = true;
          emitEncoding(true);
          return;
        }
      } catch (Exception e) {
        bleErr = e;
        Log.w(TAG, "shutter BLE start: " + e.getMessage());
      }
    }
    if (goproNetwork != null) {
      if (httpMode == HTTP_MODE_INSTA360_OSC || isInsta360Session) {
        try {
          httpPostJson("/osc/commands/execute", "{\"name\":\"camera.startCapture\"}");
        } catch (Exception e) {
          httpPostJson("/osc/commands/execute", "{\"name\":\"camera._startRecording\"}");
        }
        shutterDesired = true;
        emitEncoding(true);
        return;
      }
      if (httpMode == HTTP_MODE_LEGACY_GPCONTROL) {
        wakeUpLegacyGoPro();
        httpGet("/gp/gpControl/command/shutter?p=1");
        shutterDesired = true;
        emitEncoding(true);
        return;
      }
      try {
        httpGet("/gopro/camera/shutter/start");
      } catch (Exception e) {
        wakeUpLegacyGoPro();
        httpGet("/gp/gpControl/command/shutter?p=1");
        httpMode = HTTP_MODE_LEGACY_GPCONTROL;
      }
      shutterDesired = true;
      emitEncoding(true);
      return;
    }
    throw bleErr != null
        ? bleErr
        : new Exception("Sin conexión con la cámara para iniciar grabación.");
  }

  public void stopShutter() throws Exception {
    Exception last = null;
    try {
      if (gatt != null && hasBleCommandChar && !requiresWifiControl) {
        try {
          writeCmd(SHUTTER_STOP);
          if (goproNetwork == null || httpMode == HTTP_MODE_OPENGOPRO) {
            shutterDesired = false;
            return;
          }
        } catch (Exception e) {
          last = e;
          Log.w(TAG, "shutter BLE stop: " + e.getMessage());
        }
      }
      if (goproNetwork != null) {
        if (httpMode == HTTP_MODE_INSTA360_OSC || isInsta360Session) {
          try {
            httpPostJson("/osc/commands/execute", "{\"name\":\"camera.stopCapture\"}");
          } catch (Exception e) {
            httpPostJson("/osc/commands/execute", "{\"name\":\"camera._stopRecording\"}");
          }
          shutterDesired = false;
          return;
        }
        if (httpMode == HTTP_MODE_LEGACY_GPCONTROL) {
          httpGet("/gp/gpControl/command/shutter?p=0");
          shutterDesired = false;
          return;
        }
        try {
          httpGet("/gopro/camera/shutter/stop");
        } catch (Exception e) {
          httpGet("/gp/gpControl/command/shutter?p=0");
          httpMode = HTTP_MODE_LEGACY_GPCONTROL;
        }
        shutterDesired = false;
        return;
      }
      if (last != null) throw last;
    } finally {
      emitEncoding(false);
    }
  }

  private JSONObject fetchMediaListJson() throws Exception {
    if (httpMode == HTTP_MODE_INSTA360_OSC || isInsta360Session) {
      String raw =
          httpPostJson(
              "/osc/commands/execute",
              "{\"name\":\"camera.listFiles\",\"parameters\":{\"fileType\":\"video\",\"entryCount\":50,\"maxThumbSize\":0}}");
      JSONObject root = new JSONObject(raw);
      JSONObject results = root.optJSONObject("results");
      JSONArray entries = results != null ? results.optJSONArray("entries") : null;
      JSONArray fs = new JSONArray();
      if (entries != null) {
        for (int i = 0; i < entries.length(); i++) {
          JSONObject e = entries.optJSONObject(i);
          if (e == null) continue;
          JSONObject item = new JSONObject();
          String fileUrl = e.optString("fileUrl", e.optString("uri", ""));
          String name = e.optString("name", "");
          if (name.isEmpty() && !fileUrl.isEmpty()) {
            name = fileUrl.contains("/") ? fileUrl.substring(fileUrl.lastIndexOf('/') + 1) : fileUrl;
          }
          item.put("n", !fileUrl.isEmpty() ? fileUrl : name);
          item.put("s", e.optLong("size", 0));
          item.put("mod", System.currentTimeMillis() / 1000L);
          fs.put(item);
        }
      }
      JSONObject dir = new JSONObject();
      dir.put("d", "INSTA360");
      dir.put("fs", fs);
      JSONArray media = new JSONArray();
      media.put(dir);
      JSONObject out = new JSONObject();
      out.put("media", media);
      return out;
    }

    String[] urls =
        httpMode == HTTP_MODE_LEGACY_GPCONTROL
            ? new String[] {
              GOPRO_HOST_8080 + "/gp/gpMediaList",
              GOPRO_HOST_80 + "/gp/gpMediaList",
              httpBase + "/gopro/media/list"
            }
            : new String[] {
              httpBase + "/gopro/media/list",
              GOPRO_HOST_8080 + "/gp/gpMediaList",
              GOPRO_HOST_80 + "/gp/gpMediaList"
            };
    Exception last = null;
    for (String fullUrl : urls) {
      try {
        return new JSONObject(httpGetFullUrl(fullUrl));
      } catch (Exception e) {
        last = e;
      }
    }
    throw last != null ? last : new Exception("No se pudo obtener la lista de vídeos de la cámara.");
  }

  /** Lista vídeos de la SD (más recientes primero). */
  public List<MediaItem> listCameraMedia() throws Exception {
    if (goproNetwork == null) throw new Exception("La cámara no está en Wi‑Fi. Conéctala de nuevo.");
    waitUntilMediaReady(45_000);
    JSONObject list = fetchMediaListJson();
    List<JSONObject> clips = flattenMedia(list);
    List<MediaItem> out = new ArrayList<>();
    for (JSONObject f : clips) {
      String n = f.optString("n", "");
      String upper = n.toUpperCase(Locale.US);
      if (!upper.endsWith(".MP4") && !upper.endsWith(".INSV") && !upper.endsWith(".MOV")) continue;
      String folder = f.optString("d", "100GOPRO");
      String name = n.contains("/") ? n.substring(n.lastIndexOf('/') + 1) : n;
      String rel = n.contains("/") ? n.replace('\\', '/') : (folder + "/" + name);
      long size = 0;
      try {
        if (f.has("s")) size = Long.parseLong(String.valueOf(f.get("s")));
      } catch (Exception ignored) {
      }
      long cre = parseMediaTs(f);
      long mod = cre;
      try {
        if (f.has("mod")) {
          long v = Long.parseLong(String.valueOf(f.get("mod")));
          if (v > 10_000_000_000L) v = v / 1000L;
          if (v > 1_000_000_000L) mod = v * 1000L;
        }
      } catch (Exception ignored) {
      }
      out.add(new MediaItem(rel, name, folder, size, cre, mod));
    }
    out.sort((a, b) -> Long.compare(b.modifiedAtMs, a.modifiedAtMs));
    return out;
  }

  /** Descarga un archivo concreto (ruta relativa tipo 100GOPRO/GX01….MP4). */
  public DownloadedClip downloadMediaByPath(String relativePath) throws Exception {
    if (goproNetwork == null) throw new Exception("La cámara no está en Wi‑Fi. Conéctala de nuevo.");
    if (relativePath == null || relativePath.trim().isEmpty()) {
      throw new Exception("Falta la ruta del vídeo.");
    }
    waitUntilMediaReady(45_000);
    String rel = relativePath.trim().replace('\\', '/');
    if (!rel.startsWith("http://") && !rel.startsWith("https://")) {
      while (rel.startsWith("/")) rel = rel.substring(1);
    }
    File dir = new File(appContext.getFilesDir(), "patt-videos");
    if (!dir.exists() && !dir.mkdirs()) {
      throw new Exception("No se pudo crear la carpeta de vídeos.");
    }
    String localName = rel.contains("/") ? rel.substring(rel.lastIndexOf('/') + 1) : rel;
    File dest = new File(dir, System.currentTimeMillis() + "-" + localName);
    downloadMediaFile(rel, dest);
    return new DownloadedClip(dest.getAbsolutePath(), dest.getName(), dest.length());
  }

  public List<DownloadedClip> downloadRideClips(long sinceEpochMs, long untilEpochMs)
      throws Exception {
    if (goproNetwork == null) throw new Exception("La cámara no está en Wi‑Fi. Conéctala de nuevo.");
    waitUntilMediaReady(45_000);
    JSONObject list = fetchMediaListJson();
    List<JSONObject> clips = flattenMedia(list);
    long from = sinceEpochMs > 0 ? sinceEpochMs - 45_000L : 0L;
    long to = untilEpochMs > 0 ? untilEpochMs + 120_000L : System.currentTimeMillis() + 120_000L;

    List<JSONObject> matched = new ArrayList<>();
    for (JSONObject f : clips) {
      String n = f.optString("n", "");
      String upper = n.toUpperCase(Locale.US);
      if (!upper.endsWith(".MP4") && !upper.endsWith(".INSV") && !upper.endsWith(".MOV")) continue;
      long ts = parseMediaTs(f);
      if (ts == 0 || (ts >= from && ts <= to)) matched.add(f);
    }
    if (matched.isEmpty() && httpMode == HTTP_MODE_OPENGOPRO) {
      // Preferir last_captured si el filtro temporal no encontró nada.
      try {
        JSONObject last = new JSONObject(httpGet("/gopro/media/last_captured"));
        String folder = last.optString("folder", last.optString("d", "100GOPRO"));
        String name = last.optString("file", last.optString("n", ""));
        if (!name.isEmpty()) {
          JSONObject syn = new JSONObject();
          syn.put("d", folder);
          syn.put("n", name.contains("/") ? name.substring(name.lastIndexOf('/') + 1) : name);
          matched.add(syn);
        }
      } catch (Exception e) {
        Log.w(TAG, "last_captured: " + e.getMessage());
      }
    }
    if (matched.isEmpty()) {
      JSONObject latest = null;
      long best = -1;
      for (JSONObject f : clips) {
        String upper = f.optString("n", "").toUpperCase(Locale.US);
        if (!upper.endsWith(".MP4") && !upper.endsWith(".INSV") && !upper.endsWith(".MOV")) continue;
        long ts = parseMediaTs(f);
        if (ts >= best) {
          best = ts;
          latest = f;
        }
      }
      if (latest != null) matched.add(latest);
    }

    List<DownloadedClip> out = new ArrayList<>();
    for (JSONObject f : matched) {
      String folder = f.optString("d", "100GOPRO");
      String name = f.optString("n");
      if (name == null || name.isEmpty()) continue;
      String rel =
          (name.startsWith("http://") || name.startsWith("https://") || name.contains("/"))
              ? name.replace('\\', '/')
              : (folder + "/" + name);
      out.add(downloadMediaByPath(rel));
    }
    if (out.isEmpty()) {
      throw new Exception("No hay vídeos para descargar en la cámara (¿microSD insertada?).");
    }
    return out;
  }

  /** Espera a que deje de grabar / procesar antes de listar/descargar media. */
  private void waitUntilMediaReady(long timeoutMs) throws Exception {
    long deadline = System.currentTimeMillis() + timeoutMs;
    Exception last = null;
    while (System.currentTimeMillis() < deadline) {
      try {
        refreshStatusFromHttp();
        if (!lastEncoding && !lastBusy) return;
        Log.i(TAG, "Esperando media ready encoding=" + lastEncoding + " busy=" + lastBusy);
      } catch (Exception e) {
        last = e;
      }
      Thread.sleep(1500);
    }
    if (lastEncoding || lastBusy) {
      throw new Exception(
          "La cámara sigue ocupada/grabando. Pulsa Stop en la cámara y reintenta la descarga.");
    }
    if (last != null) throw last;
  }

  /** SDK oficial y HERO4 Session: GET /videos/DCIM/{folder}/{file} (puerto 8080 o 80). */
  private void downloadMediaFile(String relativePath, File dest) throws Exception {
    if (relativePath.startsWith("http://") || relativePath.startsWith("https://")) {
      httpBodyFullUrl(relativePath, "GET", null, true, dest);
      if (dest.length() > 0) return;
      throw new Exception("Descarga vacía: " + relativePath);
    }
    String rel = relativePath.replace('\\', '/');
    while (rel.startsWith("/")) rel = rel.substring(1);
    String encoded =
        URLEncoder.encode(rel, StandardCharsets.UTF_8.name())
            .replace("+", "%20")
            .replace("%2F", "/")
            .replace("%2f", "/");
    Exception last = null;
    String[] candidates =
        new String[] {
          httpBase + "/videos/DCIM/" + encoded,
          GOPRO_HOST_8080 + "/videos/DCIM/" + encoded,
          GOPRO_HOST_80 + "/videos/DCIM/" + encoded,
          httpBase + "/gopro/media/download?path=" + encoded,
        };
    for (String fullUrl : candidates) {
      try {
        httpBodyFullUrl(fullUrl, "GET", null, true, dest);
        if (dest.length() > 0) return;
        last = new Exception("Descarga vacía: " + fullUrl);
      } catch (Exception e) {
        last = e;
        Log.w(TAG, "download fail " + fullUrl + ": " + e.getMessage());
      }
    }
    throw last != null ? last : new Exception("No se pudo descargar " + relativePath);
  }

  public void disconnect() {
    try {
      try {
        stopShutter();
      } catch (Exception ignored) {
      }
      try {
        if (gatt != null && hasBleCommandChar) writeCmd(AP_DISABLE);
      } catch (Exception ignored) {
      }
    } catch (Exception ignored) {
    }
    disconnectQuiet();
  }

  @SuppressLint("MissingPermission")
  private void disconnectQuiet() {
    restoreAppTrafficToDefault();
    stopKeepAlive();
    GoProRideForegroundService.stop(appContext);
    rideGpsRecording = false;
    rideGpsPaused = false;
    rideStartGateCrossed = false;
    rideHasPublishedGates = false;
    shutterDesired = false;
    ConnectivityManager cm =
        (ConnectivityManager) appContext.getSystemService(Context.CONNECTIVITY_SERVICE);
    if (cm != null && wifiCallback != null) {
      try {
        cm.unregisterNetworkCallback(wifiCallback);
      } catch (Exception ignored) {
      }
    }
    wifiCallback = null;
    goproNetwork = null;
    if (gatt != null) {
      try {
        gatt.disconnect();
      } catch (Exception ignored) {
      }
      try {
        gatt.close();
      } catch (Exception ignored) {
      }
    }
    gatt = null;
    connectedDevice = null;
    connectedIdOverride = "";
    hasBleCommandChar = false;
    requiresWifiControl = false;
    isInsta360Session = false;
    lastEncoding = false;
    lastBatteryPercent = -1;
    lastBusy = false;
    lastWifiSsid = "";
    cachedWifiSsid = "";
    cachedWifiPassword = "";
    legacyWifiPasswordKnown = false;
    pendingPairingPin = "";
    legacyFirmwareVersion = "";
    legacyStatusJson = "";
    legacyPairEndpoint = "";
    legacyCameraKey = "";
    legacyHttpReady = false;
  }

  private void emitEncoding(boolean active) {
    if (lastEncoding == active) return;
    Log.d(TAG, "emitEncoding " + active + " ride=" + rideGpsRecording + " paused=" + rideGpsPaused);
    lastEncoding = active;
    EncodingListener l = encodingListener;
    if (l != null) l.onEncoding(active);
    publishRideNotification();
  }

  private void parseEncodingNotify(byte[] value) {
    if (value == null || value.length < 3) return;
    for (int i = 0; i < value.length - 2; i++) {
      int id = value[i] & 0xFF;
      // BLE Status ID 10 (0x0A) = encoding; HERO4/5/7 también usan 8 (0x08).
      if ((id == 0x0A || id == 0x08) && (value[i + 1] & 0xFF) == 0x01) {
        emitEncoding((value[i + 2] & 0xFF) != 0);
        return;
      }
    }
  }

  @SuppressLint("MissingPermission")
  private BluetoothGattService requireOpenGoProService(BluetoothGatt g) throws Exception {
    if (g == null) throw new Exception("GATT cerrado.");
    BluetoothGattService svc = g.getService(SERVICE_UUID);
    if (svc == null) svc = g.getService(WIFI_AP_SERVICE_UUID);
    if (svc == null) svc = g.getService(SCAN_SERVICE_UUID);
    if (svc == null) svc = g.getService(FEA5_SERVICE_UUID);
    if (svc == null) {
      StringBuilder seen = new StringBuilder();
      List<BluetoothGattService> all = g.getServices();
      if (all != null) {
        for (BluetoothGattService s : all) {
          if (seen.length() > 0) seen.append(", ");
          seen.append(s.getUuid());
          if (s.getCharacteristic(UUID_SSID) != null
              || s.getCharacteristic(UUID_CMD_REQ) != null
              || s.getUuid().toString().toLowerCase(Locale.US).startsWith("b5f9")) {
            svc = s;
          }
        }
      }
      Log.w(TAG, "Servicios GATT: " + seen);
    }
    if (svc == null) {
      throw new Exception("No aparece el servicio BLE de la cámara." + QUIK_HINT);
    }
    return svc;
  }

  /** Busca la característica en WiFi-AP, Control y el resto de servicios. */
  @SuppressLint("MissingPermission")
  private BluetoothGattCharacteristic findChar(UUID charUuid) {
    BluetoothGatt g = gatt;
    if (g == null) return null;
    UUID[] preferred = {WIFI_AP_SERVICE_UUID, SERVICE_UUID, SCAN_SERVICE_UUID, FEA5_SERVICE_UUID};
    for (UUID svcUuid : preferred) {
      BluetoothGattService svc = g.getService(svcUuid);
      if (svc == null) continue;
      BluetoothGattCharacteristic c = svc.getCharacteristic(charUuid);
      if (c != null) return c;
    }
    List<BluetoothGattService> all = g.getServices();
    if (all == null) return null;
    for (BluetoothGattService svc : all) {
      BluetoothGattCharacteristic c = svc.getCharacteristic(charUuid);
      if (c != null) return c;
    }
    return null;
  }

  @SuppressLint("MissingPermission")
  private BluetoothGattCharacteristic requireChar(UUID charUuid) throws Exception {
    BluetoothGattCharacteristic c = findChar(charUuid);
    if (c == null) {
      throw new Exception(
          "Característica BLE ausente (" + charUuid + ")." + QUIK_HINT);
    }
    return c;
  }

  /** Lee SSID/password del servicio WiFi AP (con fallback por si el firmware los tiene cruzados). */
  private String[] readWifiApCredentials() throws Exception {
    String a = readUtf8(UUID_SSID);
    String b = readUtf8(UUID_PASSWORD);
    if (a.isEmpty() && b.isEmpty()) {
      throw new Exception("La GoPro no entregó SSID/contraseña Wi‑Fi por BLE." + QUIK_HINT);
    }
    if (looksLikeWifiSsid(b) && !looksLikeWifiSsid(a)) {
      Log.w(TAG, "SSID/password parecen invertidos; se intercambian.");
      return new String[] {b, a};
    }
    return new String[] {a, b};
  }

  private static boolean looksLikeWifiSsid(String s) {
    if (s == null || s.isEmpty()) return false;
    String u = s.toUpperCase(Locale.US);
    return u.startsWith("GP")
        || u.contains("GOPRO")
        || u.startsWith("HERO")
        || u.contains("SESSION")
        || u.contains("BLACK DE")
        || (u.contains(" ") && u.length() >= 8);
  }

  @SuppressLint("MissingPermission")
  private void enableNotify(UUID charUuid) throws Exception {
    BluetoothGatt g = gatt;
    if (g == null) throw new Exception("GATT cerrado.");
    BluetoothGattCharacteristic c = requireChar(charUuid);
    g.setCharacteristicNotification(c, true);
    BluetoothGattDescriptor d = c.getDescriptor(CCCD);
    if (d == null) {
      Log.w(TAG, "Sin CCCD para " + charUuid);
      return;
    }
    d.setValue(BluetoothGattDescriptor.ENABLE_NOTIFICATION_VALUE);
    awaitOp(() -> g.writeDescriptor(d), 8_000, "notify");
  }

  @SuppressLint("MissingPermission")
  private String readUtf8(UUID charUuid) throws Exception {
    BluetoothGatt g = gatt;
    BluetoothGattCharacteristic c = requireChar(charUuid);
    opReadValue = null;
    awaitOp(() -> g.readCharacteristic(c), 8_000, "read");
    if (opReadValue == null) return "";
    int end = opReadValue.length;
    while (end > 0 && opReadValue[end - 1] == 0) end--;
    return new String(opReadValue, 0, end, StandardCharsets.UTF_8).trim();
  }

  @SuppressLint("MissingPermission")
  private void writeQuery(byte[] payload) throws Exception {
    BluetoothGatt g = gatt;
    BluetoothGattCharacteristic c = requireChar(UUID_QUERY_REQ);
    c.setWriteType(BluetoothGattCharacteristic.WRITE_TYPE_DEFAULT);
    c.setValue(payload);
    awaitOp(() -> g.writeCharacteristic(c), 8_000, "query");
  }

  @SuppressLint("MissingPermission")
  private void writeCmd(byte[] payload) throws Exception {
    BluetoothGatt g = gatt;
    BluetoothGattCharacteristic c = requireChar(UUID_CMD_REQ);
    c.setWriteType(BluetoothGattCharacteristic.WRITE_TYPE_DEFAULT);
    c.setValue(payload);
    awaitOp(() -> g.writeCharacteristic(c), 8_000, "cmd");
  }

  private void awaitOp(Runnable start, long timeoutMs, String label) throws Exception {
    opError = null;
    opLatch = new CountDownLatch(1);
    start.run();
    if (!opLatch.await(timeoutMs, TimeUnit.MILLISECONDS)) {
      throw new Exception("Tiempo agotado BLE (" + label + ").");
    }
    if (opError != null) throw opError;
  }

  private void finishOp() {
    CountDownLatch l = opLatch;
    if (l != null) l.countDown();
  }

  private void joinWifiAp(String ssid, String password) throws Exception {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q) {
      throw new Exception("Unirse al WiFi de la cámara requiere Android 10 o superior.");
    }
    if (ssid == null || ssid.trim().isEmpty()) {
      throw new Exception(
           "SSID Wi‑Fi vacío (match-none). Reinicia la cámara y vuelve a conectar.");
    }
    String ssidClean = ssid.trim();
    String passClean = password != null ? password : "";
    Exception last = null;
    for (int attempt = 1; attempt <= 3; attempt++) {
      try {
        joinWifiApOnce(ssidClean, passClean, attempt);
        return;
      } catch (Exception e) {
        last = e;
        Log.w(TAG, "joinWifi attempt " + attempt + ": " + e.getMessage());
        Thread.sleep(1200L * attempt);
      }
    }
    throw last != null
        ? last
        : new Exception("No se pudo unir al WiFi \"" + ssidClean + "\".");
  }

  private void joinWifiApOnce(String ssidClean, String passClean, int attempt) throws Exception {
    ConnectivityManager cm =
        (ConnectivityManager) appContext.getSystemService(Context.CONNECTIVITY_SERVICE);
    if (cm == null) throw new Exception("Sin ConnectivityManager.");

    WifiNetworkSpecifier.Builder specBuilder = new WifiNetworkSpecifier.Builder().setSsid(ssidClean);
    if (passClean != null && passClean.length() >= 8) {
      specBuilder.setWpa2Passphrase(passClean);
    }
    WifiNetworkSpecifier spec = specBuilder.build();
    NetworkRequest req =
        new NetworkRequest.Builder()
            .addTransportType(NetworkCapabilities.TRANSPORT_WIFI)
            .removeCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET)
            .setNetworkSpecifier(spec)
            .build();

    CountDownLatch joined = new CountDownLatch(1);
    Exception[] fail = new Exception[1];
    if (wifiCallback != null) {
      try {
        cm.unregisterNetworkCallback(wifiCallback);
      } catch (Exception ignored) {
      }
      wifiCallback = null;
      goproNetwork = null;
    }
    Handler mainHandler = new Handler(appContext.getMainLooper());
    wifiCallback =
        new ConnectivityManager.NetworkCallback() {
          @Override
          public void onAvailable(Network network) {
            goproNetwork = network;
            routeAppTrafficToCellular();
            joined.countDown();
          }

          @Override
          public void onUnavailable() {
            fail[0] =
                new Exception(
                    "No se pudo unir al WiFi \""
                        + ssidClean
                        + "\". Acepta el diálogo del sistema si aparece.");
            joined.countDown();
          }

          @Override
          public void onLost(Network network) {
            if (network.equals(goproNetwork)) {
              goproNetwork = null;
              restoreAppTrafficToDefault();
            }
          }
        };
    // Callbacks en el hilo principal: evita onUnavailable inmediato en algunos OEM.
    cm.requestNetwork(req, wifiCallback, mainHandler);
    if (!joined.await(40, TimeUnit.SECONDS)) {
      try {
        cm.unregisterNetworkCallback(wifiCallback);
      } catch (Exception ignored) {
      }
      wifiCallback = null;
      throw new Exception(
          "Tiempo agotado WiFi \""
              + ssidClean
              + "\" (intento "
              + attempt
              + "). Mantén la cámara cerca y acepta el diálogo de Android.");
    }
    if (fail[0] != null) {
      try {
        cm.unregisterNetworkCallback(wifiCallback);
      } catch (Exception ignored) {
      }
      wifiCallback = null;
      throw fail[0];
    }
    if (goproNetwork == null) throw new Exception("Sin red de cámara.");
  }

  /**
   * Envía Magic Packet UDP Wake-on-LAN a 10.5.5.9 y 10.5.5.255 (puerto 9), igual que el flujo
   * probado de HERO4 Session. El socket queda enlazado a la IP local del WiFi de la cámara.
   */
  private void wakeUpLegacyGoPro() {
    if (goproNetwork == null) return;
    try {
      List<String> macCandidates = new ArrayList<>();
      String arpMac = resolveCameraMacFromArp();
      if (arpMac != null) macCandidates.add(arpMac);
      if (connectedDevice != null && connectedDevice.getAddress() != null) {
        macCandidates.add(connectedDevice.getAddress());
      }
      if (lastWifiSsid != null && wifiBssidBySsid.containsKey(lastWifiSsid)) {
        macCandidates.add(wifiBssidBySsid.get(lastWifiSsid));
      }
      try {
        WifiManager wm =
            (WifiManager) appContext.getApplicationContext().getSystemService(Context.WIFI_SERVICE);
        if (wm != null && wm.getConnectionInfo() != null && wm.getConnectionInfo().getBSSID() != null) {
          macCandidates.add(wm.getConnectionInfo().getBSSID());
        }
      } catch (Exception ignored) {
      }

      byte[] macBytes = null;
      for (String candidate : macCandidates) {
        macBytes = parseMacBytes(candidate);
        if (macBytes != null) break;
      }
      if (macBytes == null) {
        Log.w(TAG, "WoL omitido: no hay MAC de cámara accesible.");
        return;
      }
      byte[] packet = new byte[6 + 16 * 6];
      for (int i = 0; i < 6; i++) packet[i] = (byte) 0xFF;
      for (int i = 0; i < 16; i++) {
        System.arraycopy(macBytes, 0, packet, 6 + i * 6, 6);
      }
      try (DatagramSocket socket = new DatagramSocket(null)) {
        socket.setBroadcast(true);
        InetAddress local = cameraLocalAddress();
        if (local != null) {
          try {
            socket.bind(new InetSocketAddress(local, 0));
          } catch (Exception e) {
            Log.w(TAG, "Bind UDP local: " + e.getMessage());
          }
        }
        socket.send(new DatagramPacket(packet, packet.length, InetAddress.getByName("10.5.5.9"), 9));
        socket.send(new DatagramPacket(packet, packet.length, InetAddress.getByName("10.5.5.255"), 9));
        Log.i(TAG, "WoL enviado a 10.5.5.9 y 10.5.5.255:9");
      }
    } catch (Exception e) {
      Log.w(TAG, "wakeUpLegacyGoPro: " + e.getMessage());
    }
  }

  private String resolveCameraMacFromArp() {
    try (BufferedReader reader =
        new BufferedReader(new InputStreamReader(new java.io.FileInputStream("/proc/net/arp")))) {
      String line;
      while ((line = reader.readLine()) != null) {
        String[] cols = line.trim().split("\\s+");
        if (cols.length >= 4 && "10.5.5.9".equals(cols[0]) && parseMacBytes(cols[3]) != null) {
          return cols[3];
        }
      }
    } catch (Exception ignored) {
    }
    return null;
  }

  private InetAddress cameraLocalAddress() {
    return cameraLocalAddress(goproNetwork);
  }

  private InetAddress cameraLocalAddress(Network network) {
    if (network == null) return null;
    try {
      ConnectivityManager cm =
          (ConnectivityManager) appContext.getSystemService(Context.CONNECTIVITY_SERVICE);
      LinkProperties lp = cm != null ? cm.getLinkProperties(network) : null;
      if (lp == null) return null;
      for (LinkAddress la : lp.getLinkAddresses()) {
        InetAddress addr = la.getAddress();
        if (addr == null || !(addr instanceof java.net.Inet4Address)) continue;
        String host = addr.getHostAddress();
        if (host == null) continue;
        if ((isInsta360Session && host.startsWith("192.168.42."))
            || (!isInsta360Session && host.startsWith("10.5.5."))) {
          return addr;
        }
      }
    } catch (Exception ignored) {
    }
    return null;
  }

  private static byte[] parseMacBytes(String mac) {
    if (mac == null) return null;
    String[] hex = mac.trim().split("[:-]");
    if (hex.length != 6) return null;
    byte[] out = new byte[6];
    try {
      for (int i = 0; i < 6; i++) {
        out[i] = (byte) Integer.parseInt(hex[i], 16);
      }
      return out;
    } catch (Exception e) {
      return null;
    }
  }

  /** Lee firmware y, solo si hay PIN, completa el protocolo WiFi documentado para HERO4. */
  private void completeLegacyPairing() throws Exception {
    try {
      String info = httpBodyFullUrl(GOPRO_HOST_80 + "/gp/gpControl", "GET", null, false, null);
      JSONObject root = new JSONObject(info);
      JSONObject infoObj = root.optJSONObject("info");
      if (infoObj != null) {
        legacyFirmwareVersion = infoObj.optString("firmware_version", "");
        String serial = infoObj.optString("serial_number", "");
        String apMac = infoObj.optString("ap_mac", "");
        String model = infoObj.optString("model_number", "");
        legacyCameraKey = !serial.isEmpty() ? serial : (!apMac.isEmpty() ? apMac : model);
        Log.i(TAG, "HERO4 firmware: " + legacyFirmwareVersion + " key=" + legacyCameraKey);
      }
    } catch (Exception e) {
      Log.w(TAG, "HERO4 gpControl previo al pairing: " + e.getMessage());
    }

    if (pendingPairingPin.length() >= 4) {
      legacyPairEndpoint = "";
      if (tryCompleteLegacyPairingWithGpControl()) return;
      String start = sendLegacyPairCommand("start");
      Log.i(TAG, "gpPair start response: " + start);
      try {
        JSONObject startJson = new JSONObject(start);
        String password = startJson.optString("password", "");
        if (password.length() >= 8) {
          cachedWifiPassword = password;
          legacyWifiPasswordKnown = true;
          Log.i(TAG, "Contraseña WiFi actualizada desde gpPair.");
        }
      } catch (Exception ignored) {
      }
      try {
        Thread.sleep(600);
      } catch (InterruptedException ignored) {
      }
      String finish = sendLegacyPairCommand("finish");
      Log.i(TAG, "gpPair finish response: " + finish);
      if (finish != null && finish.contains("{}")) {
        markLegacyCameraPaired();
      }
    }
  }

  private boolean isLegacyCameraPaired() {
    return legacyCameraKey != null
        && !legacyCameraKey.isEmpty()
        && legacyPairingPrefs.getBoolean("paired:" + legacyCameraKey, false);
  }

  private void markLegacyCameraPaired() {
    if (legacyCameraKey == null || legacyCameraKey.isEmpty()) return;
    legacyPairingPrefs.edit().putBoolean("paired:" + legacyCameraKey, true).apply();
    Log.i(TAG, "Pairing HERO4 guardado para " + legacyCameraKey);
  }

  /** Variante HTTP usada por HERO4/HERO5 para cerrar el pairing sin gpPair. */
  private boolean tryCompleteLegacyPairingWithGpControl() {
    String[] paths = {
      "/gp/gpControl/command/wireless/pair/complete?success=1&deviceName=BLU3",
      "/gp/gpControl/command/wireless/pair/complete?success=1"
    };
    Exception last = null;
    for (int attempt = 0; attempt < 4; attempt++) {
      for (String path : paths) {
        try {
          String response =
              httpBodyFullUrl(GOPRO_HOST_80 + path, "GET", null, false, null);
          Log.i(TAG, "wireless/pair/complete response: " + response);
          if (response != null && response.contains("{}")) return true;
        } catch (Exception e) {
          last = e;
          Log.w(TAG, "wireless/pair/complete: " + e.getMessage());
        }
      }
      try {
        Thread.sleep(400);
      } catch (InterruptedException ignored) {
      }
    }
    if (last != null) Log.w(TAG, "Pairing gpControl no completado: " + last.getMessage());
    return false;
  }

  /** Busca la variante HTTP de gpPair disponible en este firmware. */
  private String sendLegacyPairCommand(String command) throws Exception {
    String query = "?c=" + command + "&pin=" + pendingPairingPin + "&mode=0";
    Exception last = null;
    if (legacyPairEndpoint.isEmpty()) {
      String[] bases = {GOPRO_HOST_80, GOPRO_HOST_8080};
      String[] paths = {"/gpPair", "/gp/gpPair"};
      for (String base : bases) {
        for (String path : paths) {
          String endpoint = base + path;
          try {
            String response =
                httpBodyFullUrl(endpoint + query, "GET", null, false, null);
            legacyPairEndpoint = endpoint;
            Log.i(TAG, "gpPair endpoint HTTP: " + endpoint);
            return response;
          } catch (Exception e) {
            last = e;
            Log.w(TAG, "gpPair " + endpoint + ": " + e.getMessage());
          }
        }
      }
      legacyPairEndpoint = "https://10.5.5.9/gpPair";
    }
    try {
      return httpBodyFullUrl(legacyPairEndpoint + query, "GET", null, false, null);
    } catch (Exception e) {
      throw new Exception(
          "gpPair HTTP: " + (last != null ? last.getMessage() : e.getMessage())
              + " / HTTPS: " + e.getMessage());
    }
  }

  private String httpsGetInsecure(String fullUrl) throws Exception {
    return httpBodyFullUrl(fullUrl, "GET", null, false, null);
  }

  /** Completa el primer emparejamiento WiFi de HERO4 Session con el PIN mostrado por la cámara. */
  public void completePairingWithPin(String pin) throws Exception {
    if (goproNetwork == null) throw new Exception("Sin red WiFi de la GoPro Session.");
    String clean = pin != null ? pin.replaceAll("[^0-9]", "") : "";
    if (clean.length() < 4) throw new Exception("El PIN debe tener al menos 4 dígitos.");
    pendingPairingPin = clean;
    legacyHttpReady = false;
    if (cachedWifiSsid == null || cachedWifiSsid.trim().isEmpty()) {
      cachedWifiSsid = currentWifiSsid();
    }
    httpBase = GOPRO_HOST_80;
    httpMode = HTTP_MODE_LEGACY_GPCONTROL;
    try {
      completeLegacyPairing();
      waitForLegacyStatus(15_000);
      legacyHttpReady = true;
      refreshStatusFromHttp();
      persistLegacyWifiCredentials();
      startKeepAlive();
      GoProRideForegroundService.start(appContext);
      publishRideNotification();
    } finally {
      pendingPairingPin = "";
    }
  }

  /** Confirma una Session que ya está en CONTROL aunque no tenga registro local del pairing. */
  public void acceptLegacyCameraAsPaired() throws Exception {
    if (goproNetwork == null) throw new Exception("Sin red WiFi de la GoPro Session.");
    legacyHttpReady = false;
    if (cachedWifiSsid == null || cachedWifiSsid.trim().isEmpty()) {
      cachedWifiSsid = currentWifiSsid();
    }
    httpBase = GOPRO_HOST_80;
    httpMode = HTTP_MODE_LEGACY_GPCONTROL;
    waitForLegacyStatus(8_000, true);
    markLegacyCameraPaired();
    legacyHttpReady = true;
    refreshStatusFromHttp();
    persistLegacyWifiCredentials();
    startKeepAlive();
    GoProRideForegroundService.start(appContext);
    publishRideNotification();
  }

  private void probeHttp() throws Exception {
    legacyHttpReady = false;
    if (isInsta360Session || httpMode == HTTP_MODE_INSTA360_OSC) {
      httpBase = INSTA360_HOST_80;
      httpMode = HTTP_MODE_INSTA360_OSC;
      try {
        httpGet("/osc/info");
      } catch (Exception e) {
        httpPostJson("/osc/state", "{}");
      }
      legacyHttpReady = true;
      return;
    }

    wakeUpLegacyGoPro();

    if (requiresWifiControl) {
      // HERO4 Session / legacy: el endpoint canónico es HTTP 10.5.5.9 (sin :8080).
      httpBase = GOPRO_HOST_80;
      httpMode = HTTP_MODE_LEGACY_GPCONTROL;
      try {
        completeLegacyPairing();
        waitForLegacyStatus(15_000);
        legacyHttpReady = true;
        pendingPairingPin = "";
        Log.i(TAG, "Camera HTTP legacy verificada en " + httpBase);
        return;
      } catch (PairingPinRequiredException e) {
        throw e;
      } catch (Exception e) {
        legacyHttpReady = false;
        throw e;
      }
    }

    Exception last = null;
    try {
      httpBase = GOPRO_HOST_8080;
      httpGet("/gopro/camera/keep_alive");
      httpMode = HTTP_MODE_OPENGOPRO;
      return;
    } catch (Exception e) {
      last = e;
    }
    try {
      httpBase = GOPRO_HOST_80;
      httpGet("/gopro/camera/keep_alive");
      httpMode = HTTP_MODE_OPENGOPRO;
      return;
    } catch (Exception e) {
      last = e;
    }
    throw last != null ? last : new Exception("La cámara no respondió por HTTP.");
  }

  private void waitForLegacyStatus(long timeoutMs) throws Exception {
    waitForLegacyStatus(timeoutMs, false);
  }

  private void waitForLegacyStatus(long timeoutMs, boolean allowAlreadyPaired) throws Exception {
    long deadline = System.currentTimeMillis() + timeoutMs;
    Exception last = null;
    while (System.currentTimeMillis() < deadline) {
      try {
        String status = httpGet("/gp/gpControl/status");
        if (status != null && !status.trim().isEmpty()) {
          try {
            JSONObject root = new JSONObject(status);
            JSONObject st = root.optJSONObject("status");
            if (st != null) {
              legacyStatusJson = status;
              String firmware = legacyFirmwareVersion.toUpperCase(Locale.US);
              String name = connectedName != null ? connectedName.toUpperCase(Locale.US) : "";
              boolean isSession =
                  firmware.contains("HX") || name.contains("SESSION") || name.contains("6491");
              int clients = st.optInt("31", -1);
              Log.i(TAG, "HERO4 status clients=" + clients + " firmware=" + legacyFirmwareVersion);
              if (isSession
                  && clients == 0
                  && pendingPairingPin.isEmpty()
                  && !allowAlreadyPaired
                  && !isLegacyCameraPaired()) {
                throw new PairingPinRequiredException();
              }
              return;
            }
          } catch (org.json.JSONException ignored) {
            // Una página HTML/error no es estado de cámara: seguir reintentando.
          }
        }
      } catch (PairingPinRequiredException e) {
        throw e;
      } catch (Exception e) {
        last = e;
      }
      try {
        Thread.sleep(1000);
      } catch (InterruptedException ignored) {
      }
    }
    throw last != null ? last : new Exception("La GoPro Session no respondió tras el emparejamiento.");
  }

  private void startKeepAlive() {
    keepAliveOn.set(true);
    acquireRideWakeLock();
    gattHandler.post(
        new Runnable() {
          @Override
          public void run() {
            if (!keepAliveOn.get()) return;
            try {
              if (httpMode == HTTP_MODE_INSTA360_OSC || isInsta360Session) {
                httpPostJson("/osc/state", "{}");
              } else if (httpMode == HTTP_MODE_LEGACY_GPCONTROL) {
                wakeUpLegacyGoPro();
                httpGet("/gp/gpControl/status");
              } else {
                httpGet("/gopro/camera/keep_alive");
              }
            } catch (Exception e) {
              Log.w(TAG, "keep_alive: " + e.getMessage());
            }
            if (keepAliveOn.get()) gattHandler.postDelayed(this, 3000);
          }
        });
    gattHandler.removeCallbacks(statusPollRunnable);
    gattHandler.postDelayed(statusPollRunnable, 1800);
  }

  private void stopKeepAlive() {
    keepAliveOn.set(false);
    releaseRideWakeLock();
    gattHandler.removeCallbacks(statusPollRunnable);
    gattHandler.removeCallbacksAndMessages(null);
  }

  private void acquireRideWakeLock() {
    try {
      if (rideWakeLock != null && rideWakeLock.isHeld()) return;
      PowerManager pm = (PowerManager) appContext.getSystemService(Context.POWER_SERVICE);
      if (pm == null) return;
      rideWakeLock = pm.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "PATT::GoProRide");
      rideWakeLock.setReferenceCounted(false);
      rideWakeLock.acquire(4 * 60 * 60 * 1000L);
    } catch (Exception e) {
      Log.w(TAG, "wake_lock: " + e.getMessage());
    }
  }

  private void releaseRideWakeLock() {
    try {
      if (rideWakeLock != null && rideWakeLock.isHeld()) rideWakeLock.release();
    } catch (Exception ignored) {
    }
    rideWakeLock = null;
  }

  private String httpGet(String path) throws Exception {
    return httpBodyFullUrl(httpBase + path, "GET", null, false, null);
  }

  private String httpGetFullUrl(String fullUrl) throws Exception {
    return httpBodyFullUrl(fullUrl, "GET", null, false, null);
  }

  private String httpPostJson(String path, String jsonBody) throws Exception {
    return httpBodyFullUrl(httpBase + path, "POST", jsonBody, false, null);
  }

  private void downloadFile(String path, File dest) throws Exception {
    httpBodyFullUrl(httpBase + path, "GET", null, true, dest);
  }

  /** Reescribe un MP4 aplicando una rotación sin re-codificar (orientation hint). */
  public String rotateVideo(String inputPath, int degrees) throws Exception {
    if (inputPath == null || inputPath.trim().isEmpty()) {
      throw new Exception("Falta la ruta del vídeo.");
    }
    int normalized = ((degrees % 360) + 360) % 360;
    if (normalized % 90 != 0) throw new Exception("Rotación no válida.");

    File input = new File(inputPath.trim());
    if (!input.isFile()) throw new Exception("El vídeo no existe.");

    File output =
        new File(
            input.getParentFile(),
            "rotated_" + System.currentTimeMillis() + "_" + input.getName());
    if (output.getParentFile() != null) output.getParentFile().mkdirs();

    MediaExtractor extractor = new MediaExtractor();
    try {
      extractor.setDataSource(input.getAbsolutePath());
      int videoTrack = -1;
      int audioTrack = -1;
      for (int i = 0; i < extractor.getTrackCount(); i++) {
        MediaFormat format = extractor.getTrackFormat(i);
        String mime = format.getString(MediaFormat.KEY_MIME);
        if (mime == null) continue;
        if (mime.startsWith("video/") && videoTrack < 0) videoTrack = i;
        else if (mime.startsWith("audio/") && audioTrack < 0) audioTrack = i;
      }
      if (videoTrack < 0) throw new Exception("El vídeo no tiene pista de video.");

      MediaMuxer muxer = new MediaMuxer(output.getAbsolutePath(), MediaMuxer.OutputFormat.MUXER_OUTPUT_MPEG_4);
      muxer.setOrientationHint(normalized);
      int outVideo = muxer.addTrack(extractor.getTrackFormat(videoTrack));
      int outAudio = -1;
      if (audioTrack >= 0) {
        outAudio = muxer.addTrack(extractor.getTrackFormat(audioTrack));
      }
      muxer.start();

      ByteBuffer buffer = ByteBuffer.allocate(1024 * 1024);
      MediaCodec.BufferInfo info = new MediaCodec.BufferInfo();
      if (videoTrack >= 0) {
        extractor.selectTrack(videoTrack);
        copyTrack(extractor, outVideo, muxer, buffer, info);
        extractor.unselectTrack(videoTrack);
      }
      if (audioTrack >= 0) {
        extractor.selectTrack(audioTrack);
        copyTrack(extractor, outAudio, muxer, buffer, info);
        extractor.unselectTrack(audioTrack);
      }

      muxer.stop();
      muxer.release();
      if (output.length() <= 0) throw new Exception("No se pudo generar el vídeo rotado.");
      return output.getAbsolutePath();
    } finally {
      extractor.release();
    }
  }

  /** Re-codifica un MP4 aplicando rotación y filtros básicos con Media3 Transformer. */
  public String editVideo(
      String inputPath, int rotationDeg, float brightness, float contrast, float saturation)
      throws Exception {
    if (inputPath == null || inputPath.trim().isEmpty()) {
      throw new Exception("Falta la ruta del vídeo.");
    }
    File input = new File(inputPath.trim());
    if (!input.isFile()) throw new Exception("El vídeo no existe.");

    File output =
        new File(
            input.getParentFile(),
            "edited_" + System.currentTimeMillis() + "_" + input.getName());
    if (output.getParentFile() != null) output.getParentFile().mkdirs();

    final CountDownLatch latch = new CountDownLatch(1);
    final Exception[] error = new Exception[1];

    Runnable task =
        () -> {
          try {
            androidx.media3.common.MediaItem mediaItem = androidx.media3.common.MediaItem.fromUri(Uri.fromFile(input));
            java.util.List<Effect> effects = new java.util.ArrayList<>();
            int rotation = ((rotationDeg % 360) + 360) % 360;
            if (rotation != 0) {
              effects.add(
                  new ScaleAndRotateTransformation.Builder().setRotationDegrees(rotation).build());
            }
            if (Math.abs(brightness) > 0.001f) {
              effects.add(new Brightness(brightness));
            }
            if (Math.abs(contrast - 1f) > 0.001f) {
              effects.add(new Contrast(contrast));
            }
            if (Math.abs(saturation - 1f) > 0.001f) {
              effects.add(
                  new HslAdjustment.Builder().adjustSaturation(saturation - 1f).build());
            }
            androidx.media3.transformer.Effects editedEffects =
                new androidx.media3.transformer.Effects(
                    java.util.Collections.emptyList(), effects);
            EditedMediaItem edited =
                new EditedMediaItem.Builder(mediaItem).setEffects(editedEffects).build();

            Transformer transformer = new Transformer.Builder(appContext).build();
            transformer.addListener(
                new Transformer.Listener() {
                  @Override
                  public void onTransformationCompleted(androidx.media3.common.MediaItem mediaItem) {
                    latch.countDown();
                  }

                  @Override
                  public void onTransformationError(
                      androidx.media3.common.MediaItem mediaItem, androidx.media3.transformer.TransformationException exception) {
                    error[0] = exception;
                    latch.countDown();
                  }
                });
            transformer.start(edited, output.getAbsolutePath());
          } catch (Exception e) {
            error[0] = e;
            latch.countDown();
          }
        };

    new Handler(Looper.getMainLooper()).post(task);
    if (!latch.await(120, TimeUnit.SECONDS)) {
      throw new Exception("Tiempo agotado al editar el vídeo.");
    }
    if (error[0] != null) throw error[0];
    if (!output.isFile() || output.length() <= 0) {
      throw new Exception("No se pudo generar el vídeo editado.");
    }
    return output.getAbsolutePath();
  }

  /** Re-codifica a una copia ligera para compartir, manteniendo la mejor calidad razonable. */
  public String compressVideo(String inputPath, int maxDimension) throws Exception {
    if (inputPath == null || inputPath.trim().isEmpty()) {
      throw new Exception("Falta la ruta del vídeo.");
    }
    File input = new File(inputPath.trim());
    if (!input.isFile()) throw new Exception("El vídeo no existe.");

    int height = maxDimension > 0 ? maxDimension : 720;
    File output =
        new File(
            input.getParentFile(),
            "compressed_" + System.currentTimeMillis() + "_" + input.getName());
    if (output.getParentFile() != null) output.getParentFile().mkdirs();

    final CountDownLatch latch = new CountDownLatch(1);
    final Exception[] error = new Exception[1];

    Runnable task =
        () -> {
          try {
              androidx.media3.common.MediaItem mediaItem = androidx.media3.common.MediaItem.fromUri(Uri.fromFile(input));
            androidx.media3.transformer.TransformationRequest.Builder requestBuilder =
                new androidx.media3.transformer.TransformationRequest.Builder()
                    .setVideoMimeType("video/avc")
                    .setAudioMimeType("audio/mp4a-latm");
            try {
              java.lang.reflect.Method setResolution =
                  androidx.media3.transformer.TransformationRequest.Builder.class.getDeclaredMethod(
                      "setResolution", int.class);
              setResolution.setAccessible(true);
              setResolution.invoke(requestBuilder, height);
            } catch (Exception ignored) {
              Log.w(TAG, "No se pudo forzar altura de salida; se usará la del origen.");
            }
            androidx.media3.transformer.TransformationRequest request = requestBuilder.build();
            Transformer transformer =
                new Transformer.Builder(appContext).setTransformationRequest(request).build();
            transformer.addListener(
                new Transformer.Listener() {
                  @Override
                  public void onTransformationCompleted(androidx.media3.common.MediaItem mediaItem) {
                    latch.countDown();
                  }

                  @Override
                  public void onTransformationError(
                      androidx.media3.common.MediaItem mediaItem,
                      androidx.media3.transformer.TransformationException exception) {
                    error[0] = exception;
                    latch.countDown();
                  }
                });
            transformer.start(mediaItem, output.getAbsolutePath());
          } catch (Exception e) {
            error[0] = e;
            latch.countDown();
          }
        };

    new Handler(Looper.getMainLooper()).post(task);
    if (!latch.await(180, TimeUnit.SECONDS)) {
      throw new Exception("Tiempo agotado al comprimir el vídeo.");
    }
    if (error[0] != null) throw error[0];
    if (!output.isFile() || output.length() <= 0) {
      throw new Exception("No se pudo generar el vídeo comprimido.");
    }
    return output.getAbsolutePath();
  }

  private void copyTrack(
      MediaExtractor extractor, int trackIndex, MediaMuxer muxer, ByteBuffer buffer, MediaCodec.BufferInfo info)
      throws Exception {
    while (true) {
      int sampleSize = extractor.readSampleData(buffer, 0);
      if (sampleSize < 0) break;
      info.offset = 0;
      info.size = sampleSize;
      info.presentationTimeUs = extractor.getSampleTime();
      info.flags = extractor.getSampleFlags();
      muxer.writeSampleData(trackIndex, buffer, info);
      extractor.advance();
    }
  }

  /**
   * HTTP/HTTPS sobre un socket enlazado a la IP local de la cámara. Evita el bindSocket de Android
   * que en algunos OEM devuelve EPERM y garantiza que 10.5.5.9 no salga por datos móviles.
   */
  private String httpBodyFullUrl(
      String fullUrl, String method, String jsonBody, boolean toFile, File dest) throws Exception {
    if (goproNetwork == null) throw new Exception("Sin red de cámara.");
    URL url = new URL(fullUrl);
    boolean https = "https".equalsIgnoreCase(url.getProtocol());
    int port = url.getPort() > 0 ? url.getPort() : (https ? 443 : 80);
    String path = url.getPath();
    if (path == null || path.isEmpty()) path = "/";
    if (url.getQuery() != null) path += "?" + url.getQuery();
    byte[] payload = jsonBody != null ? jsonBody.getBytes(StandardCharsets.UTF_8) : null;
    int readTimeout = toFile ? 120_000 : 12_000;
    Socket socket = openCameraSocket(url.getHost(), port, https, readTimeout);
    try {
      String hostHeader = url.getHost() + (port == (https ? 443 : 80) ? "" : ":" + port);
      StringBuilder request = new StringBuilder();
      request.append(method).append(" ").append(path).append(" HTTP/1.1\r\n");
      request.append("Host: ").append(hostHeader).append("\r\n");
      request.append("Connection: close\r\n");
      request.append("User-Agent: BLU3\r\n");
      if (payload != null) {
        request.append("Content-Type: application/json; charset=utf-8\r\n");
        request.append("X-XSRF-Protected: 1\r\n");
        request.append("Content-Length: ").append(payload.length).append("\r\n");
      }
      request.append("\r\n");
      OutputStream out = socket.getOutputStream();
      out.write(request.toString().getBytes(StandardCharsets.US_ASCII));
      if (payload != null) out.write(payload);
      out.flush();

      InputStream in = new BufferedInputStream(socket.getInputStream());
      String statusLine = readHttpLine(in);
      if (statusLine == null) throw new Exception("Respuesta HTTP vacía de " + fullUrl);
      String[] statusParts = statusLine.split(" ");
      if (statusParts.length < 2) throw new Exception("Respuesta HTTP inválida: " + statusLine);
      int code = Integer.parseInt(statusParts[1]);
      boolean chunked = false;
      long contentLength = -1;
      String line;
      while ((line = readHttpLine(in)) != null && !line.isEmpty()) {
        int colon = line.indexOf(':');
        if (colon <= 0) continue;
        String key = line.substring(0, colon).trim().toLowerCase(Locale.US);
        String value = line.substring(colon + 1).trim();
        if ("transfer-encoding".equals(key) && value.toLowerCase(Locale.US).contains("chunked")) {
          chunked = true;
        } else if ("content-length".equals(key)) {
          try {
            contentLength = Long.parseLong(value);
          } catch (NumberFormatException ignored) {
          }
        }
      }
      if (code < 200 || code >= 300) {
        throw new Exception("Camera HTTP " + code + " " + fullUrl);
      }
      if (toFile && dest != null) {
        File parent = dest.getParentFile();
        if (parent != null) parent.mkdirs();
        try (FileOutputStream fileOut = new FileOutputStream(dest)) {
          OutputStream progressOut =
              downloadProgressListener == null
                  ? fileOut
                  : new ProgressOutputStream(fileOut, downloadProgressListener, "download", contentLength);
          copyHttpBody(in, progressOut, chunked, contentLength);
        }
        return dest.getAbsolutePath();
      }
      ByteArrayOutputStream bos = new ByteArrayOutputStream();
      copyHttpBody(in, bos, chunked, contentLength);
      return bos.toString(StandardCharsets.UTF_8.name());
    } finally {
      try {
        socket.close();
      } catch (Exception ignored) {
      }
    }
  }

  private void bindCameraSocket(Socket socket) throws Exception {
    if (goproNetwork != null) {
      try {
        java.lang.reflect.Method getFd = Socket.class.getDeclaredMethod("getFileDescriptor$");
        getFd.setAccessible(true);
        FileDescriptor fd = (FileDescriptor) getFd.invoke(socket);
        ParcelFileDescriptor duplicate = ParcelFileDescriptor.dup(fd);
        try {
          goproNetwork.bindSocket(duplicate.getFileDescriptor());
        } finally {
          duplicate.close();
        }
      } catch (Exception e) {
        Log.w(TAG, "Network.bindSocket no disponible; se usa la IP local: " + e.getMessage());
      }
    }
    InetAddress local = cameraLocalAddress();
    if (local == null) throw new Exception("Sin IP local del WiFi de cámara.");
    socket.bind(new InetSocketAddress(local, 0));
  }

  private void bindCameraDatagramSocket(DatagramSocket socket, InetAddress local) {
    if (goproNetwork != null) {
      try {
        java.lang.reflect.Method getFd = DatagramSocket.class.getDeclaredMethod("getFileDescriptor$");
        getFd.setAccessible(true);
        FileDescriptor fd = (FileDescriptor) getFd.invoke(socket);
        ParcelFileDescriptor duplicate = ParcelFileDescriptor.dup(fd);
        try {
          goproNetwork.bindSocket(duplicate.getFileDescriptor());
        } finally {
          duplicate.close();
        }
      } catch (Exception e) {
        Log.w(TAG, "Network.bindSocket UDP no disponible: " + e.getMessage());
      }
    }
    if (local != null) {
      try {
        socket.bind(new InetSocketAddress(local, 0));
      } catch (Exception e) {
        Log.w(TAG, "Bind UDP local: " + e.getMessage());
      }
    }
  }

  private Socket openCameraSocket(String host, int port, boolean https, int readTimeout)
      throws Exception {
    Socket raw;
    if (goproNetwork != null) {
      raw = goproNetwork.getSocketFactory().createSocket();
    } else {
      raw = new Socket();
    }
    String previousDisabledAlgorithms = null;
    try {
      raw.setReuseAddress(true);
      raw.connect(new InetSocketAddress(host, port), 10_000);
      raw.setSoTimeout(readTimeout);
      Log.i(TAG, "Camera TCP " + host + ":" + port + " via " + (goproNetwork != null ? "GoPro WiFi" : "default"));
      if (!https) return raw;
      previousDisabledAlgorithms = allowLegacyTlsForHero4();
      SSLContext ssl;
      try {
        if (Security.getProvider(BouncyCastleProvider.PROVIDER_NAME) == null) {
          Security.addProvider(new BouncyCastleProvider());
        }
        if (Security.getProvider(BouncyCastleJsseProvider.PROVIDER_NAME) == null) {
          Security.addProvider(new BouncyCastleJsseProvider());
        }
        ssl = SSLContext.getInstance("TLS", BouncyCastleJsseProvider.PROVIDER_NAME);
        Log.i(TAG, "Proveedor TLS para HERO4: BCJSSE");
      } catch (Exception providerError) {
        Log.w(TAG, "BCJSSE no disponible; usando TLS nativo: " + providerError.getMessage());
        ssl = SSLContext.getInstance("TLS");
      }
      ssl.init(
          null,
          new TrustManager[] {
            new X509TrustManager() {
              @Override
              public void checkClientTrusted(X509Certificate[] chain, String authType) {}

              @Override
              public void checkServerTrusted(X509Certificate[] chain, String authType) {}

              @Override
              public X509Certificate[] getAcceptedIssuers() {
                return new X509Certificate[0];
              }
            }
          },
          new SecureRandom());
      SSLSocket sslSocket =
          (SSLSocket) ssl.getSocketFactory().createSocket(raw, host, port, true);
      configureLegacyTls(sslSocket);
      sslSocket.startHandshake();
      sslSocket.setSoTimeout(readTimeout);
      return sslSocket;
    } catch (Exception e) {
      try {
        raw.close();
      } catch (Exception ignored) {
      }
      throw e;
    } finally {
      restoreTlsDisabledAlgorithms(previousDisabledAlgorithms);
    }
  }

  private static String allowLegacyTlsForHero4() {
    String key = "jdk.tls.disabledAlgorithms";
    String original = Security.getProperty(key);
    if (original == null) {
      original =
          "SSLv3, TLSv1, TLSv1.1, DTLSv1.0, RC4, DES, MD5withRSA, DH keySize < 1024, "
              + "EC keySize < 224, 3DES_EDE_CBC, anon, NULL, ECDH";
    }
    List<String> kept = new ArrayList<>();
    for (String entry : original.split(",")) {
      String value = entry.trim();
      if (value.equalsIgnoreCase("TLSv1") || value.equalsIgnoreCase("TLSv1.1")) continue;
      if (!value.isEmpty()) kept.add(value);
    }
    String filtered = String.join(",", kept);
    Security.setProperty(key, filtered);
    Log.i(TAG, "TLS restricciones temporales: " + filtered);
    return original;
  }

  private static void restoreTlsDisabledAlgorithms(String original) {
    if (original == null) return;
    Security.setProperty("jdk.tls.disabledAlgorithms", original);
  }

  /** HERO4 Session negocia TLS 1.0/1.1, deshabilitado por defecto en Android moderno. */
  private static void configureLegacyTls(SSLSocket socket) {
    try {
      List<String> supportedProtocols = Arrays.asList(socket.getSupportedProtocols());
      List<String> protocols = new ArrayList<>();
      for (String candidate : new String[] {"TLSv1", "TLSv1.1", "TLSv1.2"}) {
        if (supportedProtocols.contains(candidate)) protocols.add(candidate);
      }
      if (!protocols.isEmpty()) socket.setEnabledProtocols(protocols.toArray(new String[0]));

      List<String> supportedCiphers = Arrays.asList(socket.getSupportedCipherSuites());
      List<String> ciphers = new ArrayList<>(Arrays.asList(socket.getEnabledCipherSuites()));
      for (String candidate :
          new String[] {
            "TLS_RSA_WITH_AES_128_CBC_SHA",
            "TLS_RSA_WITH_AES_256_CBC_SHA",
            "TLS_RSA_WITH_3DES_EDE_CBC_SHA",
            "TLS_ECDHE_RSA_WITH_AES_128_CBC_SHA",
            "TLS_ECDHE_RSA_WITH_AES_256_CBC_SHA"
          }) {
        if (supportedCiphers.contains(candidate) && !ciphers.contains(candidate)) {
          ciphers.add(candidate);
        }
      }
      socket.setEnabledCipherSuites(ciphers.toArray(new String[0]));
      Log.i(TAG, "TLS legacy habilitado: " + Arrays.toString(socket.getEnabledProtocols()));
    } catch (Exception e) {
      Log.w(TAG, "No se pudo ampliar TLS legacy: " + e.getMessage());
    }
  }

  private static String readHttpLine(InputStream in) throws IOException {
    ByteArrayOutputStream line = new ByteArrayOutputStream();
    int value;
    while ((value = in.read()) >= 0) {
      if (value == '\n') {
        int length = line.size();
        if (length > 0 && line.toByteArray()[length - 1] == '\r') {
          return line.toString(StandardCharsets.US_ASCII.name()).substring(0, length - 1);
        }
        return line.toString(StandardCharsets.US_ASCII.name());
      }
      line.write(value);
      if (line.size() > 16_384) throw new IOException("Cabecera HTTP demasiado larga.");
    }
    return line.size() == 0 ? null : line.toString(StandardCharsets.US_ASCII.name());
  }

  private static final class ProgressOutputStream extends OutputStream {
    private final OutputStream delegate;
    private final DownloadProgressListener listener;
    private final String phase;
    private final long total;
    private long current;

    ProgressOutputStream(OutputStream delegate, DownloadProgressListener listener, String phase, long total) {
      this.delegate = delegate;
      this.listener = listener;
      this.phase = phase;
      this.total = total;
    }

    @Override
    public void write(int b) throws IOException {
      delegate.write(b);
      current++;
      report();
    }

    @Override
    public void write(byte[] b, int off, int len) throws IOException {
      delegate.write(b, off, len);
      current += len;
      report();
    }

    @Override
    public void flush() throws IOException {
      delegate.flush();
    }

    @Override
    public void close() throws IOException {
      delegate.close();
    }

    private void report() {
      if (listener != null) listener.onProgress(phase, current, total);
    }
  }

  private static void copyHttpBody(
      InputStream in, OutputStream out, boolean chunked, long contentLength) throws IOException {
    if (chunked) {
      byte[] buffer = new byte[8192];
      while (true) {
        String sizeLine = readHttpLine(in);
        if (sizeLine == null) throw new IOException("Respuesta chunked incompleta.");
        int semicolon = sizeLine.indexOf(';');
        String sizeHex = (semicolon >= 0 ? sizeLine.substring(0, semicolon) : sizeLine).trim();
        long size = Long.parseLong(sizeHex, 16);
        if (size == 0) {
          String trailer;
          while ((trailer = readHttpLine(in)) != null && !trailer.isEmpty()) {
            // Ignorar trailers HTTP.
          }
          return;
        }
        copyExactly(in, out, size, buffer);
        if (in.read() != '\r' || in.read() != '\n') throw new IOException("Chunk HTTP inválido.");
      }
    }
    byte[] buffer = new byte[8192];
    if (contentLength >= 0) {
      copyExactly(in, out, contentLength, buffer);
      return;
    }
    int read;
    while ((read = in.read(buffer)) >= 0) out.write(buffer, 0, read);
  }

  private static void copyExactly(
      InputStream in, OutputStream out, long remaining, byte[] buffer) throws IOException {
    while (remaining > 0) {
      int wanted = (int) Math.min(buffer.length, remaining);
      int read = in.read(buffer, 0, wanted);
      if (read < 0) throw new IOException("Respuesta HTTP incompleta.");
      out.write(buffer, 0, read);
      remaining -= read;
    }
  }

  private static List<JSONObject> flattenMedia(JSONObject list) {
    List<JSONObject> out = new ArrayList<>();
    JSONArray media = list.optJSONArray("media");
    if (media == null) return out;
    for (int i = 0; i < media.length(); i++) {
      JSONObject dir = media.optJSONObject(i);
      if (dir == null) continue;
      String d = dir.optString("d", "100GOPRO");
      JSONArray fs = dir.optJSONArray("fs");
      if (fs == null) continue;
      for (int j = 0; j < fs.length(); j++) {
        JSONObject f = fs.optJSONObject(j);
        if (f == null) continue;
        try {
          f.put("d", d);
        } catch (Exception ignored) {
        }
        out.add(f);
      }
    }
    return out;
  }

  private static long parseMediaTs(JSONObject f) {
    String[] keys = new String[] {"mod", "cre", "m", "created"};
    for (String k : keys) {
      if (!f.has(k)) continue;
      try {
        long v = Long.parseLong(String.valueOf(f.get(k)));
        if (v > 10_000_000_000L) v = v / 1000L;
        if (v > 1_000_000_000L) return v * 1000L;
      } catch (Exception ignored) {
      }
    }
    return 0L;
  }

  /** Resultado al copiar un clip a Fotos / Movies del teléfono. */
  public static class GallerySaveResult {
    public final String contentUri;
    public final String displayName;

    GallerySaveResult(String contentUri, String displayName) {
      this.contentUri = contentUri;
      this.displayName = displayName;
    }
  }

  private static File resolveLocalVideoFile(String path) throws Exception {
    String p = path == null ? "" : path.trim();
    if (p.startsWith("file://")) p = p.substring("file://".length());
    File f = new File(p);
    if (!f.isFile()) throw new Exception("Vídeo no encontrado en el teléfono.");
    return f;
  }

  /**
   * Copia un MP4 de filesDir a la galería del sistema (Movies/BLU3).
   * Visible en Google Fotos / Galería.
   */
  public GallerySaveResult saveClipToPhoneGallery(String absolutePath, String displayName)
      throws Exception {
    File src = resolveLocalVideoFile(absolutePath);
    String name = displayName != null && !displayName.trim().isEmpty()
        ? displayName.trim()
        : src.getName();
    if (!name.toLowerCase(Locale.US).endsWith(".mp4")) name = name + ".mp4";

    android.content.ContentResolver resolver = appContext.getContentResolver();
    android.content.ContentValues values = new android.content.ContentValues();
    values.put(android.provider.MediaStore.Video.Media.DISPLAY_NAME, name);
    values.put(android.provider.MediaStore.Video.Media.MIME_TYPE, "video/mp4");

    android.net.Uri uri;
    if (Build.VERSION.SDK_INT >= 29) {
      values.put(
          android.provider.MediaStore.Video.Media.RELATIVE_PATH,
          android.os.Environment.DIRECTORY_MOVIES + "/BLU3");
      values.put(android.provider.MediaStore.Video.Media.IS_PENDING, 1);
      uri =
          resolver.insert(
              android.provider.MediaStore.Video.Media.getContentUri(
                  android.provider.MediaStore.VOLUME_EXTERNAL_PRIMARY),
              values);
    } else {
      File movies =
          new File(
              android.os.Environment.getExternalStoragePublicDirectory(
                  android.os.Environment.DIRECTORY_MOVIES),
              "BLU3");
      if (!movies.exists() && !movies.mkdirs()) {
        throw new Exception("No se pudo crear Movies/BLU3.");
      }
      File dest = new File(movies, name);
      try (java.io.InputStream in = new java.io.FileInputStream(src);
          java.io.OutputStream out = new java.io.FileOutputStream(dest)) {
        byte[] buf = new byte[64 * 1024];
        int n;
        while ((n = in.read(buf)) >= 0) out.write(buf, 0, n);
      }
      values.put(android.provider.MediaStore.Video.Media.DATA, dest.getAbsolutePath());
      uri = resolver.insert(android.provider.MediaStore.Video.Media.EXTERNAL_CONTENT_URI, values);
      android.media.MediaScannerConnection.scanFile(
          appContext, new String[] {dest.getAbsolutePath()}, new String[] {"video/mp4"}, null);
      if (uri == null) {
        return new GallerySaveResult(dest.getAbsolutePath(), name);
      }
      return new GallerySaveResult(uri.toString(), name);
    }

    if (uri == null) throw new Exception("MediaStore no aceptó el vídeo.");
    try (java.io.InputStream in = new java.io.FileInputStream(src);
        java.io.OutputStream out = resolver.openOutputStream(uri)) {
      if (out == null) throw new Exception("No se pudo escribir en la galería.");
      byte[] buf = new byte[64 * 1024];
      int n;
      while ((n = in.read(buf)) >= 0) out.write(buf, 0, n);
    }
    values.clear();
    values.put(android.provider.MediaStore.Video.Media.IS_PENDING, 0);
    resolver.update(uri, values, null, null);
    return new GallerySaveResult(uri.toString(), name);
  }

  /** Rotación embebida del MP4 (0/90/180/270), típica en GoPro vertical / de lado. */
  public int readVideoRotationDegrees(String absolutePath) throws Exception {
    File src = resolveLocalVideoFile(absolutePath);
    android.media.MediaMetadataRetriever retriever = new android.media.MediaMetadataRetriever();
    try {
      retriever.setDataSource(src.getAbsolutePath());
      String rot =
          retriever.extractMetadata(android.media.MediaMetadataRetriever.METADATA_KEY_VIDEO_ROTATION);
      if (rot == null || rot.isEmpty()) return 0;
      int deg = Integer.parseInt(rot.trim());
      deg = ((deg % 360) + 360) % 360;
      if (deg == 0 || deg == 90 || deg == 180 || deg == 270) return deg;
      return 0;
    } finally {
      try {
        retriever.release();
      } catch (Exception ignored) {
      }
    }
  }
}
