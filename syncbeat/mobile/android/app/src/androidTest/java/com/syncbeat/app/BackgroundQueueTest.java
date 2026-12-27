package com.syncbeat.app;

import static org.junit.Assert.*;
import android.app.Instrumentation;
import android.content.Context;
import android.net.Uri;
import android.os.PowerManager;
import android.os.SystemClock;
import androidx.media3.common.MediaItem;
import androidx.media3.common.Player;
import androidx.media3.common.util.UnstableApi;
import androidx.test.core.app.ActivityScenario;
import androidx.test.ext.junit.runners.AndroidJUnit4;
import androidx.test.platform.app.InstrumentationRegistry;
import org.junit.Test;
import org.junit.runner.RunWith;

import java.io.File;
import java.io.FileOutputStream;
import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.util.Arrays;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicReference;

@UnstableApi
@RunWith(AndroidJUnit4.class)
public class BackgroundQueueTest {
    private final Instrumentation runtime = InstrumentationRegistry.getInstrumentation();

    private void shell(String command) throws Exception {
        try (android.os.ParcelFileDescriptor.AutoCloseInputStream result =
                     new android.os.ParcelFileDescriptor.AutoCloseInputStream(
                             runtime.getUiAutomation().executeShellCommand(command))) {
            while (result.read() != -1) { /* wait for input event */ }
        }
    }

    @Test public void serviceAdvancesTwiceWithScreenOff() throws Exception {
        // Only run this test on the dedicated emulator.
        org.junit.Assume.assumeTrue(android.os.Build.MODEL.contains("sdk") ||
                android.os.Build.HARDWARE.contains("ranchu"));
        Context context = runtime.getTargetContext();
        PowerManager power = context.getSystemService(PowerManager.class);
        File wav = new File(context.getCacheDir(), "queue-silence.wav");
        int bytes = 4 * 8000 * 2;
        ByteBuffer pcm = ByteBuffer.allocate(44 + bytes).order(ByteOrder.LITTLE_ENDIAN);
        pcm.putInt(0x46464952).putInt(36 + bytes).putInt(0x45564157).putInt(0x20746d66)
                .putInt(16).putShort((short)1).putShort((short)1).putInt(8000).putInt(16000)
                .putShort((short)2).putShort((short)16).putInt(0x61746164).putInt(bytes);
        try (FileOutputStream out = new FileOutputStream(wav)) { out.write(pcm.array()); }
        MediaItem a = new MediaItem.Builder().setMediaId("queue-A").setUri(Uri.fromFile(wav)).build();
        MediaItem b = a.buildUpon().setMediaId("queue-B").build();
        MediaItem c = a.buildUpon().setMediaId("queue-C").build();
        CountDownLatch started = new CountDownLatch(1);
        CountDownLatch advanced = new CountDownLatch(2);
        AtomicReference<String> failure = new AtomicReference<>();
        try (ActivityScenario<MainActivity> scenario = ActivityScenario.launch(MainActivity.class)) {
            for (int i = 0; i < 150 && PlaybackService.getInstance() == null; i++) SystemClock.sleep(100);
            PlaybackService service = PlaybackService.getInstance();
            assertNotNull(service);
            scenario.onActivity(activity -> {
                Player player = service.getPlayer();
                player.addListener(new Player.Listener() {
                    @Override public void onIsPlayingChanged(boolean playing) {
                        if (playing) started.countDown();
                    }
                    @Override public void onMediaItemTransition(MediaItem item, int reason) {
                        if (reason != Player.MEDIA_ITEM_TRANSITION_REASON_AUTO) return;
                        String expected = advanced.getCount() == 2 ? "queue-B" : "queue-C";
                        if (power.isInteractive() || item == null || !expected.equals(item.mediaId))
                            failure.set("Incorrect transition or screen awake for " + expected);
                        advanced.countDown();
                    }
                });
                service.queue().start(a, Arrays.asList(c, b), 0, "off", "initial");
                assertTrue(service.queue().edit("initial", 0, Arrays.asList(b, c), "off", "edited"));
                assertFalse(service.queue().edit("initial", 0, Arrays.asList(c), "off", "stale"));
                player.prepare();
                player.play();
            });
            assertTrue("Audio never started", started.await(12, TimeUnit.SECONDS));
            shell("input keyevent KEYCODE_HOME");
            shell("input keyevent KEYCODE_SLEEP");
            assertTrue("Queue stopped in background", advanced.await(20, TimeUnit.SECONDS));
            assertNull(failure.get(), failure.get());
            runtime.runOnMainSync(() -> {
                assertEquals(2, service.getPlayer().getCurrentMediaItemIndex());
                assertTrue(service.getPlayer().getPlayWhenReady());
                service.queue().clear();
            });
        } finally {
            shell("input keyevent KEYCODE_WAKEUP");
            wav.delete();
        }
    }
}
