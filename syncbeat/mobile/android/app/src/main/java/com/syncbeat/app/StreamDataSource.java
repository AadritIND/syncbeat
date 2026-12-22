package com.syncbeat.app;

import android.net.Uri;
import android.util.Log;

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

import okhttp3.OkHttpClient;
import okhttp3.Request;
import okhttp3.Response;
import okhttp3.ResponseBody;

/**
 * Audio source for Googlevideo.
 *
 * Googlevideo's HTTP/1.1 edge rejects an open-ended byte range ("bytes=0-")
 * with 403. Every request therefore asks for a very large bounded range; the
 * server clamps it to the end of the file.
 */
@UnstableApi
final class StreamDataSource implements DataSource {

    private static final String TAG = "SyncBeatStream";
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
        Request.Builder builder = new Request.Builder()
                .url(uri.toString())
                .header("User-Agent", PlaybackService.USER_AGENT)
                .header("Referer", "https://www.youtube.com/")
                .header("Accept", "*/*");
        if (start > 0) {
            builder.header("Range", "bytes=" + start + "-" + (start + CHUNK - 1));
        } else {
            builder.header("Range", "bytes=0-" + (CHUNK - 1));
        }
        response = client.newCall(builder.build()).execute();
        body = response.body();
        if (!response.isSuccessful() || body == null) {
            int code = response.code();
            String snippet = "";
            try {
                if (body != null) snippet = body.string();
            } catch (Exception ignored) {
                /* ignore */
            }
            Log.w(TAG, "open failed HTTP " + code + " host=" + uri.getHost()
                    + " range=" + builder.build().header("Range")
                    + " body=" + snippet.substring(0, Math.min(120, snippet.length())));
            close();
            throw new IOException("HTTP " + code);
        }
        stream = body.byteStream();
        long length = body.contentLength();
        if (length < 0 && dataSpec.length != C.LENGTH_UNSET) length = dataSpec.length;
        return length;
    }

    @Override
    public int read(byte[] buffer, int offset, int length) throws IOException {
        if (stream == null) return C.RESULT_END_OF_INPUT;
        int read = stream.read(buffer, offset, length);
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
    }
}
