import { BarChart3, Building2, Check, ChevronDown, Globe, Plus, ShieldCheck } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { normalizeBranchCode } from '../constants';
import { useI18n } from '../i18n';

export type AppView = 'workspace' | 'stats' | 'access';

interface HeaderProps {
  branches: string[];
  activeBranch: string;
  activeView: AppView;
  isAdmin: boolean;
  onChangeView: (view: AppView) => void;
  onSelectBranch: (code: string) => void;
  onAddBranch: (code: string) => string | null;
  busy: boolean;
}

export function Header({
  branches,
  activeBranch,
  activeView,
  isAdmin,
  onChangeView,
  onSelectBranch,
  onAddBranch,
  busy,
}: HeaderProps) {
  const { lang, toggleLang, t } = useI18n();
  const [branchMenuOpen, setBranchMenuOpen] = useState(false);
  const [newBranch, setNewBranch] = useState('');
  const [branchError, setBranchError] = useState<string | null>(null);
  const branchRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    function onClickOutside(e: MouseEvent) {
      if (branchRef.current && !branchRef.current.contains(e.target as Node)) {
        setBranchMenuOpen(false);
      }
    }
    function onKey(e: KeyboardEvent) {
      if (e.key === 'Escape') setBranchMenuOpen(false);
    }
    document.addEventListener('mousedown', onClickOutside);
    window.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onClickOutside);
      window.removeEventListener('keydown', onKey);
    };
  }, []);

  function submitNewBranch(e: React.FormEvent) {
    e.preventDefault();
    const cleaned = normalizeBranchCode(newBranch);
    if (!cleaned || cleaned.length < 2 || cleaned.length > 10 || !/^[A-Z0-9-]+$/.test(cleaned)) {
      setBranchError(t('Use 2–10 letters/numbers (e.g. QCA5)', 'اكتب كود من 2 لـ 10 حروف أو أرقام (زي QCA5)'));
      return;
    }
    const err = onAddBranch(cleaned);
    if (err) {
      setBranchError(err);
      return;
    }
    setBranchError(null);
    setNewBranch('');
    setBranchMenuOpen(false);
  }

  const isStats = activeView === 'stats';
  const isAccess = activeView === 'access';

  return (
    <header className="sticky top-0 z-30 h-14 bg-[#131921] text-white border-b border-[#263241]">
      <div className="max-w-[1360px] h-full mx-auto px-4 sm:px-6 flex items-center justify-between gap-4">
        {/* Brand */}
        <button
          type="button"
          onClick={() => onChangeView('workspace')}
          className="flex items-center gap-2.5 min-w-0 text-start hover:opacity-90 transition-opacity"
        >
          <div
            className="w-7 h-7 rounded-md bg-[#232F3E] border border-[#364659] flex items-center justify-center shrink-0"
            aria-hidden="true"
          >
            <svg width="16" height="16" viewBox="0 0 16 16" fill="none">
              <rect x="2" y="3" width="8.5" height="2" rx="1" fill="#FFFFFF" />
              <rect x="2" y="7" width="12" height="2" rx="1" fill="#FF9900" />
              <rect x="5.5" y="11" width="8.5" height="2" rx="1" fill="#CBD5E1" />
            </svg>
          </div>
          <span className="text-[15px] font-semibold tracking-tight text-white truncate whitespace-nowrap" dir="ltr">
            Concession Recon Engine
          </span>
        </button>

        {/* Right Controls: Access (admin) + Stats + Branch + Language */}
        <div className="flex items-center gap-2 shrink-0">
          {isAdmin && (
            <button
              type="button"
              onClick={() => onChangeView(isAccess ? 'workspace' : 'access')}
              aria-pressed={isAccess}
              className={`h-8 px-3 rounded-md border text-xs sm:text-[13px] font-medium inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors ${
                isAccess
                  ? 'bg-[#FF9900] border-[#FF9900] text-[#0F1111] font-semibold hover:bg-[#FEBD69]'
                  : 'bg-[#232F3E] border-[#3A4A5C] text-white hover:bg-[#2E3D4F]'
              }`}
            >
              <ShieldCheck
                className={`w-3.5 h-3.5 shrink-0 ${isAccess ? 'text-[#0F1111]' : 'text-[#FF9900]'}`}
                aria-hidden="true"
              />
              <span>{t('Access', 'الصلاحيات')}</span>
            </button>
          )}

          {/* Stats Toggle Button (right next to Branch switcher) */}
          <button
            type="button"
            onClick={() => onChangeView(isStats ? 'workspace' : 'stats')}
            aria-pressed={isStats}
            className={`h-8 px-3 rounded-md border text-xs sm:text-[13px] font-medium inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors ${
              isStats
                ? 'bg-[#FF9900] border-[#FF9900] text-[#0F1111] font-semibold hover:bg-[#FEBD69]'
                : 'bg-[#232F3E] border-[#3A4A5C] text-white hover:bg-[#2E3D4F]'
            }`}
          >
            <BarChart3
              className={`w-3.5 h-3.5 shrink-0 ${isStats ? 'text-[#0F1111]' : 'text-[#FF9900]'}`}
              aria-hidden="true"
            />
            <span>{t('Stats', 'الإحصائيات')}</span>
          </button>

          {/* Branch Switcher */}
          <div className="relative" ref={branchRef}>
            <button
              type="button"
              disabled={busy}
              onClick={() => setBranchMenuOpen((v) => !v)}
              aria-expanded={branchMenuOpen}
              aria-haspopup="listbox"
              className="h-8 px-3 rounded-md bg-[#232F3E] hover:bg-[#2E3D4F] border border-[#3A4A5C] text-white text-xs sm:text-[13px] font-medium inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors disabled:opacity-60"
            >
              <Building2 className="w-3.5 h-3.5 text-[#FF9900] shrink-0" aria-hidden="true" />
              <span className="font-mono font-semibold tracking-wide" dir="ltr">
                {activeBranch}
              </span>
              <ChevronDown
                className={`w-3.5 h-3.5 text-[#CBD5E1] shrink-0 transition-transform duration-150 ${
                  branchMenuOpen ? 'rotate-180' : ''
                }`}
                aria-hidden="true"
              />
            </button>

            {branchMenuOpen && (
              <div className="absolute end-0 mt-1.5 w-60 bg-white text-[#0F1111] border border-[#D7DDE2] rounded-lg shadow-xl overflow-hidden z-40">
                <div className="px-3 py-2 bg-[#F7F8FA] border-b border-[#EAEDED] text-[11px] font-medium text-[#565959]">
                  {t('Select branch', 'اختر الفرع')}
                </div>
                <div className="max-h-60 overflow-y-auto py-1 grid grid-cols-2 gap-0.5 px-1.5" role="listbox">
                  {branches.map((code) => {
                    const active = code === activeBranch;
                    return (
                      <button
                        key={code}
                        type="button"
                        role="option"
                        aria-selected={active}
                        onClick={() => {
                          onSelectBranch(code);
                          setBranchMenuOpen(false);
                        }}
                        className={`px-2.5 py-1.5 text-xs font-mono rounded-md flex items-center justify-between transition-colors ${
                          active
                            ? 'bg-[#FFF4E0] text-[#0F1111] font-semibold'
                            : 'hover:bg-[#F3F5F7] text-[#0F1111]'
                        }`}
                        dir="ltr"
                      >
                        <span>{code}</span>
                        {active && <Check className="w-3.5 h-3.5 text-[#E47911]" aria-hidden="true" />}
                      </button>
                    );
                  })}
                </div>
                <form
                  onSubmit={submitNewBranch}
                  className="p-2 bg-[#F7F8FA] border-t border-[#EAEDED] space-y-1.5"
                >
                  <div className="flex items-center gap-1.5">
                    <input
                      type="text"
                      value={newBranch}
                      onChange={(e) => {
                        setNewBranch(e.target.value);
                        if (branchError) setBranchError(null);
                      }}
                      placeholder={t('Add branch (e.g. QCA5)', 'فرع جديد (زي QCA5)')}
                      className="flex-1 min-w-0 h-8 px-2.5 text-xs bg-white border border-[#D7DDE2] rounded-md font-mono uppercase focus:outline-none focus:border-[#E47911]"
                      dir="ltr"
                    />
                    <button
                      type="submit"
                      aria-label={t('Add branch', 'ضيف فرع')}
                      className="h-8 w-8 shrink-0 rounded-md bg-[#FF9900] hover:bg-[#E47911] text-[#0F1111] inline-flex items-center justify-center transition-colors"
                    >
                      <Plus className="w-4 h-4" aria-hidden="true" />
                    </button>
                  </div>
                  {branchError && <p className="text-[11px] text-[#B12704]">{branchError}</p>}
                </form>
              </div>
            )}
          </div>

          {/* Language Toggle */}
          <button
            type="button"
            onClick={toggleLang}
            className="h-8 px-2.5 rounded-md hover:bg-[#232F3E] text-[#E6E9EC] hover:text-white text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors"
            title={lang === 'en' ? 'Switch to Arabic' : 'التبديل إلى الإنجليزية'}
          >
            <Globe className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            <span>{lang === 'en' ? 'العربية' : 'EN'}</span>
          </button>
        </div>
      </div>
    </header>
  );
}
