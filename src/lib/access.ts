import type { User } from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
} from 'firebase/firestore';
import { normalizeBranchCode } from '../constants';
import { db, handleFirestoreError, OperationType } from './firebase';

export const ADMIN_EMAIL = 'ahmedsalahfarag62@gmail.com';
const BRANCH_CODE_RE = /^[A-Z0-9-]{2,12}$/;
const EMAIL_RE = /^[^/\s@]+@[^/\s@]+\.[^/\s@]+$/;

export interface MemberRecord {
  email: string;
  branches: string[];
  active: boolean;
  createdAt: string;
  updatedAt: string;
}

export type AccessStatus = 'signed_out' | 'unverified' | 'admin' | 'member' | 'no_access';

export interface UserAccessState {
  status: AccessStatus;
  isAdmin: boolean;
  isActive: boolean;
  email: string | null;
  allowedBranches: string[];
}

export function normalizeEmail(raw: string | null | undefined): string {
  return String(raw ?? '').trim().toLowerCase();
}

export function isValidEmail(email: string): boolean {
  const norm = normalizeEmail(email);
  return norm.length >= 3 && norm.length <= 128 && EMAIL_RE.test(norm);
}

export function normalizeMemberBranches(branches: string[]): string[] {
  const out = new Set<string>();
  for (const b of branches) {
    const code = normalizeBranchCode(b);
    if (BRANCH_CODE_RE.test(code)) {
      out.add(code);
      if (out.size >= 50) break;
    }
  }
  return Array.from(out).sort((a, b) => a.localeCompare(b));
}

export function isAdminUser(user: User | null): boolean {
  if (!user || !user.emailVerified || !user.email) return false;
  return normalizeEmail(user.email) === ADMIN_EMAIL;
}

export function canUserAccessBranch(access: UserAccessState, branchCode: string): boolean {
  if (access.isAdmin) return true;
  if (access.status !== 'member' || !access.isActive) return false;
  const target = normalizeBranchCode(branchCode);
  return access.allowedBranches.includes(target);
}

export function createSignedOutAccess(): UserAccessState {
  return {
    status: 'signed_out',
    isAdmin: false,
    isActive: false,
    email: null,
    allowedBranches: [],
  };
}

export async function loadUserAccess(user: User | null): Promise<UserAccessState> {
  if (!user) return createSignedOutAccess();
  const email = normalizeEmail(user.email);
  if (!user.emailVerified || !email || !isValidEmail(email)) {
    return {
      status: 'unverified',
      isAdmin: false,
      isActive: false,
      email: email || null,
      allowedBranches: [],
    };
  }
  if (email === ADMIN_EMAIL) {
    return {
      status: 'admin',
      isAdmin: true,
      isActive: true,
      email,
      allowedBranches: [],
    };
  }

  const path = `members/${email}`;
  try {
    const snap = await getDoc(doc(db, 'members', email));
    if (!snap.exists()) {
      return {
        status: 'no_access',
        isAdmin: false,
        isActive: false,
        email,
        allowedBranches: [],
      };
    }
    const data = snap.data();
    const active = data.active === true;
    const branches = Array.isArray(data.branches)
      ? normalizeMemberBranches(data.branches.filter((x): x is string => typeof x === 'string'))
      : [];
    return {
      status: active ? 'member' : 'no_access',
      isAdmin: false,
      isActive: active,
      email,
      allowedBranches: active ? branches : [],
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

function formatTs(value: unknown): string {
  if (value && typeof (value as { toDate?: () => Date }).toDate === 'function') {
    return (value as { toDate: () => Date }).toDate().toISOString();
  }
  return '';
}

export async function listMembers(): Promise<MemberRecord[]> {
  const path = 'members';
  try {
    const q = query(collection(db, path), limit(100));
    const snap = await getDocs(q);
    const items: MemberRecord[] = [];
    snap.forEach((docSnap) => {
      const d = docSnap.data();
      items.push({
        email: normalizeEmail(typeof d.email === 'string' ? d.email : docSnap.id),
        branches: Array.isArray(d.branches)
          ? normalizeMemberBranches(d.branches.filter((x): x is string => typeof x === 'string'))
          : [],
        active: d.active === true,
        createdAt: formatTs(d.createdAt),
        updatedAt: formatTs(d.updatedAt),
      });
    });
    return items.sort((a, b) => a.email.localeCompare(b.email));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function upsertMember(
  rawEmail: string,
  rawBranches: string[],
  active: boolean,
): Promise<MemberRecord> {
  const email = normalizeEmail(rawEmail);
  if (!isValidEmail(email)) {
    throw new Error('Enter a valid email address.');
  }
  const branches = normalizeMemberBranches(rawBranches);
  const path = `members/${email}`;
  const ref = doc(db, 'members', email);
  try {
    const snap = await getDoc(ref);
    if (!snap.exists()) {
      await setDoc(ref, {
        email,
        branches,
        active: Boolean(active),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(ref, {
        branches,
        active: Boolean(active),
        updatedAt: serverTimestamp(),
      });
    }
    const nowIso = new Date().toISOString();
    return {
      email,
      branches,
      active: Boolean(active),
      createdAt: snap.exists() ? formatTs(snap.data().createdAt) : nowIso,
      updatedAt: nowIso,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function setMemberActive(rawEmail: string, active: boolean): Promise<void> {
  const email = normalizeEmail(rawEmail);
  const path = `members/${email}`;
  try {
    await updateDoc(doc(db, 'members', email), {
      active: Boolean(active),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function removeMember(rawEmail: string): Promise<void> {
  const email = normalizeEmail(rawEmail);
  const path = `members/${email}`;
  try {
    await deleteDoc(doc(db, 'members', email));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}
