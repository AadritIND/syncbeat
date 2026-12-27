package com.syncbeat.app;

import java.io.IOException;
import java.util.LinkedHashMap;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.TimeUnit;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

import okhttp3.OkHttpClient;
import okhttp3.Request;
import okhttp3.Response;

/** Small, memory-only startup ranges shared by search, queue and playback. */
final class StreamPrefix {
    private static final int LIMIT = 96 * 1024;
    private static final long TTL = TimeUnit.MINUTES.toNanos(5);
    private static final Pattern RANGE = Pattern.compile("bytes (\\d+)-(\\d+)/(\\d+)");
    private static final LinkedHashMap<String, StreamPrefix> cache = new LinkedHashMap<>();
    private static final LinkedHashMap<String, CompletableFuture<StreamPrefix>> loading = new LinkedHashMap<>();

    final byte[] bytes;
    final long total;
    private final long created = System.nanoTime();

    private StreamPrefix(byte[] bytes, long total) {
        this.bytes = bytes;
        this.total = total;
    }

    static synchronized StreamPrefix get(String url) {
        StreamPrefix prefix = cache.get(url);
        if (prefix != null && System.nanoTime() - prefix.created < TTL) return prefix;
        cache.remove(url);
        return null;
    }

    static synchronized CompletableFuture<StreamPrefix> pending(String url) {
        StreamPrefix cached = get(url);
        return cached == null ? loading.get(url) : CompletableFuture.completedFuture(cached);
    }

    static void warm(OkHttpClient client, String url) throws IOException {
        CompletableFuture<StreamPrefix> pending = new CompletableFuture<>();
        synchronized (StreamPrefix.class) {
            if (get(url) != null || loading.containsKey(url)) return;
            loading.put(url, pending);
        }
        try {
            fetch(client, url, pending);
        } finally {
            synchronized (StreamPrefix.class) { loading.remove(url); }
            pending.complete(get(url));
        }
    }

    private static void fetch(OkHttpClient client, String url, CompletableFuture<StreamPrefix> pending) throws IOException {
        Request request = new Request.Builder().url(url)
                .header("Range", "bytes=0-" + (LIMIT - 1))
                .header("Accept-Encoding", "identity").build();
        okhttp3.Call call = client.newCall(request);
        call.timeout().timeout(6, TimeUnit.SECONDS);
        try (Response response = call.execute()) {
            if (response.code() != 206 || response.body() == null) return;
            Matcher range = RANGE.matcher(response.header("Content-Range", ""));
            if (!range.matches() || !"0".equals(range.group(1))) return;
            long total = Long.parseLong(range.group(3));
            int length = (int) Math.min(total, LIMIT);
            if (length <= 0 || Long.parseLong(range.group(2)) != length - 1) return;
            // Release an initial slice without waiting for the entire preload on slow links.
            int first = Math.min(32768, length);
            byte[] bytes = response.body().source().readByteArray(first);
            pending.complete(new StreamPrefix(bytes, total));
            if (length > first) {
                bytes = java.util.Arrays.copyOf(bytes, length);
                byte[] rest = response.body().source().readByteArray(length - first);
                System.arraycopy(rest, 0, bytes, first, rest.length);
            }
            synchronized (StreamPrefix.class) {
                cache.put(url, new StreamPrefix(bytes, total));
                while (cache.size() > 12) cache.remove(cache.keySet().iterator().next());
            }
        } catch (NumberFormatException ignored) {
            // Unknown length or malformed range. Use normal streaming.
        }
    }

    // Compare a small overlap so a different encoding cannot be spliced
    // into an already playing track after a relay region change.
    long resumeOffset() {
        return Math.max(0, bytes.length - 32);
    }

    void verify(String url, Response response) throws IOException {
        Matcher range = RANGE.matcher(response.header("Content-Range", ""));
        boolean valid = response.code() == 206 && response.body() != null && range.matches()
                && Long.toString(resumeOffset()).equals(range.group(1))
                && Long.toString(total).equals(range.group(3));
        if (valid) {
            for (int i = (int) resumeOffset(); i < bytes.length; i++) {
                if (response.body().source().readByte() != bytes[i]) {
                    valid = false;
                    break;
                }
            }
        }
        if (!valid) {
            synchronized (StreamPrefix.class) { cache.remove(url); }
            throw new IOException("Stream changed after preload");
        }
    }
}
