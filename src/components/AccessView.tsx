import {
  ArrowLeft,
  BarChart3,
  Check,
  Database,
  MonitorSmartphone,
  Pencil,
  Plus,
  RefreshCw,
  ShieldCheck,
  Trash2,
  UserCheck,
  UserX,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { normalizeBranchCode } from '../constants';
import { useI18n } from '../i18n';
import {
  ADMIN_EMAIL,
  isValidEmail,
  listMembers,
  normalizeMemberBranches,
  removeMember,
  setMemberActive,
  upsertMember,
  type MemberRecord,
} from '../lib/access';
import {
  loadDeviceUploadsSummary,
  type AdminDeviceUploadsSummary,
} from '../lib/cloudStats';
import { ConfirmModal } from './ConfirmModal';

interface AccessViewProps {
  knownBranches: string[];
  migratingLegacy: boolean;
  onMigrateLegacy: () => void;
  onOpenBranchStats?: (branchCode: string) => void;
  onBack: () => void;
  onNotify: (kind: 'success' | 'error', text: string) => void;
}

export function AccessView({
  knownBranches,
  migratingLegacy,
  onMigrateLegacy,
  onOpenBranchStats,
  onBack,
  onNotify,
}: AccessViewProps) {
  const { t } = useI18n();
  const [members, setMembers] = useState<MemberRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  // Add member form
  const [emailInput, setEmailInput] = useState('');
  const [selectedBranches, setSelectedBranches] = useState<string[]>([]);
  const [customBranchInput, setCustomBranchInput] = useState('');
  const [activeInput, setActiveInput] = useState(true);

  // Edit member branches inline
  const [editingEmail, setEditingEmail] = useState<string | null>(null);
  const [editBranches, setEditBranches] = useState<string[]>([]);
  const [editCustomBranch, setEditCustomBranch] = useState('');

  // Confirm delete modal
  const [pendingRemoveEmail, setPendingRemoveEmail] = useState<string | null>(null);
  const [deviceSummaries, setDeviceSummaries] = useState<AdminDeviceUploadsSummary[]>([]);

  const loadAll = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const [rows, uploads] = await Promise.all([
        listMembers(),
        loadDeviceUploadsSummary().catch(() => [] as AdminDeviceUploadsSummary[]),
      ]);
      setMembers(rows);
      setDeviceSummaries(uploads);
    } catch (err) {
      setLoadError(
        err instanceof Error
          ? err.message
          : t('Failed to load members.', 'تعذر تحميل قائمة الأعضاء.'),
      );
    } finally {
      setLoading(false);
    }
  }, [t]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const branchChoices = normalizeMemberBranches([
    ...knownBranches,
    ...members.flatMap((m) => m.branches),
    ...deviceSummaries.map((d) => d.branchCode),
    ...selectedBranches,
    ...editBranches,
  ]);

  function toggleBranch(list: string[], code: string): string[] {
    return list.includes(code) ? list.filter((b) => b !== code) : [...list, code];
  }

  function appendCustomBranch(
    raw: string,
    current: string[],
    setList: (next: string[]) => void,
    setRaw: (next: string) => void,
  ) {
    const code = normalizeBranchCode(raw);
    if (!code || code.length < 2 || code.length > 12 || !/^[A-Z0-9-]+$/.test(code)) {
      onNotify(
        'error',
        t('Use 2–12 letters/numbers (e.g. QCA4).', 'استخدم 2-12 حرف/رقم (مثل QCA4).'),
      );
      return;
    }
    setList(normalizeMemberBranches([...current, code]));
    setRaw('');
  }

  async function handleAddMember(e: React.FormEvent) {
    e.preventDefault();
    const email = emailInput.trim().toLowerCase();
    if (!isValidEmail(email)) {
      onNotify('error', t('Enter a valid email address.', 'أدخل بريد إلكتروني صحيح.'));
      return;
    }
    if (email === ADMIN_EMAIL) {
      onNotify(
        'error',
        t('Admin already has full access.', 'المسؤول لديه صلاحية كاملة بالفعل.'),
      );
      return;
    }
    const finalBranches = customBranchInput.trim()
      ? normalizeMemberBranches([...selectedBranches, customBranchInput])
      : normalizeMemberBranches(selectedBranches);

    setSaving(true);
    try {
      const saved = await upsertMember(email, finalBranches, activeInput);
      setMembers((prev) => {
        const filtered = prev.filter((m) => m.email !== saved.email);
        return [...filtered, saved].sort((a, b) => a.email.localeCompare(b.email));
      });
      setEmailInput('');
      setSelectedBranches([]);
      setCustomBranchInput('');
      setActiveInput(true);
      onNotify('success', t(`Saved access for ${saved.email}.`, `تم حفظ صلاحية ${saved.email}.`));
    } catch (err) {
      onNotify(
        'error',
        err instanceof Error
          ? err.message
          : t('Failed to save member.', 'تعذر حفظ العضو.'),
      );
    } finally {
      setSaving(false);
    }
  }

  async function handleSaveEdit(member: MemberRecord) {
    const finalBranches = editCustomBranch.trim()
      ? normalizeMemberBranches([...editBranches, editCustomBranch])
      : normalizeMemberBranches(editBranches);
    setSaving(true);
    try {
      const saved = await upsertMember(member.email, finalBranches, member.active);
      setMembers((prev) => prev.map((m) => (m.email === saved.email ? saved : m)));
      setEditingEmail(null);
      setEditBranches([]);
      setEditCustomBranch('');
      onNotify(
        'success',
        t(`Updated branches for ${saved.email}.`, `تم تحديث فروع ${saved.email}.`),
      );
    } catch (err) {
      onNotify(
        'error',
        err instanceof Error
          ? err.message
          : t('Failed to update member.', 'تعذر تحديث العضو.'),
      );
    } finally {
      setSaving(false);
    }
  }

  async function handleToggleActive(member: MemberRecord) {
    setSaving(true);
    try {
      const nextActive = !member.active;
      await setMemberActive(member.email, nextActive);
      setMembers((prev) =>
        prev.map((m) => (m.email === member.email ? { ...m, active: nextActive } : m)),
      );
      onNotify(
        'success',
        nextActive
          ? t(`Enabled ${member.email}.`, `تم تفعيل ${member.email}.`)
          : t(`Disabled ${member.email}.`, `تم تعطيل ${member.email}.`),
      );
    } catch (err) {
      onNotify(
        'error',
        err instanceof Error
          ? err.message
          : t('Failed to update status.', 'تعذر تغيير الحالة.'),
      );
    } finally {
      setSaving(false);
    }
  }

  async function handleConfirmRemove() {
    if (!pendingRemoveEmail) return;
    const target = pendingRemoveEmail;
    setPendingRemoveEmail(null);
    setSaving(true);
    try {
      await removeMember(target);
      setMembers((prev) => prev.filter((m) => m.email !== target));
      onNotify('success', t(`Removed ${target}.`, `تمت إزالة ${target}.`));
    } catch (err) {
      onNotify(
        'error',
        err instanceof Error
          ? err.message
          : t('Failed to remove member.', 'تعذر إزالة العضو.'),
      );
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="animate-surface-enter space-y-4">
      {/* Liquid Glass Header Bar (Mockup 8) */}
      <div className="glass-toolbar rounded-[24px] px-4 sm:px-5 py-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <button
            type="button"
            onClick={onBack}
            className="spring-press h-9 px-3.5 rounded-full bg-white dark:bg-[#1A222C] border border-[#C5C6CB] dark:border-[#364152] hover:bg-[#F3F5F8] dark:hover:bg-[#242F3D] text-[#151C24] dark:text-[#F1F5F9] text-[13px] font-medium inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 shadow-xs"
          >
            <ArrowLeft className="w-3.5 h-3.5 rtl:rotate-180" aria-hidden="true" />
            <span>{t('Back', 'رجوع')}</span>
          </button>
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <ShieldCheck className="w-5 h-5 text-[#E47911] dark:text-[#FF9900] shrink-0" aria-hidden="true" />
              <h2 className="font-heading text-[18px] sm:text-[20px] font-bold text-[#151C24] dark:text-[#F1F5F9] tracking-tight">
                {t('Access', 'الصلاحيات')}
              </h2>
            </div>
            <p className="text-xs text-[#44474B] dark:text-[#B8C1CE] mt-0.5 break-words">
              {t(
                `Admin: ${ADMIN_EMAIL} · Manage which verified Google accounts can sync shared branches.`,
                `الأدمن: ${ADMIN_EMAIL} · حدّد مين ليه صلاحية يدخل ويزامن الفروع المشتركة.`,
              )}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            disabled={migratingLegacy}
            onClick={onMigrateLegacy}
            className="spring-press h-9 px-4 rounded-full bg-white dark:bg-[#1A222C] border border-[#C5C6CB] dark:border-[#364152] hover:bg-[#F3F5F8] dark:hover:bg-[#242F3D] text-[#151C24] dark:text-[#F1F5F9] text-xs sm:text-[13px] font-medium inline-flex items-center gap-1.5 whitespace-nowrap disabled:opacity-50 shadow-xs"
          >
            <Database className="w-3.5 h-3.5 text-[#44474B] dark:text-[#B8C1CE]" aria-hidden="true" />
            <span>
              {migratingLegacy
                ? t('Migrating...', 'جاري النقل...')
                : t('Migrate legacy cloud stats', 'نقل الإحصائيات القديمة')}
            </span>
          </button>
          <button
            type="button"
            disabled={loading}
            onClick={() => void loadAll()}
            className="spring-press h-9 px-4 rounded-full bg-white dark:bg-[#1A222C] border border-[#C5C6CB] dark:border-[#364152] hover:bg-[#F3F5F8] dark:hover:bg-[#242F3D] text-[#151C24] dark:text-[#F1F5F9] text-xs sm:text-[13px] font-medium inline-flex items-center gap-1.5 whitespace-nowrap disabled:opacity-50 shadow-xs"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} aria-hidden="true" />
            <span>{t('Refresh', 'تحديث')}</span>
          </button>
        </div>
      </div>

      {/* Add Member Form — Solid Card */}
      <form
        onSubmit={(e) => void handleAddMember(e)}
        className="card-surface rounded-[24px] p-5 sm:p-6 space-y-4"
      >
        <div className="font-heading text-[16px] font-bold text-[#151C24] dark:text-[#F1F5F9]">
          {t('Add member', 'إضافة عضو')}
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <input
            type="email"
            required
            value={emailInput}
            onChange={(e) => setEmailInput(e.target.value)}
            placeholder="teammate@gmail.com"
            className="flex-1 min-w-[220px] h-10 px-4 text-[13px] bg-[#F8FAFC] dark:bg-[#1A222C] border border-[#C5C6CB] dark:border-[#364152] rounded-full text-[#151C24] dark:text-[#F1F5F9] placeholder:text-[#44474B]/70 dark:placeholder:text-[#B8C1CE]/70 focus:outline-none focus:border-[#FF9900]"
            dir="ltr"
          />
          <label className="inline-flex items-center gap-2 text-[13px] font-medium text-[#151C24] dark:text-[#F1F5F9] select-none cursor-pointer px-1">
            <input
              type="checkbox"
              checked={activeInput}
              onChange={(e) => setActiveInput(e.target.checked)}
              className="w-4 h-4 rounded accent-[#FF9900]"
            />
            <span>{t('Active', 'مفعّل')}</span>
          </label>
          <button
            type="submit"
            disabled={saving}
            className="spring-press h-10 px-5 rounded-full bg-[#FF9900] hover:bg-[#E47911] text-[#131A22] text-[13px] font-semibold inline-flex items-center gap-1.5 whitespace-nowrap shadow-sm disabled:opacity-50"
          >
            <Plus className="w-4 h-4" aria-hidden="true" />
            <span>{t('Add / Update', 'إضافة / تحديث')}</span>
          </button>
        </div>

        <div className="space-y-2 pt-0.5">
          <div className="text-xs font-semibold text-[#44474B] dark:text-[#B8C1CE]">
            {t('Assign branches', 'تحديد الفروع المسموحة')}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {branchChoices.map((code) => {
              const checked = selectedBranches.includes(code);
              return (
                <button
                  key={code}
                  type="button"
                  onClick={() => setSelectedBranches((prev) => toggleBranch(prev, code))}
                  className={`spring-press h-8 px-3.5 text-xs font-mono rounded-full border ${
                    checked
                      ? 'bg-[#FFEEE0] dark:bg-[#4A2800] border-[#FF9900] text-[#7A3E00] dark:text-[#FFEDD5] font-semibold shadow-xs'
                      : 'bg-white dark:bg-[#1A222C] border-[#C5C6CB] dark:border-[#364152] text-[#44474B] dark:text-[#B8C1CE] hover:text-[#151C24] dark:hover:text-[#F1F5F9]'
                  }`}
                  dir="ltr"
                >
                  {checked && (
                    <Check
                      className="w-3 h-3 inline me-1 text-[#E47911] dark:text-[#FF9900]"
                      aria-hidden="true"
                    />
                  )}
                  {code}
                </button>
              );
            })}
            <div className="flex items-center gap-1.5">
              <input
                type="text"
                value={customBranchInput}
                onChange={(e) => setCustomBranchInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    appendCustomBranch(
                      customBranchInput,
                      selectedBranches,
                      setSelectedBranches,
                      setCustomBranchInput,
                    );
                  }
                }}
                placeholder={t('Other branch', 'فرع آخر')}
                className="w-32 h-8 px-3 text-xs font-mono uppercase bg-[#F8FAFC] dark:bg-[#1A222C] border border-[#C5C6CB] dark:border-[#364152] rounded-full text-[#151C24] dark:text-[#F1F5F9] placeholder:text-[#44474B]/70 dark:placeholder:text-[#B8C1CE]/70 focus:outline-none focus:border-[#FF9900]"
                dir="ltr"
              />
              <button
                type="button"
                onClick={() =>
                  appendCustomBranch(
                    customBranchInput,
                    selectedBranches,
                    setSelectedBranches,
                    setCustomBranchInput,
                  )
                }
                className="spring-press h-8 px-3.5 text-xs font-semibold rounded-full border border-[#C5C6CB] dark:border-[#364152] bg-white dark:bg-[#1A222C] hover:bg-[#F3F5F8] dark:hover:bg-[#242F3D] text-[#151C24] dark:text-[#F1F5F9]"
              >
                {t('Add', 'إضافة')}
              </button>
            </div>
          </div>
        </div>
      </form>

      {/* Members Card — Solid Surface */}
      <div className="card-surface rounded-[24px] overflow-hidden">
        <div className="px-5 py-3.5 bg-[#F8FAFC] dark:bg-[#1A222C] border-b border-[#E2E6EC] dark:border-[#263140] flex flex-wrap items-center justify-between gap-2 text-xs">
          <span className="font-heading text-sm font-bold text-[#151C24] dark:text-[#F1F5F9]">
            {t('Members', 'الأعضاء')} ({members.length})
          </span>
          <span className="text-[#44474B] dark:text-[#B8C1CE]">
            {t(
              'Legacy originals under users/{uid}/branches are never deleted during migration.',
              'البيانات القديمة تحت users/{uid}/branches لا تُحذف أبداً أثناء النقل.',
            )}
          </span>
        </div>

        {loading ? (
          <div className="p-8 text-xs sm:text-[13px] text-[#44474B] dark:text-[#B8C1CE]">
            {t('Loading members...', 'جاري تحميل الأعضاء...')}
          </div>
        ) : loadError ? (
          <div className="p-8 text-xs sm:text-[13px] font-medium text-[#BA1A1A] dark:text-[#FECACA]">
            {loadError}
          </div>
        ) : members.length === 0 ? (
          <div className="p-10 text-center text-xs sm:text-[13px] text-[#44474B] dark:text-[#B8C1CE]">
            {t(
              'No members added yet. Add a Google account above to share branch stats.',
              'لسه مفيش أعضاء مضافين. ضيف حساب Google فوق عشان تشارك الإحصائيات.',
            )}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs sm:text-[13px] min-w-[680px]">
              <thead>
                <tr className="bg-[#F8FAFC] dark:bg-[#1A222C] border-b border-[#E2E6EC] dark:border-[#263140] text-[#44474B] dark:text-[#B8C1CE]">
                  <th className="px-5 py-2.5 text-start font-semibold">{t('Email', 'البريد الإلكتروني')}</th>
                  <th className="px-4 py-2.5 text-start font-semibold">{t('Branches', 'الفروع')}</th>
                  <th className="px-4 py-2.5 text-start font-semibold">{t('Status', 'الحالة')}</th>
                  <th className="px-5 py-2.5 text-end font-semibold">{t('Actions', 'الإجراءات')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E2E6EC] dark:divide-[#263140]">
                {members.map((member) => {
                  const isEditing = editingEmail === member.email;
                  return (
                    <tr
                      key={member.email}
                      className="hover:bg-[#F8FAFC] dark:hover:bg-[#1A222C] transition-colors"
                    >
                      <td
                        className="px-5 py-3.5 font-mono text-xs sm:text-[13px] font-medium text-[#151C24] dark:text-[#F1F5F9]"
                        dir="ltr"
                      >
                        {member.email}
                      </td>
                      <td className="px-4 py-3.5">
                        {isEditing ? (
                          <div className="flex flex-wrap items-center gap-1.5">
                            {branchChoices.map((code) => {
                              const checked = editBranches.includes(code);
                              return (
                                <button
                                  key={code}
                                  type="button"
                                  onClick={() => setEditBranches((prev) => toggleBranch(prev, code))}
                                  className={`h-7 px-2.5 text-[11px] font-mono rounded-full border ${
                                    checked
                                      ? 'bg-[#FFEEE0] dark:bg-[#4A2800] border-[#FF9900] text-[#7A3E00] dark:text-[#FFEDD5] font-semibold'
                                      : 'bg-white dark:bg-[#131A22] border-[#C5C6CB] dark:border-[#364152] text-[#44474B] dark:text-[#B8C1CE]'
                                  }`}
                                  dir="ltr"
                                >
                                  {code}
                                </button>
                              );
                            })}
                            <input
                              type="text"
                              value={editCustomBranch}
                              onChange={(e) => setEditCustomBranch(e.target.value)}
                              placeholder={t('Add branch', 'فرع')}
                              className="w-24 h-7 px-2.5 text-[11px] font-mono uppercase bg-white dark:bg-[#131A22] border border-[#C5C6CB] dark:border-[#364152] rounded-full text-[#151C24] dark:text-[#F1F5F9] focus:outline-none focus:border-[#FF9900]"
                              dir="ltr"
                            />
                            <button
                              type="button"
                              disabled={saving}
                              onClick={() => void handleSaveEdit(member)}
                              className="spring-press h-7 px-3 rounded-full bg-[#FF9900] hover:bg-[#E47911] text-[#131A22] text-xs font-semibold inline-flex items-center gap-1"
                            >
                              <Check className="w-3 h-3" aria-hidden="true" />
                              <span>{t('Save', 'حفظ')}</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setEditingEmail(null);
                                setEditBranches([]);
                                setEditCustomBranch('');
                              }}
                              aria-label={t('Cancel', 'إلغاء')}
                              className="spring-press h-7 w-7 rounded-full border border-[#C5C6CB] dark:border-[#364152] bg-white dark:bg-[#131A22] text-[#44474B] dark:text-[#B8C1CE] inline-flex items-center justify-center"
                            >
                              <X className="w-3.5 h-3.5" aria-hidden="true" />
                            </button>
                          </div>
                        ) : member.branches.length > 0 ? (
                          <div className="flex flex-wrap gap-1.5">
                            {member.branches.map((code) => (
                              <span
                                key={code}
                                className="px-2.5 py-0.5 rounded-full bg-[#E8ECF2] dark:bg-[#263140] font-mono text-[11px] font-semibold text-[#151C24] dark:text-[#F1F5F9]"
                                dir="ltr"
                              >
                                {code}
                              </span>
                            ))}
                          </div>
                        ) : (
                          <span className="text-xs text-[#44474B] dark:text-[#B8C1CE]">
                            {t('No branches assigned', 'بدون فروع')}
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-3.5 whitespace-nowrap">
                        <span
                          className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-semibold ${
                            member.active
                              ? 'bg-[#E6F4EA] dark:bg-[#0F3D29] text-[#146C2E] dark:text-[#A7F3D0]'
                              : 'bg-[#E8ECF2] dark:bg-[#263140] text-[#44474B] dark:text-[#B8C1CE]'
                          }`}
                        >
                          {member.active ? t('Active', 'مفعّل') : t('Disabled', 'معطّل')}
                        </span>
                      </td>
                      <td className="px-5 py-3.5">
                        <div className="flex items-center justify-end gap-1.5">
                          {!isEditing && (
                            <button
                              type="button"
                              disabled={saving}
                              onClick={() => {
                                setEditingEmail(member.email);
                                setEditBranches([...member.branches]);
                                setEditCustomBranch('');
                              }}
                              title={t('Assign branches', 'تعديل الفروع')}
                              className="spring-press h-8 px-3 rounded-full border border-[#C5C6CB] dark:border-[#364152] bg-white dark:bg-[#1A222C] hover:bg-[#F3F5F8] dark:hover:bg-[#242F3D] text-[#151C24] dark:text-[#F1F5F9] text-xs font-medium inline-flex items-center gap-1"
                            >
                              <Pencil className="w-3 h-3" aria-hidden="true" />
                              <span className="hidden sm:inline">{t('Branches', 'الفروع')}</span>
                            </button>
                          )}
                          <button
                            type="button"
                            disabled={saving}
                            onClick={() => void handleToggleActive(member)}
                            title={member.active ? t('Disable', 'تعطيل') : t('Enable', 'تفعيل')}
                            className="spring-press h-8 px-3 rounded-full border border-[#C5C6CB] dark:border-[#364152] bg-white dark:bg-[#1A222C] hover:bg-[#F3F5F8] dark:hover:bg-[#242F3D] text-[#151C24] dark:text-[#F1F5F9] text-xs font-medium inline-flex items-center gap-1"
                          >
                            {member.active ? (
                              <>
                                <UserX className="w-3.5 h-3.5 text-[#BA1A1A] dark:text-[#FECACA]" aria-hidden="true" />
                                <span className="hidden sm:inline">{t('Disable', 'تعطيل')}</span>
                              </>
                            ) : (
                              <>
                                <UserCheck className="w-3.5 h-3.5 text-[#146C2E] dark:text-[#A7F3D0]" aria-hidden="true" />
                                <span className="hidden sm:inline">{t('Enable', 'تفعيل')}</span>
                              </>
                            )}
                          </button>
                          <button
                            type="button"
                            disabled={saving}
                            onClick={() => setPendingRemoveEmail(member.email)}
                            title={t('Remove', 'حذف')}
                            className="spring-press h-8 px-3 rounded-full bg-[#FFDAD6]/70 dark:bg-[#5C1414] border border-[#BA1A1A]/20 dark:border-[#FECACA]/20 hover:bg-[#FFDAD6] dark:hover:bg-[#7A1B1B] text-[#BA1A1A] dark:text-[#FECACA] text-xs font-semibold inline-flex items-center gap-1"
                          >
                            <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                            <span className="hidden sm:inline">{t('Remove', 'حذف')}</span>
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Pending Device Uploads from Unsigned-in / Unassigned Browsers — Admin Only */}
      {deviceSummaries.length > 0 && (
        <div className="card-surface rounded-[24px] overflow-hidden">
          <div className="px-5 py-3.5 bg-[#F8FAFC] dark:bg-[#1A222C] border-b border-[#E2E6EC] dark:border-[#263140] flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="font-heading text-sm font-bold text-[#151C24] dark:text-[#F1F5F9] inline-flex items-center gap-2">
              <MonitorSmartphone className="w-4 h-4 text-[#E47911] dark:text-[#FF9900]" aria-hidden="true" />
              <span>
                {t('Uploads from unsigned-in devices', 'رفعات من أجهزة غير مسجلة')} ({deviceSummaries.length})
              </span>
            </span>
            <span className="text-[#44474B] dark:text-[#B8C1CE]">
              {t('Visible to admin only until saved to shared cloud.', 'ظاهرة للأدمن فقط لحد ما تتحفظ في السحابة.')}
            </span>
          </div>
          <div className="divide-y divide-[#E2E6EC] dark:divide-[#263140]">
            {deviceSummaries.map((s) => (
              <div
                key={s.branchCode}
                className="px-5 py-3.5 flex flex-wrap items-center justify-between gap-3 text-xs sm:text-[13px] hover:bg-[#F8FAFC] dark:hover:bg-[#1A222C] transition-colors"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <span
                    className="px-2.5 py-0.5 rounded-full bg-[#FFEEE0] dark:bg-[#4A2800] border border-[#FF9900]/50 font-mono text-xs font-semibold text-[#7A3E00] dark:text-[#FFEDD5]"
                    dir="ltr"
                  >
                    {s.branchCode}
                  </span>
                  <span className="text-[#44474B] dark:text-[#B8C1CE] tabular-nums">
                    {s.entryCount.toLocaleString()} {t('row(s)', 'سطر')} · {s.deviceCount}{' '}
                    {t('device(s)', 'جهاز')} · {s.docCount} {t('batch(es)', 'دفعة')}
                  </span>
                </div>
                {onOpenBranchStats && (
                  <button
                    type="button"
                    onClick={() => onOpenBranchStats(s.branchCode)}
                    className="spring-press h-8 px-3.5 rounded-full bg-white dark:bg-[#1A222C] border border-[#C5C6CB] dark:border-[#364152] hover:bg-[#F3F5F8] dark:hover:bg-[#242F3D] text-[#151C24] dark:text-[#F1F5F9] text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap"
                  >
                    <BarChart3 className="w-3.5 h-3.5 text-[#FF9900]" aria-hidden="true" />
                    <span>{t('Open stats', 'عرض الإحصائيات')}</span>
                  </button>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      <ConfirmModal
        open={pendingRemoveEmail !== null}
        title={t('Remove member', 'حذف العضو')}
        description={t(
          `Remove ${pendingRemoveEmail ?? ''} from the access list? They will immediately lose cloud access to shared branches.`,
          `متأكد إنك عايز تشيل ${pendingRemoveEmail ?? ''} من الصلاحيات؟ هيفقد الدخول للفروع المشتركة فوراً.`,
        )}
        confirmLabel={t('Remove', 'حذف')}
        destructive
        onConfirm={() => void handleConfirmRemove()}
        onCancel={() => setPendingRemoveEmail(null)}
      />
    </div>
  );
}
