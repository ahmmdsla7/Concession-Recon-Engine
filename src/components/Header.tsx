import { ChevronDown, Download, Plus, Trash2 } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { normalizeBranchCode } from '../constants';
import type { StepId } from '../types';

export type ClearAction = 'output' | 'raw' | 'all';

interface HeaderProps {
  branches: string[];
  activeBranch: string;
  onSelectBranch: (code: string) => void;
  onAddBranch: (code: string) => string | null;
  activeStep: StepId;
  onSelectStep: (step: StepId) => void;
  rawCount: number;
  enabledReasonsCount: number;
  outputCount: number | null;
  onOpenSnapshot: () => void;
  onRequestClear: (action: ClearAction) => void;
  busy: boolean;
}

export function Header({
  branches,
  activeBranch,
  onSelectBranch,
  onAddBranch,
  activeStep,
  onSelectStep,
  rawCount,
  enabledReasonsCount,
  outputCount,
  onOpenSnapshot,
  onRequestClear,
  busy,
}: HeaderProps) {
  const [branchMenuOpen, setBranchMenuOpen] = useState(false);
  const [clearMenuOpen, setClearMenuOpen] = useState(false);
  const [newBranch, setNewBranch] = useState('');
  const [branchError, setBranchError] = useState<string | null>(null);

  const branchRef = useRef<HTMLDivElement>(null);
  const clearRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    function handleClickOutside(ev: MouseEvent) {
      if (branchRef.current && !branchRef.current.contains(ev.target as Node)) {
        setBranchMenuOpen(false);
        setBranchError(null);
      }
      if (clearRef.current && !clearRef.current.contains(ev.target as Node)) {
        setClearMenuOpen(false);
      }
    }
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  function handleCreateBranch(e: React.FormEvent) {
    e.preventDefault();
    const cleaned = normalizeBranchCode(newBranch);
    if (!cleaned || cleaned.length < 2 || cleaned.length > 12 || !/^[A-Z0-9_-]+$/.test(cleaned)) {
      setBranchError('أدخل رمزاً من 2 إلى 12 حرفاً/رقماً إنجليزياً.');
      return;
    }
    const err = onAddBranch(cleaned);
    if (err) {
      setBranchError(err);
      return;
    }
    setNewBranch('');
    setBranchError(null);
    setBranchMenuOpen(false);
  }

  const steps: { id: StepId; index: string; label: string; meta?: string }[] = [
    {
      id: 'import',
      index: '1.',
      label: 'استيراد الملفات',
      meta: rawCount > 0 ? rawCount.toLocaleString('en-US') : undefined,
    },
    {
      id: 'control',
      index: '2.',
      label: 'الإعدادات والأيام',
      meta: String(enabledReasonsCount),
    },
    {
      id: 'results',
      index: '3.',
      label: 'التشغيل والنتائج',
      meta: outputCount !== null ? outputCount.toLocaleString('en-US') : undefined,
    },
  ];

  return (
    <header className="w-full">
      {/* Top Amazon Operations Bar (#131921) */}
      <div className="bg-[#131921] text-white border-b border-white/10">
        <div className="max-w-[1440px] mx-auto px-4 sm:px-6 h-14 flex items-center justify-between gap-4">
          {/* Brand */}
          <div className="flex items-center gap-2.5 min-w-0">
            <svg
              width="24"
              height="24"
              viewBox="0 0 24 24"
              fill="none"
              aria-hidden="true"
              className="shrink-0"
            >
              <rect x="2" y="3" width="20" height="14" rx="2" stroke="#FF9900" strokeWidth="1.8" />
              <path d="M2 8H22" stroke="#FF9900" strokeWidth="1.5" />
              <path d="M8.5 8V17" stroke="#FEBD69" strokeWidth="1.4" />
              <path
                d="M5 20.2C9.2 21.8 14.8 21.8 19 20.2"
                stroke="#FF9900"
                strokeWidth="1.8"
                strokeLinecap="round"
              />
            </svg>
            <span className="font-semibold text-[15px] sm:text-base tracking-wide whitespace-nowrap truncate">
              Concession Recon Engine
            </span>
          </div>

          {/* Branch Switcher */}
          <div className="relative shrink-0" ref={branchRef}>
            <button
              type="button"
              disabled={busy}
              onClick={() => setBranchMenuOpen((o) => !o)}
              aria-expanded={branchMenuOpen}
              aria-haspopup="listbox"
              className="h-9 px-3 rounded border border-white/25 bg-[#232F3E] hover:bg-[#37475A] text-white text-sm flex items-center gap-2 transition-colors whitespace-nowrap disabled:opacity-60"
            >
              <span className="text-white/75 text-xs">الفرع</span>
              <span className="font-mono font-semibold text-[#FEBD69] tracking-wide" dir="ltr">
                {activeBranch}
              </span>
              <ChevronDown className="w-4 h-4 text-white/75" aria-hidden="true" />
            </button>

            {branchMenuOpen && (
              <div className="absolute left-0 mt-1.5 w-64 bg-white text-[#0F1111] border border-[#D5D9D9] rounded-md shadow-lg z-50 overflow-hidden">
                <div className="px-3 py-2 border-b border-[#D5D9D9] bg-[#F0F2F2] text-xs text-[#565959]">
                  تبديل الفرع النشط (بيانات معزولة لكل فرع)
                </div>
                <ul role="listbox" className="max-h-56 overflow-y-auto divide-y divide-[#EAEDED]">
                  {branches.map((code) => {
                    const isActive = code === activeBranch;
                    return (
                      <li key={code}>
                        <button
                          type="button"
                          role="option"
                          aria-selected={isActive}
                          onClick={() => {
                            onSelectBranch(code);
                            setBranchMenuOpen(false);
                          }}
                          className={`w-full px-3 py-2 text-sm flex items-center justify-between transition-colors ${
                            isActive
                              ? 'bg-[#FEBD69]/25 font-semibold text-[#0F1111]'
                              : 'hover:bg-[#F7F8F8] text-[#0F1111]'
                          }`}
                        >
                          <span className="font-mono" dir="ltr">
                            {code}
                          </span>
                          {isActive && <span className="text-xs text-[#C45500]">نشط</span>}
                        </button>
                      </li>
                    );
                  })}
                </ul>
                <form
                  onSubmit={handleCreateBranch}
                  className="p-2.5 border-t border-[#D5D9D9] bg-[#F7F8F8] space-y-2"
                >
                  <label htmlFor="custom-branch-input" className="block text-xs text-[#565959]">
                    إضافة فرع مخصص
                  </label>
                  <div className="flex items-center gap-1.5">
                    <input
                      id="custom-branch-input"
                      type="text"
                      value={newBranch}
                      onChange={(e) => {
                        setNewBranch(e.target.value.toUpperCase());
                        if (branchError) setBranchError(null);
                      }}
                      placeholder="مثال: QCD8"
                      dir="ltr"
                      maxLength={12}
                      className="flex-1 min-w-0 h-8 px-2.5 text-xs font-mono bg-white border border-[#888C8C] rounded text-[#0F1111] placeholder:text-[#767676]"
                    />
                    <button
                      type="submit"
                      className="h-8 px-2.5 rounded bg-[#FF9900] hover:bg-[#E47911] text-[#0F1111] text-xs font-semibold flex items-center gap-1 whitespace-nowrap shrink-0 transition-colors"
                    >
                      <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                      إضافة
                    </button>
                  </div>
                  {branchError && <p className="text-xs text-[#B12704]">{branchError}</p>}
                </form>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Secondary Navigation (#232F3E) */}
      <div className="bg-[#232F3E] text-white border-b border-[#131921]">
        <div className="max-w-[1440px] mx-auto px-4 sm:px-6 min-h-11 flex items-center justify-between gap-4 overflow-x-auto">
          <nav aria-label="خطوات العمل" className="flex items-center gap-1 sm:gap-2 shrink-0">
            {steps.map((step) => {
              const active = activeStep === step.id;
              return (
                <button
                  key={step.id}
                  type="button"
                  onClick={() => onSelectStep(step.id)}
                  aria-current={active ? 'step' : undefined}
                  className={`relative h-11 px-3 sm:px-4 text-[13px] sm:text-sm flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors ${
                    active
                      ? 'text-white font-semibold'
                      : 'text-white/80 hover:text-white hover:bg-[#37475A]/60'
                  }`}
                >
                  <span className="tabular-nums text-[#FEBD69] font-mono text-xs">
                    {step.index}
                  </span>
                  <span>{step.label}</span>
                  {step.meta !== undefined && (
                    <span className="text-xs text-white/60 tabular-nums" dir="ltr">
                      · {step.meta}
                    </span>
                  )}
                  {active && (
                    <span
                      aria-hidden="true"
                      className="absolute inset-x-0 bottom-0 h-[3px] bg-[#FF9900]"
                    />
                  )}
                </button>
              );
            })}
          </nav>

          {/* Utility Actions */}
          <div className="flex items-center gap-1 sm:gap-2 shrink-0">
            <button
              type="button"
              disabled={busy}
              onClick={onOpenSnapshot}
              className="h-8 px-2.5 text-xs sm:text-[13px] text-white/85 hover:text-white hover:bg-[#37475A] rounded flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors disabled:opacity-50"
            >
              <Download className="w-3.5 h-3.5" aria-hidden="true" />
              <span>نسخة JSON</span>
            </button>

            <div className="relative" ref={clearRef}>
              <button
                type="button"
                disabled={busy}
                onClick={() => setClearMenuOpen((o) => !o)}
                aria-expanded={clearMenuOpen}
                className="h-8 px-2.5 text-xs sm:text-[13px] text-white/85 hover:text-white hover:bg-[#37475A] rounded flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors disabled:opacity-50"
              >
                <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                <span>مسح</span>
                <ChevronDown className="w-3.5 h-3.5" aria-hidden="true" />
              </button>

              {clearMenuOpen && (
                <div className="fixed sm:absolute left-4 sm:left-0 mt-1.5 w-52 bg-white text-[#0F1111] border border-[#D5D9D9] rounded-md shadow-lg z-50 py-1">
                  <button
                    type="button"
                    onClick={() => {
                      setClearMenuOpen(false);
                      onRequestClear('output');
                    }}
                    className="w-full px-3 py-2 text-right text-sm hover:bg-[#F7F8F8] flex items-center justify-between"
                  >
                    <span>مسح النتائج</span>
                    <span className="text-xs text-[#565959] font-mono">Clear Output</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setClearMenuOpen(false);
                      onRequestClear('raw');
                    }}
                    className="w-full px-3 py-2 text-right text-sm hover:bg-[#F7F8F8] flex items-center justify-between"
                  >
                    <span>مسح الخام</span>
                    <span className="text-xs text-[#565959] font-mono">Clear Raw</span>
                  </button>
                  <div className="my-1 border-t border-[#EAEDED]" />
                  <button
                    type="button"
                    onClick={() => {
                      setClearMenuOpen(false);
                      onRequestClear('all');
                    }}
                    className="w-full px-3 py-2 text-right text-sm text-[#B12704] hover:bg-[#FFF5F5] flex items-center justify-between"
                  >
                    <span>مسح الكل</span>
                    <span className="text-xs font-mono">Clear All</span>
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </header>
  );
}
