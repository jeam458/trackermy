package com.dhtracker.app.plugins;

import android.Manifest;
import android.content.Intent;
import android.content.pm.PackageManager;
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
}
