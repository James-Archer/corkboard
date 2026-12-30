import React from 'react';
import { GuestConnectionStatus } from '../sync/guestController.ts';
import styles from './CorkboardCanvas.module.css';

interface SessionBannerProps {
  role: 'host' | 'guest';
  guestStatus?: GuestConnectionStatus;
  toastMessage: string | null;
  onSaveLocalCopy?: () => void;
}

export const SessionBanner: React.FC<SessionBannerProps> = ({
  role,
  guestStatus,
  toastMessage,
  onSaveLocalCopy,
}) => {
  return (
    <>
      {role === 'guest' && guestStatus === 'connecting' && (
        <div className={`${styles.banner} ${styles.bannerInfo}`}>
          <span>Connecting to host over WebRTC...</span>
        </div>
      )}

      {role === 'guest' && guestStatus === 'disconnected' && (
        <div className={`${styles.banner} ${styles.bannerWarning}`}>
          <span>Host disconnected. Board is now read-only.</span>
          {onSaveLocalCopy && (
            <button type="button" className={styles.bannerAction} onClick={onSaveLocalCopy}>
              Save Local Copy
            </button>
          )}
        </div>
      )}

      {toastMessage && (
        <div className={styles.toast} role="status">
          {toastMessage}
        </div>
      )}
    </>
  );
};
