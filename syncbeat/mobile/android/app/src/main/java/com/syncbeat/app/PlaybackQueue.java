package com.syncbeat.app;

import android.content.Context;
import android.net.Uri;

import androidx.media3.common.MediaItem;
import androidx.media3.common.MediaMetadata;
import androidx.media3.common.Player;
import androidx.media3.common.util.UnstableApi;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.File;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;

/** The service owns the playlist. WebView timers are only needed to redraw its state. */
@UnstableApi
final class PlaybackQueue {
    private final Player player;
    private String revision = "";

    PlaybackQueue(Player player) {
        this.player = player;
    }

    String revision() {
        return revision;
    }

    static MediaItem item(JSONObject data, String url, String mime, Object tag) {
        String thumbnail = data.optString("thumbnail", "");
        long duration = (long) (data.optDouble("durationSec", 0) * 1000);
        MediaMetadata.Builder meta = new MediaMetadata.Builder()
                .setTitle(data.optString("title", "syncBeat"))
                .setArtist(data.optString("author", "YouTube"))
                .setAlbumTitle("syncBeat").setIsBrowsable(false).setIsPlayable(true);
        if (duration > 0) meta.setDurationMs(duration);
        if (!thumbnail.isEmpty()) meta.setArtworkUri(Uri.parse(thumbnail));
        return new MediaItem.Builder().setUri(url).setMediaId(data.optString("id"))
                .setTag(tag).setMimeType(mime.isEmpty() ? null : mime)
                .setMediaMetadata(meta.build()).build();
    }

    // Called on the Capacitor plugin thread. Read the downloads index once per edit.
    static List<MediaItem> upcoming(Context context, JSONArray tracks) {
        List<MediaItem> result = new ArrayList<>();
        if (tracks == null || tracks.length() == 0) return result;
        Map<String, JSONObject> local = new HashMap<>();
        JSONArray downloads = OfflineStore.readIndex(context);
        for (int i = 0; i < downloads.length(); i++) {
            JSONObject entry = downloads.optJSONObject(i);
            if (entry != null) local.put(entry.optString("id"), entry);
        }
        for (int i = 0; i < tracks.length(); i++) {
            JSONObject track = tracks.optJSONObject(i);
            if (track == null || track.optString("id").isEmpty()) continue;
            String id = track.optString("id");
            JSONObject saved = local.get(id);
            File file = saved == null ? null : OfflineStore.fileFor(context, saved);
            if (file != null && file.isFile()) {
                result.add(item(track, Uri.fromFile(file).toString(), saved.optString("mimeType", ""), null));
            } else {
                result.add(item(track, "https://syncbeat-web.aadritchandravanci23.workers.dev/api/stream/"
                        + Uri.encode(id), "audio/mp4", null));
            }
        }
        return result;
    }

    private void repeat(String mode) {
        player.setRepeatMode("one".equals(mode) ? Player.REPEAT_MODE_ONE :
                "all".equals(mode) ? Player.REPEAT_MODE_ALL : Player.REPEAT_MODE_OFF);
    }

    void start(MediaItem current, List<MediaItem> next, long position, String mode, String version) {
        revision = version;
        List<MediaItem> items = new ArrayList<>(next.size() + 1);
        items.add(current);
        items.addAll(next);
        player.setMediaItems(items, 0, position);
        repeat(mode);
    }

    boolean edit(String expected, int index, List<MediaItem> next, String mode, String version) {
        if (expected.isEmpty() || !revision.equals(expected) || player.getCurrentMediaItem() == null
                || player.getCurrentMediaItemIndex() != index) return false;
        boolean resume = player.getPlaybackState() == Player.STATE_ENDED && player.getPlayWhenReady();
        // Preserve the current decoder, position and pause state. Indices are relative
        // to this revision so duplicate songs still have distinct queue positions.
        player.replaceMediaItems(index + 1, player.getMediaItemCount(), next);
        if (index > 0) player.removeMediaItems(0, index);
        repeat(mode);
        revision = version;
        if (resume && !next.isEmpty()) player.seekToDefaultPosition(1);
        return true;
    }

    void clear() {
        revision = "";
        player.stop();
        player.clearMediaItems();
    }
}
