package com.dhtracker.app.plugins;

import android.Manifest;
import android.app.Activity;
import android.app.AlertDialog;
import android.bluetooth.BluetoothAdapter;
import android.bluetooth.BluetoothManager;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.net.wifi.WifiManager;
import android.net.wifi.WifiNetworkSuggestion;
import android.os.Build;
import android.provider.Settings;
import android.text.InputFilter;
import android.text.InputType;
import android.widget.EditText;
import androidx.activity.result.ActivityResult;
import androidx.core.content.ContextCompat;
import com.dhtracker.app.gopro.OpenGoProManager;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;
import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

@CapacitorPlugin(
    name = "OpenGoPro",
    permissions = {
      @Permission(
          alias = "gopro",
          strings = {
            Manifest.permission.BLUETOOTH_SCAN,
            Manifest.permission.BLUETOOTH_CONNECT,
            Manifest.permission.NEARBY_WIFI_DEVICES,
            Manifest.permission.ACCESS_FINE_LOCATION,
            Manifest.permission.ACCESS_COARSE_LOCATION
          })
    })
public class OpenGoProPlugin extends Plugin {
  private OpenGoProManager manager;
  private final ExecutorService io = Executors.newSingleThreadExecutor();

  private String pendingWifiSsid;
  private String pendingWifiPassword;
  private OpenGoProManager.BleDevice pendingDevice;

  @Override
  public void load() {
    manager = new OpenGoProManager(getContext());
    manager.setEncodingListener(
        (active) -> {
          JSObject ev = new JSObject();
          ev.put("active", active);
          notifyListeners("encodingActive", ev);
        });
    manager.setDownloadProgressListener(
        (phase, current, total) -> {
          JSObject ev = new JSObject();
          ev.put("phase", phase);
          ev.put("current", current);
          ev.put("total", total);
          notifyListeners("downloadProgress", ev);
        });
  }

  @PluginMethod
  public void checkPermissionsStatus(PluginCall call) {
    JSObject o = new JSObject();
    o.put("bluetoothScan", permGranted(Manifest.permission.BLUETOOTH_SCAN) || Build.VERSION.SDK_INT < 31);
    o.put("bluetoothConnect", permGranted(Manifest.permission.BLUETOOTH_CONNECT) || Build.VERSION.SDK_INT < 31);
    o.put(
        "nearbyWifi",
        Build.VERSION.SDK_INT < 33 || permGranted(Manifest.permission.NEARBY_WIFI_DEVICES));
    o.put("fineLocation", permGranted(Manifest.permission.ACCESS_FINE_LOCATION));
    o.put("allOk", hasAllGoProPerms());
    o.put("sdkInt", Build.VERSION.SDK_INT);
    call.resolve(o);
  }

  /** Siempre dispara el diálogo del sistema (aunque algunos ya estén concedidos). */
  @PluginMethod
  public void requestGoProPermissions(PluginCall call) {
    requestPermissionForAlias("gopro", call, "goproPermsRequestOnly");
  }

  @PermissionCallback
  private void goproPermsRequestOnly(PluginCall call) {
    JSObject o = new JSObject();
    o.put("bluetoothScan", permGranted(Manifest.permission.BLUETOOTH_SCAN) || Build.VERSION.SDK_INT < 31);
    o.put("bluetoothConnect", permGranted(Manifest.permission.BLUETOOTH_CONNECT) || Build.VERSION.SDK_INT < 31);
    o.put(
        "nearbyWifi",
        Build.VERSION.SDK_INT < 33 || permGranted(Manifest.permission.NEARBY_WIFI_DEVICES));
    o.put("fineLocation", permGranted(Manifest.permission.ACCESS_FINE_LOCATION));
    o.put("allOk", hasAllGoProPerms());
    call.resolve(o);
  }

  @PluginMethod
  public void openAppPermissionSettings(PluginCall call) {
    try {
      Intent intent = new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS);
      intent.setData(android.net.Uri.parse("package:" + getContext().getPackageName()));
      intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
      getActivity().startActivity(intent);
      call.resolve();
    } catch (Exception e) {
      call.reject(e.getMessage());
    }
  }

  @PluginMethod
  public void repairLegacyWifi(PluginCall call) {
    manager.clearLegacyWifiCredentials();
    Activity act = getActivity();
    if (act == null) {
      call.reject("No hay Activity para abrir los ajustes WiFi.");
      return;
    }
    act.runOnUiThread(
        () -> {
          try {
            act.startActivity(new Intent(Settings.ACTION_WIFI_SETTINGS));
            call.resolve();
          } catch (Exception e) {
            call.reject(e.getMessage());
          }
        });
  }

  @PluginMethod
  public void scan(PluginCall call) {
    if (!ensurePerms(call)) return;
    io.execute(
        () -> {
          try {
            List<OpenGoProManager.BleDevice> devices = manager.scan(4500);
            JSArray arr = new JSArray();
            for (OpenGoProManager.BleDevice d : devices) {
              JSObject o = new JSObject();
              o.put("id", d.id);
              o.put("name", d.name);
              o.put("rssi", d.rssi);
              arr.put(o);
            }
            JSObject ret = new JSObject();
            ret.put("devices", arr);
            call.resolve(ret);
          } catch (Exception e) {
            call.reject(e.getMessage());
          }
        });
  }

  @PluginMethod
  public void stopScan(PluginCall call) {
    io.execute(
        () -> {
          manager.stopScan();
          call.resolve();
        });
  }

  /**
   * Bluetooth siempre activo mientras hay sesión GoPro (bajada + descarga).
   * Si el radio está apagado, pide al usuario activarlo.
   */
  @PluginMethod
  public void ensureBluetoothOn(PluginCall call) {
    if (!ensurePerms(call)) return;
    BluetoothManager bm =
        (BluetoothManager) getContext().getSystemService(Context.BLUETOOTH_SERVICE);
    BluetoothAdapter adapter = bm != null ? bm.getAdapter() : null;
    if (adapter == null) {
      call.reject("Bluetooth no disponible en este dispositivo.");
      return;
    }
    if (adapter.isEnabled()) {
      JSObject o = new JSObject();
      o.put("enabled", true);
      o.put("alreadyOn", true);
      call.resolve(o);
      return;
    }
    Intent enable = new Intent(BluetoothAdapter.ACTION_REQUEST_ENABLE);
    bridge.getActivity().runOnUiThread(() -> startActivityForResult(call, enable, "onBtEnableResult"));
  }

  @ActivityCallback
  private void onBtEnableResult(PluginCall call, ActivityResult result) {
    BluetoothManager bm =
        (BluetoothManager) getContext().getSystemService(Context.BLUETOOTH_SERVICE);
    BluetoothAdapter adapter = bm != null ? bm.getAdapter() : null;
    boolean on = adapter != null && adapter.isEnabled();
    if (!on) {
      call.reject("Activa Bluetooth para comunicar PATT con la GoPro.");
      return;
    }
    JSObject o = new JSObject();
    o.put("enabled", true);
    o.put("alreadyOn", false);
    call.resolve(o);
  }

  /**
   * Wi‑Fi del teléfono: solo hace falta al descargar clips. Si el radio está off,
   * abre el panel del sistema para activarlo.
   */
  @PluginMethod
  public void ensureWifiRadioOn(PluginCall call) {
    if (!ensurePerms(call)) return;
    WifiManager wm =
        (WifiManager) getContext().getApplicationContext().getSystemService(Context.WIFI_SERVICE);
    if (wm != null && wm.isWifiEnabled()) {
      JSObject o = new JSObject();
      o.put("enabled", true);
      o.put("alreadyOn", true);
      call.resolve(o);
      return;
    }
    Intent intent;
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
      intent = new Intent(Settings.Panel.ACTION_WIFI);
    } else {
      intent = new Intent(Settings.ACTION_WIFI_SETTINGS);
    }
    bridge.getActivity().runOnUiThread(() -> startActivityForResult(call, intent, "onWifiRadioPanelResult"));
  }

  @ActivityCallback
  private void onWifiRadioPanelResult(PluginCall call, ActivityResult result) {
    WifiManager wm =
        (WifiManager) getContext().getApplicationContext().getSystemService(Context.WIFI_SERVICE);
    boolean on = wm != null && wm.isWifiEnabled();
    if (!on) {
      call.reject("Activa el Wi‑Fi del teléfono para descargar los clips de la GoPro.");
      return;
    }
    JSObject o = new JSObject();
    o.put("enabled", true);
    o.put("alreadyOn", false);
    call.resolve(o);
  }

  @PluginMethod
  public void releaseMediaWifi(PluginCall call) {
    io.execute(
        () -> {
          try {
            manager.releaseMediaWifi();
            JSObject o = new JSObject();
            o.put("wifiBound", manager.isWifiBound());
            o.put("bleConnected", manager.isBleConnected());
            call.resolve(o);
          } catch (Exception e) {
            call.reject(e.getMessage());
          }
        });
  }

  /**
   * Une el teléfono al AP de la GoPro para listar/descargar.
   * Sin diálogo si el Wi‑Fi ya está encendido (bind silencioso vía NetworkSpecifier).
   * Solo abre el panel del sistema si el radio Wi‑Fi está apagado.
   */
  @PluginMethod
  public void ensureWifiForMedia(PluginCall call) {
    if (!ensurePerms(call)) return;
    io.execute(
        () -> {
          try {
            if (manager.isWifiBound()) {
              JSObject o = new JSObject();
              o.put("wifiBound", true);
              o.put("alreadyBound", true);
              o.put("silent", true);
              call.resolve(o);
              return;
            }
            String[] creds = manager.prepareWifiCredentialsForMedia();
            pendingWifiSsid = creds[0];
            pendingWifiPassword = creds[1];
            pendingDevice =
                new OpenGoProManager.BleDevice(
                    manager.connectedId(), manager.connectedName(), 0);

            WifiManager wm =
                (WifiManager)
                    getContext().getApplicationContext().getSystemService(Context.WIFI_SERVICE);
            if (wm != null && wm.isWifiEnabled()) {
              bindWifiSilent(call, creds[0], creds[1], true);
              return;
            }

            // Radio apagado: una sola consulta al usuario, luego bind interno.
            bridge
                .getActivity()
                .runOnUiThread(
                    () -> {
                      Intent intent;
                      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                        intent = new Intent(Settings.Panel.ACTION_WIFI);
                      } else {
                        intent = new Intent(Settings.ACTION_WIFI_SETTINGS);
                      }
                      startActivityForResult(call, intent, "onWifiRadioThenBindMedia");
                    });
          } catch (Exception e) {
            pendingWifiSsid = null;
            pendingWifiPassword = null;
            pendingDevice = null;
            call.reject(e.getMessage());
          }
        });
  }

  @ActivityCallback
  private void onWifiRadioThenBindMedia(PluginCall call, ActivityResult result) {
    WifiManager wm =
        (WifiManager) getContext().getApplicationContext().getSystemService(Context.WIFI_SERVICE);
    if (wm == null || !wm.isWifiEnabled()) {
      pendingWifiSsid = null;
      pendingWifiPassword = null;
      pendingDevice = null;
      call.reject("Activa el Wi‑Fi una vez para poder descargar clips. Luego PATT lo usa solo.");
      return;
    }
    String ssid = pendingWifiSsid;
    String pass = pendingWifiPassword;
    if (ssid == null || pass == null) {
      call.reject("No hay credenciales Wi‑Fi de la GoPro.");
      return;
    }
    bindWifiSilent(call, ssid, pass, false);
  }

  /** Bind al AP sin ACTION_WIFI_ADD_NETWORKS (evita molestar en cada descarga). */
  private void bindWifiSilent(PluginCall call, String ssid, String password, boolean allowDialogFallback) {
    io.execute(
        () -> {
          try {
            manager.finishWifiAndHttp(ssid, password);
            JSObject o = new JSObject();
            OpenGoProManager.BleDevice d = pendingDevice;
            o.put("id", d != null ? d.id : manager.connectedId());
            o.put("name", d != null ? d.name : manager.connectedName());
            o.put("wifiSsid", ssid);
            o.put("wifiBound", true);
            o.put("silent", true);
            call.resolve(o);
          } catch (Exception e) {
            if (allowDialogFallback) {
              android.util.Log.w(
                  "PATT-GoPro", "Bind silencioso falló; diálogo Wi‑Fi: " + e.getMessage());
              bridge
                  .getActivity()
                  .runOnUiThread(() -> launchWifiDialog(call, ssid, password));
              return;
            }
            call.reject(
                e.getMessage() != null
                    ? e.getMessage()
                    : "No se pudo unir al Wi‑Fi de la GoPro.");
          } finally {
            if (!allowDialogFallback || manager.isWifiBound()) {
              pendingWifiSsid = null;
              pendingWifiPassword = null;
              pendingDevice = null;
            }
          }
        });
  }

  @PluginMethod
  public void connect(PluginCall call) {
    if (!ensurePerms(call)) return;
    String deviceId = call.getString("deviceId");
    if (deviceId == null || deviceId.isEmpty()) {
      call.reject("Falta deviceId");
      return;
    }
    // Bajada: solo BLE. Lab / descarga: withWifi=true (por defecto).
    boolean withWifi = !Boolean.FALSE.equals(call.getBoolean("withWifi", true));
    String pairingPin = call.getString("pin");
    io.execute(
        () -> {
          try {
            OpenGoProManager.ConnectPrep prep = manager.connectBleAndEnableAp(deviceId, pairingPin);
            pendingWifiSsid = prep.wifiSsid;
            pendingWifiPassword = prep.wifiPassword;
            pendingDevice = prep.device;
            if (!withWifi && !prep.requiresWifiControl) {
              manager.finishBleOnlySession(prep);
              JSObject o = new JSObject();
              o.put("id", prep.device.id);
              o.put("name", prep.device.name);
              o.put("rssi", prep.device.rssi);
              o.put("wifiSsid", prep.wifiSsid);
              o.put("wifiBound", false);
              o.put("bleOnly", true);
              pendingWifiSsid = null;
              pendingWifiPassword = null;
              pendingDevice = null;
              call.resolve(o);
              return;
            }
            if (prep.requiresWifiControl
                && prep.wifiSsid != null
                && !prep.wifiSsid.trim().isEmpty()
                && !manager.hasActiveCameraWifiNetwork()) {
              if (!manager.hasKnownLegacyWifiCredentials()) {
                call.reject(
                    "BLU3 conoce el nombre de la red, pero no su contraseña. Conéctate manualmente una vez o usa «Reparar WiFi Session» y vuelve a emparejar.");
                return;
              }
              pendingWifiSsid = prep.wifiSsid;
              pendingWifiPassword = prep.wifiPassword;
              pendingDevice = prep.device;
              bridge
                  .getActivity()
                  .runOnUiThread(() -> launchWifiDialog(call, prep.wifiSsid, prep.wifiPassword));
              return;
            }
            WifiManager wm =
                (WifiManager)
                    getContext().getApplicationContext().getSystemService(Context.WIFI_SERVICE);
            if (wm != null && wm.isWifiEnabled()) {
              try {
                manager.finishWifiAndHttp(prep.wifiSsid, prep.wifiPassword);
                JSObject o = new JSObject();
                o.put("id", prep.device.id);
                o.put("name", prep.device.name);
                o.put("rssi", prep.device.rssi);
                o.put("wifiSsid", prep.wifiSsid);
                o.put("wifiBound", true);
                o.put("bleOnly", false);
                o.put("silent", true);
                pendingWifiSsid = null;
                pendingWifiPassword = null;
                pendingDevice = null;
                call.resolve(o);
                return;
              } catch (OpenGoProManager.PairingPinRequiredException pinRequired) {
                showPairingPinDialog(call);
                return;
              } catch (Exception silentFail) {
                android.util.Log.w(
                    "PATT-GoPro", "Connect Wi‑Fi silencioso: " + silentFail.getMessage());
              }
            }
            bridge
                .getActivity()
                .runOnUiThread(() -> launchWifiDialog(call, prep.wifiSsid, prep.wifiPassword));
          } catch (Exception e) {
            call.reject(e.getMessage());
          }
        });
  }

  private void showPairingPinDialog(PluginCall call) {
    Activity act = getActivity();
    if (act == null) {
      call.reject("No hay Activity para mostrar el PIN de la GoPro.");
      return;
    }
    act.runOnUiThread(
        () -> {
          EditText input = new EditText(act);
          input.setInputType(InputType.TYPE_CLASS_NUMBER);
          input.setFilters(new InputFilter[] {new InputFilter.LengthFilter(6)});
          input.setHint("PIN de la cámara");
          AlertDialog dialog =
              new AlertDialog.Builder(act)
                  .setTitle("PIN de GoPro Session")
                  .setMessage(
                      "Ingresa el PIN que muestra la cámara. Si ya está en CONTROL y no muestra PIN, pulsa «Ya está conectada».")
                  .setView(input)
                  .setPositiveButton("Conectar", null)
                  .setNeutralButton("Ya está conectada", null)
                  .setNegativeButton(
                      "Cancelar",
                      (d, w) -> call.reject("Emparejamiento de GoPro Session cancelado."))
                  .create();
          dialog.setOnShowListener(
              d -> {
                dialog
                    .getButton(AlertDialog.BUTTON_POSITIVE)
                    .setOnClickListener(
                        v -> {
                          String pin = input.getText().toString().trim();
                          if (pin.length() < 4) {
                            input.setError("Ingresa el PIN de la cámara");
                            return;
                          }
                          dialog.dismiss();
                          finishLegacyCameraConnection(call, pin);
                        });
                dialog
                    .getButton(AlertDialog.BUTTON_NEUTRAL)
                    .setOnClickListener(
                        v -> {
                          dialog.dismiss();
                          finishLegacyCameraConnection(call, null);
                        });
              });
          dialog.show();
        });
  }

  private void finishLegacyCameraConnection(PluginCall call, String pin) {
    io.execute(
        () -> {
          try {
            if (pin == null) manager.acceptLegacyCameraAsPaired();
            else manager.completePairingWithPin(pin);
            String[] wifi = manager.getCachedWifiCredentials();
            JSObject o = new JSObject();
            o.put("id", manager.connectedId());
            o.put("name", manager.connectedName());
            o.put("rssi", 0);
            o.put("wifiSsid", wifi[0]);
            o.put("wifiBound", true);
            o.put("bleOnly", false);
            o.put("silent", true);
            pendingWifiSsid = null;
            pendingWifiPassword = null;
            pendingDevice = null;
            call.resolve(o);
          } catch (Exception e) {
            call.reject(e.getMessage());
          }
        });
  }

  private void launchWifiDialog(PluginCall call, String ssid, String password) {
    try {
      Activity act = getActivity();
      if (act == null) {
        call.reject("No hay Activity para mostrar el diálogo Wi‑Fi.");
        return;
      }
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
        ArrayList<WifiNetworkSuggestion> suggestions = new ArrayList<>();
        suggestions.add(
            new WifiNetworkSuggestion.Builder()
                .setSsid(ssid)
                .setWpa2Passphrase(password)
                .setIsAppInteractionRequired(true)
                .build());
        Intent intent = new Intent(Settings.ACTION_WIFI_ADD_NETWORKS);
        intent.putParcelableArrayListExtra(Settings.EXTRA_WIFI_NETWORK_LIST, suggestions);
        startActivityForResult(call, intent, "onWifiAddResult");
      } else {
        io.execute(() -> completeWifi(call, true));
      }
    } catch (Exception e) {
      call.reject(
          "No se pudo abrir el diálogo Wi‑Fi de Android: "
              + e.getMessage()
              + ". Revisa permisos de ubicación y dispositivos cercanos.");
    }
  }

  @ActivityCallback
  private void onWifiAddResult(PluginCall call, ActivityResult result) {
    boolean ok = result != null && result.getResultCode() == Activity.RESULT_OK;
    io.execute(() -> completeWifi(call, ok));
  }

  private void completeWifi(PluginCall call, boolean dialogAccepted) {
    try {
      if (!dialogAccepted) {
        // Aun así intentamos el specifier (algunos OEM no devuelven OK).
        android.util.Log.w("PATT-GoPro", "Diálogo WiFi no aceptado o cancelado; se reintenta bind.");
      }
      String ssid = pendingWifiSsid;
      String pass = pendingWifiPassword;
      if (ssid == null || pass == null) {
        call.reject("No hay credenciales Wi‑Fi pendientes.");
        return;
      }
      manager.finishWifiAndHttp(ssid, pass);
      OpenGoProManager.BleDevice d = pendingDevice;
      JSObject o = new JSObject();
      o.put("id", d != null ? d.id : "");
      o.put("name", d != null ? d.name : "GoPro");
      o.put("rssi", d != null ? d.rssi : 0);
      o.put("wifiSsid", ssid);
      o.put("wifiBound", true);
      o.put("bleOnly", false);
      call.resolve(o);
    } catch (OpenGoProManager.PairingPinRequiredException pinRequired) {
      showPairingPinDialog(call);
    } catch (Exception e) {
      try {
        // Si falló solo el Wi‑Fi tras ensureWifiForMedia, no cortar BLE de la bajada.
        if (manager.connectedId() == null || manager.connectedId().isEmpty()) {
          manager.disconnect();
        }
      } catch (Exception ignored) {
      }
      String msg = e.getMessage() != null ? e.getMessage() : "Error Wi‑Fi GoPro";
      if (!dialogAccepted) {
        msg =
            "Debes aceptar el diálogo de Android para guardar/conectar la red «"
                + pendingWifiSsid
                + "». "
                + msg;
      }
      call.reject(msg);
    } finally {
      pendingWifiSsid = null;
      pendingWifiPassword = null;
      pendingDevice = null;
    }
  }

  @PluginMethod
  public void getSessionStatus(PluginCall call) {
    io.execute(
        () -> {
          try {
            OpenGoProManager.SessionStatus s = manager.getSessionStatus();
            // Si hay Wi‑Fi, refresca batería/encoding desde HTTP.
            if (s.wifiBound) {
              try {
                s = manager.refreshStatusFromHttp();
              } catch (Exception ignored) {
                // Releer para que un fallo HTTP legacy no deje un estado "lista" antiguo.
                s = manager.getSessionStatus();
              }
            }
            JSObject o = new JSObject();
            o.put("paired", s.paired);
            o.put("wifiBound", s.wifiBound);
            o.put("encoding", s.encoding);
            o.put("busy", s.busy);
            o.put("batteryPercent", s.batteryPercent);
            o.put("deviceId", s.deviceId);
            o.put("deviceName", s.deviceName);
            o.put("wifiSsid", s.wifiSsid);
            o.put("rideGpsRecording", s.rideGpsRecording);
            o.put("rideGpsPaused", s.rideGpsPaused);
            call.resolve(o);
          } catch (Exception e) {
            call.reject(e.getMessage());
          }
        });
  }

  @PluginMethod
  public void disconnect(PluginCall call) {
    io.execute(
        () -> {
          manager.disconnect();
          call.resolve();
        });
  }

  @PluginMethod
  public void startShutter(PluginCall call) {
    io.execute(
        () -> {
          try {
            manager.startShutter();
            call.resolve();
          } catch (Exception e) {
            call.reject(e.getMessage());
          }
        });
  }

  @PluginMethod
  public void stopShutter(PluginCall call) {
    io.execute(
        () -> {
          try {
            manager.stopShutter();
            call.resolve();
          } catch (Exception e) {
            call.reject(e.getMessage());
          }
        });
  }

  @PluginMethod
  public void syncRidePhase(PluginCall call) {
    boolean gpsRecording = Boolean.TRUE.equals(call.getBoolean("gpsRecording", false));
    boolean gpsPaused = Boolean.TRUE.equals(call.getBoolean("gpsPaused", false));
    boolean startGateCrossed = Boolean.TRUE.equals(call.getBoolean("startGateCrossed", false));
    boolean hasPublishedGates = Boolean.TRUE.equals(call.getBoolean("hasPublishedGates", false));
    manager.syncRidePhase(gpsRecording, gpsPaused, startGateCrossed, hasPublishedGates);
    call.resolve();
  }

  @PluginMethod
  public void listMedia(PluginCall call) {
    io.execute(
        () -> {
          try {
            List<OpenGoProManager.MediaItem> items = manager.listCameraMedia();
            JSArray arr = new JSArray();
            for (OpenGoProManager.MediaItem m : items) {
              JSObject o = new JSObject();
              o.put("path", m.path);
              o.put("name", m.name);
              o.put("folder", m.folder);
              o.put("size", m.size);
              o.put("createdAtMs", m.createdAtMs);
              o.put("modifiedAtMs", m.modifiedAtMs);
              arr.put(o);
            }
            JSObject ret = new JSObject();
            ret.put("items", arr);
            call.resolve(ret);
          } catch (Exception e) {
            call.reject(e.getMessage());
          }
        });
  }

  @PluginMethod
  public void downloadMedia(PluginCall call) {
    String path = call.getString("path");
    if (path == null || path.trim().isEmpty()) {
      call.reject("Falta path del vídeo (ej. 100GOPRO/GX01….MP4)");
      return;
    }
    io.execute(
        () -> {
          try {
            OpenGoProManager.DownloadedClip f = manager.downloadMediaByPath(path.trim());
            JSObject o = new JSObject();
            o.put("path", f.path);
            o.put("name", f.name);
            o.put("size", f.size);
            JSObject ret = new JSObject();
            JSArray arr = new JSArray();
            arr.put(o);
            ret.put("files", arr);
            call.resolve(ret);
          } catch (Exception e) {
            call.reject(e.getMessage());
          }
        });
  }

  @PluginMethod
  public void downloadRideClips(PluginCall call) {
    Long since = call.getLong("sinceEpochMs");
    Long until = call.getLong("untilEpochMs");
    long s = since != null ? since : 0L;
    long u = until != null ? until : System.currentTimeMillis();
    io.execute(
        () -> {
          try {
            List<OpenGoProManager.DownloadedClip> files = manager.downloadRideClips(s, u);
            JSArray arr = new JSArray();
            for (OpenGoProManager.DownloadedClip f : files) {
              JSObject o = new JSObject();
              o.put("path", f.path);
              o.put("name", f.name);
              o.put("size", f.size);
              arr.put(o);
            }
            JSObject ret = new JSObject();
            ret.put("files", arr);
            call.resolve(ret);
          } catch (Exception e) {
            call.reject(e.getMessage());
          }
        });
  }

  /** Copia un clip local (filesDir) a Movies/BLU3 en la galería del teléfono. */
  @PluginMethod
  public void rotateVideo(PluginCall call) {
    String inputPath = call.getString("inputPath");
    Integer degrees = call.getInt("degrees", 0);
    if (inputPath == null || inputPath.trim().isEmpty()) {
      call.reject("Falta inputPath del vídeo.");
      return;
    }
    io.execute(
        () -> {
          try {
            String out = manager.rotateVideo(inputPath.trim(), degrees != null ? degrees : 0);
            JSObject ret = new JSObject();
            ret.put("path", out);
            call.resolve(ret);
          } catch (Exception e) {
            call.reject(e.getMessage());
          }
        });
  }

  @PluginMethod
  public void compressVideo(PluginCall call) {
    String inputPath = call.getString("inputPath");
    Integer maxDimension = call.getInt("maxDimension", 720);
    if (inputPath == null || inputPath.trim().isEmpty()) {
      call.reject("Falta inputPath del vídeo.");
      return;
    }
    io.execute(
        () -> {
          try {
            String out =
                manager.compressVideo(
                    inputPath.trim(), maxDimension != null ? maxDimension : 720);
            JSObject ret = new JSObject();
            ret.put("path", out);
            call.resolve(ret);
          } catch (Exception e) {
            call.reject(e.getMessage());
          }
        });
  }

  @PluginMethod
  public void editVideo(PluginCall call) {
    String inputPath = call.getString("inputPath");
    Integer degrees = call.getInt("degrees", 0);
    Float brightness = call.getFloat("brightness", 0f);
    Float contrast = call.getFloat("contrast", 1f);
    Float saturation = call.getFloat("saturation", 1f);
    if (inputPath == null || inputPath.trim().isEmpty()) {
      call.reject("Falta inputPath del vídeo.");
      return;
    }
    io.execute(
        () -> {
          try {
            String out =
                manager.editVideo(
                    inputPath.trim(),
                    degrees != null ? degrees : 0,
                    brightness != null ? brightness : 0f,
                    contrast != null ? contrast : 1f,
                    saturation != null ? saturation : 1f);
            JSObject ret = new JSObject();
            ret.put("path", out);
            call.resolve(ret);
          } catch (Exception e) {
            call.reject(e.getMessage());
          }
        });
  }

  @PluginMethod
  public void saveToGallery(PluginCall call) {
    String path = call.getString("path");
    if (path == null || path.trim().isEmpty()) {
      call.reject("Falta path del vídeo local.");
      return;
    }
    String displayName = call.getString("displayName");
    io.execute(
        () -> {
          try {
            OpenGoProManager.GallerySaveResult r =
                manager.saveClipToPhoneGallery(path.trim(), displayName);
            JSObject ret = new JSObject();
            ret.put("contentUri", r.contentUri);
            ret.put("displayName", r.displayName);
            call.resolve(ret);
          } catch (Exception e) {
            call.reject(e.getMessage());
          }
        });
  }

  /** Lee METADATA_KEY_VIDEO_ROTATION del MP4 (GoPro de lado / vertical). */
  @PluginMethod
  public void getVideoRotation(PluginCall call) {
    String path = call.getString("path");
    if (path == null || path.trim().isEmpty()) {
      call.reject("Falta path del vídeo local.");
      return;
    }
    io.execute(
        () -> {
          try {
            int deg = manager.readVideoRotationDegrees(path.trim());
            JSObject ret = new JSObject();
            ret.put("degrees", deg);
            call.resolve(ret);
          } catch (Exception e) {
            call.reject(e.getMessage());
          }
        });
  }

  private boolean permGranted(String permission) {
    if (Build.VERSION.SDK_INT < 23) return true;
    // Permisos que no existen en API baja
    if (Manifest.permission.BLUETOOTH_SCAN.equals(permission) && Build.VERSION.SDK_INT < 31) {
      return true;
    }
    if (Manifest.permission.BLUETOOTH_CONNECT.equals(permission) && Build.VERSION.SDK_INT < 31) {
      return true;
    }
    if (Manifest.permission.NEARBY_WIFI_DEVICES.equals(permission) && Build.VERSION.SDK_INT < 33) {
      return true;
    }
    return ContextCompat.checkSelfPermission(getContext(), permission)
        == PackageManager.PERMISSION_GRANTED;
  }

  private boolean hasAllGoProPerms() {
    if (Build.VERSION.SDK_INT >= 31) {
      if (!permGranted(Manifest.permission.BLUETOOTH_SCAN)) return false;
      if (!permGranted(Manifest.permission.BLUETOOTH_CONNECT)) return false;
    }
    if (Build.VERSION.SDK_INT >= 33) {
      if (!permGranted(Manifest.permission.NEARBY_WIFI_DEVICES)) return false;
    }
    // Ubicación: necesaria en muchos OEM para ver/unir Wi‑Fi (y en API < 33).
    return permGranted(Manifest.permission.ACCESS_FINE_LOCATION);
  }

  private boolean ensurePerms(PluginCall call) {
    if (hasAllGoProPerms()) return true;
    requestPermissionForAlias("gopro", call, "goproPerms");
    return false;
  }

  @PermissionCallback
  private void goproPerms(PluginCall call) {
    if (!hasAllGoProPerms()) {
      call.reject(
          "Faltan permisos: Bluetooth, ubicación (precisa) y Wi‑Fi cercano. "
              + "Ábrelos en Ajustes → Apps → PATT → Permisos.");
      return;
    }
    String method = call.getMethodName();
    if ("scan".equals(method)) scan(call);
    else if ("connect".equals(method)) connect(call);
    else if ("ensureWifiForMedia".equals(method)) ensureWifiForMedia(call);
    else if ("ensureBluetoothOn".equals(method)) ensureBluetoothOn(call);
    else if ("ensureWifiRadioOn".equals(method)) ensureWifiRadioOn(call);
    else call.resolve();
  }
}
