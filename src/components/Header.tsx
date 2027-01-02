import {
  BarChart3,
  Building2,
  Check,
  ChevronDown,
  Globe,
  Moon,
  Plus,
  ShieldCheck,
  Sun,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { normalizeBranchCode } from '../constants';
import { useI18n } from '../i18n';
import { useSound } from '../sound';
import { useTheme } from '../theme';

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
  const { theme, toggleTheme } = useTheme();
  const { muted, volume, toggleMuted, setVolume, play } = useSound();
  const [branchMenuOpen, setBranchMenuOpen] = useState(false);
  const [soundMenuOpen, setSoundMenuOpen] = useState(false);
  const [newBranch, setNewBranch] = useState('');
  const [branchError, setBranchError] = useState<string | null>(null);
  const [scrolled, setScrolled] = useState(false);
  const [glowVisible, setGlowVisible] = useState(false);
  const branchRef = useRef<HTMLDivElement>(null);
  const soundRef = useRef<HTMLDivElement>(null);
  const navRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    function onScroll() {
      const y = window.scrollY;
      setScrolled((prev) => (prev ? y > 12 : y > 40));
    }
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  useEffect(() => {
    function onClickOutside(e: MouseEvent) {
      if (branchRef.current && !branchRef.current.contains(e.target as Node)) {
        setBranchMenuOpen(false);
      }
      if (soundRef.current && !soundRef.current.contains(e.target as Node)) {
        setSoundMenuOpen(false);
      }
    }
    function onKey(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        setBranchMenuOpen(false);
        setSoundMenuOpen(false);
      }
    }
    document.addEventListener('mousedown', onClickOutside);
    window.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onClickOutside);
      window.removeEventListener('keydown', onKey);
    };
  }, []);

  function handlePointerMove(e: React.PointerEvent<HTMLDivElement>) {
    const el = navRef.current;
    if (!el) return;
    if (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      return;
    }
    const rect = el.getBoundingClientRect();
    el.style.setProperty('--gx', `${e.clientX - rect.left}px`);
    el.style.setProperty('--gy', `${e.clientY - rect.top}px`);
  }

  function submitNewBranch(e: React.FormEvent) {
    e.preventDefault();
    const cleaned = normalizeBranchCode(newBranch);
    if (!cleaned || cleaned.length < 2 || cleaned.length > 10 || !/^[A-Z0-9-]+$/.test(cleaned)) {
      setBranchError(
        t('Use 2–10 letters/numbers (e.g. QCA5)', 'اكتب كود من 2 لـ 10 حروف أو أرقام (زي QCA5)'),
      );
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

  const navPillBase =
    'spring-press rounded-full border text-xs sm:text-[13px] font-medium inline-flex items-center gap-1.5 whitespace-nowrap shrink-0';
  const navPillIdle =
    'bg-[#283444]/85 dark:bg-[#222D3A]/90 border-white/25 text-white hover:bg-[#344356]';
  const navPillActive =
    'bg-[#FF9900] border-[#FFBD59] text-[#131A22] font-semibold shadow-sm hover:bg-[#FFA726]';

  return (
    <header className="sticky top-0 z-30 w-full md:h-[78px] shrink-0 px-3 sm:px-6 pt-3 pb-1 pointer-events-none">
      <div
        ref={navRef}
        onPointerMove={handlePointerMove}
        onPointerEnter={() => setGlowVisible(true)}
        onPointerLeave={() => setGlowVisible(false)}
        className={`relative pointer-events-auto max-w-[1360px] mx-auto rounded-2xl glass-navbar ${
          scrolled ? 'glass-navbar-scrolled px-3 sm:px-4 py-2' : 'px-3.5 sm:px-5 py-2.5 sm:py-3'
        }`}
      >
        {/* Subtle cursor-following radial glow (clipped inside navbar edge so popovers stay free) */}
        <div
          aria-hidden="true"
          className={`pointer-events-none absolute inset-0 rounded-2xl overflow-hidden transition-opacity duration-200 ${
            glowVisible ? 'opacity-100' : 'opacity-0'
          }`}
        >
          <div className="glass-navbar-glow absolute inset-0" />
        </div>

        {/* Content */}
        <div className="relative flex flex-wrap md:flex-nowrap items-center justify-between gap-2.5 md:gap-4">
          {/* Brand */}
          <button
            type="button"
            onClick={() => onChangeView('workspace')}
            className="spring-press flex items-center gap-2.5 min-w-0 text-start hover:opacity-90"
          >
            <svg
              viewBox="0 0 40 40"
              fill="none"
              xmlns="http://www.w3.org/2000/svg"
              aria-hidden="true"
              className={`shrink-0 transition-all duration-200 ${
                scrolled ? 'w-8 h-8' : 'w-9 h-9'
              }`}
            >
              <rect
                x="1"
                y="1"
                width="38"
                height="38"
                rx="10"
                fill="#131A22"
                stroke="rgba(255,255,255,0.35)"
                strokeWidth="1.2"
              />
              <path
                d="M10 12V28M14 12V24M18 12V20M22 12V17"
                stroke="#FF9900"
                strokeWidth="2.2"
                strokeLinecap="round"
              />
              <path
                d="M14 23.5L18.5 28L29.5 15.5"
                stroke="#FF9900"
                strokeWidth="3"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
            <span
              className={`font-heading font-bold tracking-tight text-white truncate whitespace-nowrap transition-all duration-200 ${
                scrolled ? 'text-[16px] sm:text-[17px]' : 'text-[17px] sm:text-[19px]'
              }`}
              dir="ltr"
            >
              Concession Recon Engine
            </span>
          </button>

          {/* Branch Switcher appears on row 1 on mobile (matching mobile mockup), inside right group on desktop */}
          <div className="flex items-center gap-2 md:order-3 shrink-0">
            <div className="relative" ref={branchRef}>
              <button
                type="button"
                disabled={busy}
                onClick={() => setBranchMenuOpen((v) => !v)}
                aria-expanded={branchMenuOpen}
                aria-haspopup="listbox"
                className={`${navPillBase} ${navPillIdle} ${
                  scrolled ? 'h-8 px-3' : 'h-9 px-3.5'
                } disabled:opacity-60`}
              >
                <Building2 className="w-3.5 h-3.5 text-[#FF9900] shrink-0" aria-hidden="true" />
                <span className="font-mono font-semibold tracking-wide" dir="ltr">
                  {activeBranch}
                </span>
                <ChevronDown
                  className={`w-3.5 h-3.5 text-white/80 shrink-0 transition-transform duration-150 ${
                    branchMenuOpen ? 'rotate-180' : ''
                  }`}
                  aria-hidden="true"
                />
              </button>

              {branchMenuOpen && (
                <div className="animate-surface-enter glass-menu absolute end-0 mt-2.5 w-64 text-[#151C24] dark:text-[#F1F5F9] rounded-2xl overflow-hidden z-50">
                  <div className="px-4 py-2.5 border-b border-black/8 dark:border-white/12 text-xs font-semibold text-[#44474B] dark:text-[#B8C1CE]">
                    {t('Select branch', 'اختر الفرع')}
                  </div>
                  <div
                    className="max-h-64 overflow-y-auto py-2 px-2 grid grid-cols-2 gap-1"
                    role="listbox"
                    aria-label={t('Select branch', 'اختر الفرع')}
                  >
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
                          className={`spring-press px-3 py-2 text-xs font-mono font-medium rounded-xl flex items-center justify-between ${
                            active
                              ? 'bg-[#FFEEE0] dark:bg-[#4A2800] text-[#7A3E00] dark:text-[#FFEDD5] border border-[#FF9900] font-semibold'
                              : 'border border-transparent hover:bg-[#131A22]/8 dark:hover:bg-white/12 text-[#151C24] dark:text-[#F1F5F9]'
                          }`}
                          dir="ltr"
                        >
                          <span>{code}</span>
                          {active && (
                            <Check
                              className="w-3.5 h-3.5 text-[#E47911] dark:text-[#FF9900]"
                              aria-hidden="true"
                            />
                          )}
                        </button>
                      );
                    })}
                  </div>
                  <form
                    onSubmit={submitNewBranch}
                    className="p-2.5 border-t border-black/8 dark:border-white/12 space-y-1.5"
                  >
                    <div className="flex items-center gap-2">
                      <input
                        type="text"
                        value={newBranch}
                        onChange={(e) => {
                          setNewBranch(e.target.value);
                          if (branchError) setBranchError(null);
                        }}
                        placeholder={t('Add branch (e.g. QCA5)', 'فرع جديد (زي QCA5)')}
                        className="flex-1 min-w-0 h-8 px-3 text-xs bg-white dark:bg-[#131A22] text-[#151C24] dark:text-[#F1F5F9] placeholder:text-[#44474B]/70 dark:placeholder:text-[#B8C1CE]/70 border border-[#C5C6CB] dark:border-[#364152] rounded-full font-mono uppercase focus:outline-none focus:border-[#FF9900]"
                        dir="ltr"
                      />
                      <button
                        type="submit"
                        aria-label={t('Add branch', 'ضيف فرع')}
                        className="spring-press h-8 w-8 shrink-0 rounded-full bg-[#FF9900] hover:bg-[#E47911] text-[#131A22] inline-flex items-center justify-center shadow-sm"
                      >
                        <Plus className="w-4 h-4" aria-hidden="true" />
                      </button>
                    </div>
                    {branchError && (
                      <p className="text-[11px] font-medium text-[#BA1A1A] dark:text-[#FECACA] px-1">
                        {branchError}
                      </p>
                    )}
                  </form>
                </div>
              )}
            </div>
          </div>

          {/* Nav Controls: Access (admin) + Stats + Theme + Language */}
          <div className="flex items-center justify-between md:justify-end gap-2 w-full md:w-auto md:ms-auto md:order-2">
            <div className="flex items-center gap-2">
              {isAdmin && (
                <button
                  type="button"
                  onClick={() => onChangeView(isAccess ? 'workspace' : 'access')}
                  aria-pressed={isAccess}
                  className={`${navPillBase} ${isAccess ? navPillActive : navPillIdle} ${
                    scrolled ? 'h-8 px-3' : 'h-9 px-3.5'
                  }`}
                >
                  <ShieldCheck
                    className={`w-3.5 h-3.5 shrink-0 ${
                      isAccess ? 'text-[#131A22]' : 'text-[#FF9900]'
                    }`}
                    aria-hidden="true"
                  />
                  <span>{t('Access', 'الصلاحيات')}</span>
                </button>
              )}

              <button
                type="button"
                onClick={() => onChangeView(isStats ? 'workspace' : 'stats')}
                aria-pressed={isStats}
                className={`${navPillBase} ${isStats ? navPillActive : navPillIdle} ${
                  scrolled ? 'h-8 px-3' : 'h-9 px-3.5'
                }`}
              >
                <BarChart3
                  className={`w-3.5 h-3.5 shrink-0 ${
                    isStats ? 'text-[#131A22]' : 'text-[#FF9900]'
                  }`}
                  aria-hidden="true"
                />
                <span>{t('Stats', 'الإحصائيات')}</span>
              </button>
            </div>

            <div className="flex items-center gap-2">
              <div className="relative" ref={soundRef}>
                <button
                  type="button"
                  onClick={() => setSoundMenuOpen((v) => !v)}
                  aria-expanded={soundMenuOpen}
                  aria-label={
                    muted
                      ? t('Sound settings (muted)', 'إعدادات الصوت (مكتوم)')
                      : t('Sound settings', 'إعدادات الصوت')
                  }
                  title={muted ? t('Sound muted', 'الصوت مكتوم') : t('Sound volume', 'مستوى الصوت')}
                  className={`${navPillBase} ${navPillIdle} ${
                    scrolled ? 'h-8 w-8' : 'h-9 w-9'
                  } justify-center p-0`}
                >
                  {muted || volume === 0 ? (
                    <VolumeX className="w-3.5 h-3.5 text-white/70" aria-hidden="true" />
                  ) : (
                    <Volume2 className="w-3.5 h-3.5 text-[#FF9900]" aria-hidden="true" />
                  )}
                </button>

                {soundMenuOpen && (
                  <div className="animate-surface-enter glass-menu absolute end-0 mt-2.5 w-60 rounded-2xl p-3.5 text-[#151C24] dark:text-[#F1F5F9] z-50 space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-[#151C24] dark:text-[#F1F5F9]">
                        {t('Sound effects', 'المؤثرات الصوتية')}
                      </span>
                      <button
                        type="button"
                        onClick={toggleMuted}
                        className={`spring-press h-7 px-3 rounded-full text-[11px] font-semibold inline-flex items-center gap-1 ${
                          muted
                            ? 'bg-[#FFDAD6] dark:bg-[#5C1414] text-[#BA1A1A] dark:text-[#FECACA]'
                            : 'bg-[#E6F4EA] dark:bg-[#0F3D29] text-[#146C2E] dark:text-[#A7F3D0]'
                        }`}
                      >
                        {muted ? (
                          <>
                            <VolumeX className="w-3 h-3" aria-hidden="true" />
                            <span>{t('Muted', 'مكتوم')}</span>
                          </>
                        ) : (
                          <>
                            <Volume2 className="w-3 h-3" aria-hidden="true" />
                            <span>{t('On', 'شغّال')}</span>
                          </>
                        )}
                      </button>
                    </div>

                    <label className="block space-y-1.5">
                      <div className="flex items-center justify-between text-[11px] text-[#44474B] dark:text-[#B8C1CE] tabular-nums">
                        <span>{t('Volume', 'مستوى الصوت')}</span>
                        <span className="font-semibold text-[#151C24] dark:text-[#F1F5F9]">
                          {muted ? '0%' : `${Math.round(volume * 100)}%`}
                        </span>
                      </div>
                      <input
                        type="range"
                        min={0}
                        max={100}
                        step={5}
                        value={muted ? 0 : Math.round(volume * 100)}
                        onChange={(e) => setVolume(Number(e.target.value) / 100)}
                        onPointerUp={() => play('copy')}
                        className="w-full accent-[#FF9900] cursor-pointer"
                      />
                    </label>
                  </div>
                )}
              </div>

              <button
                type="button"
                onClick={toggleTheme}
                aria-label={
                  theme === 'dark'
                    ? t('Switch to light mode', 'تفعيل الوضع الفاتح')
                    : t('Switch to dark mode', 'تفعيل الوضع الداكن')
                }
                title={
                  theme === 'dark'
                    ? t('Light mode', 'الوضع الفاتح')
                    : t('Dark mode', 'الوضع الداكن')
                }
                className={`${navPillBase} ${navPillIdle} ${
                  scrolled ? 'h-8 w-8' : 'h-9 w-9'
                } justify-center p-0`}
              >
                {theme === 'dark' ? (
                  <Sun className="w-3.5 h-3.5 text-[#FF9900]" aria-hidden="true" />
                ) : (
                  <Moon className="w-3.5 h-3.5 text-white" aria-hidden="true" />
                )}
              </button>

              <button
                type="button"
                onClick={toggleLang}
                className={`${navPillBase} ${navPillIdle} ${
                  scrolled ? 'h-8 px-3' : 'h-9 px-3.5'
                }`}
                title={lang === 'en' ? 'Switch to Arabic' : 'التبديل إلى الإنجليزية'}
              >
                <Globe className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                <span>{lang === 'en' ? 'العربية' : 'EN'}</span>
              </button>
            </div>
          </div>
        </div>
      </div>
    </header>
  );
}
