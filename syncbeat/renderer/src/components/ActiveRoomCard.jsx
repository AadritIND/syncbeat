import { ArrowRight, Copy, LogOut, Plus, QrCode, Users } from 'lucide-react';
import { useApp } from '../lib/AppContext.jsx';
import { copyText, fmtTime, plural } from '../lib/util.js';
import AudioVisualizer from './AudioVisualizer.jsx';
import Cover from './Cover.jsx';
import SpotlightCard from './SpotlightCard.jsx';
import { IconButton } from './ui.jsx';

export default function ActiveRoomCard({ onJoinFocus }) {
  const app = useApp();
  const room = app.room;

  if (!room) {
    return (
      <section className="room-empty-card" aria-label="Listening rooms">
        <div className="room-empty-icon">
          <Users size={20} strokeWidth={1.7} />
        </div>
        <div className="room-empty-copy">
          <span className="eyebrow">Listening rooms</span>
          <h2>No room live right now.</h2>
          <p>Start one and pass the code, or join with a friend's code. Everyone lands on the same second.</p>
        </div>
        <div className="room-empty-actions">
          <button type="button" className="btn btn-primary btn-sm" onClick={() => app.openModal('create-room')}>
            <Plus size={15} /> Create a room
          </button>
          <button type="button" className="btn btn-secondary btn-sm" onClick={() => onJoinFocus?.()}>
            Join with a code
          </button>
        </div>
      </section>
    );
  }

  const members = room.members.filter((member) => member.connected);
  const host = room.members.find((member) => member.isHost);
  const latency = Number(app.roomSnap?.latency) || 0;
  const track = room.currentTrack;
  const syncLabel = app.roomSnap?.connected
    ? latency > 420
      ? 'synced · high latency'
      : `synced · ±${Math.max(1, Math.round(latency / 2))} ms`
    : 'reconnecting…';

  const copyCode = async () => {
    const ok = await copyText(room.code);
    app.toast(ok ? `Room code ${room.code} copied` : 'Could not copy the code.', ok ? 'info' : 'error');
  };

  return (
    <SpotlightCard as="section" className="active-room-card" aria-label={`Room ${room.code}`}>
      <div className="active-room-main">
        <span className="eyebrow live">
          <span className="live-dot" /> Room's live
        </span>
        <div className="active-room-code-row">
          <h2>
            <span className="room-hash">Room</span> {room.code}
          </h2>
          <IconButton label="Copy room code" onClick={copyCode}>
            <Copy size={16} />
          </IconButton>
        </div>
        <p className="active-room-sub">
          Hosted by <b>{host?.name || 'Host'}</b> · {plural(members.length, 'listener')} · {syncLabel}
        </p>
        <div className="active-room-actions">
          <button type="button" className="btn btn-primary btn-sm" onClick={() => app.navigate('room')}>
            <ArrowRight size={15} /> Open room
          </button>
          <button type="button" className="btn btn-secondary btn-sm" onClick={() => app.openInvite()}>
            <QrCode size={15} /> Invite
          </button>
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => app.leaveRoom()}>
            <LogOut size={15} /> Leave
          </button>
        </div>
      </div>
      <div className="active-room-track">
        {track ? (
          <>
            <Cover track={track} size="lg" />
            <div className="active-room-track-copy">
              <span className="tiny-label">Now playing</span>
              <b title={track.title}>{track.title}</b>
              <small>
                {track.author || 'YouTube'} · {fmtTime(track.durationSec)}
              </small>
            </div>
            <AudioVisualizer
              className="active-room-viz"
              bars={18}
              height={28}
              active={Boolean(room.isPlaying)}
            />
          </>
        ) : (
          <div className="active-room-track-copy">
            <span className="tiny-label">The room is waiting</span>
            <b>Nothing playing yet</b>
            <small>Add a song and the whole room moves together.</small>
          </div>
        )}
      </div>
    </SpotlightCard>
  );
}
