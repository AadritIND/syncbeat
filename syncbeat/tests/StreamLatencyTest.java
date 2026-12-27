package com.syncbeat.app;

import android.net.Uri;
import androidx.media3.datasource.DataSpec;
import java.io.*;
import java.util.Arrays;
import java.util.concurrent.*;
import java.util.concurrent.atomic.AtomicInteger;
import okhttp3.*;
import okio.*;

// Exercise the real Android DataSource with synthetic bytes, including header-only stalls.
public final class StreamLatencyTest {
    private static final byte[] DATA = new byte[180000];
    private static final ExecutorService pool = Executors.newCachedThreadPool();
    private static int sequence;

    private static void waitFor(Call call, int delay) throws IOException {
        long end = System.nanoTime() + TimeUnit.MILLISECONDS.toNanos(delay);
        while (System.nanoTime() < end) {
            if (call.isCanceled()) throw new IOException("canceled");
            try { Thread.sleep(2); }
            catch (InterruptedException e) { throw new InterruptedIOException(); }
        }
    }

    private static long sample(String scenario, boolean baseline) throws Exception {
        String url = "https://test.invalid/item/" + sequence++;
        AtomicInteger requests = new AtomicInteger();
        CountDownLatch started = new CountDownLatch(1);
        OkHttpClient client = new OkHttpClient.Builder().addInterceptor(chain -> {
            int number = requests.incrementAndGet();
            String[] range = chain.request().header("Range").substring(6).split("-");
            int from = Integer.parseInt(range[0]);
            int to = Math.min(DATA.length - 1, Integer.parseInt(range[1]));
            started.countDown();
            if (from == 0) {
                int latency = scenario.equals("joining") ? 400 : 100;
                if (number == 1 && scenario.equals("slow")) latency = 9000;
                if (number == 1 && scenario.equals("headers")) latency = 2600;
                waitFor(chain.call(), latency);
            }
            Buffer bytes = new Buffer().write(DATA, from, to - from + 1);
            Source body = new ForwardingSource(bytes) {
                boolean first = true;
                @Override public long read(Buffer sink, long count) throws IOException {
                    if (first && number == 1 && scenario.equals("body")) waitFor(chain.call(), 2500);
                    first = false;
                    return super.read(sink, count);
                }
            };
            return new Response.Builder().protocol(Protocol.HTTP_1_1).request(chain.request())
                .message("OK").code(206)
                .header("Content-Range", "bytes " + from + "-" + to + "/" + DATA.length)
                .body(ResponseBody.create(Okio.buffer(body), MediaType.get("audio/mp4"), to - from + 1)).build();
        }).build();
        Future<?> preload = null;
        if (scenario.equals("joining")) {
            preload = pool.submit(() -> { StreamPrefix.warm(client, url); return null; });
            if (!started.await(2, TimeUnit.SECONDS)) throw new AssertionError();
            if (!baseline) StreamPrefix.warm(client, url);
            Thread.sleep(300);
        } else if (scenario.equals("warm")) StreamPrefix.warm(client, url);

        StreamDataSource source = new StreamDataSource(client);
        DataSpec spec = new DataSpec(Uri.parse(url));
        byte[] received = new byte[DATA.length];
        long start = System.nanoTime();
        if (source.open(spec) != DATA.length) throw new AssertionError("length");
        int offset = source.read(received, 0, 8192);
        long elapsed = System.nanoTime() - start;
        if (offset <= 0) throw new AssertionError("empty stream");
        int starts = requests.get();
        while (offset < DATA.length) {
            int n = source.read(received, offset, DATA.length - offset);
            if (n <= 0) throw new AssertionError("truncated");
            offset += n;
        }
        source.close();
        client.dispatcher().executorService().shutdown();
        if (preload != null) preload.get();
        if (!Arrays.equals(DATA, received)) throw new AssertionError("incorrect join");
        int expected = scenario.equals("headers") || scenario.equals("body") || scenario.equals("slow") ? 2 : 1;
        if (!baseline && starts != expected) throw new AssertionError(scenario + " requests=" + starts);
        return elapsed;
    }

    private static void failures() throws Exception {
        AtomicInteger calls = new AtomicInteger();
        OkHttpClient broken = new OkHttpClient.Builder().addInterceptor(chain -> {
            calls.incrementAndGet();
            throw new IOException("simulated outage");
        }).build();
        try {
            new StreamDataSource(broken).open(new DataSpec(Uri.parse("https://test.invalid/outage")));
            throw new AssertionError("unreachable stream was accepted");
        } catch (IOException expected) {
            if (calls.get() != 2 || !expected.getMessage().equals("Audio startup failed")) throw expected;
        } finally { broken.dispatcher().executorService().shutdownNow(); }

        CountDownLatch running = new CountDownLatch(1);
        CountDownLatch stopped = new CountDownLatch(1);
        OkHttpClient slow = new OkHttpClient.Builder().addInterceptor(chain -> {
            running.countDown();
            try { waitFor(chain.call(), 30000); }
            finally { if (chain.call().isCanceled()) stopped.countDown(); }
            throw new IOException();
        }).build();
        Future<?> read = pool.submit(() -> {
            new StreamDataSource(slow).open(new DataSpec(Uri.parse("https://test.invalid/switch")));
            return null;
        });
        try {
            if (!running.await(2, TimeUnit.SECONDS)) throw new AssertionError("no call");
            read.cancel(true);
            if (!stopped.await(1, TimeUnit.SECONDS)) throw new AssertionError("old request survived switch");
        } finally { slow.dispatcher().executorService().shutdownNow(); }
    }

    public static void main(String[] args) throws Exception {
        for (int i = 0; i < DATA.length; i++) DATA[i] = (byte)(i * 19);
        boolean baseline = Arrays.asList(args).contains("--baseline");
        try {
            sample("cold", baseline);
            for (String scenario : new String[]{"cold","warm","joining","headers","body"}) {
                long[] results = new long[5];
                for (int i = 0; i < results.length; i++) results[i] = sample(scenario, baseline);
                Arrays.sort(results);
                System.out.printf("%s median=%.2f ms, max=%.2f ms%n", scenario, results[2]/1e6, results[4]/1e6);
            }
            System.out.printf("slow single=%.2f ms%n", sample("slow", baseline)/1e6);
            if (!baseline) failures();
        } finally { pool.shutdownNow(); }
    }
}
