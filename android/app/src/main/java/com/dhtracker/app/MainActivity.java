package com.dhtracker.app;

import android.content.Intent;
import android.os.Bundle;
import com.dhtracker.app.plugins.OpenGoProPlugin;
import com.dhtracker.app.plugins.OpenHero4SessionPlugin;
import com.dhtracker.app.plugins.OpenInsta360Plugin;
import com.dhtracker.app.plugins.PattRidePlugin;
import com.getcapacitor.BridgeActivity;

/**
 * singleTask + OAuth: el retorno desde el navegador llama onNewIntent;
 * hay que actualizar el intent para que Capacitor/App dispare appUrlOpen con la URL.
 */
public class MainActivity extends BridgeActivity {

  @Override
  public void onCreate(Bundle savedInstanceState) {
    registerPlugin(OpenGoProPlugin.class);
    registerPlugin(OpenHero4SessionPlugin.class);
    registerPlugin(OpenInsta360Plugin.class);
    registerPlugin(PattRidePlugin.class);
    super.onCreate(savedInstanceState);
  }

  @Override
  protected void onNewIntent(Intent intent) {
    super.onNewIntent(intent);
    setIntent(intent);
  }
}
