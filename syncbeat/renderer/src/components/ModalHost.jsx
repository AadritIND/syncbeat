import { AnimatePresence } from 'motion/react';
import { useApp } from '../lib/AppContext.jsx';
import {
  ConfirmModal,
  CreateRoomModal,
  GroupModal,
  InviteModal,
  JoinRoomModal,
  NameModal,
  NewPlaylistModal,
  PinModal,
  PlaylistPickerModal,
  RenamePlaylistModal,
  SettingsModal,
  ShareSongModal,
} from './modals.jsx';

export default function ModalHost() {
  const app = useApp();

  const renderModal = (modal) => {
    const onClose = () => app.closeModal(modal.id);
    switch (modal.type) {
      case 'create-room':
        return <CreateRoomModal key={modal.id} onClose={onClose} />;
      case 'join-room':
        return <JoinRoomModal key={modal.id} prefill={modal.props?.code || ''} onClose={onClose} />;
      case 'name':
        return (
          <NameModal
            key={modal.id}
            title={modal.props?.title}
            onClose={() => {
              app.resolveName(null);
              app.closeModal(modal.id);
            }}
          />
        );
      case 'invite':
        return (
          <InviteModal
            key={modal.id}
            room={modal.props.room}
            onClose={onClose}
          />
        );
      case 'pin':
        return <PinModal key={modal.id} payload={modal.props} onClose={() => app.cancelJoin()} />;
      case 'settings':
        return <SettingsModal key={modal.id} onClose={onClose} />;
      case 'playlist-picker':
        return <PlaylistPickerModal key={modal.id} track={modal.props.track} onClose={onClose} />;
      case 'new-playlist':
        return <NewPlaylistModal key={modal.id} onClose={onClose} />;
      case 'rename-playlist':
        return <RenamePlaylistModal key={modal.id} playlistId={modal.props?.playlistId} onClose={onClose} />;
      case 'confirm':
        return <ConfirmModal key={modal.id} {...modal.props} onClose={onClose} />;
      case 'confirm-leave':
        return (
          <ConfirmModal
            key={modal.id}
            title="Leave the room?"
            message={`You will stop hearing what room ${modal.props.code} is playing.`}
            confirmLabel="Leave room"
            danger
            onConfirm={() => app.confirmLeave()}
            onClose={onClose}
          />
        );
      case 'share-song':
        return (
          <ShareSongModal
            key={modal.id}
            scope={modal.props?.scope}
            targetId={modal.props?.targetId}
            label={modal.props?.label}
            onClose={onClose}
          />
        );
      case 'create-group':
        return <GroupModal key={modal.id} onClose={onClose} />;
      case 'manage-group':
        return <GroupModal key={modal.id} group={modal.props?.group} onClose={onClose} />;
      default:
        return null;
    }
  };

  return (
    <div className="modal-root" id="modal-root">
      <AnimatePresence>{app.modals.map(renderModal)}</AnimatePresence>
    </div>
  );
}
