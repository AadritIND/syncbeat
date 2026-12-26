package com.syncbeat.app;

import java.io.IOException;
import java.util.Arrays;
import okhttp3.MediaType;
import okhttp3.OkHttpClient;
import okhttp3.Protocol;
import okhttp3.Request;
import okhttp3.Response;
import okhttp3.ResponseBody;

// Standalone JVM check. An interceptor supplies every byte without network I/O.
public final class StreamPrefixTest {
    private static final String URL = "https://relay.invalid/test";
    private static final byte[] DATA = new byte[140000];

    private static Response slice(Request request, int start, int end, boolean corrupt) {
        byte[] bytes = Arrays.copyOfRange(DATA, start, end + 1);
        if (corrupt) bytes[0] ^= 1;
        return new Response.Builder().request(request).protocol(Protocol.HTTP_1_1)
                .code(206).message("Partial Content")
                .header("Content-Range", "bytes " + start + "-" + end + "/" + DATA.length)
                .body(ResponseBody.create(bytes, MediaType.get("audio/mp4"))).build();
    }

    public static void main(String[] args) throws IOException {
        for (int i = 0; i < DATA.length; i++) DATA[i] = (byte) (i * 31);
        OkHttpClient client = new OkHttpClient.Builder().addInterceptor(chain -> {
            Request request = chain.request();
            if (!"bytes=0-98303".equals(request.header("Range"))) throw new AssertionError();
            return slice(request, 0, 98303, false);
        }).build();
        StreamPrefix.warm(client, URL);
        StreamPrefix prefix = StreamPrefix.get(URL);
        if (prefix == null || prefix.total != DATA.length || prefix.bytes.length != 98304) throw new AssertionError();
        Request request = new Request.Builder().url(URL).build();
        int from = (int) prefix.resumeOffset();
        try (Response response = slice(request, from, DATA.length - 1, false)) {
            prefix.verify(URL, response);
            byte[] joined = Arrays.copyOf(prefix.bytes, DATA.length);
            byte[] rest = response.body().source().readByteArray();
            System.arraycopy(rest, 0, joined, prefix.bytes.length, rest.length);
            if (!Arrays.equals(DATA, joined)) throw new AssertionError("range join failed");
        }
        try (Response response = slice(request, from, DATA.length - 1, true)) {
            prefix.verify(URL, response);
            throw new AssertionError("corruption accepted");
        } catch (IOException expected) {
            if (StreamPrefix.get(URL) != null) throw new AssertionError("bad prefix retained");
        }
        System.out.println("Passed Android prefix join and mismatch eviction");
    }
}
