package com.syncbeat.app;

import android.Manifest;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.graphics.Bitmap;
import android.graphics.Color;
import android.net.Uri;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.provider.Settings;
import android.util.Base64;
import android.view.View;

import androidx.core.content.FileProvider;
import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.media3.common.MediaItem;
import java.util.List;
import androidx.media3.common.PlaybackException;
import androidx.media3.common.PlaybackParameters;
import androidx.media3.common.Player;
import androidx.media3.common.util.UnstableApi;
import androidx.media3.exoplayer.ExoPlayer;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;
import com.google.zxing.BarcodeFormat;
import com.google.zxing.EncodeHintType;
import com.google.zxing.common.BitMatrix;
import com.google.zxing.qrcode.QRCodeWriter;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.util.EnumMap;
import java.util.Iterator;
import java.util.Map;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;

import okhttp3.MediaType;
import okhttp3.OkHttpClient;
import okhttp3.Request;
import okhttp3.RequestBody;
import okhttp3.Response;

@UnstableApi
@CapacitorPlugin(name = "SyncBeat", permissions = {
    @Permission(alias = "musicAlerts", strings = { Manifest.permission.POST_NOTIFICATIONS })
})
public class SyncBeatPlugin extends Plugin {

    static volatile SyncBeatPlugin instance;
    static volatile String pendingLaunchUrl;

    private final OkHttpClient http = new OkHttpClient.Builder()
            .connectTimeout(15, TimeUnit.SECONDS)
            .readTimeout(30, TimeUnit.SECONDS)
            .writeTimeout(30, TimeUnit.SECONDS)
            .followRedirects(true)
            .build();
    private final ExecutorService executor = Executors.newCachedThreadPool();
    private final java.util.concurrent.Semaphore preloadSlots = new java.util.concurrent.Semaphore(2);
    private final Handler main = new Handler(Looper.getMainLooper());
    private volatile File pendingInstall;

    @Override
    public void load() {
        instance = this;
        // Start the playback service with the app so the first song does not
        // wait for the service to come up.
        try {
            Context context = getContext();
            context.startService(new Intent(context, PlaybackService.class));
        } catch (Exception ignored) {
            /* started again on the first play */
        }
    }

    @Override
    protected void handleOnDestroy() {
        if (instance == this) instance = null;
        executor.shutdownNow();
        super.handleOnDestroy();
    }

    /**
     * Returning from the "install unknown apps" settings page continues the
     * update the user already started, so the second tap is not needed.
     */
    @Override
    protected void handleOnResume() {
        File apk = pendingInstall;
        if (apk != null && canInstallPackages()) {
            pendingInstall = null;
            try {
                startInstaller(apk);
            } catch (Exception ignored) {
                /* the user can tap Install again */
            }
        }
        super.handleOnResume();
    }

    /* ------------------------------------------------------------------ */
    /* Shell integration                                                   */
    /* ------------------------------------------------------------------ */

    static void notifyAppUrl(String url) {
        SyncBeatPlugin plugin = instance;
        if (plugin == null || url == null) return;
        JSObject payload = new JSObject();
        payload.put("url", url);
        plugin.notifyListeners("appUrlOpen", payload);
    }

    static void notifyBack() {
        SyncBeatPlugin plugin = instance;
        if (plugin == null) return;
        plugin.notifyListeners("backButton", new JSObject());
    }

    @PluginMethod
    public void consumeLaunchUrl(PluginCall call) {
        JSObject result = new JSObject();
        String url = pendingLaunchUrl;
        pendingLaunchUrl = null;
        if (url != null) result.put("url", url);
        call.resolve(result);
    }

    @PluginMethod
    public void minimizeApp(PluginCall call) {
        if (getActivity() != null) {
            getActivity().moveTaskToBack(true);
        }
        call.resolve();
    }

    @PluginMethod
    public void openExternal(PluginCall call) {
        String raw = call.getString("url", "");
        if (!raw.startsWith("http://") && !raw.startsWith("https://")) {
            call.reject("Only http(s) links can be opened");
            return;
        }
        try {
            Intent intent = new Intent(Intent.ACTION_VIEW, Uri.parse(raw));
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            getContext().startActivity(intent);
            call.resolve();
        } catch (Exception error) {
            call.reject(error.getMessage());
        }
    }

    /* ------------------------------------------------------------------ */
    /* In-app updates                                                      */
    /* ------------------------------------------------------------------ */

    private static final String APK_NAME = "syncbeat-android-%s.apk";

    private File updateDir() {
        return new File(getContext().getCacheDir(), "updates");
    }

    private boolean canInstallPackages() {
        return Build.VERSION.SDK_INT < 26
                || getContext().getPackageManager().canRequestPackageInstalls();
    }

    @PluginMethod
    public void updateDownload(PluginCall call) {
        String url = call.getString("url", "");
        String version = call.getString("version", "");
        if (!url.startsWith("https://")) {
            call.reject("Invalid update address");
            return;
        }
        if (!version.matches("\\d+\\.\\d+\\.\\d+")) {
            call.reject("Invalid version");
            return;
        }

        executor.execute(() -> {
            File folder = updateDir();
            if (!folder.isDirectory() && !folder.mkdirs()) {
                call.reject("Could not prepare the update folder");
                return;
            }
            // One update file at a time: a failed or older attempt must not
            // fill the cache or be offered to the installer by mistake.
            File[] leftovers = folder.listFiles();
            if (leftovers != null) {
                for (File old : leftovers) {
                    if (old.isFile() && !old.getName().contains(version)) old.delete();
                }
            }

            File target = new File(folder, String.format(APK_NAME, version));
            File part = new File(folder, String.format(APK_NAME, version) + ".part");

            try {
                OkHttpClient client = http.newBuilder()
                        .callTimeout(0, TimeUnit.MILLISECONDS)
                        .readTimeout(60, TimeUnit.SECONDS)
                        .build();
                Request request = new Request.Builder().url(url).build();

                long received = 0;
                long total = 0;
                long lastPercent = -1;
                try (Response response = client.newCall(request).execute()) {
                    if (!response.isSuccessful() || response.body() == null) {
                        throw new IOException("Download failed (HTTP " + response.code() + ")");
                    }
                    total = response.body().contentLength();
                    try (InputStream input = response.body().byteStream();
                         FileOutputStream output = new FileOutputStream(part)) {
                        byte[] buffer = new byte[64 * 1024];
                        int read;
                        while ((read = input.read(buffer)) != -1) {
                            output.write(buffer, 0, read);
                            received += read;
                            if (total > 0) {
                                long percent = received * 100 / total;
                                if (percent != lastPercent) {
                                    lastPercent = percent;
                                    JSObject progress = new JSObject();
                                    progress.put("percent", percent);
                                    main.post(() -> notifyListeners("updateProgress", progress));
                                }
                            }
                        }
                    }
                }

                if (received <= 0) throw new IOException("The downloaded file was empty");

                PackageInfo info = getContext().getPackageManager()
                        .getPackageArchiveInfo(part.getAbsolutePath(), 0);
                if (info == null
                        || !getContext().getPackageName().equals(info.packageName)
                        || !version.equals(info.versionName)) {
                    throw new IOException("The downloaded file is not a syncBeat update");
                }

                if (target.exists() && !target.delete()) {
                    throw new IOException("Could not replace the old update");
                }
                if (!part.renameTo(target)) throw new IOException("Could not save the update");

                JSObject result = new JSObject();
                result.put("ok", true);
                result.put("size", target.length());
                call.resolve(result);
            } catch (Exception error) {
                part.delete();
                call.reject(error.getMessage() == null ? "Could not download the update" : error.getMessage());
            }
        });
    }

    @PluginMethod
    public void updateInstall(PluginCall call) {
        String version = call.getString("version", "");
        if (!version.matches("\\d+\\.\\d+\\.\\d+")) {
            call.reject("Invalid version");
            return;
        }
        File apk = new File(updateDir(), String.format(APK_NAME, version));
        if (!apk.isFile()) {
            call.reject("The update is not downloaded yet");
            return;
        }

        if (!canInstallPackages()) {
            pendingInstall = apk;
            try {
                Intent settings = new Intent(
                        Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                        Uri.parse("package:" + getContext().getPackageName())
                );
                settings.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                getContext().startActivity(settings);
                JSObject result = new JSObject();
                result.put("needsPermission", true);
                call.resolve(result);
            } catch (Exception error) {
                pendingInstall = null;
                call.reject("Allow syncBeat to install apps, then tap Install again");
            }
            return;
        }

        try {
            startInstaller(apk);
            JSObject result = new JSObject();
            result.put("installing", true);
            call.resolve(result);
        } catch (Exception error) {
            call.reject(error.getMessage() == null ? "Could not open the installer" : error.getMessage());
        }
    }

    private void startInstaller(File apk) {
        Uri uri = FileProvider.getUriForFile(
                getContext(),
                getContext().getPackageName() + ".fileprovider",
                apk
        );
        Intent intent = new Intent(Intent.ACTION_VIEW);
        intent.setDataAndType(uri, "application/vnd.android.package-archive");
        intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK);
        getContext().startActivity(intent);
    }

    @PluginMethod
    public void getInsets(PluginCall call) {
        call.resolve(readInsets());
    }

    private JSObject readInsets() {
        JSObject result = new JSObject();
        try {
            View decor = getActivity().getWindow().getDecorView();
            WindowInsetsCompat insets = ViewCompat.getRootWindowInsets(decor);
            Insets bars = insets == null
                    ? Insets.NONE
                    : insets.getInsets(WindowInsetsCompat.Type.systemBars());
            float density = getContext().getResources().getDisplayMetrics().density;
            result.put("top", bars.top / density);
            result.put("bottom", bars.bottom / density);
            result.put("left", bars.left / density);
            result.put("right", bars.right / density);
        } catch (Exception ignored) {
            result.put("top", 0);
            result.put("bottom", 0);
        }
        return result;
    }

    static void notifyDailyPick() {
        SyncBeatPlugin plugin = instance;
        if (plugin != null) plugin.notifyListeners("dailyPick", new JSObject(), true);
    }

    @PluginMethod
    public void setDailyPicks(PluginCall call) {
        if (call.getBoolean("enabled", false) && Build.VERSION.SDK_INT >= 33 && !DailyPicks.allowed(getContext())) {
            requestPermissionForAlias("musicAlerts", call, "finishDailyPicks");
        } else finishDailyPicks(call);
    }

    @PermissionCallback
    private void finishDailyPicks(PluginCall call) {
        boolean enabled = call.getBoolean("enabled", false) && DailyPicks.allowed(getContext());
        DailyPicks.configure(getContext(), enabled);
        JSObject result = new JSObject();
        result.put("enabled", enabled);
        call.resolve(result);
    }

    @PluginMethod
    public void updateDailyPicks(PluginCall call) {
        DailyPicks.update(getContext(), call.getData().optJSONArray("picks"), call.getString("genre", ""));
        call.resolve();
    }

    /* ------------------------------------------------------------------ */
    /* HTTP bridge for InnerTube                                           */
    /* ------------------------------------------------------------------ */

    @PluginMethod
    public void request(PluginCall call) {
        String url = call.getString("url", "");
        if (!url.startsWith("https://") && !url.startsWith("http://")) {
            call.reject("Invalid URL");
            return;
        }

        String method = call.getString("method", "GET").toUpperCase();
        String bodyString = call.getString("body");
        int timeoutMs = call.getInt("timeoutMs", 25000);
        JSObject headerObject = call.getObject("headers", new JSObject());

        executor.execute(() -> {
            try {
                Request.Builder builder = new Request.Builder()
                        .url(url)
                        .header("User-Agent", PlaybackService.USER_AGENT);

                String contentType = "application/json; charset=utf-8";
                if (headerObject != null) {
                    Iterator<String> keys = headerObject.keys();
                    while (keys.hasNext()) {
                        String key = keys.next();
                        String value = headerObject.optString(key, null);
                        if (value == null) continue;
                        if ("content-type".equalsIgnoreCase(key)) contentType = value;
                        builder.header(key, value);
                    }
                }

                if ("GET".equals(method) || "HEAD".equals(method)) {
                    builder.method(method, null);
                } else {
                    RequestBody body = RequestBody.create(
                            MediaType.parse(contentType),
                            bodyString == null ? "" : bodyString
                    );
                    builder.method(method, body);
                }

                OkHttpClient client = http.newBuilder()
                        .callTimeout(Math.max(3000, timeoutMs), TimeUnit.MILLISECONDS)
                        .build();

                try (Response response = client.newCall(builder.build()).execute()) {
                    JSObject result = new JSObject();
                    result.put("status", response.code());
                    result.put("body", response.body() == null ? "" : response.body().string());
                    JSObject headers = new JSObject();
                    for (String name : response.headers().names()) {
                        String value = response.header(name);
                        if (value != null) headers.put(name.toLowerCase(), value);
                    }
                    result.put("headers", headers);
                    call.resolve(result);
                }
            } catch (Exception error) {
                call.reject(error.getMessage() == null ? "Network request failed" : error.getMessage());
            }
        });
    }

    /* ------------------------------------------------------------------ */
    /* QR codes                                                            */
    /* ------------------------------------------------------------------ */

    @PluginMethod
    public void qr(PluginCall call) {
        String text = call.getString("text", "");
        if (text.isEmpty()) {
            call.reject("Nothing to encode");
            return;
        }
        executor.execute(() -> {
            try {
                int size = 640;
                Map<EncodeHintType, Object> hints = new EnumMap<>(EncodeHintType.class);
                hints.put(EncodeHintType.CHARACTER_SET, "UTF-8");
                hints.put(EncodeHintType.MARGIN, 1);
                BitMatrix matrix = new QRCodeWriter().encode(text, BarcodeFormat.QR_CODE, size, size, hints);

                Bitmap bitmap = Bitmap.createBitmap(size, size, Bitmap.Config.ARGB_8888);
                int[] pixels = new int[size * size];
                for (int y = 0; y < size; y++) {
                    int offset = y * size;
                    for (int x = 0; x < size; x++) {
                        pixels[offset + x] = matrix.get(x, y) ? 0xFF0B0912 : 0xFFFFFFFF;
                    }
                }
                bitmap.setPixels(pixels, 0, size, 0, 0, size, size);

                ByteArrayOutputStream out = new ByteArrayOutputStream();
                bitmap.compress(Bitmap.CompressFormat.PNG, 100, out);
                String dataUrl = "data:image/png;base64,"
                        + Base64.encodeToString(out.toByteArray(), Base64.NO_WRAP);

                JSObject result = new JSObject();
                result.put("dataUrl", dataUrl);
                call.resolve(result);
            } catch (Exception error) {
                call.reject(error.getMessage() == null ? "Could not create QR code" : error.getMessage());
            }
        });
    }

    /* ------------------------------------------------------------------ */
    /* Native player                                                       */
    /* ------------------------------------------------------------------ */

    private interface PlayerAction {
        JSObject run(ExoPlayer player) throws Exception;
    }

    private void withPlayer(PluginCall call, PlayerAction action) {
        withPlayer(call, action, 0);
    }

    private void withPlayer(PluginCall call, PlayerAction action, int attempt) {
        main.post(() -> {
            PlaybackService service = PlaybackService.getInstance();
            if (service == null || service.getPlayer() == null) {
                try {
                    Context context = getContext();
                    context.startService(new Intent(context, PlaybackService.class));
                } catch (Exception ignored) {
                    /* retried below */
                }
                if (attempt < 25) {
                    main.postDelayed(() -> withPlayer(call, action, attempt + 1), 60);
                } else {
                    call.reject("Playback service is unavailable");
                }
                return;
            }

            try {
                JSObject result = action.run(service.getPlayer());
                call.resolve(result == null ? new JSObject() : result);
            } catch (Exception error) {
                call.reject(error.getMessage() == null ? "Playback failed" : error.getMessage());
            }
        });
    }

    @PluginMethod
    public void playerPrewarm(PluginCall call) {
        String id = call.getString("id", "");
        if (!id.matches("[a-zA-Z0-9_-]{6,20}")) {
            call.reject("Invalid track");
            return;
        }
        String url = "https://syncbeat-web.aadritchandravanci23.workers.dev/api/stream/" + id;
        if (!preloadSlots.tryAcquire()) {
            call.resolve();
            return;
        }
        executor.execute(() -> {
            try {
                StreamPrefix.warm(StreamDataSource.CLIENT, url);
            } catch (IOException ignored) {
                // A failed preload never blocks playback.
            } finally {
                preloadSlots.release();
            }
        });
        call.resolve();
    }

    @PluginMethod
    public void playerLoad(PluginCall call) {
        long startedAt = android.os.SystemClock.elapsedRealtime()
                - Math.max(0L, Math.round(call.getDouble("startupElapsedMs", 0.0)));
        String url = call.getString("url", "");
        if (url.isEmpty()) {
            call.reject("Missing stream URL");
            return;
        }
        double startAt = call.getDouble("startAt", 0.0);
        boolean autoplay = Boolean.TRUE.equals(call.getBoolean("autoplay", true));
        float volume = (float) Math.max(0, Math.min(1, call.getDouble("volume", 0.8)));
        boolean muted = Boolean.TRUE.equals(call.getBoolean("muted", false));
        float rate = (float) Math.max(0.25, Math.min(4.0, call.getDouble("rate", 1.0)));
        String mimeType = call.getString("mimeType", "");
        JSObject metadata = call.getObject("metadata", new JSObject());
        List<MediaItem> next = PlaybackQueue.upcoming(getContext(), call.getData().optJSONArray("upcoming"));
        withPlayer(call, player -> {
            Object tag = new Object();
            boolean measure = autoplay && Boolean.TRUE.equals(call.getBoolean("measureStartup", false));
            PlaybackService service = PlaybackService.getInstance();
            service.beginLoad(measure ? tag : null, startedAt);
            service.queue().start(PlaybackQueue.item(metadata, url, mimeType, tag), next,
                    (long) (Math.max(0, startAt) * 1000), call.getString("repeat", "off"),
                    call.getString("queueRevision", ""));
            player.setVolume(muted ? 0f : volume);
            player.setPlaybackParameters(new PlaybackParameters(rate, 1f));
            player.prepare();
            player.setPlayWhenReady(autoplay);
            return new JSObject();
        });
    }

    @PluginMethod
    public void playerQueue(PluginCall call) {
        List<MediaItem> next = PlaybackQueue.upcoming(getContext(), call.getData().optJSONArray("upcoming"));
        withPlayer(call, player -> {
            boolean accepted = PlaybackService.getInstance().queue().edit(
                    call.getString("previousRevision", ""), call.getInt("expectedIndex", -1), next,
                    call.getString("repeat", "off"), call.getString("queueRevision", ""));
            JSObject result = new JSObject();
            result.put("accepted", accepted);
            return result;
        });
    }

    @PluginMethod
    public void playerPlay(PluginCall call) {
        withPlayer(call, player -> {
            player.setPlayWhenReady(true);
            return new JSObject();
        });
    }

    @PluginMethod
    public void playerPause(PluginCall call) {
        withPlayer(call, player -> {
            player.setPlayWhenReady(false);
            return new JSObject();
        });
    }

    @PluginMethod
    public void playerSeek(PluginCall call) {
        double position = call.getDouble("position", 0.0);
        withPlayer(call, player -> {
            player.seekTo((long) (Math.max(0, position) * 1000));
            return new JSObject();
        });
    }

    @PluginMethod
    public void playerStop(PluginCall call) {
        withPlayer(call, player -> {
            PlaybackService.getInstance().queue().clear();
            return new JSObject();
        });
    }

    @PluginMethod
    public void playerVolume(PluginCall call) {
        float volume = (float) Math.max(0, Math.min(1, call.getDouble("volume", 0.8)));
        boolean muted = Boolean.TRUE.equals(call.getBoolean("muted", false));
        withPlayer(call, player -> {
            player.setVolume(muted ? 0f : volume);
            return new JSObject();
        });
    }

    @PluginMethod
    public void playerRate(PluginCall call) {
        float rate = (float) Math.max(0.25, Math.min(4.0, call.getDouble("rate", 1.0)));
        withPlayer(call, player -> {
            player.setPlaybackParameters(new PlaybackParameters(rate, 1f));
            return new JSObject();
        });
    }

    /* ------------------------------------------------------------------ */
    /* Offline downloads                                                   */
    /* ------------------------------------------------------------------ */

    @PluginMethod
    public void offlineList(PluginCall call) {
        JSObject result = new JSObject();
        result.put("tracks", OfflineStore.list(getContext()).toString());
        call.resolve(result);
    }

    @PluginMethod
    public void offlineGet(PluginCall call) {
        String id = call.getString("id", "");
        try {
            JSONObject entry = OfflineStore.get(getContext(), id);
            if (entry == null) {
                JSObject empty = new JSObject();
                empty.put("exists", false);
                call.resolve(empty);
                return;
            }
            File file = OfflineStore.fileFor(getContext(), entry);
            JSObject result = new JSObject(entry.toString());
            result.put("exists", file != null && file.isFile());
            if (file != null && file.isFile()) {
                result.put("url", Uri.fromFile(file).toString());
                result.put("size", file.length());
            }
            call.resolve(result);
        } catch (Exception error) {
            call.reject(error.getMessage() == null ? "Could not read the download" : error.getMessage());
        }
    }

    @PluginMethod
    public void offlineDownload(PluginCall call) {
        String id = call.getString("id", "");
        String url = call.getString("url", "");
        String mimeType = call.getString("mimeType", "");
        JSObject track = call.getObject("track", new JSObject());

        if (!id.matches("[a-zA-Z0-9_-]{6,20}")) {
            call.reject("Invalid track");
            return;
        }
        if (!url.startsWith("https://") && !url.startsWith("http://")) {
            call.reject("Invalid stream URL");
            return;
        }
        if (track.optDouble("durationSec", 0) <= 0) {
            call.reject("Live streams cannot be downloaded");
            return;
        }

        executor.execute(() -> {
            File folder = OfflineStore.dir(getContext());
            String extension = mimeType.toLowerCase().contains("webm") ? ".webm" : ".m4a";
            File target = new File(folder, id + extension);
            File part = new File(folder, id + ".part");

            try {
                OkHttpClient client = http.newBuilder()
                        .callTimeout(0, TimeUnit.MILLISECONDS)
                        .readTimeout(60, TimeUnit.SECONDS)
                        .build();
                Request request = new Request.Builder()
                        .url(url)
                        .header("User-Agent", PlaybackService.USER_AGENT)
                        .header("Referer", "https://www.youtube.com/")
                        .build();

                long received = 0;
                try (Response response = client.newCall(request).execute()) {
                    if (!response.isSuccessful() || response.body() == null) {
                        throw new IOException("Download failed (HTTP " + response.code() + ")");
                    }
                    if (response.body().contentLength() <= 0) {
                        throw new IOException("Live streams cannot be downloaded");
                    }
                    try (InputStream input = response.body().byteStream();
                         FileOutputStream output = new FileOutputStream(part)) {
                        byte[] buffer = new byte[64 * 1024];
                        int read;
                        while ((read = input.read(buffer)) != -1) {
                            output.write(buffer, 0, read);
                            received += read;
                        }
                    }
                }

                if (received <= 0) throw new IOException("The downloaded file was empty");
                if (target.exists() && !target.delete()) throw new IOException("Could not replace the old download");
                if (!part.renameTo(target)) throw new IOException("Could not save the download");

                JSONObject entry = new JSONObject();
                entry.put("id", id);
                entry.put("title", track.optString("title", "Unknown track"));
                entry.put("author", track.optString("author", "YouTube"));
                entry.put("thumbnail", track.optString("thumbnail", ""));
                entry.put("durationSec", track.optDouble("durationSec", 0));
                entry.put("file", target.getName());
                entry.put("mimeType", mimeType.isEmpty() ? "audio/mp4" : mimeType);
                entry.put("size", target.length());
                entry.put("savedAt", System.currentTimeMillis());
                entry.put("offline", true);

                OfflineStore.put(getContext(), entry);
                call.resolve(new JSObject(entry.toString()));
            } catch (Exception error) {
                part.delete();
                call.reject(error.getMessage() == null ? "Could not download this track" : error.getMessage());
            }
        });
    }

    @PluginMethod
    public void offlineRemove(PluginCall call) {
        String id = call.getString("id", "");
        try {
            OfflineStore.remove(getContext(), id);
            JSObject result = new JSObject();
            result.put("ok", true);
            call.resolve(result);
        } catch (Exception error) {
            call.reject(error.getMessage() == null ? "Could not remove the download" : error.getMessage());
        }
    }

    @PluginMethod
    public void listeningGet(PluginCall call) {
        try {
            JSONObject data = ListeningStore.snapshot(getContext());
            call.resolve(new JSObject(data.toString()));
        } catch (Exception error) {
            call.resolve(new JSObject());
        }
    }

    @PluginMethod
    public void playerGetState(PluginCall call) {
        withPlayer(call, player -> {
            JSObject state = new JSObject();
            state.put("queueRevision", PlaybackService.getInstance().queue().revision());
            state.put("queueIndex", player.getCurrentMediaItemIndex());
            state.put("position", player.getCurrentPosition() / 1000.0);
            state.put("duration", player.getDuration() > 0 ? player.getDuration() / 1000.0 : 0);
            state.put("playing", player.isPlaying());
            state.put("playWhenReady", player.getPlayWhenReady());
            state.put("buffering", player.getPlaybackState() == Player.STATE_BUFFERING);
            state.put("ready", player.getPlaybackState() == Player.STATE_READY);
            state.put("ended", player.getPlaybackState() == Player.STATE_ENDED);
            state.put("volume", player.getVolume());
            state.put("rate", player.getPlaybackParameters().speed);

            PlaybackException error = player.getPlayerError();
            PlaybackService service = PlaybackService.getInstance();
            if (service != null && service.getLastStartupMs() >= 0) {
                state.put("lastStartupMs", service.getLastStartupMs());
            }
            if (error != null && (service == null || !service.isRetrying())) {
                String message = error.getMessage();
                state.put("error", message == null || message.isEmpty()
                        ? error.getErrorCodeName()
                        : message);
            }
            return state;
        });
    }
}
