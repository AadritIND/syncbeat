package com.syncbeat.app;

import android.app.PendingIntent;
import android.content.Intent;
import android.os.Handler;
import android.os.Looper;
import android.os.SystemClock;

import androidx.annotation.Nullable;
import androidx.media3.common.AudioAttributes;
import androidx.media3.common.C;
import androidx.media3.common.MediaItem;
import androidx.media3.common.MediaMetadata;
import androidx.media3.common.PlaybackException;
import androidx.media3.common.Player;
import androidx.media3.common.util.UnstableApi;
import androidx.media3.datasource.DefaultDataSource;
import androidx.media3.exoplayer.DefaultLoadControl;
import androidx.media3.exoplayer.ExoPlayer;
import androidx.media3.exoplayer.analytics.AnalyticsListener;
import androidx.media3.exoplayer.upstream.DefaultLoadErrorHandlingPolicy;
import androidx.media3.exoplayer.upstream.LoadErrorHandlingPolicy;
import androidx.media3.exoplayer.source.DefaultMediaSourceFactory;
import androidx.media3.session.MediaSession;
import androidx.media3.session.MediaSessionService;

/**
 * Background playback.
 *
 * MediaSessionService owns the foreground notification and lock-screen
 * transport. Keeping the ExoPlayer instance on a static holder lets the
 * Capacitor plugin drive it without a MediaController round-trip.
 */
@UnstableApi
public class PlaybackService extends MediaSessionService {

    static final String USER_AGENT =
            "Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) " +
            "Chrome/131.0.0.0 Mobile Safari/537.36";

    private static volatile PlaybackService instance;

    private ExoPlayer player;
    private PlaybackQueue queue;

    PlaybackQueue queue() { return queue; }
    private MediaSession session;

    private static boolean startupFailed(Throwable error) {
        for (Throwable cause = error; cause != null; cause = cause.getCause()) {
            if (cause instanceof StreamStart.Failure) return true;
        }
        return false;
    }

    private final DefaultLoadErrorHandlingPolicy loadPolicy = new DefaultLoadErrorHandlingPolicy() {
        @Override
        public long getRetryDelayMsFor(LoadErrorHandlingPolicy.LoadErrorInfo info) {
            return startupFailed(info.exception) ? C.TIME_UNSET : super.getRetryDelayMsFor(info);
        }
    };

    private long startupAt;
    private long readyAfter;
    private Object startupTag;
    private long lastStartupMs = -1;

    long getLastStartupMs() {
        return lastStartupMs;
    }

    void beginLoad(Object tag, long startedAt) {
        retryHandler.removeCallbacks(retryRunnable);
        hideErrorUntil = 0;
        startupTag = tag;
        startupAt = startedAt;
        readyAfter = -1;
    }

    // Elapsed times only. No song, URL or user identifiers leave the device.
    private final AnalyticsListener timings = new AnalyticsListener() {
        @Override
        public void onAudioPositionAdvancing(EventTime event, long playoutStartSystemTimeMs) {
            if (startupTag == null || event.windowIndex < 0 || event.windowIndex >= event.timeline.getWindowCount()) return;
            MediaItem item = event.timeline.getWindow(event.windowIndex, new androidx.media3.common.Timeline.Window()).mediaItem;
            if (item.localConfiguration == null || item.localConfiguration.tag != startupTag) return;
            long elapsed = SystemClock.elapsedRealtime() - startupAt;
            lastStartupMs = elapsed;
            android.util.Log.i("SyncBeatStartup", "readyMs=" + readyAfter + " audioAdvancingMs=" + elapsed);
            startupTag = null;
        }
    };

    // Transient stream failures (dropped connection, expired upstream URL) get
    // two silent native retries before the web player re-resolves the song.
    private int nativeRetries = 0;
    private long retryPositionMs = 0;
    private long hideErrorUntil = 0;

    private final Handler listeningHandler = new Handler(Looper.getMainLooper());
    private final Handler retryHandler = new Handler(Looper.getMainLooper());

    private final Runnable retryRunnable = new Runnable() {
        @Override
        public void run() {
            if (player == null || player.getPlayerError() == null) return;
            player.prepare();
            player.seekTo(retryPositionMs);
            player.setPlayWhenReady(true);
        }
    };

    private final Player.Listener retryListener = new Player.Listener() {
        @Override
        public void onPlayerError(PlaybackException error) {
            if (player == null || nativeRetries >= 2 || startupFailed(error)) return;
            if (!isTransient(error.errorCode)) return;
            nativeRetries += 1;
            retryPositionMs = Math.max(0, player.getCurrentPosition());
            hideErrorUntil = SystemClock.elapsedRealtime() + 3500;
            retryHandler.removeCallbacks(retryRunnable);
            retryHandler.postDelayed(retryRunnable, 700);
        }

        @Override
        public void onPlayWhenReadyChanged(boolean playWhenReady, int reason) {
            if (!playWhenReady) startupTag = null;
        }

        @Override
        public void onPlaybackStateChanged(int playbackState) {
            if (playbackState == Player.STATE_READY) {
                if (startupTag != null && readyAfter < 0) readyAfter = SystemClock.elapsedRealtime() - startupAt;
                nativeRetries = 0;
                hideErrorUntil = 0;
            }
        }

        @Override
        public void onMediaItemTransition(@Nullable MediaItem mediaItem, int reason) {
            nativeRetries = 0;
            hideErrorUntil = 0;
        }
    };

    private static boolean isTransient(int errorCode) {
        return errorCode == PlaybackException.ERROR_CODE_IO_NETWORK_CONNECTION_FAILED
                || errorCode == PlaybackException.ERROR_CODE_IO_NETWORK_CONNECTION_TIMEOUT
                || errorCode == PlaybackException.ERROR_CODE_IO_UNSPECIFIED
                || errorCode == PlaybackException.ERROR_CODE_IO_BAD_HTTP_STATUS
                || errorCode == PlaybackException.ERROR_CODE_IO_FILE_NOT_FOUND;
    }

    boolean isRetrying() {
        return SystemClock.elapsedRealtime() < hideErrorUntil;
    }

    private String listeningId = "";
    private String listeningTitle = "";
    private String listeningArtist = "";
    private String listeningThumbnail = "";
    private long listeningPendingMs = 0;
    private long listeningItemMs = 0;
    private boolean listeningPlayCounted = false;
    private boolean listeningPlayPending = false;

    private final Player.Listener listeningListener = new Player.Listener() {
        @Override
        public void onMediaItemTransition(@Nullable MediaItem mediaItem, int reason) {
            flushListening();
            syncListeningItem(mediaItem);
            listeningItemMs = 0;
            listeningPlayCounted = false;
            nativeRetries = 0;
            hideErrorUntil = 0;
        }

        @Override
        public void onMediaMetadataChanged(MediaMetadata metadata) {
            if (player != null) syncListeningItem(player.getCurrentMediaItem());
        }

        @Override
        public void onIsPlayingChanged(boolean isPlaying) {
            if (!isPlaying) flushListening();
        }
    };

    private final Runnable listeningTick = new Runnable() {
        @Override
        public void run() {
            if (player != null) {
                MediaItem item = player.getCurrentMediaItem();
                if (item != null && player.isPlaying()) {
                    if (!safeId(item).equals(listeningId)) {
                        flushListening();
                        syncListeningItem(item);
                        listeningItemMs = 0;
                        listeningPlayCounted = false;
                    }
                    if (!listeningId.isEmpty()) {
                        listeningPendingMs += 1000;
                        listeningItemMs += 1000;
                        long duration = player.getDuration();
                        long threshold = duration > 0 && duration < 40_000 ? duration / 2 : 20_000;
                        if (!listeningPlayCounted && listeningItemMs >= threshold) {
                            listeningPlayCounted = true;
                            listeningPlayPending = true;
                        }
                    }
                } else if (listeningPendingMs > 0) {
                    flushListening();
                }

                if (listeningPendingMs >= 5000) flushListening();
            }
            listeningHandler.postDelayed(this, 1000);
        }
    };

    static PlaybackService getInstance() {
        return instance;
    }

    ExoPlayer getPlayer() {
        return player;
    }

    @Override
    public void onCreate() {
        super.onCreate();
        instance = this;

        AudioAttributes audioAttributes = new AudioAttributes.Builder()
                .setUsage(C.USAGE_MEDIA)
                .setContentType(C.AUDIO_CONTENT_TYPE_MUSIC)
                .build();

        StreamDataSource.Factory http = new StreamDataSource.Factory(StreamDataSource.CLIENT);

        // Allow playback from a small preload while retaining the longer
        // steady-state and rebuffering targets.
        DefaultLoadControl loadControl = new DefaultLoadControl.Builder()
                .setBufferDurationsMs(30000, 120000, 250, 1000)
                .build();

        player = new ExoPlayer.Builder(this)
                .setMediaSourceFactory(new DefaultMediaSourceFactory(new DefaultDataSource.Factory(this, http))
                        .setLoadErrorHandlingPolicy(loadPolicy))
                .setAudioAttributes(audioAttributes, true)
                .setHandleAudioBecomingNoisy(true)
                .setWakeMode(C.WAKE_MODE_NETWORK)
                .setLoadControl(loadControl)
                .build();
        queue = new PlaybackQueue(player);
        player.addAnalyticsListener(timings);
        player.addListener(listeningListener);
        player.addListener(retryListener);
        listeningHandler.postDelayed(listeningTick, 1000);

        PendingIntent contentIntent = PendingIntent.getActivity(
                this,
                0,
                new Intent(this, MainActivity.class),
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );

        session = new MediaSession.Builder(this, player)
                .setSessionActivity(contentIntent)
                .setCallback(new MediaSession.Callback() {
                })
                .build();

        // No MediaController ever connects to this service (the Capacitor
        // plugin drives the shared ExoPlayer directly), so register the
        // session ourselves. This is what wires up Media3's foreground
        // notification and lock-screen transport.
        addSession(session);
    }

    @Nullable
    @Override
    public MediaSession onGetSession(MediaSession.ControllerInfo controllerInfo) {
        return session;
    }

    @Override
    public void onTaskRemoved(@Nullable Intent rootIntent) {
        if (player == null || !player.getPlayWhenReady()) {
            stopSelf();
        }
    }

    @Override
    public void onDestroy() {
        instance = null;
        listeningHandler.removeCallbacks(listeningTick);
        retryHandler.removeCallbacks(retryRunnable);
        flushListening();
        if (session != null) {
            session.release();
            session = null;
        }
        if (player != null) {
            queue = null;
            player.release();
            player = null;
        }
        super.onDestroy();
    }

    private static String safeId(MediaItem item) {
        if (item == null) return "";
        String id = item.mediaId;
        return id == null ? "" : id;
    }

    private void syncListeningItem(@Nullable MediaItem item) {
        if (item == null) {
            listeningId = "";
            listeningTitle = "";
            listeningArtist = "";
            listeningThumbnail = "";
            return;
        }
        listeningId = safeId(item);
        MediaMetadata metadata = item.mediaMetadata;
        listeningTitle = metadata.title == null ? "" : metadata.title.toString();
        listeningArtist = metadata.artist == null ? "" : metadata.artist.toString();
        if (listeningArtist.isEmpty() && metadata.albumArtist != null) {
            listeningArtist = metadata.albumArtist.toString();
        }
        listeningThumbnail = metadata.artworkUri == null ? "" : metadata.artworkUri.toString();
    }

    private void flushListening() {
        long elapsed = listeningPendingMs;
        boolean countPlay = listeningPlayPending;
        listeningPendingMs = 0;
        listeningPlayPending = false;
        if (elapsed <= 0 && !countPlay) return;
        if (listeningId.isEmpty()) return;
        ListeningStore.credit(
                getApplicationContext(),
                listeningId,
                listeningTitle,
                listeningArtist,
                listeningThumbnail,
                elapsed,
                countPlay
        );
    }
}
