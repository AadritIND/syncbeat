package com.syncbeat.app;

import android.Manifest;
import android.app.AlarmManager;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.os.Build;
import org.json.JSONArray;
import org.json.JSONObject;
import java.util.Calendar;

public final class DailyPicks extends BroadcastReceiver {
    static final String OPEN = "com.syncbeat.app.OPEN_PICKS";
    private static final String FIRE = "com.syncbeat.app.DAILY_PICK";
    private static final String CHANNEL = "daily_music";
    private static final int BASE = 4300;
    private static final int[] HOURS = {9, 12, 15, 18, 20};
    private static final String[] LINES = {
        "Your queue has a crush on %s. Fair enough.",
        "The replay button called. It needs a break from %s.",
        "Main character moment? Try %s.",
        "Plot twist: %s just made the mix.",
        "One more spin of %s? Your headphones vote yes.",
        "New soundtrack unlocked: %s.",
        "Your taste in music is showing. Exhibit A: %s.",
        "Your playlist and %s are in their talking stage.",
        "The aux is yours. Lead with %s.",
        "Your queue said it was over %s. That was a lie."
    };

    private static SharedPreferences prefs(Context c) {
        return c.getSharedPreferences(CHANNEL, Context.MODE_PRIVATE);
    }

    static boolean allowed(Context c) {
        if (Build.VERSION.SDK_INT >= 33 && c.checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS)
                != PackageManager.PERMISSION_GRANTED) return false;
        NotificationManager nm = c.getSystemService(NotificationManager.class);
        NotificationChannel channel = nm.getNotificationChannel(CHANNEL);
        return nm.areNotificationsEnabled() && (channel == null || channel.getImportance() != NotificationManager.IMPORTANCE_NONE);
    }

    static void configure(Context c, boolean enabled) {
        NotificationManager nm = c.getSystemService(NotificationManager.class);
        if (enabled) nm.createNotificationChannel(new NotificationChannel(CHANNEL,
                "Daily music picks", NotificationManager.IMPORTANCE_DEFAULT));
        prefs(c).edit().putBoolean("enabled", enabled).apply();
        if (!enabled) prefs(c).edit().remove("picks").remove("genre").apply();
        for (int i = 0; i < HOURS.length; i++) {
            if (!enabled) nm.cancel(BASE + i);
            schedule(c, i, enabled);
        }
    }

    static void update(Context c, JSONArray picks, String genre) {
        if (!prefs(c).getBoolean("enabled", false) || picks == null) return;
        JSONArray saved = new JSONArray();
        for (int i = 0; i < Math.min(15, picks.length()); i++) {
            JSONObject song = picks.optJSONObject(i);
            if (song == null) continue;
            String title = song.optString("title").replaceAll("[\\p{Cntrl}]+", " ").trim();
            if (!title.isEmpty()) saved.put(title.substring(0, Math.min(54, title.length())));
        }
        prefs(c).edit().putString("picks", saved.toString()).putString("genre", genre).apply();
    }

    private static void schedule(Context c, int slot, boolean enabled) {
        AlarmManager am = c.getSystemService(AlarmManager.class);
        Intent intent = new Intent(c, DailyPicks.class).setAction(FIRE).putExtra("slot", slot);
        PendingIntent pending = PendingIntent.getBroadcast(c, BASE + slot, intent,
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        if (!enabled) { am.cancel(pending); return; }
        Calendar next = Calendar.getInstance();
        next.set(Calendar.HOUR_OF_DAY, HOURS[slot]);
        next.set(Calendar.MINUTE, 0);
        next.set(Calendar.SECOND, 0);
        next.set(Calendar.MILLISECOND, 0);
        if (next.getTimeInMillis() <= System.currentTimeMillis()) next.add(Calendar.DATE, 1);
        am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, next.getTimeInMillis(), pending);
    }

    @Override public void onReceive(Context c, Intent intent) {
        SharedPreferences p = prefs(c);
        if (!p.getBoolean("enabled", false)) return;
        if (!FIRE.equals(intent.getAction())) { configure(c, true); return; }
        int slot = intent.getIntExtra("slot", -1);
        if (slot < 0 || slot >= HOURS.length) return;
        schedule(c, slot, true);
        Calendar now = Calendar.getInstance();
        int hour = now.get(Calendar.HOUR_OF_DAY);
        int day = now.get(Calendar.DAY_OF_YEAR);
        int stamp = now.get(Calendar.YEAR) * 1000 + day;
        if (!allowed(c) || hour < HOURS[slot] || hour >= (slot == 4 ? 22 : HOURS[slot + 1])
                || p.getInt("last" + slot, 0) == stamp) return;
        JSONArray songs;
        try { songs = new JSONArray(p.getString("picks", "[]")); }
        catch (Exception ignored) { songs = new JSONArray(); }
        String genre = p.getString("genre", "");
        String pick = songs.length() == 0 ? "your daily mix" : songs.optString((day + slot) % songs.length());
        String body = String.format(LINES[(day * 3 + slot) % LINES.length], pick);
        PendingIntent tap = PendingIntent.getActivity(c, BASE + slot,
                new Intent(c, MainActivity.class).setAction(OPEN).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP),
                PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
        Notification n = new Notification.Builder(c, CHANNEL)
                .setSmallIcon(R.drawable.ic_music_pick)
                .setContentTitle(genre.isEmpty() ? "syncBeat · For you" : "syncBeat · " + genre)
                .setContentText(body).setStyle(new Notification.BigTextStyle().bigText(body))
                .setContentIntent(tap).setVisibility(Notification.VISIBILITY_PRIVATE)
                .setTimeoutAfter(2 * 3600000L).setAutoCancel(true).build();
        c.getSystemService(NotificationManager.class).notify(BASE + slot, n);
        p.edit().putInt("last" + slot, stamp).apply();
    }
}
