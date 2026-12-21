import { WifiOff } from 'lucide-react';
import { useOnlineStatus } from '../hooks/useOnlineStatus';

export function OfflineIndicator() {
  const isOnline = useOnlineStatus();

  if (isOnline) return null;

  return (
    <div
      role="status"
      className="fixed bottom-4 left-4 z-50 flex items-center gap-2 rounded-lg border border-amber-400/40 bg-[#2a1d06] px-3 py-2 text-xs font-medium text-amber-100 shadow-lg whitespace-nowrap"
    >
      <WifiOff className="h-3.5 w-3.5 text-amber-300 shrink-0" />
      <span>ออฟไลน์ — ใช้ข้อมูลที่บันทึกไว้ในเครื่อง</span>
    </div>
  );
}
