package com.syncbeat.app;

import java.io.IOException;
import java.io.InterruptedIOException;
import java.net.SocketTimeoutException;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.TimeUnit;

import okhttp3.Call;
import okhttp3.Callback;
import okhttp3.OkHttpClient;
import okhttp3.Request;
import okhttp3.Response;

/** First usable bytes win. A preload counts as the first attempt. */
final class StreamStart {
    // Both attempts were exhausted. Let the player refresh the URL once,
    // without replaying this entire race at each native retry layer.
    static final class Failure extends IOException {
        Failure(IOException cause) { super("Audio startup failed", cause); }
    }

    private static final int JOIN_MS = 350;
    private static final int STAGGER_MS = 1200;
    private static final int DEADLINE_MS = 9000;

    private final Call[] calls = new Call[2];
    private int count;
    private int finished;
    private boolean closed;
    private IOException lastError;
    private Call winner;
    StreamPrefix prefix;
    Response response;

    static StreamStart open(OkHttpClient client, Request request) throws IOException {
        StreamStart start = new StreamStart();
        CompletableFuture<StreamPrefix> preload = StreamPrefix.pending(request.url().toString());
        long now = System.nanoTime();
        boolean delivered = false;
        try {
            if (preload == null) {
                start.fetch(client, request);
            } else {
                preload.thenAccept(value -> start.complete(null, value, null, null));
            }
            // Keep a slow first request alive in case it recovers before the second.
            if (!start.await(now, preload == null ? STAGGER_MS : JOIN_MS, 1)) {
                start.fetch(client, request);
                if (!start.await(now, DEADLINE_MS, 2)) {
                    throw new Failure(start.failure());
                }
            }
            delivered = true;
            return start;
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            throw new InterruptedIOException("Playback interrupted");
        } finally {
            start.finish(delivered);
        }
    }

    private synchronized IOException failure() {
        return lastError != null ? lastError : new SocketTimeoutException("Timed out waiting for audio");
    }

    private synchronized boolean await(long start, int limitMs, int attempts) throws InterruptedException {
        while (prefix == null && response == null && finished < attempts) {
            long left = TimeUnit.MILLISECONDS.toNanos(limitMs) - (System.nanoTime() - start);
            if (left <= 0) break;
            TimeUnit.NANOSECONDS.timedWait(this, left);
        }
        return prefix != null || response != null;
    }

    private void fetch(OkHttpClient client, Request request) {
        Call call = client.newCall(request);
        calls[count++] = call;
        call.enqueue(new Callback() {
            @Override public void onFailure(Call call, IOException error) {
                complete(call, null, null, error);
            }

            @Override public void onResponse(Call call, Response candidate) {
                try {
                    if (!candidate.isSuccessful() || candidate.body() == null)
                        throw new IOException("HTTP " + candidate.code());
                    // Headers alone do not prove the body is flowing. Peek without consuming.
                    if (!candidate.body().source().request(1)) throw new IOException("Empty stream");
                    if (complete(call, null, candidate, null)) return;
                } catch (IOException error) {
                    complete(call, null, null, error);
                }
                candidate.close();
            }
        });
    }

    private synchronized boolean complete(Call call, StreamPrefix cached, Response live, IOException error) {
        if (closed || prefix != null || response != null) return false;
        finished++;
        if (error != null) lastError = error;
        prefix = cached;
        response = live;
        winner = call;
        notifyAll();
        return true;
    }

    private void finish(boolean delivered) {
        synchronized (this) { closed = true; }
        for (int i = 0; i < count; i++) {
            if (!delivered || calls[i] != winner) calls[i].cancel();
        }
        if (!delivered && response != null) response.close();
    }
}
