package com.dhtracker.app.plugins;

import android.Manifest;
import android.annotation.SuppressLint;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.location.Location;
import android.location.LocationManager;
import android.net.Uri;
import android.os.Build;
import android.os.PowerManager;
import android.provider.Settings;
import androidx.core.content.ContextCompat;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;

@CapacitorPlugin(
    name = "PattRide",
    permissions = {
      @Permission(
          alias = "notifications",
          strings = {Manifest.permission.POST_NOTIFICATIONS})
    })
public class PattRidePlugin extends Plugin {

  @PluginMethod
  public void requestPostNotifications(PluginCall call) {
    if (Build.VERSION.SDK_INT < 33) {
      call.resolve();
      return;
    }
    if (ContextCompat.checkSelfPermission(getContext(), Manifest.permission.POST_NOTIFICATIONS)
        == PackageManager.PERMISSION_GRANTED) {
      call.resolve();
      return;
    }
    requestPermissionForAlias("notifications", call, "notifPerms");
  }

  @PermissionCallback
  private void notifPerms(PluginCall call) {
    call.resolve();
  }

  @PluginMethod
  public void isIgnoringBatteryOptimizations(PluginCall call) {
    boolean ignoring = true;
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
      PowerManager pm = (PowerManager) getContext().getSystemService(android.content.Context.POWER_SERVICE);
      ignoring =
          pm != null
              && pm.isIgnoringBatteryOptimizations(getContext().getPackageName());
    }
    JSObject ret = new JSObject();
    ret.put("ignoring", ignoring);
    call.resolve(ret);
  }

  @PluginMethod
  public void requestIgnoreBatteryOptimizations(PluginCall call) {
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
      PowerManager pm = (PowerManager) getContext().getSystemService(android.content.Context.POWER_SERVICE);
      String pkg = getContext().getPackageName();
      if (pm != null && !pm.isIgnoringBatteryOptimizations(pkg)) {
        Intent intent = new Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS);
        intent.setData(Uri.parse("package:" + pkg));
        getActivity().startActivity(intent);
      }
    }
    call.resolve();
  }

  @PluginMethod
  public void openBatteryOptimizationSettings(PluginCall call) {
    try {
      Intent intent = new Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS);
      getActivity().startActivity(intent);
    } catch (Exception e) {
      Intent fallback = new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS);
      fallback.setData(Uri.parse("package:" + getContext().getPackageName()));
      getActivity().startActivity(fallback);
    }
    call.resolve();
  }

  /** Estado real de ubicación: permisos, servicios del sistema y proveedores. */
  @PluginMethod
  public void getLocationStatus(PluginCall call) {
    boolean fine =
        ContextCompat.checkSelfPermission(getContext(), Manifest.permission.ACCESS_FINE_LOCATION)
            == PackageManager.PERMISSION_GRANTED;
    boolean coarse =
        ContextCompat.checkSelfPermission(getContext(), Manifest.permission.ACCESS_COARSE_LOCATION)
            == PackageManager.PERMISSION_GRANTED;
    boolean background =
        Build.VERSION.SDK_INT < Build.VERSION_CODES.Q
            || ContextCompat.checkSelfPermission(
                    getContext(), Manifest.permission.ACCESS_BACKGROUND_LOCATION)
                == PackageManager.PERMISSION_GRANTED;

    LocationManager lm = (LocationManager) getContext().getSystemService(Context.LOCATION_SERVICE);
    boolean servicesEnabled = false;
    boolean gpsProviderEnabled = false;
    boolean networkProviderEnabled = false;
    if (lm != null) {
      try {
        servicesEnabled =
            Build.VERSION.SDK_INT >= Build.VERSION_CODES.P
                ? lm.isLocationEnabled()
                : lm.isProviderEnabled(LocationManager.GPS_PROVIDER)
                    || lm.isProviderEnabled(LocationManager.NETWORK_PROVIDER);
        gpsProviderEnabled = lm.isProviderEnabled(LocationManager.GPS_PROVIDER);
        networkProviderEnabled = lm.isProviderEnabled(LocationManager.NETWORK_PROVIDER);
      } catch (Exception ignored) {
        /* algunos fabricantes lanzan aquí */
      }
    }

    JSObject ret = new JSObject();
    ret.put("fine", fine);
    ret.put("coarse", coarse);
    ret.put("background", background);
    ret.put("servicesEnabled", servicesEnabled);
    ret.put("gpsProviderEnabled", gpsProviderEnabled);
    ret.put("networkProviderEnabled", networkProviderEnabled);
    call.resolve(ret);
  }

  /**
   * Última posición conocida del sistema. Es el plan B cuando el primer fix tarda:
   * sirve para centrar el mapa y arrancar la grabación sin bloquear al ciclista.
   */
  @SuppressLint("MissingPermission")
  @PluginMethod
  public void getLastKnownLocation(PluginCall call) {
    boolean fine =
        ContextCompat.checkSelfPermission(getContext(), Manifest.permission.ACCESS_FINE_LOCATION)
            == PackageManager.PERMISSION_GRANTED;
    boolean coarse =
        ContextCompat.checkSelfPermission(getContext(), Manifest.permission.ACCESS_COARSE_LOCATION)
            == PackageManager.PERMISSION_GRANTED;
    JSObject ret = new JSObject();
    ret.put("found", false);
    if (!fine && !coarse) {
      call.resolve(ret);
      return;
    }

    LocationManager lm = (LocationManager) getContext().getSystemService(Context.LOCATION_SERVICE);
    if (lm == null) {
      call.resolve(ret);
      return;
    }

    Location best = null;
    try {
      for (String provider : lm.getProviders(true)) {
        Location candidate = lm.getLastKnownLocation(provider);
        if (candidate == null) continue;
        if (best == null || candidate.getTime() > best.getTime()) best = candidate;
      }
    } catch (SecurityException ignored) {
      /* permiso revocado entre la comprobación y la lectura */
    }

    if (best == null) {
      call.resolve(ret);
      return;
    }

    ret.put("found", true);
    ret.put("latitude", best.getLatitude());
    ret.put("longitude", best.getLongitude());
    ret.put("accuracy", best.hasAccuracy() ? best.getAccuracy() : null);
    ret.put("timestamp", best.getTime());
    ret.put("provider", best.getProvider());
    call.resolve(ret);
  }

  /** Abre los ajustes de ubicación del sistema, no los de la app. */
  @PluginMethod
  public void openLocationSettings(PluginCall call) {
    try {
      Intent intent = new Intent(Settings.ACTION_LOCATION_SOURCE_SETTINGS);
      intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
      getContext().startActivity(intent);
    } catch (Exception ignored) {
      try {
        Intent fallback = new Intent(Settings.ACTION_SETTINGS);
        fallback.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        getContext().startActivity(fallback);
      } catch (Exception ignored2) {
        /* sin ajustes disponibles */
      }
    }
    call.resolve();
  }
}
