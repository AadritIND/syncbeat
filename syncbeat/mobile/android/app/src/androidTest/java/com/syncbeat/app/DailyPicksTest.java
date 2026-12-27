package com.syncbeat.app;

import static org.junit.Assert.*;
import android.app.Instrumentation;
import android.content.Context;
import android.os.ParcelFileDescriptor;
import androidx.test.ext.junit.runners.AndroidJUnit4;
import androidx.test.platform.app.InstrumentationRegistry;
import org.json.JSONArray;
import org.json.JSONObject;
import org.junit.Test;
import org.junit.runner.RunWith;
import java.io.BufferedReader;
import java.io.InputStreamReader;

@RunWith(AndroidJUnit4.class)
public class DailyPicksTest {
    private final Instrumentation runtime = InstrumentationRegistry.getInstrumentation();

    private int alarms() throws Exception {
        int count = 0;
        try (BufferedReader lines = new BufferedReader(new InputStreamReader(
            new ParcelFileDescriptor.AutoCloseInputStream(runtime.getUiAutomation().executeShellCommand("dumpsys alarm"))))) {
            String line;
            while ((line = lines.readLine()) != null) {
                if (line.trim().equals("tag=*walarm*:com.syncbeat.app.DAILY_PICK")) count++;
            }
        }
        return count;
    }

    @Test public void scheduleAndCancel() throws Exception {
        org.junit.Assume.assumeTrue(android.os.Build.MODEL.contains("sdk") ||
                android.os.Build.HARDWARE.contains("ranchu"));
        Context c = runtime.getTargetContext();
        DailyPicks.configure(c, false);
        assertEquals(0, alarms());
        try {
            DailyPicks.configure(c, true);
            DailyPicks.configure(c, true);
            assertEquals(5, alarms());
            DailyPicks.update(c, new JSONArray().put(new JSONObject().put("title", "Blue hour")), "Pop");
            assertTrue(c.getSharedPreferences("daily_music", 0).getString("picks","").contains("Blue hour"));
        } finally {
            DailyPicks.configure(c, false);
        }
        assertEquals(0, alarms());
        assertFalse(c.getSharedPreferences("daily_music", 0).contains("picks"));
    }
}
