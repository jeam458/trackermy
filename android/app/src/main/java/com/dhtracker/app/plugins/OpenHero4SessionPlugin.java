package com.dhtracker.app.plugins;

import com.dhtracker.app.hero4session.OpenHero4SessionManager;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/** Plugin Capacitor para GoPro HERO4 Session (WiFi HTTP legacy en 10.5.5.9). */
@CapacitorPlugin(name = "OpenHero4Session")
public class OpenHero4SessionPlugin extends Plugin {
  private OpenHero4SessionManager manager;
  private final ExecutorService io = Executors.newSingleThreadExecutor();

  @Override
  public void load() {
    manager = new OpenHero4SessionManager(getContext());
    manager.setEncodingListener((active) -> {
      JSObject ev = new JSObject();
      ev.put("active", active);
      notifyListeners("encodingActive", ev);
    });
  }

  @PluginMethod
  public void scan(PluginCall call) {
    call.resolve(new JSObject().put("devices", new JSArray()));
  }

  @PluginMethod
  public void stopScan(PluginCall call) {
    call.resolve();
  }

  @PluginMethod
  public void connect(PluginCall call) {
    String deviceId = call.getString("deviceId");
    if (deviceId == null || deviceId.isEmpty()) {
      call.reject("Falta deviceId");
      return;
    }
    io.execute(() -> {
      try {
        OpenHero4SessionManager.Device d = manager.connect(deviceId, true);
        JSObject o = new JSObject();
        o.put("id", d.id);
        o.put("name", d.name);
        o.put("ip", d.ip);
        o.put("wifiBound", true);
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
  public void ensureWifiForMedia(PluginCall call) {
    call.resolve(new JSObject().put("wifiBound", true));
  }

  @PluginMethod
  public void releaseMediaWifi(PluginCall call) {
    call.resolve(new JSObject().put("wifiBound", false));
  }

  @PluginMethod
  public void getSessionStatus(PluginCall call) {
    io.execute(() -> {
      try {
        OpenHero4SessionManager.SessionStatus s = manager.getSessionStatus();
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
  public void listMedia(PluginCall call) {
    io.execute(() -> {
      try {
        JSArray arr = new JSArray();
        call.resolve(new JSObject().put("items", arr));
      } catch (Exception e) {
        call.reject(e.getMessage());
      }
    });
  }

  @PluginMethod
  public void downloadMedia(PluginCall call) {
    call.resolve(new JSObject().put("files", new JSArray()));
  }

  @PluginMethod
  public void downloadRideClips(PluginCall call) {
    call.resolve(new JSObject().put("files", new JSArray()));
  }
}
