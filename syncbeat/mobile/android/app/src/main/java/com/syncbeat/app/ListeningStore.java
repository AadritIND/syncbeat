package com.syncbeat.app;

import android.content.Context;
import android.content.SharedPreferences;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.text.SimpleDateFormat;
import java.util.ArrayList;
import java.util.Calendar;
import java.util.Collections;
import java.util.Comparator;
import java.util.Date;
import java.util.List;
import java.util.Locale;

/**
 * Small on-device ledger for Android listening time.
 *
 * Media3 keeps playing while the WebView is suspended, so the renderer cannot
 * count those minutes. PlaybackService credits them here; the web UI reads the
 * same day/artist/song shape that the desktop tracker writes.
 */
final class ListeningStore {

    private static final String PREFS = "syncbeat:listening";
    private static final String KEY = "data";
    private static final int KEEP_DAYS = 120;
    private static final int MAX_ENTRIES = 120;

    private ListeningStore() {
    }

    static synchronized void credit(
            Context context,
            String id,
            String title,
            String artist,
            String thumbnail,
            long ms,
            boolean countPlay
    ) {
        long elapsed = Math.max(0, Math.min(60_000, ms));
        if (elapsed == 0 && !countPlay) return;

        try {
            SharedPreferences prefs = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
            JSONObject root = parse(prefs.getString(KEY, "{}"));
            JSONObject days = root.optJSONObject("days");
            if (days == null) {
                days = new JSONObject();
                root.put("days", days);
            }

            Calendar now = Calendar.getInstance();
            String dayKey = new SimpleDateFormat("yyyy-MM-dd", Locale.US).format(new Date());
            JSONObject day = days.optJSONObject(dayKey);
            if (day == null) {
                day = new JSONObject();
                days.put(dayKey, day);
            }

            day.put("ms", day.optLong("ms", 0) + elapsed);

            JSONArray hours = day.optJSONArray("hours");
            if (hours == null) {
                hours = new JSONArray();
                for (int i = 0; i < 24; i += 1) hours.put(0L);
                day.put("hours", hours);
            }
            while (hours.length() < 24) hours.put(0L);
            int hour = now.get(Calendar.HOUR_OF_DAY);
            hours.put(hour, hours.optLong(hour, 0) + elapsed);

            JSONObject artists = day.optJSONObject("artists");
            if (artists == null) {
                artists = new JSONObject();
                day.put("artists", artists);
            }
            JSONObject songs = day.optJSONObject("songs");
            if (songs == null) {
                songs = new JSONObject();
                day.put("songs", songs);
            }

            String songId = clean(id, 40);
            String songTitle = clean(title, 200);
            String songArtist = clean(artist, 120);
            if (!songTitle.isEmpty()) {
                if (songArtist.isEmpty()) songArtist = "YouTube";

                JSONObject song = songs.optJSONObject(songId);
                if (song == null) {
                    song = new JSONObject();
                    songs.put(songId, song);
                }
                song.put("id", songId);
                song.put("title", songTitle);
                song.put("artist", songArtist);
                String art = clean(thumbnail, 400);
                if (art.startsWith("https://")) song.put("thumbnail", art);
                song.put("ms", song.optLong("ms", 0) + elapsed);
                if (countPlay) song.put("plays", song.optLong("plays", 0) + 1);

                JSONObject artistEntry = artists.optJSONObject(songArtist);
                if (artistEntry == null) {
                    artistEntry = new JSONObject();
                    artists.put(songArtist, artistEntry);
                }
                artistEntry.put("ms", artistEntry.optLong("ms", 0) + elapsed);
                if (countPlay) artistEntry.put("plays", artistEntry.optLong("plays", 0) + 1);

                if (countPlay) day.put("plays", day.optLong("plays", 0) + 1);
            }

            trim(artists);
            trim(songs);
            prune(days);
            prefs.edit().putString(KEY, root.toString()).apply();
        } catch (Exception ignored) {
            /* A broken ledger must never stop playback. */
        }
    }

    static synchronized JSONObject snapshot(Context context) {
        SharedPreferences prefs = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
        JSONObject root = parse(prefs.getString(KEY, "{}"));
        try {
            if (root.optJSONObject("days") == null) root.put("days", new JSONObject());
        } catch (JSONException ignored) {
            /* return the empty root */
        }
        return root;
    }

    private static JSONObject parse(String raw) {
        try {
            return new JSONObject(raw == null || raw.isEmpty() ? "{}" : raw);
        } catch (JSONException ignored) {
            return new JSONObject();
        }
    }

    private static String clean(String value, int max) {
        String text = value == null ? "" : value.trim();
        return text.length() > max ? text.substring(0, max) : text;
    }

    private static void prune(JSONObject days) {
        if (days.length() <= KEEP_DAYS) return;
        List<String> keys = new ArrayList<>();
        for (java.util.Iterator<String> it = days.keys(); it.hasNext(); ) keys.add(it.next());
        Collections.sort(keys);
        for (int i = 0; i < keys.size() - KEEP_DAYS; i += 1) days.remove(keys.get(i));
    }

    private static void trim(JSONObject map) {
        if (map.length() <= MAX_ENTRIES) return;
        List<String> keys = new ArrayList<>();
        for (java.util.Iterator<String> it = map.keys(); it.hasNext(); ) keys.add(it.next());
        Collections.sort(keys, new Comparator<String>() {
            @Override
            public int compare(String left, String right) {
                JSONObject a = map.optJSONObject(left);
                JSONObject b = map.optJSONObject(right);
                return Long.compare(a == null ? 0 : a.optLong("ms", 0), b == null ? 0 : b.optLong("ms", 0));
            }
        });
        for (int i = 0; i < keys.size() - MAX_ENTRIES; i += 1) map.remove(keys.get(i));
    }
}
