import { X } from 'lucide-react';
import { useEffect } from 'react';
import { useI18n } from '../i18n';

interface ConfirmModalProps {
  open: boolean;
  title: string;
  description: string;
  confirmLabel: string;
  destructive?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

export function ConfirmModal({
  open,
  title,
  description,
  confirmLabel,
  destructive = false,
  onConfirm,
  onCancel,
}: ConfirmModalProps) {
  const { t } = useI18n();

  useEffect(() => {
    if (!open) return;
    function onKey(e: KeyboardEvent) {
      if (e.key === 'Escape') onCancel();
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onCancel]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="confirm-modal-title"
    >
      <div className="w-full max-w-md bg-white border border-[#D5D9D9] rounded-md shadow-xl overflow-hidden">
        <div className="px-5 py-3.5 bg-[#F0F2F2] border-b border-[#D5D9D9] flex items-center justify-between gap-3">
          <h2 id="confirm-modal-title" className="text-[15px] font-semibold text-[#0F1111]">
            {title}
          </h2>
          <button
            type="button"
            onClick={onCancel}
            aria-label={t('Close', 'إغلاق')}
            className="p-1 text-[#565959] hover:text-[#0F1111] rounded"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
        <div className="px-5 py-4 text-sm text-[#0F1111] leading-relaxed">{description}</div>
        <div className="px-5 py-3 bg-[#F7F8F8] border-t border-[#D5D9D9] flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={onCancel}
            className="h-9 px-4 text-sm bg-white border border-[#D5D9D9] hover:bg-[#F0F2F2] text-[#0F1111] rounded transition-colors"
          >
            {t('Cancel', 'إلغاء')}
          </button>
          <button
            type="button"
            onClick={onConfirm}
            className={`h-9 px-4 text-sm font-semibold rounded transition-colors ${
              destructive
                ? 'bg-[#B12704] hover:bg-[#8E1F03] text-white'
                : 'bg-[#FF9900] hover:bg-[#E47911] text-[#0F1111]'
            }`}
          >
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
