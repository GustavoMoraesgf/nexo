import React from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { WifiOff } from 'lucide-react';
import { useOnlineStatus } from '../hooks/usePWAInstall';
import { IOS_SHEET_SPRING } from './motionConfig';

export function OfflineIndicator() {
  const isOnline = useOnlineStatus();

  return (
    <AnimatePresence>
      {!isOnline && (
        <motion.div
          key="offline-indicator"
          initial={{ opacity: 0, y: 16, scale: 0.94 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={{ opacity: 0, y: 14, scale: 0.94 }}
          transition={IOS_SHEET_SPRING}
          role="status"
          aria-live="polite"
          className="fixed bottom-24 left-4 z-50 flex items-center gap-2 rounded-full bg-[var(--semantic-warning)] px-3.5 py-2 text-xs font-semibold text-[#1A0E05] shadow-md"
        >
          <WifiOff className="w-3.5 h-3.5 shrink-0" />
          <span>Sem conexão — exibindo dados em cache</span>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
