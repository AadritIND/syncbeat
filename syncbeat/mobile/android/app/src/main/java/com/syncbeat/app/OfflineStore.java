package com.syncbeat.app;

import android.content.Context;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;

/** Downloads live in app-private storage; index.json says which track owns which file. */
final class OfflineStore {

    private static final String DIR = "offline";
    private static final String INDEX = "index.json";

    private OfflineStore() {
    }

    static synchronized File dir(Context context) {
        File folder = new File(context.getFilesDir(), DIR);
        if (!folder.exists()) folder.mkdirs();
        return folder;
    }

    static File fileFor(Context context, JSONObject entry) {
        String name = entry == null ? "" : entry.optString("file", "");
        if (name.isEmpty()) return null;
        return new File(dir(context), new File(name).getName());
    }

    static synchronized JSONArray list(Context context) {
        JSONArray all = readIndex(context);
        JSONArray alive = new JSONArray();
        try {
            for (int index = 0; index < all.length(); index++) {
                JSONObject entry = all.optJSONObject(index);
                File file = fileFor(context, entry);
                if (entry != null && file != null && file.isFile()) alive.put(entry);
            }
            if (alive.length() != all.length()) writeIndex(context, alive);
        } catch (Exception ignored) {
            return alive;
        }
        return alive;
    }

    static synchronized JSONObject get(Context context, String id) {
        if (id == null || id.isEmpty()) return null;
        // The caller checks the selected file. Leave whole-library cleanup to list().
        JSONArray tracks = readIndex(context);
        for (int index = 0; index < tracks.length(); index++) {
            JSONObject entry = tracks.optJSONObject(index);
            if (entry != null && id.equals(entry.optString("id", ""))) return entry;
        }
        return null;
    }

    static synchronized void put(Context context, JSONObject entry) {
        if (entry == null || entry.optString("id", "").isEmpty()) return;
        String id = entry.optString("id");
        JSONArray next = new JSONArray();
        next.put(entry);
        JSONArray current = list(context);
        for (int index = 0; index < current.length(); index++) {
            JSONObject item = current.optJSONObject(index);
            if (item == null || id.equals(item.optString("id", ""))) continue;
            next.put(item);
        }
        writeIndex(context, next);
    }

    static synchronized void remove(Context context, String id) {
        JSONObject entry = get(context, id);
        File file = fileFor(context, entry);
        if (file != null && file.isFile()) file.delete();

        JSONArray next = new JSONArray();
        JSONArray current = list(context);
        for (int index = 0; index < current.length(); index++) {
            JSONObject item = current.optJSONObject(index);
            if (item == null || id.equals(item.optString("id", ""))) continue;
            next.put(item);
        }
        writeIndex(context, next);
    }

    static synchronized JSONArray readIndex(Context context) {
        File index = new File(dir(context), INDEX);
        if (!index.isFile()) return new JSONArray();
        try (InputStream input = new FileInputStream(index)) {
            byte[] buffer = new byte[(int) index.length()];
            int read = input.read(buffer);
            if (read <= 0) return new JSONArray();
            JSONObject root = new JSONObject(new String(buffer, 0, read, StandardCharsets.UTF_8));
            JSONArray tracks = root.optJSONArray("tracks");
            return tracks == null ? new JSONArray() : tracks;
        } catch (Exception ignored) {
            return new JSONArray();
        }
    }

    private static void writeIndex(Context context, JSONArray tracks) {
        File index = new File(dir(context), INDEX);
        File temp = new File(dir(context), INDEX + ".tmp");
        try {
            JSONObject root = new JSONObject();
            root.put("version", 1);
            root.put("tracks", tracks);
            try (FileOutputStream output = new FileOutputStream(temp)) {
                output.write(root.toString().getBytes(StandardCharsets.UTF_8));
            }
            if (index.exists() && !index.delete()) return;
            temp.renameTo(index);
        } catch (Exception ignored) {
            temp.delete();
        }
    }
}
