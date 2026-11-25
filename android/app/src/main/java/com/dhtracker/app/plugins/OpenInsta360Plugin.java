package com.dhtracker.app.plugins;

import android.Manifest;
import android.app.Activity;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.net.wifi.WifiManager;
import android.os.Build;
import androidx.activity.result.ActivityResult;
import androidx.core.content.ContextCompat;
import com.dhtracker.app.insta360.OpenInsta360Manager;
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
    name = "OpenInsta360",
    permissions = {
      @Permission(
          alias = "insta360",
          strings = {
            Manifest.permission.BLUETOOTH_SCAN,
            Manifest.permission.BLUETOOTH_CONNECT,
            Manifest.permission.NEARBY_WIFI_DEVICES,
            Manifest.permission.ACCESS_FINE_LOCATION,
            Manifest.permission.ACCESS_COARSE_LOCATION,
            Manifest.permission.ACCESS_WIFI_STATE,
            Manifest.permission.CHANGE_WIFI_STATE
          })
    })
public class OpenInsta360Plugin extends Plugin {
  private OpenInsta360Manager manager;
  private final ExecutorService io = Executors.newSingleThreadExecutor();

  private String pendingWifiSsid;
  private String pendingWifiPassword;

  @Override
  public void load() {
    manager = new OpenInsta360Manager(getContext());
    manager.setEncodingListener((active) -> {
      JSObject ev = new JSObject();
      ev.put("active", active);
      notifyListeners("encodingActive", ev);
    });
  }

  @PluginMethod
  public void checkPermissionsStatus(PluginCall call) {
    JSObject o = new JSObject();
    o.put("bluetoothScan", permGranted(Manifest.permission.BLUETOOTH_SCAN) || Build.VERSION.SDK_INT < 31);
    o.put("bluetoothConnect", permGranted(Manifest.permission.BLUETOOTH_CONNECT) || Build.VERSION.SDK_INT < 31);
    o.put("nearbyWifi", Build.VERSION.SDK_INT < 33 || permGranted(Manifest.permission.NEARBY_WIFI_DEVICES));
    o.put("fineLocation", permGranted(Manifest.permission.ACCESS_FINE_LOCATION));
    o.put("wifiState", permGranted(Manifest.permission.ACCESS_WIFI_STATE));
    o.put("changeWifi", permGranted(Manifest.permission.CHANGE_WIFI_STATE));
    o.put("allOk", hasAllInsta360Perms());
    o.put("sdkInt", Build.VERSION.SDK_INT);
    call.resolve(o);
  }

  @PluginMethod
  public void requestGoProPermissions(PluginCall call) {
    requestPermissionForAlias("insta360", call, "insta360PermsRequestOnly");
  }

  @PermissionCallback
  private void insta360PermsRequestOnly(PluginCall call) {
    JSObject o = new JSObject();
    o.put("bluetoothScan", permGranted(Manifest.permission.BLUETOOTH_SCAN) || Build.VERSION.SDK_INT < 31);
    o.put("bluetoothConnect", permGranted(Manifest.permission.BLUETOOTH_CONNECT) || Build.VERSION.SDK_INT < 31);
    o.put("nearbyWifi", Build.VERSION.SDK_INT < 33 || permGranted(Manifest.permission.NEARBY_WIFI_DEVICES));
    o.put("fineLocation", permGranted(Manifest.permission.ACCESS_FINE_LOCATION));
    o.put("wifiState", permGranted(Manifest.permission.ACCESS_WIFI_STATE));
    o.put("changeWifi", permGranted(Manifest.permission.CHANGE_WIFI_STATE));
    o.put("allOk", hasAllInsta360Perms());
    call.resolve(o);
  }

  @PluginMethod
  public void openAppPermissionSettings(PluginCall call) {
    try {
      Intent intent = new Intent(android.provider.Settings.ACTION_APPLICATION_DETAILS_SETTINGS);
      intent.setData(android.net.Uri.parse("package:" + getContext().getPackageName()));
      intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
      getActivity().startActivity(intent);
      call.resolve();
    } catch (Exception e) {
      call.reject(e.getMessage());
    }
  }

  @PluginMethod
  public void scan(PluginCall call) {
    if (!ensurePerms(call)) return;
    io.execute(() -> {
      try {
        List<OpenInsta360Manager.CameraDevice> devices = manager.scan(5000);
        JSArray arr = new JSArray();
        for (OpenInsta360Manager.CameraDevice d : devices) {
          JSObject o = new JSObject();
          o.put("id", d.id);
          o.put("name", d.name);
          o.put("ip", d.ip);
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
    io.execute(() -> {
      manager.stopScan();
      call.resolve();
    });
  }

  @PluginMethod
  public void ensureWifiRadioOn(PluginCall call) {
    if (!ensurePerms(call)) return;
    WifiManager wm = (WifiManager) getContext().getApplicationContext().getSystemService(Context.WIFI_SERVICE);
    if (wm != null && wm.isWifiEnabled()) {
      JSObject o = new JSObject();
      o.put("enabled", true);
      o.put("alreadyOn", true);
      call.resolve(o);
      return;
    }
    Intent intent;
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
      intent = new Intent(android.provider.Settings.Panel.ACTION_WIFI);
    } else {
      intent = new Intent(android.provider.Settings.ACTION_WIFI_SETTINGS);
    }
    bridge.getActivity().runOnUiThread(() -> startActivityForResult(call, intent, "onWifiRadioPanelResult"));
  }

  @ActivityCallback
  private void onWifiRadioPanelResult(PluginCall call, ActivityResult result) {
    WifiManager wm = (WifiManager) getContext().getApplicationContext().getSystemService(Context.WIFI_SERVICE);
    boolean on = wm != null && wm.isWifiEnabled();
    if (!on) {
      call.reject("Activa el Wi-Fi del teléfono para comunicar con Insta360.");
      return;
    }
    JSObject o = new JSObject();
    o.put("enabled", true);
    o.put("alreadyOn", false);
    call.resolve(o);
  }

  @PluginMethod
  public void connect(PluginCall call) {
    if (!ensurePerms(call)) return;
    String deviceId = call.getString("deviceId");
    if (deviceId == null || deviceId.isEmpty()) {
      call.reject("Falta deviceId");
      return;
    }
    boolean withWifi = !Boolean.FALSE.equals(call.getBoolean("withWifi", true));
    io.execute(() -> {
      try {
        if (withWifi) {
          WifiManager wm = (WifiManager) getContext().getApplicationContext().getSystemService(Context.WIFI_SERVICE);
          if (wm != null && wm.isWifiEnabled()) {
            OpenInsta360Manager.ConnectResult res = manager.connect(deviceId, true);
            pendingWifiSsid = res.ssid;
            pendingWifiPassword = res.password;
            JSObject o = new JSObject();
            o.put("id", res.device.id);
            o.put("name", res.device.name);
            o.put("ip", res.device.ip);
            o.put("wifiBound", true);
            o.put("silent", true);
            call.resolve(o);
            return;
          }
        }
        OpenInsta360Manager.ConnectResult res = manager.connect(deviceId, withWifi);
        pendingWifiSsid = res.ssid;
        pendingWifiPassword = res.password;
        JSObject o = new JSObject();
        o.put("id", res.device.id);
        o.put("name", res.device.name);
        o.put("ip", res.device.ip);
        o.put("wifiBound", withWifi);
        call.resolve(o);
      } catch (Exception e) {
        call.reject(e.getMessage());
      }
    });
  }

  @PluginMethod
  public void disconnect(PluginCall call) {
    io.execute(() -> {
      manager.disconnect();
      call.resolve();
    });
  }

  @PluginMethod
  public void ensureWifiForMedia(PluginCall call) {
    if (!ensurePerms(call)) return;
    io.execute(() -> {
      try {
        if (manager.isWifiBound()) {
          JSObject o = new JSObject();
          o.put("wifiBound", true);
          o.put("alreadyBound", true);
          call.resolve(o);
          return;
        }
        String[] creds = manager.prepareWifiCredentialsForMedia();
        pendingWifiSsid = creds[0];
        pendingWifiPassword = creds[1];
        WifiManager wm = (WifiManager) getContext().getApplicationContext().getSystemService(Context.WIFI_SERVICE);
        if (wm != null && wm.isWifiEnabled()) {
          manager.finishWifiAndHttp(creds[0], creds[1]);
          JSObject o = new JSObject();
          o.put("wifiBound", true);
          o.put("alreadyBound", true);
          o.put("silent", true);
          call.resolve(o);
          return;
        }
        bridge.getActivity().runOnUiThread(() -> {
          Intent intent;
          if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            intent = new Intent(android.provider.Settings.Panel.ACTION_WIFI);
          } else {
            intent = new Intent(android.provider.Settings.ACTION_WIFI_SETTINGS);
          }
          startActivityForResult(call, intent, "onWifiRadioThenBindMedia");
        });
      } catch (Exception e) {
        pendingWifiSsid = null;
        pendingWifiPassword = null;
        call.reject(e.getMessage());
      }
    });
  }

  @ActivityCallback
  private void onWifiRadioThenBindMedia(PluginCall call, ActivityResult result) {
    WifiManager wm = (WifiManager) getContext().getApplicationContext().getSystemService(Context.WIFI_SERVICE);
    if (wm == null || !wm.isWifiEnabled()) {
      pendingWifiSsid = null;
      pendingWifiPassword = null;
      call.reject("Activa el Wi-Fi una vez para poder descargar clips. Luego PATT lo usa solo.");
      return;
    }
    String ssid = pendingWifiSsid;
    String pass = pendingWifiPassword;
    if (ssid == null || pass == null) {
      call.reject("No hay credenciales Wi-Fi de Insta360.");
      return;
    }
    try {
      manager.finishWifiAndHttp(ssid, pass);
      JSObject o = new JSObject();
      o.put("wifiBound", true);
      o.put("silent", true);
      call.resolve(o);
    } catch (Exception e) {
      call.reject(e.getMessage());
    } finally {
      pendingWifiSsid = null;
      pendingWifiPassword = null;
    }
  }

  @PluginMethod
  public void releaseMediaWifi(PluginCall call) {
    io.execute(() -> {
      try {
        manager.releaseMediaWifi();
        JSObject o = new JSObject();
        o.put("wifiBound", false);
        call.resolve(o);
      } catch (Exception e) {
        call.reject(e.getMessage());
      }
    });
  }

  @PluginMethod
  public void getSessionStatus(PluginCall call) {
    io.execute(() -> {
      try {
        OpenInsta360Manager.SessionStatus s = manager.getSessionStatus();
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
  public void startShutter(PluginCall call) {
    io.execute(() -> {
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
    io.execute(() -> {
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
    io.execute(() -> {
      try {
        List<OpenInsta360Manager.MediaItem> items = manager.listCameraMedia();
        JSArray arr = new JSArray();
        for (OpenInsta360Manager.MediaItem m : items) {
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
      call.reject("Falta path del vídeo (ej. DCIM/100MEDIA/INS01....INSV)");
      return;
    }
    io.execute(() -> {
      try {
        OpenInsta360Manager.DownloadedClip f = manager.downloadMediaByPath(path.trim());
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
    io.execute(() -> {
      try {
        List<OpenInsta360Manager.DownloadedClip> files = manager.downloadRideClips(s, u);
        JSArray arr = new JSArray();
        for (OpenInsta360Manager.DownloadedClip f : files) {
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

  private boolean permGranted(String permission) {
    if (Build.VERSION.SDK_INT < 23) return true;
    if (Manifest.permission.BLUETOOTH_SCAN.equals(permission) && Build.VERSION.SDK_INT < 31) return true;
    if (Manifest.permission.BLUETOOTH_CONNECT.equals(permission) && Build.VERSION.SDK_INT < 31) return true;
    if (Manifest.permission.NEARBY_WIFI_DEVICES.equals(permission) && Build.VERSION.SDK_INT < 33) return true;
    return ContextCompat.checkSelfPermission(getContext(), permission) == PackageManager.PERMISSION_GRANTED;
  }

  private boolean hasAllInsta360Perms() {
    if (Build.VERSION.SDK_INT >= 31) {
      if (!permGranted(Manifest.permission.BLUETOOTH_SCAN)) return false;
      if (!permGranted(Manifest.permission.BLUETOOTH_CONNECT)) return false;
    }
    if (Build.VERSION.SDK_INT >= 33) {
      if (!permGranted(Manifest.permission.NEARBY_WIFI_DEVICES)) return false;
    }
    if (!permGranted(Manifest.permission.ACCESS_FINE_LOCATION)) return false;
    if (!permGranted(Manifest.permission.ACCESS_WIFI_STATE)) return false;
    if (!permGranted(Manifest.permission.CHANGE_WIFI_STATE)) return false;
    return true;
  }

  private boolean ensurePerms(PluginCall call) {
    if (hasAllInsta360Perms()) return true;
    requestPermissionForAlias("insta360", call, "insta360Perms");
    return false;
  }

  @PermissionCallback
  private void insta360Perms(PluginCall call) {
    if (!hasAllInsta360Perms()) {
      call.reject("Faltan permisos: Bluetooth, ubicación precisa y Wi-Fi. Ábrelos en Ajustes → Apps → PATT → Permisos.");
      return;
    }
    String method = call.getMethodName();
    if ("scan".equals(method)) scan(call);
    else if ("connect".equals(method)) connect(call);
    else if ("ensureWifiForMedia".equals(method)) ensureWifiForMedia(call);
    else if ("ensureWifiRadioOn".equals(method)) ensureWifiRadioOn(call);
    else call.resolve();
  }
}
