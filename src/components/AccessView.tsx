import {
  ArrowLeft,
  Check,
  Database,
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
import { ConfirmModal } from './ConfirmModal';

interface AccessViewProps {
  knownBranches: string[];
  migratingLegacy: boolean;
  onMigrateLegacy: () => void;
  onBack: () => void;
  onNotify: (kind: 'success' | 'error', text: string) => void;
}

export function AccessView({
  knownBranches,
  migratingLegacy,
  onMigrateLegacy,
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

  const loadAll = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const rows = await listMembers();
      setMembers(rows);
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
    <div className="space-y-4">
      {/* Header Bar */}
      <div className="card-surface rounded-lg px-4 py-3 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <button
            type="button"
            onClick={onBack}
            className="h-8 px-2.5 rounded-md bg-white border border-[#D7DDE2] hover:bg-[#F7F8FA] text-[#0F1111] text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors"
          >
            <ArrowLeft className="w-3.5 h-3.5 rtl:rotate-180" aria-hidden="true" />
            <span>{t('Back', 'رجوع')}</span>
          </button>
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <ShieldCheck className="w-4 h-4 text-[#E47911] shrink-0" aria-hidden="true" />
              <h2 className="text-[16px] font-semibold text-[#0F1111] tracking-tight">
                {t('Access', 'الصلاحيات')}
              </h2>
            </div>
            <p className="text-xs text-[#565959]">
              {t(
                `Admin: ${ADMIN_EMAIL} · Manage which verified Google accounts can sync shared branches.`,
                `الأدمن: ${ADMIN_EMAIL} · حدّد مين ليه صلاحية يدخل ويزامن الفروع المشتركة.`,
              )}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={migratingLegacy}
            onClick={onMigrateLegacy}
            className="h-8 px-3 rounded-md bg-white border border-[#D7DDE2] hover:bg-[#F7F8FA] text-[#0F1111] text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap disabled:opacity-50"
          >
            <Database className="w-3.5 h-3.5 text-[#565959]" aria-hidden="true" />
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
            className="h-8 px-2.5 rounded-md bg-white border border-[#D7DDE2] hover:bg-[#F7F8FA] text-[#0F1111] text-xs font-medium inline-flex items-center gap-1 whitespace-nowrap disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} aria-hidden="true" />
            <span>{t('Refresh', 'تحديث')}</span>
          </button>
        </div>
      </div>

      {/* Add Member Form */}
      <form onSubmit={(e) => void handleAddMember(e)} className="card-surface rounded-lg p-4 space-y-3">
        <div className="text-sm font-semibold text-[#0F1111]">
          {t('Add member', 'إضافة عضو')}
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <input
            type="email"
            required
            value={emailInput}
            onChange={(e) => setEmailInput(e.target.value)}
            placeholder="teammate@gmail.com"
            className="flex-1 min-w-[220px] h-9 px-3 text-xs sm:text-[13px] bg-white border border-[#D7DDE2] rounded-md focus:outline-none focus:border-[#E47911]"
            dir="ltr"
          />
          <label className="inline-flex items-center gap-2 text-xs text-[#0F1111] select-none cursor-pointer">
            <input
              type="checkbox"
              checked={activeInput}
              onChange={(e) => setActiveInput(e.target.checked)}
              className="rounded border-[#D7DDE2] accent-[#FF9900]"
            />
            <span>{t('Active', 'مفعّل')}</span>
          </label>
          <button
            type="submit"
            disabled={saving}
            className="h-9 px-4 rounded-md bg-[#FF9900] hover:bg-[#E47911] text-[#0F1111] text-xs sm:text-[13px] font-semibold inline-flex items-center gap-1.5 whitespace-nowrap disabled:opacity-50"
          >
            <Plus className="w-4 h-4" aria-hidden="true" />
            <span>{t('Add / Update', 'إضافة / تحديث')}</span>
          </button>
        </div>

        <div className="space-y-1.5">
          <div className="text-xs font-medium text-[#565959]">
            {t('Assign branches', 'تحديد الفروع المسموحة')}
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            {branchChoices.map((code) => {
              const checked = selectedBranches.includes(code);
              return (
                <button
                  key={code}
                  type="button"
                  onClick={() => setSelectedBranches((prev) => toggleBranch(prev, code))}
                  className={`h-7 px-2.5 text-xs font-mono rounded-md border transition-colors ${
                    checked
                      ? 'bg-[#FFF4E0] border-[#FF9900] text-[#0F1111] font-semibold'
                      : 'bg-white border-[#D7DDE2] text-[#565959] hover:bg-[#F3F5F7]'
                  }`}
                  dir="ltr"
                >
                  {checked && <Check className="w-3 h-3 inline me-1 text-[#E47911]" aria-hidden="true" />}
                  {code}
                </button>
              );
            })}
            <div className="flex items-center gap-1">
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
                className="w-28 h-7 px-2 text-xs font-mono uppercase bg-white border border-[#D7DDE2] rounded-md focus:outline-none focus:border-[#E47911]"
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
                className="h-7 px-2 text-xs rounded-md border border-[#D7DDE2] bg-white hover:bg-[#F3F5F7]"
              >
                {t('Add', 'إضافة')}
              </button>
            </div>
          </div>
        </div>
      </form>

      {/* Members Table */}
      <div className="card-surface rounded-lg overflow-hidden">
        <div className="px-4 py-2.5 bg-[#F9FAFB] border-b border-[#EAEDED] flex items-center justify-between text-xs text-[#565959]">
          <span>
            {t('Members', 'الأعضاء')} ({members.length})
          </span>
          <span>
            {t(
              'Legacy originals under users/{uid}/branches are never deleted during migration.',
              'البيانات القديمة تحت users/{uid}/branches لا تُحذف أبداً أثناء النقل.',
            )}
          </span>
        </div>

        {loading ? (
          <div className="p-6 text-xs text-[#565959]">{t('Loading members...', 'جاري تحميل الأعضاء...')}</div>
        ) : loadError ? (
          <div className="p-6 text-xs text-[#B12704]">{loadError}</div>
        ) : members.length === 0 ? (
          <div className="p-8 text-center text-xs text-[#565959]">
            {t(
              'No members added yet. Add a Google account above to share branch stats.',
              'لسه مفيش أعضاء مضافين. ضيف حساب Google فوق عشان تشارك الإحصائيات.',
            )}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="bg-[#F7F8FA] border-b border-[#EAEDED] text-[#565959] text-start">
                  <th className="px-4 py-2.5 text-start font-medium">{t('Email', 'البريد الإلكتروني')}</th>
                  <th className="px-4 py-2.5 text-start font-medium">{t('Branches', 'الفروع')}</th>
                  <th className="px-4 py-2.5 text-start font-medium">{t('Status', 'الحالة')}</th>
                  <th className="px-4 py-2.5 text-end font-medium">{t('Actions', 'الإجراءات')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EAEDED]">
                {members.map((member) => {
                  const isEditing = editingEmail === member.email;
                  return (
                    <tr key={member.email} className="hover:bg-[#FAFBFB]">
                      <td className="px-4 py-3 font-mono text-[#0F1111]" dir="ltr">
                        {member.email}
                      </td>
                      <td className="px-4 py-3">
                        {isEditing ? (
                          <div className="flex flex-wrap items-center gap-1.5">
                            {branchChoices.map((code) => {
                              const checked = editBranches.includes(code);
                              return (
                                <button
                                  key={code}
                                  type="button"
                                  onClick={() => setEditBranches((prev) => toggleBranch(prev, code))}
                                  className={`h-6 px-2 text-[11px] font-mono rounded border ${
                                    checked
                                      ? 'bg-[#FFF4E0] border-[#FF9900] text-[#0F1111] font-semibold'
                                      : 'bg-white border-[#D7DDE2] text-[#565959]'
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
                              className="w-24 h-6 px-1.5 text-[11px] font-mono uppercase bg-white border border-[#D7DDE2] rounded"
                              dir="ltr"
                            />
                            <button
                              type="button"
                              disabled={saving}
                              onClick={() => void handleSaveEdit(member)}
                              className="h-6 px-2 rounded bg-[#FF9900] text-[#0F1111] font-semibold inline-flex items-center gap-1"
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
                              className="h-6 px-2 rounded border border-[#D7DDE2] bg-white text-[#565959]"
                            >
                              <X className="w-3 h-3" aria-hidden="true" />
                            </button>
                          </div>
                        ) : member.branches.length > 0 ? (
                          <div className="flex flex-wrap gap-1">
                            {member.branches.map((code) => (
                              <span
                                key={code}
                                className="px-2 py-0.5 rounded bg-[#F3F5F7] border border-[#D7DDE2] font-mono text-[11px] text-[#0F1111]"
                                dir="ltr"
                              >
                                {code}
                              </span>
                            ))}
                          </div>
                        ) : (
                          <span className="text-[#7B8289]">{t('No branches assigned', 'بدون فروع')}</span>
                        )}
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap">
                        <span
                          className={`inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-medium ${
                            member.active
                              ? 'bg-[#E6F4F1] text-[#067D62]'
                              : 'bg-[#FFF3F0] text-[#B12704]'
                          }`}
                        >
                          {member.active ? t('Active', 'مفعّل') : t('Disabled', 'معطّل')}
                        </span>
                      </td>
                      <td className="px-4 py-3">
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
                              className="h-7 px-2 rounded border border-[#D7DDE2] bg-white hover:bg-[#F3F5F7] text-[#0F1111] inline-flex items-center gap-1"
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
                            className="h-7 px-2 rounded border border-[#D7DDE2] bg-white hover:bg-[#F3F5F7] text-[#0F1111] inline-flex items-center gap-1"
                          >
                            {member.active ? (
                              <>
                                <UserX className="w-3 h-3 text-[#B12704]" aria-hidden="true" />
                                <span className="hidden sm:inline">{t('Disable', 'تعطيل')}</span>
                              </>
                            ) : (
                              <>
                                <UserCheck className="w-3 h-3 text-[#067D62]" aria-hidden="true" />
                                <span className="hidden sm:inline">{t('Enable', 'تفعيل')}</span>
                              </>
                            )}
                          </button>
                          <button
                            type="button"
                            disabled={saving}
                            onClick={() => setPendingRemoveEmail(member.email)}
                            title={t('Remove', 'حذف')}
                            className="h-7 w-7 rounded border border-[#D7DDE2] bg-white hover:bg-[#FFF3F0] hover:border-[#F5C2C7] text-[#565959] hover:text-[#B12704] inline-flex items-center justify-center"
                          >
                            <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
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
