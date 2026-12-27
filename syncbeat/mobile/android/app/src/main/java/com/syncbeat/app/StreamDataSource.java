package com.syncbeat.app;

import android.net.Uri;

import androidx.annotation.Nullable;
import androidx.media3.common.C;
import androidx.media3.common.util.UnstableApi;
import androidx.media3.datasource.DataSource;
import androidx.media3.datasource.DataSpec;
import androidx.media3.datasource.TransferListener;

import java.io.IOException;
import java.io.InputStream;
import java.util.Collections;
import java.util.Map;
import java.util.concurrent.TimeUnit;

import okhttp3.OkHttpClient;
import okhttp3.Request;
import okhttp3.Response;
import okhttp3.ResponseBody;

/** Media3 source for the syncBeat relay, sharing OkHttp connections with preloads. */
@UnstableApi
final class StreamDataSource implements DataSource {
    static final OkHttpClient CLIENT = new OkHttpClient.Builder()
            .connectTimeout(6, TimeUnit.SECONDS)
            .readTimeout(10, TimeUnit.SECONDS)
            .build();
    private StreamPrefix prefix;
    private int prefixPosition;
    private long remaining;

    private static final long CHUNK = 100_000_000L;

    static final class Factory implements DataSource.Factory {
        private final OkHttpClient client;

        Factory(OkHttpClient client) {
            this.client = client;
        }

        @Override
        public DataSource createDataSource() {
            return new StreamDataSource(client);
        }
    }

    private final OkHttpClient client;
    private Response response;
    private ResponseBody body;
    private InputStream stream;
    private Uri uri;

    StreamDataSource(OkHttpClient client) {
        this.client = client;
    }

    @Override
    public void addTransferListener(TransferListener transferListener) {
        /* progress callbacks are not needed for playback */
    }

    @Override
    public long open(DataSpec dataSpec) throws IOException {
        uri = dataSpec.uri;
        long start = Math.max(0, dataSpec.position);
        prefix = start == 0 ? StreamPrefix.get(uri.toString()) : null;
        prefixPosition = 0;
        if (prefix == null) openNetwork(start);
        if (prefix != null) {
            remaining = dataSpec.length == C.LENGTH_UNSET ? prefix.total : Math.min(prefix.total, dataSpec.length);
        } else {
            remaining = body.contentLength();
            if (dataSpec.length != C.LENGTH_UNSET) {
                remaining = remaining < 0 ? dataSpec.length : Math.min(remaining, dataSpec.length);
            }
        }
        return remaining;
    }

    private void openNetwork(long start) throws IOException {
        Request request = new Request.Builder().url(uri.toString())
                .header("User-Agent", PlaybackService.USER_AGENT)
                .header("Referer", "https://www.youtube.com/")
                .header("Accept", "*/*")
                .header("Accept-Encoding", "identity")
                .header("Range", "bytes=" + start + "-" + (start + CHUNK - 1))
                .build();
        if (start == 0 && prefix == null) {
            StreamStart result = StreamStart.open(client, request);
            if (result.prefix != null) {
                prefix = result.prefix;
                return;
            }
            response = result.response;
        } else {
            response = client.newCall(request).execute();
        }
        body = response.body();
        if (!response.isSuccessful() || body == null || (start > 0 && response.code() != 206)) {
            int code = response.code();
            close();
            throw new IOException("HTTP " + code + " for range at " + start);
        }
        if (prefix != null) {
            try {
                prefix.verify(uri.toString(), response);
            } catch (IOException error) {
                close();
                throw error;
            }
        }
        stream = body.byteStream();
    }

    @Override
    public int read(byte[] buffer, int offset, int length) throws IOException {
        if (length == 0) return 0;
        if (remaining == 0) return C.RESULT_END_OF_INPUT;
        if (remaining > 0) length = (int) Math.min(length, remaining);
        if (prefix != null && prefixPosition < prefix.bytes.length) {
            int count = Math.min(length, prefix.bytes.length - prefixPosition);
            System.arraycopy(prefix.bytes, prefixPosition, buffer, offset, count);
            prefixPosition += count;
            remaining -= count;
            return count;
        }
        if (stream == null && prefix != null) openNetwork(prefix.resumeOffset());
        if (stream == null) return C.RESULT_END_OF_INPUT;
        int read = stream.read(buffer, offset, length);
        if (read == -1 && remaining > 0) throw new java.io.EOFException("Incomplete stream");
        if (read > 0 && remaining > 0) remaining -= read;
        return read == -1 ? C.RESULT_END_OF_INPUT : read;
    }

    @Nullable
    @Override
    public Uri getUri() {
        return uri;
    }

    @Override
    public Map<String, java.util.List<String>> getResponseHeaders() {
        if (response == null) return Collections.emptyMap();
        return response.headers().toMultimap();
    }

    @Override
    public void close() throws IOException {
        try {
            if (stream != null) stream.close();
        } catch (Exception ignored) {
            /* ignore */
        }
        stream = null;
        try {
            if (body != null) body.close();
        } catch (Exception ignored) {
            /* ignore */
        }
        body = null;
        if (response != null) {
            response.close();
            response = null;
        }
        uri = null;
        prefix = null;
        remaining = 0;
    }
}
