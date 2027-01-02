import { Check, ChevronDown } from 'lucide-react';
import { useEffect, useId, useRef, useState, type ReactNode } from 'react';

export interface GlassSelectOption {
  value: string;
  label: string;
  hint?: string;
  dir?: 'ltr' | 'rtl' | 'auto';
}

interface GlassSelectProps {
  value: string;
  options: GlassSelectOption[];
  onChange: (value: string) => void;
  ariaLabel: string;
  placeholder?: string;
  icon?: ReactNode;
  active?: boolean;
  align?: 'start' | 'end';
  triggerClassName?: string;
  menuClassName?: string;
  optionDir?: 'ltr' | 'rtl' | 'auto';
  disabled?: boolean;
  mono?: boolean;
}

export function GlassSelect({
  value,
  options,
  onChange,
  ariaLabel,
  placeholder,
  icon,
  active = false,
  align = 'start',
  triggerClassName = '',
  menuClassName = '',
  optionDir,
  disabled = false,
  mono = false,
}: GlassSelectProps) {
  const [open, setOpen] = useState(false);
  const [highlightIdx, setHighlightIdx] = useState(0);
  const containerRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const listboxId = useId();

  const selectedIdx = options.findIndex((o) => o.value === value);
  const selected = selectedIdx >= 0 ? options[selectedIdx] : undefined;

  useEffect(() => {
    if (!open) return;
    function onPointerDown(e: MouseEvent) {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    }
    document.addEventListener('mousedown', onPointerDown);
    return () => document.removeEventListener('mousedown', onPointerDown);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const target = listRef.current?.querySelector<HTMLElement>(
      `[data-opt-idx="${highlightIdx}"]`,
    );
    target?.scrollIntoView({ block: 'nearest' });
  }, [open, highlightIdx]);

  function openMenu(initialIdx?: number) {
    if (disabled || options.length === 0) return;
    const start =
      initialIdx !== undefined
        ? Math.max(0, Math.min(options.length - 1, initialIdx))
        : selectedIdx >= 0
          ? selectedIdx
          : 0;
    setHighlightIdx(start);
    setOpen(true);
  }

  function closeMenu(returnFocus = false) {
    setOpen(false);
    if (returnFocus) {
      requestAnimationFrame(() => triggerRef.current?.focus());
    }
  }

  function handleTriggerKeyDown(e: React.KeyboardEvent<HTMLButtonElement>) {
    if (disabled || options.length === 0) return;
    if (!open) {
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        openMenu(selectedIdx >= 0 ? selectedIdx : 0);
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        openMenu(selectedIdx >= 0 ? selectedIdx : options.length - 1);
      } else if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        openMenu();
      }
      return;
    }

    switch (e.key) {
      case 'ArrowDown':
        e.preventDefault();
        setHighlightIdx((i) => (i + 1) % options.length);
        break;
      case 'ArrowUp':
        e.preventDefault();
        setHighlightIdx((i) => (i - 1 + options.length) % options.length);
        break;
      case 'Home':
        e.preventDefault();
        setHighlightIdx(0);
        break;
      case 'End':
        e.preventDefault();
        setHighlightIdx(options.length - 1);
        break;
      case 'Enter':
      case ' ': {
        e.preventDefault();
        const chosen = options[highlightIdx];
        if (chosen) onChange(chosen.value);
        closeMenu(true);
        break;
      }
      case 'Escape':
        e.preventDefault();
        e.stopPropagation();
        closeMenu(true);
        break;
      case 'Tab':
        closeMenu(false);
        break;
      default:
        break;
    }
  }

  const activeOptId = open && options[highlightIdx] ? `${listboxId}-opt-${highlightIdx}` : undefined;

  return (
    <div ref={containerRef} className={`relative inline-flex ${triggerClassName}`}>
      <button
        ref={triggerRef}
        type="button"
        disabled={disabled}
        aria-label={ariaLabel}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listboxId : undefined}
        aria-activedescendant={activeOptId}
        onClick={() => (open ? closeMenu(false) : openMenu())}
        onKeyDown={handleTriggerKeyDown}
        className={`spring-press w-full h-9 px-3.5 rounded-full border text-[13px] font-medium inline-flex items-center justify-between gap-2 whitespace-nowrap focus:outline-none focus:border-[#FF9900] disabled:opacity-50 ${
          active
            ? 'bg-[#FFEEE0] dark:bg-[#4A2800] border-[#FF9900] text-[#7A3E00] dark:text-[#FFEDD5] font-semibold'
            : 'bg-white dark:bg-[#1A222C] border-[#C5C6CB] dark:border-[#364152] hover:border-[#8D95A0] dark:hover:border-[#4B586B] text-[#151C24] dark:text-[#F1F5F9]'
        }`}
      >
        <span className="inline-flex items-center gap-2 min-w-0 truncate">
          {icon && <span className="shrink-0 opacity-80">{icon}</span>}
          <span
            className={`truncate ${mono ? 'font-mono text-xs' : ''}`}
            dir={selected?.dir ?? optionDir}
          >
            {selected?.label ?? placeholder ?? ''}
          </span>
        </span>
        <ChevronDown
          className={`w-3.5 h-3.5 shrink-0 opacity-75 transition-transform duration-150 ${
            open ? 'rotate-180' : ''
          }`}
          aria-hidden="true"
        />
      </button>

      {open && (
        <div
          ref={listRef}
          id={listboxId}
          role="listbox"
          aria-label={ariaLabel}
          className={`animate-surface-enter glass-menu absolute top-full mt-2 z-50 rounded-2xl p-1.5 min-w-[200px] max-w-[280px] max-h-64 overflow-y-auto ${
            align === 'end' ? 'end-0' : 'start-0'
          } ${menuClassName}`}
        >
          {options.map((opt, idx) => {
            const isSelected = opt.value === value;
            const isHighlighted = idx === highlightIdx;
            return (
              <div
                key={opt.value || '__empty__'}
                id={`${listboxId}-opt-${idx}`}
                data-opt-idx={idx}
                role="option"
                aria-selected={isSelected}
                onMouseEnter={() => setHighlightIdx(idx)}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => {
                  onChange(opt.value);
                  closeMenu(true);
                }}
                className={`px-3 py-2 rounded-xl text-xs sm:text-[13px] flex items-center justify-between gap-2.5 cursor-pointer select-none transition-colors ${
                  isSelected
                    ? 'bg-[#FFEEE0] dark:bg-[#4A2800] text-[#7A3E00] dark:text-[#FFEDD5] font-semibold border border-[#FF9900]/70'
                    : isHighlighted
                      ? 'bg-[#131A22]/8 dark:bg-white/12 text-[#151C24] dark:text-[#F1F5F9] border border-transparent'
                      : 'text-[#151C24] dark:text-[#F1F5F9] border border-transparent'
                }`}
              >
                <span
                  className={`truncate ${mono ? 'font-mono text-xs' : ''}`}
                  dir={opt.dir ?? optionDir}
                >
                  {opt.label}
                </span>
                <span className="inline-flex items-center gap-1.5 shrink-0">
                  {opt.hint && (
                    <span className="text-[11px] tabular-nums opacity-75">{opt.hint}</span>
                  )}
                  {isSelected && (
                    <Check
                      className="w-3.5 h-3.5 text-[#E47911] dark:text-[#FF9900] shrink-0"
                      aria-hidden="true"
                    />
                  )}
                </span>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
