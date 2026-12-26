package app.familymoney;

import android.app.Activity;
import android.app.NotificationManager;
import android.content.ClipData;
import android.content.ClipboardManager;
import android.content.ContentValues;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.content.res.Configuration;
import android.database.Cursor;
import android.hardware.biometrics.BiometricManager;
import android.hardware.biometrics.BiometricPrompt;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.CancellationSignal;
import android.provider.MediaStore;
import android.provider.OpenableColumns;
import android.util.Base64;
import android.view.ViewGroup;
import android.view.WindowManager;
import android.webkit.JavascriptInterface;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;

import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.io.OutputStream;
import java.util.Collections;

/** Shows the app's own bundled pages, and gives them the few phone features a web page cannot reach. */
public class MainActivity extends Activity {
    private static final String HOST = "appassets.androidplatform.net";
    private static final int PICK = 1, SAVE = 2, PERM = 3;
    private WebView web;
    private ValueCallback<Uri[]> pick;
    private Uri shot;
    private byte[] pending;
    private String go = "";

    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        if (state == null) readIntent(getIntent());
        web = new WebView(this);
        web.setBackgroundColor(getColor(R.color.bg));
        setContentView(web);
        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setAllowFileAccess(false);
        web.addJavascriptInterface(new Bridge(), "NB");
        web.setWebViewClient(new Client());
        web.setWebChromeClient(new Chrome());
        web.loadUrl("https://" + HOST + "/index.html");
    }

    private void js(final String type, final String value) {
        runOnUiThread(() -> { if (web != null) web.evaluateJavascript("window.onNative&&onNative('" + type + "','" + value + "')", null); });
    }

    private synchronized void readIntent(Intent i) {
        String g = i == null ? null : i.getStringExtra("go");
        go = g == null ? "" : g;
    }

    @Override protected void onNewIntent(Intent i) { super.onNewIntent(i); setIntent(i); readIntent(i); js("intent", ""); }
    @Override protected void onPause() { js("pause", ""); super.onPause(); if (web != null) web.onPause(); }
    @Override protected void onResume() { super.onResume(); if (web != null) web.onResume(); js("resume", ""); }
    @Override protected void onDestroy() { WebView w = web; web = null; if (w != null) { ((ViewGroup) w.getParent()).removeView(w); w.destroy(); } super.onDestroy(); }

    @Override
    public void onConfigurationChanged(Configuration c) {
        super.onConfigurationChanged(c);
        getWindow().setNavigationBarColor(night() ? 0xff23201d : 0xffffffff);
        js("theme", night() ? "dark" : "light");
    }

    private boolean night() {
        return (getResources().getConfiguration().uiMode & Configuration.UI_MODE_NIGHT_MASK) == Configuration.UI_MODE_NIGHT_YES;
    }

    @Override
    public void onBackPressed() {
        if (web == null) { finish(); return; }
        web.evaluateJavascript("window.appBack?appBack():false", v -> { if (!"true".equals(v)) moveTaskToBack(true); });
    }

    private final class Client extends WebViewClient {
        @Override
        public WebResourceResponse shouldInterceptRequest(WebView v, WebResourceRequest r) {
            Uri u = r.getUrl();
            if (!HOST.equals(u.getHost())) return null;
            String p = u.getPath() == null || u.getPath().equals("/") ? "/index.html" : u.getPath();
            String type = p.endsWith(".html") ? "text/html" : p.endsWith(".js") ? "text/javascript" : p.endsWith(".css") ? "text/css" : p.endsWith(".png") ? "image/png" : "application/json";
            try {
                return new WebResourceResponse(type, "utf-8", 200, "OK", Collections.singletonMap("Cache-Control", "no-cache"), getAssets().open("web" + p));
            } catch (IOException e) {
                return new WebResourceResponse("text/plain", "utf-8", 404, "Not Found", Collections.<String, String>emptyMap(), new ByteArrayInputStream(new byte[0]));
            }
        }

        @Override
        public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r) {
            if (HOST.equals(r.getUrl().getHost())) return false;
            if ("https".equals(r.getUrl().getScheme())) try { startActivity(new Intent(Intent.ACTION_VIEW, r.getUrl())); } catch (Exception ignored) { }
            return true;
        }

        @Override
        public boolean onRenderProcessGone(WebView v, RenderProcessGoneDetail d) {
            if (v == web) { web = null; v.destroy(); finish(); startActivity(new Intent(MainActivity.this, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)); }
            return true;
        }
    }

    private final class Chrome extends WebChromeClient {
        @Override
        public boolean onShowFileChooser(WebView v, ValueCallback<Uri[]> cb, FileChooserParams p) {
            if (pick != null) pick.onReceiveValue(null);
            pick = cb;
            dropShot();
            boolean image = false;
            for (String t : p.getAcceptTypes()) if (t != null && t.startsWith("image/")) image = true;
            Intent get = new Intent(Intent.ACTION_GET_CONTENT).addCategory(Intent.CATEGORY_OPENABLE).setType(image ? "image/*" : "*/*");
            Intent chooser = Intent.createChooser(get, null);
            // From Android 10 the camera can write straight to the gallery, with no storage permission.
            if (image && Build.VERSION.SDK_INT >= 29) try {
                ContentValues c = new ContentValues();
                c.put(MediaStore.Images.Media.DISPLAY_NAME, "receipt-" + System.currentTimeMillis() + ".jpg");
                c.put(MediaStore.Images.Media.MIME_TYPE, "image/jpeg");
                shot = getContentResolver().insert(MediaStore.Images.Media.EXTERNAL_CONTENT_URI, c);
                if (shot != null) {
                    Intent cam = new Intent(MediaStore.ACTION_IMAGE_CAPTURE).putExtra(MediaStore.EXTRA_OUTPUT, shot).addFlags(Intent.FLAG_GRANT_WRITE_URI_PERMISSION | Intent.FLAG_GRANT_READ_URI_PERMISSION);
                    cam.setClipData(ClipData.newRawUri(null, shot));
                    chooser.putExtra(Intent.EXTRA_INITIAL_INTENTS, new Intent[]{cam});
                }
            } catch (Exception e) { shot = null; }
            try { startActivityForResult(chooser, PICK); return true; }
            catch (Exception e) { dropShot(); pick = null; return false; }
        }
    }

    private void dropShot() {
        if (shot != null) try { getContentResolver().delete(shot, null, null); } catch (Exception ignored) { }
        shot = null;
    }

    private boolean filled(Uri u) {
        try (Cursor c = getContentResolver().query(u, new String[]{OpenableColumns.SIZE}, null, null, null)) {
            return c != null && c.moveToFirst() && c.getLong(0) > 0;
        } catch (Exception e) { return false; }
    }

    @Override
    protected void onActivityResult(int req, int res, Intent data) {
        super.onActivityResult(req, res, data);
        if (req == PICK) {
            Uri u = res == RESULT_OK && data != null ? data.getData() : null;
            if (u == null && res == RESULT_OK && shot != null && filled(shot)) { u = shot; shot = null; }
            dropShot();
            if (pick != null) pick.onReceiveValue(u == null ? null : new Uri[]{u});
            pick = null;
        } else if (req == SAVE) {
            final Uri u = res == RESULT_OK && data != null ? data.getData() : null;
            final byte[] b = pending;
            pending = null;
            if (u == null || b == null) { js("saved", "no"); return; }
            new Thread(() -> {
                boolean ok = false;
                try (OutputStream o = getContentResolver().openOutputStream(u, "wt")) { if (o != null) { o.write(b); ok = true; } } catch (Exception ignored) { }
                js("saved", ok ? "ok" : "no");
            }).start();
        }
    }

    @Override
    public void onRequestPermissionsResult(int req, String[] names, int[] got) {
        if (req == PERM) js("notify", got.length > 0 && got[0] == PackageManager.PERMISSION_GRANTED ? "ok" : "no");
    }

    /** Called from app.js as NB.*. Only the bundled pages ever load in this WebView. */
    private final class Bridge {
        @JavascriptInterface public String theme() { return night() ? "dark" : "light"; }

        @JavascriptInterface public String takeIntent() { synchronized (MainActivity.this) { String g = go; go = ""; return g; } }

        @JavascriptInterface
        public void save(String name, String mime, String b64) {
            final byte[] b = Base64.decode(b64, Base64.DEFAULT);
            runOnUiThread(() -> {
                pending = b;
                try { startActivityForResult(new Intent(Intent.ACTION_CREATE_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType(mime).putExtra(Intent.EXTRA_TITLE, name), SAVE); }
                catch (Exception e) { pending = null; js("saved", "no"); }
            });
        }

        @JavascriptInterface
        public void share(String text) {
            runOnUiThread(() -> { try { startActivity(Intent.createChooser(new Intent(Intent.ACTION_SEND).setType("text/plain").putExtra(Intent.EXTRA_TEXT, text), null)); } catch (Exception ignored) { } });
        }

        @JavascriptInterface
        public void copy(String text) {
            runOnUiThread(() -> getSystemService(ClipboardManager.class).setPrimaryClip(ClipData.newPlainText(null, text)));
        }

        @JavascriptInterface public void summary(String json) { QuickWidget.store(getApplicationContext(), json); }

        @JavascriptInterface public void reminders(String json) { Reminders.store(getApplicationContext(), json); }

        @JavascriptInterface
        public void askNotify() {
            runOnUiThread(() -> {
                if (Build.VERSION.SDK_INT >= 33 && checkSelfPermission("android.permission.POST_NOTIFICATIONS") != PackageManager.PERMISSION_GRANTED)
                    requestPermissions(new String[]{"android.permission.POST_NOTIFICATIONS"}, PERM);
                else js("notify", getSystemService(NotificationManager.class).areNotificationsEnabled() ? "ok" : "no");
            });
        }

        @JavascriptInterface
        public void secure(boolean on) {
            runOnUiThread(() -> { if (on) getWindow().addFlags(WindowManager.LayoutParams.FLAG_SECURE); else getWindow().clearFlags(WindowManager.LayoutParams.FLAG_SECURE); });
        }

        @JavascriptInterface
        public boolean bio() {
            if (Build.VERSION.SDK_INT < 29) return false;
            BiometricManager m = getSystemService(BiometricManager.class);
            if (m == null) return false;
            int r = Build.VERSION.SDK_INT >= 30 ? m.canAuthenticate(BiometricManager.Authenticators.BIOMETRIC_WEAK) : m.canAuthenticate();
            return r == BiometricManager.BIOMETRIC_SUCCESS;
        }

        @JavascriptInterface
        public void bioAsk(String title, String cancel) {
            if (!bio()) return;
            runOnUiThread(() -> {
                try {
                    new BiometricPrompt.Builder(MainActivity.this).setTitle(title)
                        .setNegativeButton(cancel, getMainExecutor(), (d, w) -> js("bio", "no")).build()
                        .authenticate(new CancellationSignal(), getMainExecutor(), new BiometricPrompt.AuthenticationCallback() {
                            @Override public void onAuthenticationSucceeded(BiometricPrompt.AuthenticationResult r) { js("bio", "ok"); }
                            @Override public void onAuthenticationError(int code, CharSequence msg) { js("bio", "no"); }
                        });
                } catch (Exception e) { js("bio", "no"); }
            });
        }
    }
}
