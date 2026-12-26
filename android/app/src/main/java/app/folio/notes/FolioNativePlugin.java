package app.folio.notes;

import android.content.Context;
import android.content.SharedPreferences;
import androidx.annotation.NonNull;
import androidx.biometric.BiometricManager;
import androidx.biometric.BiometricPrompt;
import androidx.core.content.ContextCompat;
import androidx.fragment.app.FragmentActivity;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

@CapacitorPlugin(name = "FolioNative")
public class FolioNativePlugin extends Plugin {
    private static JSObject pendingPayload = null;
    private static FolioNativePlugin instance = null;

    @Override
    public void load() {
        instance = this;
    }

    public static void dispatchIntent(String action, String title, String text) {
        JSObject payload = new JSObject();
        payload.put("action", action);
        if (title != null && !title.isEmpty()) payload.put("title", title);
        if (text != null && !text.isEmpty()) payload.put("text", text);

        if (instance != null && instance.hasListeners("folioIntent")) {
            instance.notifyListeners("folioIntent", payload, true);
        } else {
            pendingPayload = payload;
        }
    }

    @PluginMethod
    public void consumePendingIntent(PluginCall call) {
        JSObject out = pendingPayload;
        pendingPayload = null;
        call.resolve(out != null ? out : new JSObject());
    }

    @PluginMethod
    public void updateWidgets(PluginCall call) {
        String payload = call.getString("payload", "{}");
        SharedPreferences prefs = getContext().getSharedPreferences(
            FolioNotesWidgetProvider.PREFS_NAME, Context.MODE_PRIVATE
        );
        prefs.edit().putString(FolioNotesWidgetProvider.KEY_PAYLOAD, payload).apply();
        FolioNotesWidgetProvider.refreshAll(getContext());
        call.resolve();
    }

    @PluginMethod
    public void consumePendingTaskToggles(PluginCall call) {
        SharedPreferences prefs = getContext().getSharedPreferences(
            FolioNotesWidgetProvider.PREFS_NAME, Context.MODE_PRIVATE
        );
        String raw = prefs.getString(FolioNotesWidgetProvider.KEY_PENDING_TOGGLES, "[]");
        prefs.edit().remove(FolioNotesWidgetProvider.KEY_PENDING_TOGGLES).apply();
        JSObject res = new JSObject();
        res.put("toggles", raw);
        call.resolve(res);
    }

    @PluginMethod
    public void isBiometricAvailable(PluginCall call) {
        BiometricManager bm = BiometricManager.from(getContext());
        int authenticators = BiometricManager.Authenticators.BIOMETRIC_STRONG
            | BiometricManager.Authenticators.DEVICE_CREDENTIAL;
        boolean ok = bm.canAuthenticate(authenticators) == BiometricManager.BIOMETRIC_SUCCESS;
        JSObject res = new JSObject();
        res.put("available", ok);
        call.resolve(res);
    }

    @PluginMethod
    public void authenticateBiometric(PluginCall call) {
        String reason = call.getString("reason", "Unlock your locked notes");
        FragmentActivity activity = getActivity();
        if (activity == null) {
            JSObject res = new JSObject();
            res.put("verified", false);
            call.resolve(res);
            return;
        }

        activity.runOnUiThread(() -> {
            BiometricPrompt prompt = new BiometricPrompt(
                activity,
                ContextCompat.getMainExecutor(activity),
                new BiometricPrompt.AuthenticationCallback() {
                    @Override
                    public void onAuthenticationSucceeded(@NonNull BiometricPrompt.AuthenticationResult result) {
                        JSObject res = new JSObject();
                        res.put("verified", true);
                        call.resolve(res);
                    }

                    @Override
                    public void onAuthenticationError(int errorCode, @NonNull CharSequence errString) {
                        JSObject res = new JSObject();
                        res.put("verified", false);
                        res.put("error", errString.toString());
                        call.resolve(res);
                    }
                }
            );

            BiometricPrompt.PromptInfo info = new BiometricPrompt.PromptInfo.Builder()
                .setTitle("Unlock Folio Vault")
                .setSubtitle(reason)
                .setAllowedAuthenticators(
                    BiometricManager.Authenticators.BIOMETRIC_STRONG
                        | BiometricManager.Authenticators.DEVICE_CREDENTIAL
                )
                .build();

            prompt.authenticate(info);
        });
    }
}
