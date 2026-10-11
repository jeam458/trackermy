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
import android.net.ConnectivityManager;
import android.net.Network;
import android.net.NetworkCapabilities;
import android.net.NetworkRequest;
import android.net.wifi.WifiNetworkSpecifier;
import android.os.Build;
import android.os.Handler;
import android.os.HandlerThread;
import android.os.ParcelUuid;
import android.os.PowerManager;
import android.util.Log;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.BufferedInputStream;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicBoolean;

/**
 * OpenGoPro v2: BLE scan/pair → AP WiFi → HTTP shutter/media.
 * Abre HTTP sobre la Network de la GoPro (sin bindProcessToNetwork).
 */
public class OpenGoProManager {
  public static final String TAG = "PATT-GoPro";

  /**
   * UUID corto en anuncios BLE (scan). El servicio GATT real de OpenGoPro es
   * {@link #SERVICE_UUID} (base b5f9…), no el 16-bit genérico.
   */
  private static final UUID SCAN_SERVICE_UUID =
      UUID.fromString("0000FEA6-0000-1000-8000-00805f9b34fb");
  /** Control & Query (comandos / obturador BLE). */
  private static final UUID SERVICE_UUID =
      UUID.fromString("b5f9fea6-aa8d-11e3-9046-0002a5d5c51b");
  /** WiFi Access Point: SSID + password (NO están en FEA6). */
  private static final UUID WIFI_AP_SERVICE_UUID =
      UUID.fromString("b5f90001-aa8d-11e3-9046-0002a5d5c51b");
  private static final String BASE = "b5f9%s-aa8d-11e3-9046-0002a5d5c51b";
  private static final UUID UUID_SSID = uuid("0002");
  private static final UUID UUID_PASSWORD = uuid("0003");
  private static final UUID UUID_CMD_REQ = uuid("0072");
  private static final UUID UUID_CMD_RSP = uuid("0073");
  private static final UUID UUID_QUERY_REQ = uuid("0076");
  private static final UUID UUID_QUERY_RSP = uuid("0077");
  private static final UUID CCCD = UUID.fromString("00002902-0000-1000-8000-00805f9b34fb");

  private static final String QUIK_HINT =
      " Si sigue fallando: reinicia la GoPro, olvida el vínculo Bluetooth en Ajustes del teléfono y vuelve a emparejar desde BLU3.";

  private static final byte[] AP_ENABLE = new byte[] {0x03, 0x17, 0x01, 0x01};
  private static final byte[] AP_DISABLE = new byte[] {0x03, 0x17, 0x01, 0x00};
  private static final byte[] REGISTER_ENCODING = new byte[] {0x02, 0x53, 0x0A};
  /** CmdId.SET_THIRD_PARTY_CLIENT_INFO = 0x50 */
  private static final byte[] SET_THIRD_PARTY = new byte[] {0x01, 0x50};
  /** OpenGoPro BLE Set Shutter (TLV): start / stop encoding. */
  private static final byte[] SHUTTER_START = new byte[] {0x03, 0x01, 0x01, 0x01};
  private static final byte[] SHUTTER_STOP = new byte[] {0x03, 0x01, 0x01, 0x00};

  private static final String GOPRO_HOST_8080 = "http://10.5.5.9:8080";
  private static final String GOPRO_HOST_80 = "http://10.5.5.9";

  public interface EncodingListener {
    void onEncoding(boolean active);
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
  private String connectedName = "";
  private Network goproNetwork;
  private ConnectivityManager.NetworkCallback wifiCallback;
  private String httpBase = GOPRO_HOST_8080;
  private final AtomicBoolean keepAliveOn = new AtomicBoolean(false);
  private PowerManager.WakeLock rideWakeLock;
  private EncodingListener encodingListener;
  private boolean lastEncoding = false;
  private volatile int lastBatteryPercent = -1;
  private volatile boolean lastBusy = false;
  private String lastWifiSsid = "";
  /** Credenciales AP cacheadas tras BLE (para unir Wi‑Fi solo al descargar). */
  private String cachedWifiSsid = "";
  private String cachedWifiPassword = "";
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
          if (keepAliveOn.get()) gattHandler.postDelayed(this, 4000);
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
  private BluetoothLeScanner scanner;
  private ScanCallback scanCallback;

  public OpenGoProManager(Context context) {
    this.appContext = context.getApplicationContext();
    gattThread = new HandlerThread("patt-gopro-gatt");
    gattThread.start();
    gattHandler = new Handler(gattThread.getLooper());
  }

  public void setEncodingListener(EncodingListener listener) {
    this.encodingListener = listener;
  }

  public String connectedName() {
    return connectedName;
  }

  public String connectedId() {
    return connectedDevice != null ? connectedDevice.getAddress() : "";
  }

  public SessionStatus getSessionStatus() {
    SessionStatus s = new SessionStatus();
    s.paired = gatt != null && connectedDevice != null;
    s.wifiBound = goproNetwork != null;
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

  /** Fuerza lectura HTTP de estado (batería / encoding / busy). */
  public SessionStatus refreshStatusFromHttp() throws Exception {
    if (goproNetwork == null) return getSessionStatus();
    JSONObject root = new JSONObject(httpGet("/gopro/camera/state"));
    JSONObject status = root.optJSONObject("status");
    if (status == null) status = root;
    // HTTP Status IDs: 8=encoding, 33=busy, 2=battery level
    if (status.has("8")) {
      emitEncoding(status.optInt("8", 0) != 0);
    }
    if (status.has("33")) {
      lastBusy = status.optInt("33", 0) != 0;
    }
    if (status.has("2")) {
      int bat = status.optInt("2", -1);
      // Legacy 0–3 bars → approx %; HERO11+ often 0–100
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
    BluetoothManager bm = (BluetoothManager) appContext.getSystemService(Context.BLUETOOTH_SERVICE);
    BluetoothAdapter adapter = bm != null ? bm.getAdapter() : null;
    if (adapter == null || !adapter.isEnabled()) {
      throw new Exception("Activa el Bluetooth del teléfono.");
    }
    found.clear();
    scanner = adapter.getBluetoothLeScanner();
    if (scanner == null) {
      throw new Exception("Este dispositivo no puede escanear BLE.");
    }

    ScanSettings settings =
        new ScanSettings.Builder().setScanMode(ScanSettings.SCAN_MODE_LOW_LATENCY).build();
    List<ScanFilter> filters = new ArrayList<>();
    filters.add(new ScanFilter.Builder().setServiceUuid(new ParcelUuid(SCAN_SERVICE_UUID)).build());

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
      scanner.startScan(filters, settings, scanCallback);
    } catch (Exception e) {
      scanner.startScan(scanCallback);
    }

    try {
      Thread.sleep(Math.max(1200, durationMs));
    } finally {
      stopScan();
    }
    return new ArrayList<>(found.values());
  }

  @SuppressLint("MissingPermission")
  private void remember(ScanResult result) {
    BluetoothDevice d = result.getDevice();
    String name = d.getName();
    if (name == null && result.getScanRecord() != null) {
      name = result.getScanRecord().getDeviceName();
    }
    if (name == null) name = "GoPro";
    // Nombre BLE de fábrica: "GoPro" + últimos 4 del serial (ej. GoPro 4544).
    // El nombre bonito de la cámara (HERO13 Black de Wally) es otro campo y no sale en el anuncio BLE.
    boolean named = name.toUpperCase(Locale.US).contains("GOPRO");
    boolean svc =
        result.getScanRecord() != null
            && result.getScanRecord().getServiceUuids() != null
            && (result.getScanRecord().getServiceUuids().contains(new ParcelUuid(SCAN_SERVICE_UUID))
                || result.getScanRecord().getServiceUuids().contains(new ParcelUuid(SERVICE_UUID)));
    if (!named && !svc) return;
    found.put(d.getAddress(), new BleDevice(d.getAddress(), name, result.getRssi()));
  }

  @SuppressLint("MissingPermission")
  public void stopScan() {
    try {
      if (scanner != null && scanCallback != null) scanner.stopScan(scanCallback);
    } catch (Exception ignored) {
    }
  }

  public static class ConnectPrep {
    public final BleDevice device;
    public final String wifiSsid;
    public final String wifiPassword;

    public ConnectPrep(BleDevice device, String wifiSsid, String wifiPassword) {
      this.device = device;
      this.wifiSsid = wifiSsid;
      this.wifiPassword = wifiPassword;
    }
  }

  /**
   * BLE + enciende AP + lee SSID/password. El Wi‑Fi del teléfono lo completa el plugin
   * (diálogo del sistema).
   */
  @SuppressLint("MissingPermission")
  public ConnectPrep connectBleAndEnableAp(String address) throws Exception {
    BluetoothManager bm = (BluetoothManager) appContext.getSystemService(Context.BLUETOOTH_SERVICE);
    BluetoothAdapter adapter = bm != null ? bm.getAdapter() : null;
    if (adapter == null) throw new Exception("Bluetooth no disponible.");
    stopScan();
    disconnectQuiet();

    BluetoothDevice device = adapter.getRemoteDevice(address);
    connectedDevice = device;
    connectedName = device.getName() != null ? device.getName() : "GoPro";

    CountDownLatch ready = new CountDownLatch(1);
    Exception[] fail = new Exception[1];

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
                        enableNotify(UUID_CMD_RSP);
                        enableNotify(UUID_QUERY_RSP);
                        writeQuery(REGISTER_ENCODING);
                        try {
                          writeCmd(SET_THIRD_PARTY);
                        } catch (Exception e) {
                          Log.w(TAG, "set_third_party: " + e.getMessage());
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
            },
            BluetoothDevice.TRANSPORT_LE);

    if (gatt == null) throw new Exception("No se pudo abrir GATT.");

    if (device.getBondState() != BluetoothDevice.BOND_BONDED) {
      waitForBond(device, 20_000);
    }

    if (!ready.await(25, TimeUnit.SECONDS)) {
      throw new Exception("Tiempo agotado al conectar BLE con la GoPro.");
    }
    if (fail[0] != null) throw fail[0];

    writeCmd(AP_ENABLE);
    Thread.sleep(2500);
    String[] wifi = readWifiApCredentials();
    String ssid = wifi[0];
    String password = wifi[1];
    Log.i(TAG, "WiFi AP SSID=\"" + ssid + "\" passLen=" + (password != null ? password.length() : 0));
    if (ssid == null || ssid.trim().isEmpty()) {
      throw new Exception("SSID Wi‑Fi vacío tras BLE." + QUIK_HINT);
    }
    if (password == null || password.length() < 8) {
      throw new Exception(
          "Contraseña Wi‑Fi inválida ("
              + (password == null ? 0 : password.length())
              + " caracteres).");
    }
    cachedWifiSsid = ssid.trim();
    cachedWifiPassword = password;
    lastWifiSsid = cachedWifiSsid;
    return new ConnectPrep(new BleDevice(address, connectedName, 0), cachedWifiSsid, password);
  }

  /**
   * Bajada: solo BLE (shutter + estado). El AP de la cámara queda encendido y las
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

  /** Tras el diálogo Wi‑Fi del sistema: enlaza la red GoPro y prueba HTTP. */
  public void finishWifiAndHttp(String ssid, String password) throws Exception {
    lastWifiSsid = ssid != null ? ssid.trim() : "";
    if (ssid != null && !ssid.trim().isEmpty()) cachedWifiSsid = ssid.trim();
    if (password != null && password.length() >= 8) cachedWifiPassword = password;
    try {
      joinWifiAp(ssid, password);
    } catch (Exception first) {
      Log.w(TAG, "WiFi join falló; reintento invertido: " + first.getMessage());
      try {
        joinWifiAp(password, ssid);
      } catch (Exception second) {
        throw first;
      }
    }
    probeHttp();
    try {
      // Marca cliente 3º (HTTP). El label «Quik app» en la cámara lo fija el firmware.
      httpGet("/gopro/camera/analytics/set_client_info");
    } catch (Exception e) {
      Log.w(TAG, "set_client_info HTTP: " + e.getMessage());
    }
    startKeepAlive();
    try {
      refreshStatusFromHttp();
    } catch (Exception e) {
      Log.w(TAG, "status inicial: " + e.getMessage());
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

  public boolean isWifiBound() {
    return goproNetwork != null;
  }

  public boolean isBleConnected() {
    return gatt != null && connectedDevice != null;
  }

  /**
   * Tras descargar clips: suelta el Wi‑Fi del teléfono y apaga el AP de la cámara.
   * Mantiene BLE (control GoPro) y el wake lock de sesión.
   */
  public void releaseMediaWifi() {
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
    try {
      if (gatt != null) writeCmd(AP_DISABLE);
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
    if (gatt == null) throw new Exception("Sin BLE con la GoPro. Conéctala de nuevo.");
    if (cachedWifiSsid == null || cachedWifiSsid.trim().isEmpty()
        || cachedWifiPassword == null || cachedWifiPassword.length() < 8) {
      writeCmd(AP_ENABLE);
      Thread.sleep(2000);
      String[] wifi = readWifiApCredentials();
      if (wifi[0] == null || wifi[0].trim().isEmpty()) {
        throw new Exception("SSID Wi‑Fi vacío. Reinicia la cámara y vuelve a emparejar.");
      }
      if (wifi[1] == null || wifi[1].length() < 8) {
        throw new Exception("Contraseña Wi‑Fi inválida tras BLE.");
      }
      cachedWifiSsid = wifi[0].trim();
      cachedWifiPassword = wifi[1];
      lastWifiSsid = cachedWifiSsid;
    } else {
      try {
        writeCmd(AP_ENABLE);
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
    CountDownLatch bonded = new CountDownLatch(1);
    BroadcastReceiver rx =
        new BroadcastReceiver() {
          @Override
          public void onReceive(Context context, Intent intent) {
            if (!BluetoothDevice.ACTION_BOND_STATE_CHANGED.equals(intent.getAction())) return;
            BluetoothDevice d = intent.getParcelableExtra(BluetoothDevice.EXTRA_DEVICE);
            if (d == null || !d.getAddress().equals(device.getAddress())) return;
            int st = intent.getIntExtra(BluetoothDevice.EXTRA_BOND_STATE, BluetoothDevice.BOND_NONE);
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
      device.createBond();
      if (!bonded.await(timeoutMs, TimeUnit.MILLISECONDS)) {
        Log.w(TAG, "Bond timeout; se continúa.");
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
    if (gatt != null) {
      try {
        writeCmd(SHUTTER_START);
        emitEncoding(true);
        return;
      } catch (Exception e) {
        bleErr = e;
        Log.w(TAG, "shutter BLE start: " + e.getMessage());
      }
    }
    if (goproNetwork != null) {
      httpGet("/gopro/camera/shutter/start");
      emitEncoding(true);
      return;
    }
    throw bleErr != null
        ? bleErr
        : new Exception("Sin BLE para REC. Empareja la GoPro antes de grabar.");
  }

  public void stopShutter() throws Exception {
    Exception last = null;
    try {
      if (gatt != null) {
        try {
          writeCmd(SHUTTER_STOP);
          return;
        } catch (Exception e) {
          last = e;
          Log.w(TAG, "shutter BLE stop: " + e.getMessage());
        }
      }
      if (goproNetwork != null) {
        httpGet("/gopro/camera/shutter/stop");
        return;
      }
      if (last != null) throw last;
    } finally {
      emitEncoding(false);
    }
  }

  /** Lista MP4 de la SD (más recientes primero). */
  public List<MediaItem> listCameraMedia() throws Exception {
    if (goproNetwork == null) throw new Exception("La GoPro no está en WiFi. Conéctala de nuevo.");
    waitUntilMediaReady(45_000);
    JSONObject list = new JSONObject(httpGet("/gopro/media/list"));
    List<JSONObject> clips = flattenMedia(list);
    List<MediaItem> out = new ArrayList<>();
    for (JSONObject f : clips) {
      String n = f.optString("n", "");
      if (!n.toUpperCase(Locale.US).endsWith(".MP4")) continue;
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
    if (goproNetwork == null) throw new Exception("La GoPro no está en WiFi. Conéctala de nuevo.");
    if (relativePath == null || relativePath.trim().isEmpty()) {
      throw new Exception("Falta la ruta del vídeo.");
    }
    waitUntilMediaReady(45_000);
    String rel = relativePath.trim().replace('\\', '/');
    while (rel.startsWith("/")) rel = rel.substring(1);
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
    if (goproNetwork == null) throw new Exception("La GoPro no está en WiFi. Conéctala de nuevo.");
    waitUntilMediaReady(45_000);
    JSONObject list = new JSONObject(httpGet("/gopro/media/list"));
    List<JSONObject> clips = flattenMedia(list);
    long from = sinceEpochMs > 0 ? sinceEpochMs - 45_000L : 0L;
    long to = untilEpochMs > 0 ? untilEpochMs + 120_000L : System.currentTimeMillis() + 120_000L;

    List<JSONObject> matched = new ArrayList<>();
    for (JSONObject f : clips) {
      String n = f.optString("n", "");
      if (!n.toUpperCase(Locale.US).endsWith(".MP4")) continue;
      long ts = parseMediaTs(f);
      if (ts == 0 || (ts >= from && ts <= to)) matched.add(f);
    }
    if (matched.isEmpty()) {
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
        if (!f.optString("n", "").toUpperCase(Locale.US).endsWith(".MP4")) continue;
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
          name.contains("/")
              ? name.replace('\\', '/')
              : (folder + "/" + name);
      out.add(downloadMediaByPath(rel));
    }
    if (out.isEmpty()) {
      throw new Exception("No hay MP4 para descargar en la GoPro (¿microSD insertada?).");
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
          "La cámara sigue ocupada/grabando. Pulsa Stop en la GoPro y reintenta la descarga.");
    }
    if (last != null) throw last;
  }

  /** SDK oficial: GET /videos/DCIM/{folder}/{file} (no /gopro/media/download). */
  private void downloadMediaFile(String relativePath, File dest) throws Exception {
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
          "/videos/DCIM/" + encoded,
          "/gopro/media/download?path=" + encoded,
        };
    for (String path : candidates) {
      try {
        downloadFile(path, dest);
        if (dest.length() > 0) return;
        last = new Exception("Descarga vacía: " + path);
      } catch (Exception e) {
        last = e;
        Log.w(TAG, "download fail " + path + ": " + e.getMessage());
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
        writeCmd(AP_DISABLE);
      } catch (Exception ignored) {
      }
    } catch (Exception ignored) {
    }
    disconnectQuiet();
  }

  @SuppressLint("MissingPermission")
  private void disconnectQuiet() {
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
    lastEncoding = false;
    lastBatteryPercent = -1;
    lastBusy = false;
    lastWifiSsid = "";
    cachedWifiSsid = "";
    cachedWifiPassword = "";
  }

  private void emitEncoding(boolean active) {
    if (lastEncoding == active) return;
    lastEncoding = active;
    EncodingListener l = encodingListener;
    if (l != null) l.onEncoding(active);
    publishRideNotification();
  }

  private void parseEncodingNotify(byte[] value) {
    if (value == null || value.length < 3) return;
    for (int i = 0; i < value.length - 2; i++) {
      int id = value[i] & 0xFF;
      // BLE Status ID 10 (0x0A) = encoding; algunos FW también usan 8.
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
    if (svc == null) {
      StringBuilder seen = new StringBuilder();
      List<BluetoothGattService> all = g.getServices();
      if (all != null) {
        for (BluetoothGattService s : all) {
          if (seen.length() > 0) seen.append(", ");
          seen.append(s.getUuid());
          if (SCAN_SERVICE_UUID.equals(s.getUuid()) || SERVICE_UUID.equals(s.getUuid())) {
            svc = s;
          }
        }
      }
      Log.w(TAG, "Servicios GATT: " + seen);
    }
    if (svc == null) {
      throw new Exception("No aparece el servicio OpenGoPro (HERO9+)." + QUIK_HINT);
    }
    return svc;
  }

  /** Busca la característica en WiFi-AP, Control y el resto de servicios. */
  @SuppressLint("MissingPermission")
  private BluetoothGattCharacteristic findChar(UUID charUuid) {
    BluetoothGatt g = gatt;
    if (g == null) return null;
    UUID[] preferred = {WIFI_AP_SERVICE_UUID, SERVICE_UUID, SCAN_SERVICE_UUID};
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
      throw new Exception("Unirse al WiFi de la GoPro requiere Android 10 o superior.");
    }
    if (ssid == null || ssid.trim().isEmpty()) {
      throw new Exception(
          "SSID Wi‑Fi vacío (match-none). Reinicia la cámara y vuelve a conectar.");
    }
    String ssidClean = ssid.trim();
    String passClean = password != null ? password : "";
    if (passClean.length() < 8) {
      throw new Exception(
          "Contraseña Wi‑Fi inválida ("
              + passClean.length()
              + " caracteres). Revisa el vínculo BLE o reinicia la GoPro.");
    }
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

    WifiNetworkSpecifier spec =
        new WifiNetworkSpecifier.Builder()
            .setSsid(ssidClean)
            .setWpa2Passphrase(passClean)
            .build();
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
            if (network.equals(goproNetwork)) goproNetwork = null;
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
    if (goproNetwork == null) throw new Exception("Sin red GoPro.");
  }

  private void probeHttp() throws Exception {
    try {
      httpBase = GOPRO_HOST_8080;
      httpGet("/gopro/camera/keep_alive");
    } catch (Exception e) {
      httpBase = GOPRO_HOST_80;
      httpGet("/gopro/camera/keep_alive");
    }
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
              httpGet("/gopro/camera/keep_alive");
            } catch (Exception e) {
              Log.w(TAG, "keep_alive: " + e.getMessage());
            }
            if (keepAliveOn.get()) gattHandler.postDelayed(this, 3000);
          }
        });
    gattHandler.removeCallbacks(statusPollRunnable);
    gattHandler.postDelayed(statusPollRunnable, 2500);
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
    return httpBody(path, false, null);
  }

  private void downloadFile(String path, File dest) throws Exception {
    httpBody(path, true, dest);
  }

  private String httpBody(String path, boolean toFile, File dest) throws Exception {
    if (goproNetwork == null) throw new Exception("Sin red GoPro.");
    URL url = new URL(httpBase + path);
    HttpURLConnection conn = (HttpURLConnection) goproNetwork.openConnection(url);
    conn.setConnectTimeout(10_000);
    conn.setReadTimeout(toFile ? 120_000 : 12_000);
    conn.setRequestMethod("GET");
    conn.setInstanceFollowRedirects(true);
    int code = conn.getResponseCode();
    if (code < 200 || code >= 300) {
      conn.disconnect();
      throw new Exception("GoPro HTTP " + code + " " + path);
    }
    InputStream in = new BufferedInputStream(conn.getInputStream());
    try {
      if (toFile && dest != null) {
        try (FileOutputStream out = new FileOutputStream(dest)) {
          byte[] buf = new byte[8192];
          int n;
          while ((n = in.read(buf)) >= 0) out.write(buf, 0, n);
        }
        return dest.getAbsolutePath();
      }
      ByteArrayOutputStream bos = new ByteArrayOutputStream();
      byte[] buf = new byte[4096];
      int n;
      while ((n = in.read(buf)) >= 0) bos.write(buf, 0, n);
      return bos.toString(StandardCharsets.UTF_8.name());
    } finally {
      conn.disconnect();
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
