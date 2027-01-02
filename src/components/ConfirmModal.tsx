import { AlertTriangle, X } from 'lucide-react';
import { useEffect, useState, type ReactNode } from 'react';
import { useI18n } from '../i18n';

interface ConfirmModalProps {
  open: boolean;
  title: string;
  description: string;
  confirmLabel: string;
  destructive?: boolean;
  /** Optional extra warning block shown above the confirmation input (e.g., stats row count & warning). */
  extraDetails?: ReactNode;
  /** When set, the user must type this exact string (case-insensitive trimmed) to unlock the confirm button. */
  confirmTextMatch?: string;
  confirmTextLabel?: string;
  onConfirm: () => void;
  onCancel: () => void;
}

export function ConfirmModal({
  open,
  title,
  description,
  confirmLabel,
  destructive = false,
  extraDetails,
  confirmTextMatch,
  confirmTextLabel,
  onConfirm,
  onCancel,
}: ConfirmModalProps) {
  const { t } = useI18n();
  const [typedConfirm, setTypedConfirm] = useState('');

  useEffect(() => {
    if (!open) {
      setTypedConfirm('');
      return;
    }
    setTypedConfirm('');
    function onKey(e: KeyboardEvent) {
      if (e.key === 'Escape') onCancel();
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onCancel]);

  if (!open) return null;

  const needsMatch = Boolean(confirmTextMatch && confirmTextMatch.trim().length > 0);
  const matchReady =
    !needsMatch ||
    typedConfirm.trim().toLowerCase() === confirmTextMatch!.trim().toLowerCase();

  return (
    <div
      className="animate-backdrop-fade fixed inset-0 z-50 flex items-center justify-center bg-[#0D1218]/45 backdrop-blur-[4px] p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="confirm-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onCancel();
      }}
    >
      <div className="animate-modal-pop w-full max-w-md glass-modal rounded-[24px] overflow-hidden text-[#151C24] dark:text-[#F1F5F9]">
        <div className="px-5 sm:px-6 pt-5 pb-3 flex items-start justify-between gap-3">
          <div className="flex items-start gap-3 min-w-0">
            <div
              className={`w-10 h-10 rounded-full flex items-center justify-center shrink-0 ${
                destructive
                  ? 'bg-[#FFDAD6] dark:bg-[#5C1414] text-[#BA1A1A] dark:text-[#FECACA]'
                  : 'bg-[#FFEEE0] dark:bg-[#4A2800] text-[#9A4E00] dark:text-[#FF9900]'
              }`}
            >
              <AlertTriangle className="w-5 h-5" aria-hidden="true" />
            </div>
            <h2
              id="confirm-modal-title"
              className="font-heading text-[17px] sm:text-[18px] font-bold tracking-tight text-[#151C24] dark:text-[#F1F5F9] pt-1.5 leading-snug"
            >
              {title}
            </h2>
          </div>
          <button
            type="button"
            onClick={onCancel}
            aria-label={t('Close', 'إغلاق')}
            className="spring-press w-8 h-8 rounded-full bg-white dark:bg-[#1A222C] border border-[#C5C6CB] dark:border-[#364152] text-[#44474B] dark:text-[#B8C1CE] hover:text-[#151C24] dark:hover:text-white hover:bg-[#F3F5F8] dark:hover:bg-[#242F3D] inline-flex items-center justify-center shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="px-5 sm:px-6 pb-5 pt-1 space-y-3 text-[13px] sm:text-sm text-[#44474B] dark:text-[#B8C1CE] leading-relaxed">
          <p>{description}</p>
          {extraDetails}
          {needsMatch && (
            <label className="block space-y-1.5 pt-1">
              <span className="text-xs font-semibold text-[#151C24] dark:text-[#F1F5F9] block">
                {confirmTextLabel ||
                  t(
                    `Type "${confirmTextMatch}" to confirm:`,
                    `اكتب "${confirmTextMatch}" للتأكيد:`,
                  )}
              </span>
              <input
                type="text"
                autoFocus
                value={typedConfirm}
                onChange={(e) => setTypedConfirm(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && matchReady) {
                    e.preventDefault();
                    onConfirm();
                  }
                }}
                placeholder={confirmTextMatch}
                className="w-full h-9 px-3.5 text-sm font-mono uppercase bg-white dark:bg-[#131A22] border border-[#C5C6CB] dark:border-[#364152] rounded-full text-[#151C24] dark:text-[#F1F5F9] placeholder:text-[#44474B]/50 dark:placeholder:text-[#B8C1CE]/40 focus:outline-none focus:border-[#BA1A1A] dark:focus:border-[#FECACA]"
                dir="ltr"
              />
            </label>
          )}
        </div>

        <div className="px-5 sm:px-6 py-4 bg-white/60 dark:bg-[#131A22]/60 border-t border-black/8 dark:border-white/10 flex flex-wrap items-center justify-end gap-2">
          <button
            type="button"
            onClick={onCancel}
            className="spring-press h-9 px-4 text-[13px] font-medium bg-white dark:bg-[#1A222C] border border-[#C5C6CB] dark:border-[#364152] hover:bg-[#F3F5F8] dark:hover:bg-[#242F3D] text-[#151C24] dark:text-[#F1F5F9] rounded-full"
          >
            {t('Cancel', 'إلغاء')}
          </button>
          <button
            type="button"
            disabled={!matchReady}
            onClick={() => {
              if (!matchReady) return;
              onConfirm();
            }}
            className={`spring-press h-9 px-5 text-[13px] font-semibold rounded-full shadow-sm disabled:opacity-40 disabled:cursor-not-allowed ${
              destructive
                ? 'bg-[#BA1A1A] hover:bg-[#931414] text-white'
                : 'bg-[#FF9900] hover:bg-[#E47911] text-[#131A22]'
            }`}
          >
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
