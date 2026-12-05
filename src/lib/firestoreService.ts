import {
  addDoc,
  arrayUnion,
  collection,
  deleteDoc,
  doc,
  DocumentReference,
  DocumentSnapshot,
  enableNetwork,
  getDoc,
  getDocFromServer,
  getDocs,
  onSnapshot,
  query,
  QueryConstraint,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { User } from 'firebase/auth';
import {
  db,
  extractVerifiedTokenIdentity,
  handleFirestoreError,
  isAllowedSchoolEmail,
  isAuthorizedTestEmail,
  isFirestoreOfflineError,
  OperationType,
  refreshServerAuthContext,
} from './firebase';
import {
  generateRandomJoinCode,
  isPersonalDomain,
  isTrustedInstitutionalDomain,
  matchSchoolPolicy,
  normalizeSchoolJoinCode,
  sha256Hex,
} from './policyEngine';
import {
  AIPrivilegeRule,
  ArcadeDifficulty,
  ArcadeGameKey,
  Assessment,
  Assignment,
  AttendanceCodeTicket,
  AttendanceRecord,
  AttendanceSession,
  ClassJoinInvite,
  ClassLeaderboardEntry,
  DetectedDomainInstitution,
  DriveFileType,
  DriveFolder,
  DriveFormSubmission,
  DriveNetwork,
  DriveNetworkDiscoveryMode,
  DriveNetworkItem,
  DriveNetworkKeyHash,
  DriveNetworkScope,
  DriveNetworkSubscription,
  DriveResource,
  DriveSavedCopy,
  Enrollment,
  GlobalSchoolResult,
  Gradebook,
  GradebookWorkCategory,
  GradebookWorkColumn,
  GradeRecord,
  GraderPromotion,
  PrivateCampusJoinRequest,
  PrivateNoteCategory,
  School,
  SchoolClass,
  SchoolConnectionRequest,
  SchoolJoinCodeRecord,
  SchoolVerificationMethod,
  SchoolVisibilityMode,
  StudentTodo,
  Subject,
  Submission,
  SystemGovernanceSettings,
  TranscriptRecord,
  TimetableSlot,
  TodoPriority,
  UserProfile,
  UserRole,
  WeekdayCode,
} from '../types/academic';
import type { ClassroomCourse, ClassroomStudent } from './workspace';
import { computeBufferFingerprint, saveBlobToVault } from './hopeDriveVault';
import { todayIso } from './holidays';

export function subscribeCollection<T extends object>(
  collectionName: string,
  constraints: QueryConstraint[],
  onData: (items: T[]) => void,
  onError?: (error: unknown) => void
): () => void {
  const ref = collection(db, collectionName);
  const q = constraints.length > 0 ? query(ref, ...constraints) : ref;
  return onSnapshot(
    q,
    (snapshot) => {
      const items = snapshot.docs.map((d) => ({
        ...(d.data() as T),
        id: d.id,
      }));
      onData(items);
    },
    (error) => {
      console.error(
        `Firestore listener error [${collectionName}]:`,
        error instanceof Error ? error.message : String(error)
      );
      onData([]);
      onError?.(error);
    }
  );
}

export async function createRecord(
  collectionName: string,
  data: Record<string, unknown>,
  customId?: string
): Promise<string> {
  try {
    const payload = {
      ...data,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    if (customId) {
      await setDoc(doc(db, collectionName, customId), payload);
      return customId;
    }
    const created = await addDoc(collection(db, collectionName), payload);
    return created.id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, collectionName);
  }
}

export async function updateRecord(
  collectionName: string,
  id: string,
  data: Record<string, unknown>
): Promise<void> {
  try {
    await updateDoc(doc(db, collectionName, id), {
      ...data,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `${collectionName}/${id}`);
  }
}

export async function deleteRecord(collectionName: string, id: string): Promise<void> {
  try {
    await deleteDoc(doc(db, collectionName, id));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `${collectionName}/${id}`);
  }
}

export async function logAuditEvent(input: {
  actorId: string;
  actorName: string;
  actorRole: UserRole;
  action: string;
  targetCollection: string;
  targetId?: string;
  details: string;
}): Promise<void> {
  try {
    await addDoc(collection(db, 'auditLogs'), {
      ...input,
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, 'auditLogs');
  }
}

export async function logWorkflowRun(input: {
  actorId: string;
  actorName: string;
  actorRole: UserRole;
  workflowKey: string;
  title: string;
  orgDomain?: string;
  status: 'COMPLETED' | 'PARTIAL' | 'FAILED';
  stepsCompleted: number;
  totalSteps: number;
  steps?: Array<{
    label: string;
    status: 'COMPLETED' | 'SKIPPED' | 'FAILED';
    detail?: string;
  }>;
  summary: string;
}): Promise<string> {
  try {
    const created = await addDoc(collection(db, 'workflowRuns'), {
      ...input,
      createdAt: serverTimestamp(),
    });
    return created.id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, 'workflowRuns');
  }
}

const ADMIN_PREFIX_RE = /^(admin|administrator|principal|head|dean|director|registrar|john\.mugabe)([._-]|$)/i;

async function getDocWithOfflineRetry(
  ref: DocumentReference,
  maxAttempts = 3
): Promise<DocumentSnapshot> {
  let lastError: unknown;
  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    try {
      if (attempt > 0) {
        await enableNetwork(db).catch(() => {});
        return await getDocFromServer(ref);
      }
      return await getDoc(ref);
    } catch (error: unknown) {
      lastError = error;
      if (!isFirestoreOfflineError(error) || attempt === maxAttempts - 1) {
        throw error;
      }
      if (typeof navigator !== 'undefined' && navigator.onLine === false) {
        throw error;
      }
      await enableNetwork(db).catch(() => {});
      await new Promise((resolve) => setTimeout(resolve, 550 * (attempt + 1)));
    }
  }
  throw lastError;
}

export async function ensureSchoolUserProfile(authUser: User): Promise<UserProfile> {
  const uid = authUser.uid;
  const email = (authUser.email || '').toLowerCase();
  if (!isAllowedSchoolEmail(email)) {
    throw new Error(`Invalid verified school email: ${email}`);
  }

  await enableNetwork(db).catch(() => {});
  const detected = await extractVerifiedTokenIdentity(authUser);

  let availableSchools: School[] = [];
  try {
    const schoolsSnap = await getDocs(
      query(collection(db, 'schools'), where('status', 'in', ['ACTIVE', 'PARTNER', 'ARCHIVED']))
    );
    availableSchools = schoolsSnap.docs.map((d) => ({ ...(d.data() as School), id: d.id }));
  } catch {
    availableSchools = [];
  }

  let resolvedMatchedSchool = matchSchoolPolicy(detected.orgDomain, availableSchools, undefined, false);
  const personalEmail = isPersonalDomain(detected.orgDomain);
  let detectedInstitution: DetectedDomainInstitution | null = null;

  if (!resolvedMatchedSchool && !personalEmail) {
    try {
      const pendingRaw =
        typeof window !== 'undefined' ? window.sessionStorage.getItem('edupulse_pending_org_hint') : null;
      if (pendingRaw) {
        const parsed = JSON.parse(pendingRaw) as DetectedDomainInstitution;
        if (parsed?.domain && parsed.domain.toLowerCase() === detected.orgDomain.toLowerCase()) {
          detectedInstitution = parsed;
        }
      }
    } catch {
      // Ignore storage errors
    }

    if (!detectedInstitution) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 3500);
      try {
        const res = await fetch('/api/schools/detect-domain', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ email, domain: detected.orgDomain }),
          signal: controller.signal,
        });
        if (res.ok) {
          const json = (await res.json()) as { detected?: DetectedDomainInstitution };
          if (json.detected) {
            detectedInstitution = json.detected;
          }
        }
      } catch {
        // Fallback safely below if server detect-domain is unavailable
      } finally {
        clearTimeout(timer);
      }
    }

    const cleanDomainKey = detected.orgDomain
      .toLowerCase()
      .replace(/[^a-z0-9]/g, '_')
      .replace(/^_+|_+$/g, '')
      .slice(0, 60);
    const paddedKey = cleanDomainKey.length >= 3 ? cleanDomainKey : `${cleanDomainKey}_edu`;
    const autoSchoolId = `sch_org_${paddedKey}`.slice(0, 80);

    try {
      const existingAutoSnap = await getDoc(doc(db, 'schools', autoSchoolId));
      if (existingAutoSnap.exists()) {
        resolvedMatchedSchool = { ...(existingAutoSnap.data() as School), id: existingAutoSnap.id };
      } else {
        const rootLabel = detected.orgDomain.split('.')[0] || 'Institution';
        const fallbackName =
          detectedInstitution?.schoolName ||
          `${rootLabel.replace(/[-_]/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase())} Campus`;
        const fallbackCode =
          detectedInstitution?.code ||
          (rootLabel.replace(/[^a-z0-9]/gi, '').toUpperCase().slice(0, 6) || 'ORG');
        const autoSchoolPayload: Omit<School, 'id'> = {
          name: fallbackName.slice(0, 120),
          code: fallbackCode,
          domain: detected.orgDomain,
          city: detectedInstitution?.city || '',
          country: detectedInstitution?.country || 'Global',
          curriculum: detectedInstitution?.curriculum || 'Institutional Curriculum',
          status: 'PARTNER',
          policyMode: detectedInstitution?.policyMode || 'ORG_WORKSPACE_TIERED',
          visibilityMode: 'PUBLIC_PARTNER',
          verificationMethod: 'DOMAIN_SSO',
          privacyFramework: detectedInstitution?.privacyFramework || 'GLOBAL_STANDARD',
          guardianConsentRequired: detectedInstitution?.guardianConsentRequired ?? true,
          minimumAgeYears: 13,
          allowExternalMessaging: detectedInstitution?.allowExternalMessaging ?? false,
          allowCrossSchoolSharing: detectedInstitution?.allowCrossSchoolSharing ?? true,
          policyAgreementSummary:
            detectedInstitution?.policySummary ||
            `Auto-detected institutional workspace for @${detected.orgDomain} with verified Google/Microsoft domain trust.`,
          policyVersion: '2026.1',
          alwaysActiveOnSignIn: true,
          defaultRoleOnJoin: 'STUDENT',
          allowWorkspaceSync: true,
          allowRestrictedScopes: detectedInstitution?.allowExternalMessaging ?? false,
          allowAiStudio: detectedInstitution?.allowAiStudio ?? true,
          verifiedDomains: detectedInstitution?.verifiedDomains?.length
            ? detectedInstitution.verifiedDomains
            : [detected.orgDomain],
          trustedDomains: detectedInstitution?.trustedDomains?.length
            ? detectedInstitution.trustedDomains
            : [detected.orgDomain],
          trustedSyncEnabled: true,
          autoTrustVerified: true,
          ownershipCategory: detectedInstitution?.ownershipCategory || 'PARTNER',
          ...(typeof detectedInstitution?.latitude === 'number'
            ? { latitude: detectedInstitution.latitude }
            : {}),
          ...(typeof detectedInstitution?.longitude === 'number'
            ? { longitude: detectedInstitution.longitude }
            : {}),
          autoDetected: true,
          createdBy: uid,
        };
        await setDoc(doc(db, 'schools', autoSchoolId), {
          ...autoSchoolPayload,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        resolvedMatchedSchool = { id: autoSchoolId, ...autoSchoolPayload };
      }
    } catch {
      // Non-blocking fallback if school workspace creation is deferred
    }
  }

  const matchedSchool = resolvedMatchedSchool;
  const trustedDomainMatched =
    isTrustedInstitutionalDomain(detected.orgDomain, [
      ...availableSchools,
      ...(matchedSchool ? [matchedSchool] : []),
    ]) || Boolean(detectedInstitution?.trustedDomainEligible);

  const policyStatusReason = matchedSchool
    ? `Always-Active Verified Policy · Matched ${matchedSchool.name} (${detected.accountKind})`
    : `Always-Active Verified Policy · ${detected.accountKind} (${detected.orgDomain})`;

  const authorizedTestUser = await isAuthorizedTestEmail(email);

  const userRef = doc(db, 'users', uid);
  try {
    const existingSnap = await getDocWithOfflineRetry(userRef);
    if (existingSnap.exists()) {
      const existingData = existingSnap.data() as UserProfile;
      const expectedSchoolVerified =
        existingData.schoolAccountVerified ?? (!personalEmail || authorizedTestUser || existingData.role === 'ADMINISTRATOR');
      const needsIdentitySync =
        existingData.authProvider !== detected.authProvider ||
        existingData.accountKind !== detected.accountKind ||
        existingData.orgDomain !== detected.orgDomain ||
        Boolean(existingData.trustedDomainMatched) !== trustedDomainMatched ||
        existingData.schoolAccountVerified === undefined ||
        (!existingData.policyMatchedSchoolId && matchedSchool?.id) ||
        (!existingData.schoolId && matchedSchool?.id);

      if (existingData.role === 'ADMINISTRATOR' || authorizedTestUser) {
        try {
          const adminMarkerRef = doc(db, 'admins', uid);
          const adminMarkerSnap = await getDoc(adminMarkerRef);
          if (!adminMarkerSnap.exists()) {
            await setDoc(adminMarkerRef, {
              uid,
              email,
              grantedBy: uid,
              createdAt: serverTimestamp(),
            });
          }
        } catch {
          // Non-blocking sync; rules also grant primary bootstrap admin access
        }
      }

      if (needsIdentitySync) {
        const patch: Record<string, unknown> = {
          authProvider: detected.authProvider,
          accountKind: detected.accountKind,
          orgDomain: detected.orgDomain,
          trustedDomainMatched,
          externalOrgVerified: !personalEmail,
          schoolAccountVerified: expectedSchoolVerified,
          homeAccountMode: existingData.homeAccountMode ?? (personalEmail && !authorizedTestUser && existingData.role !== 'ADMINISTRATOR'),
          policyStatusReason,
          updatedAt: serverTimestamp(),
        };
        if (matchedSchool?.name) {
          patch.autoDetectedSchoolName = matchedSchool.name;
        }
        if (!existingData.policyMatchedSchoolId && matchedSchool?.id) {
          patch.policyMatchedSchoolId = matchedSchool.id;
        }
        if (!existingData.schoolId && matchedSchool?.id) {
          patch.schoolId = matchedSchool.id;
          patch.schoolName = matchedSchool.name;
        }
        await updateDoc(userRef, patch).catch(() => {});
        return {
          ...existingData,
          authProvider: detected.authProvider,
          accountKind: detected.accountKind,
          orgDomain: detected.orgDomain,
          trustedDomainMatched,
          externalOrgVerified: !personalEmail,
          schoolAccountVerified: expectedSchoolVerified,
          homeAccountMode: existingData.homeAccountMode ?? (personalEmail && !authorizedTestUser && existingData.role !== 'ADMINISTRATOR'),
          autoDetectedSchoolName: existingData.autoDetectedSchoolName || matchedSchool?.name,
          schoolId: existingData.schoolId || matchedSchool?.id,
          schoolName: existingData.schoolName || matchedSchool?.name,
          policyMatchedSchoolId: existingData.policyMatchedSchoolId || matchedSchool?.id,
          policyStatusReason: existingData.policyStatusReason || policyStatusReason,
        };
      }
      return existingData;
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, `users/${uid}`);
  }

  // Check if inter-school governance has not yet been bootstrapped or primary admin is signing in
  let canBootstrapAdmin = authorizedTestUser;
  let governanceExists = false;
  try {
    const govSnap = await getDoc(doc(db, 'systemSettings', 'governance'));
    governanceExists = govSnap.exists();
    if (!governanceExists && ADMIN_PREFIX_RE.test(email.split('@')[0])) {
      canBootstrapAdmin = true;
    }
  } catch {
    // Keep primary test eligibility even if governance check fails
  }

  const displayName =
    authUser.displayName?.trim() ||
    email
      .split('@')[0]
      .replace(/\d+/g, '')
      .split(/[._-]+/)
      .filter(Boolean)
      .map((w) => w[0].toUpperCase() + w.slice(1))
      .join(' ') ||
    'EduPulse Member';

  const defaultPrefs = {
    assignments: true,
    announcements: true,
    grades: true,
    attendance: true,
    calendar: true,
    projects: true,
  };

  if (canBootstrapAdmin) {
    try {
      const batch = writeBatch(db);
      const adminProfile: UserProfile = {
        uid,
        email,
        displayName,
        photoURL: authUser.photoURL || '',
        role: 'ADMINISTRATOR',
        status: 'ACTIVE',
        authProvider: detected.authProvider,
        accountKind: detected.accountKind,
        orgDomain: detected.orgDomain,
        trustedDomainMatched,
        externalOrgVerified: !personalEmail,
        ...(matchedSchool?.name ? { autoDetectedSchoolName: matchedSchool.name } : {}),
        policyMatchedSchoolId: matchedSchool?.id || 'sch_kigali_stem',
        policyStatusReason: `Always-Active Network Governance Admin · ${detected.orgDomain}`,
        schoolId: matchedSchool?.id || 'sch_kigali_stem',
        schoolName: matchedSchool?.name || 'Kigali STEM Academy',
        department: 'Inter-School Leadership',
        schoolAccountVerified: true,
        homeAccountMode: false,
        notifPrefs: defaultPrefs,
      };
      batch.set(userRef, {
        ...adminProfile,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      batch.set(doc(db, 'admins', uid), {
        uid,
        email,
        grantedBy: uid,
        createdAt: serverTimestamp(),
      });
      if (!governanceExists) {
        batch.set(doc(db, 'systemSettings', 'governance'), {
          schoolName: 'EduPulse Inter-School Network',
          domain: 'edupulse.edu',
          attendanceThresholdPct: 85,
          bootstrappedAdminUid: uid,
          updatedBy: uid,
          updatedAt: serverTimestamp(),
        });
      }
      await batch.commit();
      return adminProfile;
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, `users/${uid}`);
    }
  }

  // Verified institutional emails are unlocked; personal emails start in unverified Home mode until linked
  const studentProfile: UserProfile = {
    uid,
    email,
    displayName,
    photoURL: authUser.photoURL || '',
    role: 'STUDENT',
    status: 'ACTIVE',
    authProvider: detected.authProvider,
    accountKind: detected.accountKind,
    orgDomain: detected.orgDomain,
    trustedDomainMatched,
    externalOrgVerified: !personalEmail,
    schoolAccountVerified: !personalEmail,
    homeAccountMode: personalEmail,
    ...(matchedSchool
      ? {
          schoolId: matchedSchool.id,
          schoolName: matchedSchool.name,
          autoDetectedSchoolName: matchedSchool.name,
          policyMatchedSchoolId: matchedSchool.id,
          verificationSource: !personalEmail ? 'DOMAIN_SSO' : 'SELF_SELECTED',
        }
      : {}),
    policyStatusReason,
    studentNumber: `EDU-${new Date().getFullYear()}-${uid.slice(0, 4).toUpperCase()}`,
    notifPrefs: defaultPrefs,
  };

  try {
    await setDoc(userRef, {
      ...studentProfile,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return studentProfile;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `users/${uid}`);
  }
}

export async function seedInitialCampusData(adminUser: UserProfile): Promise<void> {
  try {
    const batch = writeBatch(db);
    const td = todayIso();
    const nextWeek = new Date(Date.now() + 7 * 86400_000).toISOString().slice(0, 10);
    const twoWeeks = new Date(Date.now() + 14 * 86400_000).toISOString().slice(0, 10);

    // Academic Year & Term
    batch.set(doc(db, 'academicYears', 'ay_2026'), {
      name: '2026 Academic Year',
      startDate: '2026-01-12',
      endDate: '2026-11-28',
      isCurrent: true,
      createdBy: adminUser.uid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    batch.set(doc(db, 'terms', 'term_3_2026'), {
      academicYearId: 'ay_2026',
      name: 'Term 3 — Innovation & Finals',
      startDate: '2026-09-07',
      endDate: '2026-11-28',
      status: 'ACTIVE',
      createdBy: adminUser.uid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    // Partner Schools Registry (Inter-School System)
    const partnerSchools = [
      {
        id: 'sch_kigali_stem',
        name: 'Kigali STEM Academy',
        code: 'KSA',
        domain: 'kigalistempulse.edu',
        city: 'Kigali',
        country: 'Rwanda',
        curriculum: 'REB + STEM Honors',
        status: 'ACTIVE',
        policyMode: 'ALWAYS_ACTIVE_FULL',
        visibilityMode: 'PUBLIC_PARTNER',
        verificationMethod: 'DOMAIN_AND_JOIN_CODE',
        privacyFramework: 'RWANDA_DPL',
        guardianConsentRequired: false,
        minimumAgeYears: 13,
        allowExternalMessaging: true,
        allowCrossSchoolSharing: true,
        policyAgreementSummary:
          'All members abide by Rwanda Data Protection Law standards, Socratic AI academic integrity, and audited classroom file sharing.',
        policyVersion: '2026.1',
        alwaysActiveOnSignIn: true,
        defaultRoleOnJoin: 'STUDENT',
        allowWorkspaceSync: true,
        allowRestrictedScopes: true,
        allowAiStudio: true,
        verifiedDomains: ['kigalistempulse.edu', 'edupulse.edu'],
      },
      {
        id: 'sch_rwanda_science',
        name: 'Rwanda Science & Arts High',
        code: 'RSAH',
        domain: 'rsah.edu',
        city: 'Musanze',
        country: 'Rwanda',
        curriculum: 'National Secondary',
        status: 'PARTNER',
        policyMode: 'ORG_WORKSPACE_TIERED',
        visibilityMode: 'PUBLIC_PARTNER',
        verificationMethod: 'DOMAIN_SSO',
        privacyFramework: 'RWANDA_DPL',
        guardianConsentRequired: true,
        minimumAgeYears: 14,
        allowExternalMessaging: true,
        allowCrossSchoolSharing: true,
        policyAgreementSummary:
          'Requires guardian consent for learners under 16 and scopes Workspace Drive sharing to verified partner classrooms.',
        policyVersion: '2026.1',
        alwaysActiveOnSignIn: true,
        defaultRoleOnJoin: 'STUDENT',
        allowWorkspaceSync: true,
        allowRestrictedScopes: true,
        allowAiStudio: true,
        verifiedDomains: ['rsah.edu'],
      },
      {
        id: 'sch_east_africa',
        name: 'East Africa Scholars College',
        code: 'EASC',
        domain: 'easc.edu',
        city: 'Huye',
        country: 'Rwanda',
        curriculum: 'Cambridge & IB Track',
        status: 'PARTNER',
        policyMode: 'RESTRICTED_EXTERNAL_COMMS',
        visibilityMode: 'PRIVATE_PORTAL',
        verificationMethod: 'PRIVATE_JOIN_CODE',
        privacyFramework: 'GDPR_K',
        guardianConsentRequired: true,
        minimumAgeYears: 13,
        allowExternalMessaging: false,
        allowCrossSchoolSharing: false,
        policyAgreementSummary:
          'Private campus portal: external Gmail/Chat scopes are disabled, resources remain inside EASC, and private join codes are required for non-domain members.',
        policyVersion: '2026.1',
        alwaysActiveOnSignIn: true,
        defaultRoleOnJoin: 'STUDENT',
        allowWorkspaceSync: true,
        allowRestrictedScopes: false,
        allowAiStudio: true,
        verifiedDomains: ['easc.edu'],
      },
    ];
    for (const sch of partnerSchools) {
      batch.set(doc(db, 'schools', sch.id), {
        ...sch,
        createdBy: adminUser.uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }

    // Subjects
    const subjects = [
      { id: 'subj_math', code: 'MTH-201', name: 'Mathematics & Calculus', department: 'STEM' },
      { id: 'subj_bio', code: 'BIO-202', name: 'Biology & Life Sciences', department: 'Sciences' },
      { id: 'subj_cs', code: 'CSC-204', name: 'Computer Science & Robotics', department: 'Technology' },
    ];
    for (const s of subjects) {
      batch.set(doc(db, 'subjects', s.id), {
        ...s,
        description: `EduPulse Inter-School ${s.name} shared curriculum`,
        createdBy: adminUser.uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }

    // Classes across Partner Schools
    const classes = [
      { id: 'cls_s2_math', name: 'S2 Mathematics A', gradeLevel: 'S2', schoolId: 'sch_kigali_stem', schoolName: 'Kigali STEM Academy', subjectId: 'subj_math', subjectName: 'Mathematics & Calculus', room: 'Room 204', schedule: 'Mon / Wed / Fri · 08:30 AM' },
      { id: 'cls_s2_bio', name: 'S2 Biology Lab', gradeLevel: 'S2', schoolId: 'sch_rwanda_science', schoolName: 'Rwanda Science & Arts High', subjectId: 'subj_bio', subjectName: 'Biology & Life Sciences', room: 'Science Lab 1', schedule: 'Tue / Thu · 10:15 AM' },
      { id: 'cls_s3_cs', name: 'S3 Robotics & Coding', gradeLevel: 'S3', schoolId: 'sch_east_africa', schoolName: 'East Africa Scholars College', subjectId: 'subj_cs', subjectName: 'Computer Science & Robotics', room: 'Computer Lab 2', schedule: 'Wed / Fri · 02:00 PM' },
    ];
    const seedDomain = (adminUser.orgDomain || adminUser.email.split('@')[1] || 'edupulse.edu').trim().toLowerCase();
    for (const c of classes) {
      batch.set(doc(db, 'classes', c.id), {
        ...c,
        orgDomain: seedDomain,
        allowedDomains: [seedDomain],
        visibilityScope: 'DOMAIN_AND_JOIN_CODE',
        invitedStudentIds: [],
        teacherId: adminUser.uid,
        teacherName: adminUser.displayName,
        status: 'ACTIVE',
        createdBy: adminUser.uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }

    // Starter Assignment
    batch.set(doc(db, 'assignments', 'asg_osmosis_lab'), {
      classId: 'cls_s2_bio',
      className: 'S2 Biology Lab',
      teacherId: adminUser.uid,
      teacherName: adminUser.displayName,
      title: 'Cellular Osmosis Lab Report',
      description: 'Record potato strip mass changes across NaCl concentrations, graph percentage change, and write a concise scientific conclusion.',
      dueDate: nextWeek,
      maxScore: 100,
      aiAssisted: false,
      published: true,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    // Starter Digital Library Resources
    const books = [
      { id: 'book_bio_text', title: 'Rwanda Secondary Biology Companion', author: 'EduPulse Science Faculty', category: 'Biology', resourceType: 'DIGITAL_TEXTBOOK', totalCopies: 25, availableCopies: 24, description: 'Core cellular biology, vascular transport, and genetics textbook.', summaryMarkdown: 'Covers cellular respiration, membrane transport, osmosis, and plant vascular systems.' },
      { id: 'book_math_guide', title: 'Foundations of Algebra & Problem Solving', author: 'Dr. E. Habimana', category: 'Mathematics', resourceType: 'PDF_GUIDE', totalCopies: 40, availableCopies: 38, description: 'Worked step-by-step exercises for S1-S3 mathematics mastery.', summaryMarkdown: 'Quadratic systems, linear modeling, and geometric proofs.' },
      { id: 'book_arduino_intro', title: 'Embedded Systems & Arduino Starter Manual', author: 'Inter-School Robotics Mentors', category: 'Technology', resourceType: 'PHYSICAL_BOOK', totalCopies: 12, availableCopies: 10, description: 'Hands-on sensor wiring and microcontroller logic.', summaryMarkdown: 'Digital/analog pins, moisture sensors, and serial debugging.' },
    ];
    for (const b of books) {
      batch.set(doc(db, 'books', b.id), {
        ...b,
        createdBy: adminUser.uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }

    // Lab Equipment
    const equip = [
      { id: 'eq_microscope', code: 'EQ-101', name: 'Compound Microscopes', category: 'Biology', condition: 'Excellent', totalUnits: 12, availableUnits: 10 },
      { id: 'eq_circuit', code: 'EQ-102', name: 'Arduino & Circuit Kits', category: 'Electronics', condition: 'Good', totalUnits: 15, availableUnits: 12 },
      { id: 'eq_cylinders', code: 'EQ-103', name: 'Graduated Measuring Cylinders', category: 'Chemistry', condition: 'Good', totalUnits: 20, availableUnits: 18 },
      { id: 'eq_thermo', code: 'EQ-104', name: 'Digital Thermometers', category: 'Physics', condition: 'Good', totalUnits: 10, availableUnits: 9 },
    ];
    for (const e of equip) {
      batch.set(doc(db, 'labEquipment', e.id), {
        ...e,
        createdBy: adminUser.uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }

    // Clubs
    const clubs = [
      { id: 'club_coding', name: 'Coding & AI Society', description: 'Web development, algorithms, and school innovation software.', schedule: 'Every Wednesday · 3:30 PM', presidentName: 'Student Lead', supervisorName: adminUser.displayName, status: 'Recruiting', openRoles: ['Frontend Developer', 'UI Designer'] },
      { id: 'club_robotics', name: 'Robotics & Hardware Club', description: 'Microcontrollers, environmental sensors, and engineering builds.', schedule: 'Every Thursday · 3:30 PM', presidentName: 'Student Lead', supervisorName: adminUser.displayName, status: 'Recruiting', openRoles: ['Hardware Lead', 'Testing Engineer'] },
      { id: 'club_science', name: 'Science & Sustainability Club', description: 'Water conservation, biology labs, and annual science exhibition.', schedule: 'Every Friday · 2:00 PM', presidentName: 'Student Lead', supervisorName: adminUser.displayName, status: 'Active', openRoles: ['Research Coordinator'] },
    ];
    for (const cl of clubs) {
      batch.set(doc(db, 'clubs', cl.id), {
        ...cl,
        createdBy: adminUser.uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }

    // Events & Announcements
    batch.set(doc(db, 'events', 'ev_science_expo'), {
      title: 'Annual EduPulse Inter-School Science & Innovation Expo',
      category: 'Academics',
      date: twoWeeks,
      time: '09:00 AM',
      location: 'Kigali Convention Hub / Partner Campuses',
      description: 'Students across partner schools showcase STEM research, robotics builds, and software prototypes.',
      organizer: 'EduPulse Inter-School STEM Council',
      capacity: 120,
      authorId: adminUser.uid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    batch.set(doc(db, 'events', 'ev_lab_safety'), {
      title: 'Term 3 Laboratory Safety Briefing',
      category: 'Urgent',
      date: td,
      time: '01:00 PM',
      location: 'Science Lab 1',
      description: 'Mandatory briefing before booking microscopes, scalpels, or chemical apparatus.',
      organizer: 'Laboratory Office',
      capacity: 60,
      authorId: adminUser.uid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    batch.set(doc(db, 'announcements', 'ann_welcome_term3'), {
      title: 'Welcome to EduPulse — Inter-School Term 3 Launch',
      message: 'Partner school students and educators now have unified access to Assessment Studio, AI Command Studio, SmartAttend QR, StudyFlow, Digital Library, Lab Bookings, EduPulse Drive LCMS, and the multi-layer Academic Calendar.',
      audience: 'everyone',
      priority: 'Normal',
      authorId: adminUser.uid,
      authorName: adminUser.displayName,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    // Starter EduPulse Drive LCMS Folders & Resources
    batch.set(doc(db, 'driveFolders', 'fld_s2_bio'), {
      name: 'S2 Biology — Osmosis & Cell Transport',
      classId: 'cls_s2_bio',
      className: 'S2 Biology Lab',
      subject: 'Biology & Life Sciences',
      term: 'Term 3',
      visibility: 'CLASS',
      description: 'Lab worksheets, observation tables, and grading rubrics for Cellular Osmosis.',
      ownerId: adminUser.uid,
      ownerName: adminUser.displayName,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    batch.set(doc(db, 'driveFolders', 'fld_s2_math'), {
      name: 'S2 Mathematics — Calculus & Problem Sets',
      classId: 'cls_s2_math',
      className: 'S2 Mathematics A',
      subject: 'Mathematics & Calculus',
      term: 'Term 3',
      visibility: 'CLASS',
      description: 'Worked derivative examples, practice quizzes, and mastery answer keys.',
      ownerId: adminUser.uid,
      ownerName: adminUser.displayName,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    const sampleCsvData = [
      'Bench,Student Group,Station ID,Solution Molarity (M),Initial Mass (g),Final Mass (g),Delta Mass (%)',
      'Bench A1,Group Alpha,MIC-01,0.0M Distilled,4.20,4.85,+15.5%',
      'Bench A2,Group Beta,MIC-02,0.2M NaCl,4.15,4.42,+6.5%',
      'Bench B1,Group Gamma,MIC-03,0.4M NaCl,4.30,4.25,-1.2%',
      'Bench B2,Group Delta,MIC-04,0.6M NaCl,4.18,3.78,-9.6%',
      'Bench C1,Group Epsilon,MIC-05,0.8M NaCl,4.22,3.62,-14.2%',
      'Bench C2,Group Zeta,MIC-06,1.0M NaCl,4.10,3.38,-17.6%',
    ].join('\n');

    const sampleFormJson = JSON.stringify(
      {
        title: 'S2 Biology — Cellular Osmosis Pre-Lab Check-In',
        description:
          'Complete all safety & hypothesis fields before entering Science Lab 1. Responses are saved to Firestore and your Hope Drive Vault.',
        questions: [
          {
            id: 'q_direction',
            title: 'In a hypotonic solution (0.0M distilled water), net water movement into a plant cell is:',
            type: 'choice',
            options: [
              'Into the cell, increasing turgor pressure',
              'Out of the cell, causing plasmolysis',
              'Zero net movement in both directions',
            ],
            required: true,
            correctAnswer: 'Into the cell, increasing turgor pressure',
            points: 2,
          },
          {
            id: 'q_safety',
            title: 'Which lab safety steps must be verified before slicing potato cores? (Select all)',
            type: 'checkbox',
            options: [
              'Safety goggles worn over eyes',
              'Cut away from hands on a flat cork board',
              'Label every beaker with molarity concentration',
            ],
            required: true,
            points: 1,
          },
          {
            id: 'q_hypothesis',
            title: 'Write your predicted isotonic NaCl concentration (in mol/L) and reasoning:',
            type: 'text',
            options: [],
            required: true,
            points: 2,
          },
        ],
      },
      null,
      2
    );

    const sampleHtmlNotes = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <style>
    body { font-family: system-ui, -apple-system, sans-serif; color: #0f172a; background: #f8fafc; margin: 0; padding: 24px; line-height: 1.6; }
    .card { max-width: 720px; margin: 0 auto; background: #ffffff; border: 1px solid #e2e8f0; border-radius: 16px; padding: 24px; }
    h1 { font-size: 20px; margin: 0 0 8px; color: #1e3a8a; }
    .badge { display: inline-block; background: #eff6ff; color: #1d4ed8; border: 1px solid #bfdbfe; border-radius: 6px; padding: 2px 8px; font-size: 12px; font-weight: 600; }
    table { width: 100%; border-collapse: collapse; margin-top: 16px; font-size: 13px; }
    th, td { border: 1px solid #e2e8f0; padding: 10px 12px; text-align: left; }
    th { background: #f1f5f9; font-weight: 600; }
  </style>
</head>
<body>
  <div class="card">
    <span class="badge">Interactive Biology Reference</span>
    <h1>Membrane Transport &amp; Tonicity Reference Sheet</h1>
    <p>Compare how plant and animal cells respond across hypotonic, isotonic, and hypertonic extracellular environments.</p>
    <table>
      <thead>
        <tr><th>Solution State</th><th>Water Potential Outside</th><th>Plant Cell Response</th><th>Animal Cell Response</th></tr>
      </thead>
      <tbody>
        <tr><td>Hypotonic</td><td>Higher than cytoplasm</td><td>Turgid (cell wall resists lysis)</td><td>Swells / may lyse</td></tr>
        <tr><td>Isotonic</td><td>Equal to cytoplasm</td><td>Flaccid (dynamic equilibrium)</td><td>Normal biconcave shape</td></tr>
        <tr><td>Hypertonic</td><td>Lower than cytoplasm</td><td>Plasmolysis (membrane shrinks)</td><td>Crenation (shrivels)</td></tr>
      </tbody>
    </table>
  </div>
</body>
</html>`;

    const driveResources = [
      {
        id: 'res_osmosis_pdf',
        folderId: 'fld_s2_bio',
        classId: 'cls_s2_bio',
        className: 'S2 Biology Lab',
        title: 'Osmosis Lab Protocol & Safety Checklist.pdf',
        fileType: 'PDF',
        mimeType: 'application/pdf',
        sizeLabel: '1.4 MB',
        summaryNotes:
          '# S2 Biology — Osmosis & Cell Transport Lab Protocol\n\n## 1. Purpose\nDetermine the water potential and isotonic sucrose/NaCl point of potato tuber tissue by measuring percentage mass change.\n\n## 2. Apparatus & Reagents\n- Cork borer (5 mm diameter), scalpel, ruler, and absorbent paper towel\n- Analytical balance (+/- 0.01 g)\n- Six labeled test tubes containing 0.0M, 0.2M, 0.4M, 0.6M, 0.8M, and 1.0M NaCl solutions\n\n## 3. Procedure\n1. Cut six uniform potato cylinders to 30 mm length and blot dry gently.\n2. Record initial mass (M1) in the S2 Biology Lab Bench Roster sheet.\n3. Submerge one cylinder in each NaCl concentration for 30 minutes.\n4. Remove, blot surface moisture, and record final mass (M2).\n5. Compute % mass change = ((M2 - M1) / M1) x 100 and plot against molarity.\n\n## 4. Safety Checklist\n- Always slice on the cork board away from fingers.\n- Wear eye protection and clean balances immediately after weighing.',
        visibility: 'CLASS',
      },
      {
        id: 'res_calculus_doc',
        folderId: 'fld_s2_math',
        classId: 'cls_s2_math',
        className: 'S2 Mathematics A',
        title: 'Term 3 Calculus Differentiation Rubric.docx',
        fileType: 'DOC',
        mimeType: 'text/markdown',
        url: `data:text/plain;charset=utf-8,${encodeURIComponent('# Term 3 Calculus Differentiation Rubric\n\n## Overview\nStep-by-step scoring criteria for chain rule, product rule, quotient rule, and related-rates word problems.\n\n## Criterion 1: Derivative Rule Selection (4 pts)\nCorrectly identifies composite u(x), product f(x)g(x), or implicit relation before differentiating.\n\n## Criterion 2: Algebraic Execution (4 pts)\nShows clean intermediate steps, accurate signs, and factored final expressions.\n\n## Criterion 3: Units & Physical Interpretation (2 pts)\nStates positive/negative rate sign and correct units in context.')}`,
        sizeLabel: '420 KB',
        summaryNotes:
          '# Term 3 Calculus Differentiation Rubric\n\n## Overview\nStep-by-step scoring criteria for chain rule, product rule, quotient rule, and related-rates word problems.\n\n## Criterion 1: Derivative Rule Selection (4 pts)\nCorrectly identifies composite u(x), product f(x)g(x), or implicit relation before differentiating.\n\n## Criterion 2: Algebraic Execution (4 pts)\nShows clean intermediate steps, accurate signs, and factored final expressions.\n\n## Criterion 3: Units & Physical Interpretation (2 pts)\nStates positive/negative rate sign and correct units in context.',
        visibility: 'CLASS',
      },
      {
        id: 'res_lab_roster_csv',
        folderId: 'fld_s2_bio',
        classId: 'cls_s2_bio',
        className: 'S2 Biology Lab',
        title: 'S2 Biology Lab Bench Roster.csv',
        fileType: 'CSV',
        mimeType: 'text/csv',
        url: `data:text/csv;charset=utf-8,${encodeURIComponent(sampleCsvData)}`,
        sizeLabel: '86 KB',
        summaryNotes: sampleCsvData,
        visibility: 'SCHOOL',
      },
      {
        id: 'res_biology_quiz_form',
        folderId: 'fld_s2_bio',
        classId: 'cls_s2_bio',
        className: 'S2 Biology Lab',
        title: 'S2 Biology Pre-Lab Check-In.form.json',
        fileType: 'CODE',
        mimeType: 'application/json',
        url: `data:application/json;charset=utf-8,${encodeURIComponent(sampleFormJson)}`,
        sizeLabel: '4 KB',
        summaryNotes: sampleFormJson,
        visibility: 'CLASS',
      },
      {
        id: 'res_cell_transport_html',
        folderId: 'fld_s2_bio',
        classId: 'cls_s2_bio',
        className: 'S2 Biology Lab',
        title: 'Membrane Transport & Tonicity Interactive Guide.html',
        fileType: 'HTML',
        mimeType: 'text/html',
        sizeLabel: '6 KB',
        summaryNotes: sampleHtmlNotes,
        visibility: 'SCHOOL',
      },
    ];
    for (const r of driveResources) {
      batch.set(doc(db, 'driveResources', r.id), {
        ...r,
        ownerId: adminUser.uid,
        ownerName: adminUser.displayName,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }

    // Starter Class Chat Message
    batch.set(doc(db, 'classMessages', 'msg_welcome_bio'), {
      channelId: 'cls_s2_bio',
      classId: 'cls_s2_bio',
      channelName: 'S2 Biology Lab',
      senderId: adminUser.uid,
      senderName: adminUser.displayName,
      senderRole: adminUser.role,
      text: 'Welcome to Term 3 S2 Biology Lab! Please review the Osmosis Lab Protocol PDF in EduPulse Drive before our practical session.',
      attachmentResourceId: 'res_osmosis_pdf',
      attachmentTitle: 'Osmosis Lab Protocol & Safety Checklist.pdf',
      attachmentFileType: 'PDF',
      createdAt: serverTimestamp(),
    });

    // Starter Hope Drive Network Manager Channels (Discoverable + Key-Joinable)
    const bioNetKey = 'KSA-BIO-2026';
    const mathNetKey = 'MTH-NET-2026';
    const [bioNetHash, mathNetHash] = await Promise.all([sha256Hex(bioNetKey), sha256Hex(mathNetKey)]);

    batch.set(doc(db, 'driveNetworks', 'net_kigali_bio'), {
      name: 'Kigali STEM Biology & Osmosis Study Network',
      description: 'Departmental lab protocols, practical observation sheets, and student revision summaries for S2–S3 Biology.',
      department: 'Biology & Life Sciences',
      subject: 'Biology & Life Sciences',
      schoolId: 'sch_kigali_stem',
      schoolName: 'Kigali STEM Academy',
      networkScope: 'DEPARTMENT',
      discoveryMode: 'DISCOVERABLE',
      allowCrossSchool: true,
      keyPreview: 'KSA-••••-2026',
      keyHash: bioNetHash,
      folderIds: ['fld_s2_bio'],
      resourceCount: 2,
      status: 'ACTIVE',
      ownerId: adminUser.uid,
      ownerName: adminUser.displayName,
      ownerRole: adminUser.role,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    batch.set(doc(db, 'driveNetworkKeyHashes', bioNetHash), {
      networkId: 'net_kigali_bio',
      networkName: 'Kigali STEM Biology & Osmosis Study Network',
      department: 'Biology & Life Sciences',
      subject: 'Biology & Life Sciences',
      schoolId: 'sch_kigali_stem',
      schoolName: 'Kigali STEM Academy',
      discoveryMode: 'DISCOVERABLE',
      allowCrossSchool: true,
      active: true,
      ownerId: adminUser.uid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    batch.set(doc(db, 'driveNetworks', 'net_kigali_bio', 'items', 'item_bio_osmosis_notes'), {
      networkId: 'net_kigali_bio',
      folderLabel: 'S2 Biology — Osmosis & Cell Transport',
      linkedFolderId: 'fld_s2_bio',
      linkedResourceId: 'res_osmosis_pdf',
      title: 'Osmosis Lab Protocol & Revision Guide.md',
      fileType: 'CODE',
      mimeType: 'text/markdown',
      sizeBytes: 2480,
      sizeLabel: '2.4 KB',
      summaryNotes: '# Cellular Osmosis & Turgor Pressure\n\n## Core Principle\nWater moves across a selectively permeable membrane from high water potential (hypotonic) to low water potential (hypertonic).\n\n## Practical Steps\n1. Cut 5 uniform potato cylinders (30 mm each).\n2. Record initial mass (g) before placing in 0.0M, 0.2M, 0.4M, 0.6M, and 1.0M NaCl.\n3. Blot dry after 30 minutes and calculate percentage change in mass.',
      aiTags: ['osmosis', 'biology', 'lab-notes'],
      authorId: adminUser.uid,
      authorName: adminUser.displayName,
      authorRole: adminUser.role,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    batch.set(doc(db, 'driveNetworks', 'net_kigali_bio', 'items', 'item_bio_bench_csv'), {
      networkId: 'net_kigali_bio',
      folderLabel: 'Practical Datasets',
      linkedFolderId: 'fld_s2_bio',
      linkedResourceId: 'res_lab_roster_csv',
      title: 'Osmosis Sample Concentration Results.csv',
      fileType: 'CSV',
      mimeType: 'text/csv',
      url: 'https://edupulse.edu/resources/s2-bio-bench-roster',
      sizeBytes: 640,
      sizeLabel: '1 KB',
      summaryNotes: 'NaCl_Molarity,Initial_Mass_g,Final_Mass_g,Percent_Change\n0.0M,2.40,2.78,+15.8%\n0.2M,2.42,2.56,+5.8%\n0.4M,2.39,2.38,-0.4%\n0.6M,2.41,2.15,-10.8%\n1.0M,2.40,1.94,-19.2%',
      aiTags: ['dataset', 'csv', 'practical'],
      authorId: adminUser.uid,
      authorName: adminUser.displayName,
      authorRole: adminUser.role,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    batch.set(doc(db, 'driveNetworks', 'net_stem_calculus'), {
      name: 'Inter-School Calculus & Past Papers Feed',
      description: 'Cross-campus calculus formula sheets, differentiation rubrics, and worked past-paper solutions.',
      department: 'Mathematics & Calculus',
      subject: 'Mathematics',
      schoolId: 'sch_kigali_stem',
      schoolName: 'Kigali STEM Academy',
      networkScope: 'CROSS_SCHOOL',
      discoveryMode: 'DISCOVERABLE',
      allowCrossSchool: true,
      keyPreview: 'MTH-••••-2026',
      keyHash: mathNetHash,
      folderIds: ['fld_s2_math'],
      resourceCount: 1,
      status: 'ACTIVE',
      ownerId: adminUser.uid,
      ownerName: adminUser.displayName,
      ownerRole: adminUser.role,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    batch.set(doc(db, 'driveNetworkKeyHashes', mathNetHash), {
      networkId: 'net_stem_calculus',
      networkName: 'Inter-School Calculus & Past Papers Feed',
      department: 'Mathematics & Calculus',
      subject: 'Mathematics',
      schoolId: 'sch_kigali_stem',
      schoolName: 'Kigali STEM Academy',
      discoveryMode: 'DISCOVERABLE',
      allowCrossSchool: true,
      active: true,
      ownerId: adminUser.uid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    batch.set(doc(db, 'driveNetworks', 'net_stem_calculus', 'items', 'item_math_diff_rubric'), {
      networkId: 'net_stem_calculus',
      folderLabel: 'S2 Mathematics — Calculus & Problem Sets',
      linkedFolderId: 'fld_s2_math',
      linkedResourceId: 'res_calculus_doc',
      title: 'Differentiation Rules & Worked Examples.md',
      fileType: 'CODE',
      mimeType: 'text/markdown',
      url: 'https://edupulse.edu/resources/calculus-rubric',
      sizeBytes: 1850,
      sizeLabel: '1.8 KB',
      summaryNotes: '# Term 3 Calculus Quick Reference\n\n## Power, Product & Chain Rules\n- Power Rule: d/dx [x^n] = n * x^(n-1)\n- Product Rule: d/dx [u*v] = u\'v + uv\'\n- Chain Rule: d/dx [f(g(x))] = f\'(g(x)) * g\'(x)\n\n## Practice Problem\nDifferentiate y = (3x^2 + 1)^4 and evaluate at x = 1.',
      aiTags: ['calculus', 'formulas', 'past-papers'],
      authorId: adminUser.uid,
      authorName: adminUser.displayName,
      authorRole: adminUser.role,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'seedInitialCampusData');
  }
}

export async function connectToSchoolWithPolicy(
  user: UserProfile,
  school: School,
  acknowledgePolicy: boolean,
  verificationSource: 'DOMAIN_SSO' | 'PRIVATE_JOIN_CODE' | 'SELF_SELECTED' = 'SELF_SELECTED'
): Promise<void> {
  if (!acknowledgePolicy) {
    throw new Error('Please acknowledge the organization privacy and AI usage policy before connecting.');
  }
  const nowIso = new Date().toISOString();
  await updateRecord('users', user.uid, {
    schoolId: school.id,
    schoolName: school.name,
    policyMatchedSchoolId: school.id,
    verificationSource,
    policyAcknowledgedSchoolId: school.id,
    policyAcknowledgedVersion: school.policyVersion || '2026.1',
    policyAcknowledgedAt: nowIso,
    policyStatusReason: `${verificationSource === 'PRIVATE_JOIN_CODE' ? 'Private Join Code' : 'Verified Policy'} · Connected to ${school.name}`,
    schoolAccountVerified: true,
  });
  void refreshServerAuthContext();
  await logAuditEvent({
    actorId: user.uid,
    actorName: user.displayName,
    actorRole: user.role,
    action: 'SCHOOL_POLICY_CONNECT',
    targetCollection: 'schools',
    targetId: school.id,
    details: `${user.email} connected to ${school.name} via ${verificationSource} and acknowledged policy v${school.policyVersion || '2026.1'}`,
  });
}

export async function lookupSchoolJoinCode(rawCode: string): Promise<{
  codeHash: string;
  record: SchoolJoinCodeRecord;
  school: School | null;
}> {
  const normalized = normalizeSchoolJoinCode(rawCode);
  if (normalized.length < 6) {
    throw new Error('Enter a valid private school join code (at least 6 characters).');
  }
  const codeHash = await sha256Hex(normalized);
  const codeRef = doc(db, 'schoolJoinCodes', codeHash);
  const snap = await getDoc(codeRef);
  if (!snap.exists()) {
    throw new Error('No active private school matches this join code. Confirm the exact code with your campus administrator.');
  }
  const record = { ...(snap.data() as SchoolJoinCodeRecord), id: snap.id };
  if (!record.active) {
    throw new Error('This private join code has been deactivated or rotated by an administrator.');
  }
  let school: School | null = null;
  try {
    const schSnap = await getDoc(doc(db, 'schools', record.schoolId));
    if (schSnap.exists()) {
      school = { ...(schSnap.data() as School), id: schSnap.id };
    }
  } catch {
    school = null;
  }
  return { codeHash, record, school };
}

export async function verifyAndJoinSchoolByCode(
  user: UserProfile,
  rawCode: string,
  acknowledgePolicy: boolean
): Promise<{ schoolName: string; schoolId: string; privacyFramework: string }> {
  if (!acknowledgePolicy) {
    throw new Error('You must agree to the campus privacy and safety policy before joining.');
  }
  const { record, school } = await lookupSchoolJoinCode(rawCode);
  const targetSchool: School = school || {
    id: record.schoolId,
    name: record.schoolName,
    code: 'PVT',
    status: 'PARTNER',
    policyVersion: record.policyVersion || '2026.1',
    privacyFramework: record.privacyFramework || 'GLOBAL_STANDARD',
    createdBy: record.createdBy,
  };
  await connectToSchoolWithPolicy(user, targetSchool, true, 'PRIVATE_JOIN_CODE');
  return {
    schoolName: targetSchool.name,
    schoolId: targetSchool.id,
    privacyFramework: record.privacyFramework || targetSchool.privacyFramework || 'GLOBAL_STANDARD',
  };
}

export async function upsertSchoolJoinCode(
  adminUser: UserProfile,
  school: School,
  input: {
    customCode?: string;
    defaultRoleOnJoin: 'STUDENT' | 'TEACHER';
    active: boolean;
  }
): Promise<{ joinCode: string; codeHash: string }> {
  const rawCode = input.customCode?.trim()
    ? normalizeSchoolJoinCode(input.customCode)
    : generateRandomJoinCode(school.code);
  if (rawCode.length < 6 || rawCode.length > 32) {
    throw new Error('Private join code must be between 6 and 32 alphanumeric/hyphen characters.');
  }
  const codeHash = await sha256Hex(rawCode);
  const secretRef = doc(db, 'schoolSecrets', school.id);
  const prevSecret = await getDoc(secretRef);
  const prevHash = prevSecret.exists() ? (prevSecret.data() as { codeHash?: string }).codeHash : undefined;

  const batch = writeBatch(db);
  if (prevHash && prevHash !== codeHash) {
    batch.delete(doc(db, 'schoolJoinCodes', prevHash));
  }

  batch.set(secretRef, {
    schoolId: school.id,
    schoolName: school.name,
    joinCode: rawCode,
    codeHash,
    defaultRoleOnJoin: input.defaultRoleOnJoin,
    active: input.active,
    usesCount: prevSecret.exists() ? Number((prevSecret.data() as { usesCount?: number }).usesCount || 0) : 0,
    updatedBy: adminUser.uid,
    createdAt: prevSecret.exists() ? (prevSecret.data() as { createdAt?: unknown }).createdAt || serverTimestamp() : serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  batch.set(doc(db, 'schoolJoinCodes', codeHash), {
    schoolId: school.id,
    schoolName: school.name,
    codePreview: `${rawCode.slice(0, 4)}••••${rawCode.slice(-2)}`,
    defaultRoleOnJoin: input.defaultRoleOnJoin,
    active: input.active,
    privacyFramework: school.privacyFramework || 'GLOBAL_STANDARD',
    guardianConsentRequired: Boolean(school.guardianConsentRequired),
    allowAiStudio: school.allowAiStudio !== false,
    allowWorkspaceSync: school.allowWorkspaceSync !== false,
    allowExternalMessaging: school.allowExternalMessaging !== false,
    policyAgreementSummary:
      (school.policyAgreementSummary || `${school.name} verified campus membership policy.`).slice(0, 1500),
    policyVersion: school.policyVersion || '2026.1',
    createdBy: adminUser.uid,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  await batch.commit();
  await logAuditEvent({
    actorId: adminUser.uid,
    actorName: adminUser.displayName,
    actorRole: adminUser.role,
    action: 'UPSERT_PRIVATE_JOIN_CODE',
    targetCollection: 'schoolSecrets',
    targetId: school.id,
    details: `${input.active ? 'Issued/updated' : 'Deactivated'} private join code for ${school.name}`,
  });
  return { joinCode: rawCode, codeHash };
}

export async function submitSchoolConnectionRequest(
  user: UserProfile,
  input: {
    schoolName: string;
    country: string;
    city: string;
    domain?: string;
    institutionType?: string;
    externalSource?: 'OPENALEX' | 'HIPOLABS' | 'GOOGLE_PLACES' | 'OPENSTREETMAP' | 'CURATED_DIRECTORY' | 'EDUPULSE_PARTNER' | 'MANUAL';
    externalId?: string;
    requestedVisibilityMode: SchoolVisibilityMode;
    verificationMethod: SchoolVerificationMethod;
    privacyFramework: string;
    guardianConsentRequired: boolean;
    allowAiStudio: boolean;
    allowExternalMessaging: boolean;
    allowCrossSchoolSharing: boolean;
    defaultRoleOnJoin: 'STUDENT' | 'TEACHER';
    policyAgreementText?: string;
    policyAcknowledged: boolean;
    rationale: string;
    contactEmail?: string;
    outreachMethod?: 'GMAIL_API' | 'MAILTO_DRAFT' | 'COPIED_INVITE' | 'NONE';
    outreachSubject?: string;
    outreachSentAt?: string;
  }
): Promise<string> {
  if (!input.policyAcknowledged) {
    throw new Error('You must confirm the institution policy agreement before submitting.');
  }
  const cleanContactEmail = (input.contactEmail || '').trim().toLowerCase().slice(0, 120);
  const cleanOutreachSubject = (input.outreachSubject || '').trim().slice(0, 160);
  const cleanOutreachSentAt = (input.outreachSentAt || '').trim().slice(0, 60);
  const id = await createRecord('schoolConnectionRequests', {
    schoolName: input.schoolName.trim().slice(0, 140),
    country: (input.country || 'Global').trim().slice(0, 80),
    city: (input.city || '').trim().slice(0, 80),
    domain: (input.domain || '').trim().toLowerCase().slice(0, 120),
    institutionType: (input.institutionType || 'school').trim().slice(0, 60),
    externalSource: input.externalSource || 'MANUAL',
    externalId: (input.externalId || '').trim().slice(0, 160),
    requestedVisibilityMode: input.requestedVisibilityMode,
    verificationMethod: input.verificationMethod,
    privacyFramework: input.privacyFramework.trim().slice(0, 80) || 'GLOBAL_STANDARD',
    guardianConsentRequired: Boolean(input.guardianConsentRequired),
    allowAiStudio: Boolean(input.allowAiStudio),
    allowExternalMessaging: Boolean(input.allowExternalMessaging),
    allowCrossSchoolSharing: Boolean(input.allowCrossSchoolSharing),
    defaultRoleOnJoin: input.defaultRoleOnJoin,
    policyAgreementText: (input.policyAgreementText || '').trim().slice(0, 1500),
    policyAcknowledged: true,
    requesterUid: user.uid,
    requesterName: user.displayName.slice(0, 120),
    requesterEmail: user.email.toLowerCase(),
    requesterRole: user.role,
    rationale: input.rationale.trim().slice(0, 1000),
    ...(cleanContactEmail ? { contactEmail: cleanContactEmail } : {}),
    outreachMethod: input.outreachMethod || 'NONE',
    ...(cleanOutreachSubject ? { outreachSubject: cleanOutreachSubject } : {}),
    ...(cleanOutreachSentAt ? { outreachSentAt: cleanOutreachSentAt } : {}),
    status: 'PENDING',
  });
  await logAuditEvent({
    actorId: user.uid,
    actorName: user.displayName,
    actorRole: user.role,
    action: 'SUBMIT_SCHOOL_CONNECTION_REQUEST',
    targetCollection: 'schoolConnectionRequests',
    targetId: id,
    details: `Requested partnership with ${input.schoolName} (${input.country}) under ${input.privacyFramework}${
      input.outreachMethod && input.outreachMethod !== 'NONE' ? ` · outreach: ${input.outreachMethod}` : ''
    }`,
  });
  return id;
}

export async function recordSchoolConnectionOutreach(
  user: UserProfile,
  requestId: string,
  schoolName: string,
  input: {
    contactEmail: string;
    outreachMethod: 'GMAIL_API' | 'MAILTO_DRAFT' | 'COPIED_INVITE' | 'NONE';
    outreachSubject: string;
    outreachSentAt: string;
  }
): Promise<void> {
  await updateRecord('schoolConnectionRequests', requestId, {
    contactEmail: input.contactEmail.trim().toLowerCase().slice(0, 120),
    outreachMethod: input.outreachMethod,
    outreachSubject: input.outreachSubject.trim().slice(0, 160),
    outreachSentAt: input.outreachSentAt.trim().slice(0, 60),
  });
  await logAuditEvent({
    actorId: user.uid,
    actorName: user.displayName,
    actorRole: user.role,
    action: 'RECORD_PARTNERSHIP_OUTREACH',
    targetCollection: 'schoolConnectionRequests',
    targetId: requestId,
    details: `Sent ${input.outreachMethod} partnership invitation for ${schoolName} to ${input.contactEmail}`,
  });
}

export async function approveSchoolConnectionRequest(
  adminUser: UserProfile,
  req: SchoolConnectionRequest,
  options?: {
    issuePrivateJoinCode?: boolean;
    customLogoUrl?: string;
    reviewNotes?: string;
  }
): Promise<{ schoolId: string; joinCode?: string }> {
  const cleanCode =
    req.schoolName
      .replace(/[^a-zA-Z0-9\s]/g, '')
      .split(/\s+/)
      .filter(Boolean)
      .map((w) => w[0])
      .join('')
      .toUpperCase()
      .slice(0, 6) || 'SCH';
  const schoolId = `sch_${Date.now().toString(36)}`;
  const policyMode = !req.allowExternalMessaging
    ? 'RESTRICTED_EXTERNAL_COMMS'
    : 'ORG_WORKSPACE_TIERED';

  const newSchool: School = {
    id: schoolId,
    name: req.schoolName.slice(0, 120),
    code: `${cleanCode}${Math.floor(10 + Math.random() * 89)}`.slice(0, 12),
    domain: req.domain || '',
    city: req.city || '',
    country: req.country || 'Global',
    curriculum: req.institutionType || 'Partner Institution',
    status: 'PARTNER',
    policyMode,
    visibilityMode: req.requestedVisibilityMode,
    verificationMethod: req.verificationMethod,
    privacyFramework: req.privacyFramework,
    guardianConsentRequired: req.guardianConsentRequired,
    minimumAgeYears: req.guardianConsentRequired ? 13 : 16,
    allowExternalMessaging: req.allowExternalMessaging,
    allowCrossSchoolSharing: req.allowCrossSchoolSharing,
    policyAgreementSummary:
      req.policyAgreementText ||
      `${req.schoolName} follows ${req.privacyFramework} compliance and EduPulse safety standards.`,
    policyVersion: '2026.1',
    alwaysActiveOnSignIn: true,
    defaultRoleOnJoin: req.defaultRoleOnJoin,
    allowWorkspaceSync: true,
    allowRestrictedScopes: req.allowExternalMessaging,
    allowAiStudio: req.allowAiStudio,
    verifiedDomains: req.domain ? [req.domain] : [],
    logoUrl: options?.customLogoUrl || '',
    createdBy: adminUser.uid,
  };

  await createRecord(
    'schools',
    {
      name: newSchool.name,
      code: newSchool.code,
      domain: newSchool.domain,
      city: newSchool.city,
      country: newSchool.country,
      curriculum: newSchool.curriculum,
      status: newSchool.status,
      policyMode: newSchool.policyMode,
      visibilityMode: newSchool.visibilityMode,
      verificationMethod: newSchool.verificationMethod,
      privacyFramework: newSchool.privacyFramework,
      guardianConsentRequired: newSchool.guardianConsentRequired,
      minimumAgeYears: newSchool.minimumAgeYears,
      allowExternalMessaging: newSchool.allowExternalMessaging,
      allowCrossSchoolSharing: newSchool.allowCrossSchoolSharing,
      policyAgreementSummary: newSchool.policyAgreementSummary,
      policyVersion: newSchool.policyVersion,
      alwaysActiveOnSignIn: true,
      defaultRoleOnJoin: newSchool.defaultRoleOnJoin,
      allowWorkspaceSync: true,
      allowRestrictedScopes: newSchool.allowRestrictedScopes,
      allowAiStudio: newSchool.allowAiStudio,
      verifiedDomains: newSchool.verifiedDomains,
      logoUrl: newSchool.logoUrl || '',
      createdBy: adminUser.uid,
    },
    schoolId
  );

  let issuedCode: string | undefined;
  if (
    options?.issuePrivateJoinCode ||
    req.verificationMethod === 'PRIVATE_JOIN_CODE' ||
    req.verificationMethod === 'DOMAIN_AND_JOIN_CODE'
  ) {
    const res = await upsertSchoolJoinCode(adminUser, newSchool, {
      defaultRoleOnJoin: req.defaultRoleOnJoin,
      active: true,
    });
    issuedCode = res.joinCode;
  }

  await updateRecord('schoolConnectionRequests', req.id, {
    status: 'APPROVED',
    reviewedBy: adminUser.uid,
    reviewNotes: (options?.reviewNotes || `Onboarded as ${newSchool.visibilityMode}`).slice(0, 500),
  });

  await logAuditEvent({
    actorId: adminUser.uid,
    actorName: adminUser.displayName,
    actorRole: adminUser.role,
    action: 'APPROVE_SCHOOL_CONNECTION',
    targetCollection: 'schools',
    targetId: schoolId,
    details: `Approved & onboarded ${newSchool.name} (${newSchool.visibilityMode}, ${newSchool.verificationMethod})`,
  });

  return { schoolId, joinCode: issuedCode };
}

export async function resolveEmailPrivilegeId(email: string): Promise<string> {
  return sha256Hex(email.trim().toLowerCase());
}

export async function upsertAIPrivilege(
  adminUser: UserProfile,
  input: Omit<AIPrivilegeRule, 'id' | 'updatedBy' | 'createdAt' | 'updatedAt'>
): Promise<string> {
  const cleanEmail = input.email.trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
    throw new Error('Enter a valid email address for AI Studio priority rules.');
  }
  const id = await resolveEmailPrivilegeId(cleanEmail);
  const ref = doc(db, 'aiPrivileges', id);
  const existing = await getDoc(ref);
  await setDoc(ref, {
    email: cleanEmail,
    priorityTier: input.priorityTier,
    thinkingTier: input.thinkingTier,
    maxRequestsPerMinute: Math.max(0, Math.min(120, Math.round(input.maxRequestsPerMinute))),
    allowTutor: Boolean(input.allowTutor),
    allowDiagramSvg: Boolean(input.allowDiagramSvg),
    allowTeacherAssistant: Boolean(input.allowTeacherAssistant),
    allowQuizBuilder: Boolean(input.allowQuizBuilder),
    allowDocExport: Boolean(input.allowDocExport),
    notes: (input.notes || '').trim().slice(0, 400),
    updatedBy: adminUser.uid,
    createdAt: existing.exists()
      ? (existing.data() as { createdAt?: unknown }).createdAt || serverTimestamp()
      : serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  await logAuditEvent({
    actorId: adminUser.uid,
    actorName: adminUser.displayName,
    actorRole: adminUser.role,
    action: 'UPSERT_AI_PRIVILEGE',
    targetCollection: 'aiPrivileges',
    targetId: id,
    details: `Set ${cleanEmail} -> ${input.priorityTier} (${input.thinkingTier}, ${input.maxRequestsPerMinute} req/min)`,
  });
  return id;
}

export async function upsertArcadeScore(
  user: UserProfile,
  input: {
    gameKey: ArcadeGameKey;
    difficulty?: ArcadeDifficulty;
    score: number;
    streak: number;
    moves?: number;
  }
): Promise<void> {
  const scoreId = `${input.gameKey}_${user.uid}`;
  const ref = doc(db, 'arcadeScores', scoreId);
  try {
    const existingSnap = await getDoc(ref);
    const prev = existingSnap.exists()
      ? (existingSnap.data() as { bestScore?: number; bestStreak?: number; bestMoves?: number; roundsPlayed?: number })
      : null;
    const nextBestScore = Math.max(prev?.bestScore || 0, Math.max(0, Math.round(input.score)));
    const nextBestStreak = Math.max(prev?.bestStreak || 0, Math.max(0, Math.round(input.streak)));
    const nextRounds = Math.min(1000000, (prev?.roundsPlayed || 0) + 1);
    const payload: Record<string, unknown> = {
      uid: user.uid,
      displayName: user.displayName.slice(0, 120),
      schoolId: user.schoolId || '',
      schoolName: user.schoolName || '',
      gameKey: input.gameKey,
      difficulty: input.difficulty || 'STANDARD',
      bestScore: nextBestScore,
      bestStreak: nextBestStreak,
      roundsPlayed: nextRounds,
      updatedAt: serverTimestamp(),
    };
    if (typeof input.moves === 'number' && input.moves > 0) {
      payload.bestMoves = prev?.bestMoves && prev.bestMoves > 0 ? Math.min(prev.bestMoves, input.moves) : input.moves;
    } else if (prev?.bestMoves) {
      payload.bestMoves = prev.bestMoves;
    }
    await setDoc(ref, payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `arcadeScores/${scoreId}`);
  }
}

export async function upsertGovernanceSettings(
  adminUser: UserProfile,
  updates: Partial<SystemGovernanceSettings>
): Promise<SystemGovernanceSettings> {
  const ref = doc(db, 'systemSettings', 'governance');
  try {
    const snap = await getDoc(ref);
    const prev = snap.exists() ? (snap.data() as Record<string, unknown>) : {};
    const cleanAllowedDomains = Array.isArray(updates.microsoftAllowedDomains)
      ? updates.microsoftAllowedDomains
          .map((d) => d.trim().toLowerCase())
          .filter(Boolean)
          .slice(0, 20)
      : Array.isArray(prev.microsoftAllowedDomains)
      ? (prev.microsoftAllowedDomains as string[])
      : [];

    const payload: Record<string, unknown> = {
      schoolName: (updates.schoolName ?? (prev.schoolName as string) ?? 'EduPulse Inter-School Network').slice(0, 120),
      domain: (updates.domain ?? (prev.domain as string) ?? 'edupulse.edu').slice(0, 80),
      attendanceThresholdPct:
        typeof updates.attendanceThresholdPct === 'number'
          ? updates.attendanceThresholdPct
          : typeof prev.attendanceThresholdPct === 'number'
          ? prev.attendanceThresholdPct
          : 75,
      aiStudioDirectives: (
        updates.aiStudioDirectives ??
        (prev.aiStudioDirectives as string) ??
        ''
      ).slice(0, 2000),
      ...(prev.bootstrappedAdminUid
        ? { bootstrappedAdminUid: String(prev.bootstrappedAdminUid) }
        : updates.bootstrappedAdminUid
        ? { bootstrappedAdminUid: updates.bootstrappedAdminUid }
        : {}),
      microsoftTenantId: (
        updates.microsoftTenantId ??
        (prev.microsoftTenantId as string) ??
        ''
      ).slice(0, 120),
      microsoftMultiTenant:
        typeof updates.microsoftMultiTenant === 'boolean'
          ? updates.microsoftMultiTenant
          : typeof prev.microsoftMultiTenant === 'boolean'
          ? prev.microsoftMultiTenant
          : true,
      microsoftAllowedDomains: cleanAllowedDomains,
      lastOAuthAuditAt: (
        updates.lastOAuthAuditAt ??
        (prev.lastOAuthAuditAt as string) ??
        ''
      ).slice(0, 60),
      updatedBy: adminUser.uid,
      updatedAt: serverTimestamp(),
    };

    await setDoc(ref, payload);
    return payload as unknown as SystemGovernanceSettings;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'systemSettings/governance');
  }
}

export function generateSixDigitVerificationCode(): string {
  const arr = new Uint32Array(1);
  if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
    crypto.getRandomValues(arr);
  } else {
    arr[0] = Math.floor(Math.random() * 1_000_000);
  }
  return String(arr[0] % 1_000_000).padStart(6, '0');
}

export async function submitPrivateCampusJoinRequest(
  user: UserProfile,
  input: {
    schoolId: string;
    schoolName: string;
    applicantEmail: string;
    requestedRole: 'STUDENT' | 'TEACHER';
    rationale: string;
  }
): Promise<string> {
  const cleanEmail = input.applicantEmail.trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
    throw new Error('Enter a valid Gmail or institutional email address for verification.');
  }
  const cleanSchoolName = input.schoolName.trim().slice(0, 140);
  if (cleanSchoolName.length < 2) {
    throw new Error('Select or enter the private campus name you want to join.');
  }
  const cleanSchoolId = (input.schoolId || 'CUSTOM_CAMPUS').replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 128);
  const id = await createRecord('privateCampusJoinRequests', {
    schoolId: cleanSchoolId,
    schoolName: cleanSchoolName,
    applicantUid: user.uid,
    applicantName: user.displayName.slice(0, 120),
    applicantEmail: cleanEmail.slice(0, 200),
    requestedRole: input.requestedRole,
    rationale: input.rationale.trim().slice(0, 600),
    status: 'PENDING_ADMIN_OTP',
  });
  await logAuditEvent({
    actorId: user.uid,
    actorName: user.displayName,
    actorRole: user.role,
    action: 'REQUEST_PRIVATE_CAMPUS_OTP',
    targetCollection: 'privateCampusJoinRequests',
    targetId: id,
    details: `${cleanEmail} requested Gmail verification to join private campus ${cleanSchoolName}`,
  });
  return id;
}

export async function adminRecordPrivateCampusOtpSent(
  adminUser: UserProfile,
  req: PrivateCampusJoinRequest,
  rawOtpCode: string
): Promise<void> {
  const otpCodeHash = await sha256Hex(rawOtpCode.trim());
  const now = new Date();
  const expires = new Date(now.getTime() + 30 * 60 * 1000);
  await updateRecord('privateCampusJoinRequests', req.id, {
    status: 'OTP_SENT',
    otpCodeHash,
    otpExpiresAt: expires.toISOString(),
    otpAttemptCount: 0,
    otpSentBy: adminUser.uid,
    otpSentAt: now.toISOString(),
    reviewNotes: `6-digit Gmail OTP emailed to ${req.applicantEmail} (valid 30 minutes).`.slice(0, 500),
  });
  await logAuditEvent({
    actorId: adminUser.uid,
    actorName: adminUser.displayName,
    actorRole: adminUser.role,
    action: 'SEND_PRIVATE_CAMPUS_GMAIL_OTP',
    targetCollection: 'privateCampusJoinRequests',
    targetId: req.id,
    details: `Dispatched Gmail verification OTP to ${req.applicantEmail} for ${req.schoolName}`,
  });
}

export async function verifyApplicantPrivateCampusOtp(
  user: UserProfile,
  req: PrivateCampusJoinRequest,
  enteredOtp: string
): Promise<void> {
  const cleanOtp = enteredOtp.replace(/\s+/g, '').trim();
  if (!/^\d{6}$/.test(cleanOtp)) {
    throw new Error('Enter the 6-digit numeric verification code from your Gmail inbox.');
  }
  if (req.status !== 'OTP_SENT' || !req.otpCodeHash) {
    throw new Error('Wait for the campus administrator to email your 6-digit verification code first.');
  }
  const attempts = Number(req.otpAttemptCount || 0);
  if (attempts >= 5) {
    throw new Error('Maximum verification attempts reached. Ask your campus admin to send a fresh Gmail OTP.');
  }
  if (req.otpExpiresAt && Date.now() > Date.parse(req.otpExpiresAt)) {
    throw new Error('This verification code has expired (30-minute limit). Ask your campus admin to resend a fresh OTP.');
  }
  const enteredHash = await sha256Hex(cleanOtp);
  if (enteredHash !== req.otpCodeHash) {
    const nextAttempts = attempts + 1;
    await updateRecord('privateCampusJoinRequests', req.id, {
      status: 'OTP_SENT',
      otpAttemptCount: nextAttempts,
    });
    const remaining = Math.max(0, 5 - nextAttempts);
    throw new Error(`Incorrect verification code. ${remaining} attempt(s) remaining.`);
  }

  const verifiedAt = new Date().toISOString();
  await updateRecord('privateCampusJoinRequests', req.id, {
    status: 'GMAIL_VERIFIED',
    otpAttemptCount: attempts + 1,
    gmailVerifiedAt: verifiedAt,
  });
  await logAuditEvent({
    actorId: user.uid,
    actorName: user.displayName,
    actorRole: user.role,
    action: 'VERIFY_PRIVATE_CAMPUS_GMAIL_OTP',
    targetCollection: 'privateCampusJoinRequests',
    targetId: req.id,
    details: `${user.email} verified Gmail OTP for private campus ${req.schoolName}`,
  });
}

export async function adminMarkPrivateCampusCodeSent(
  adminUser: UserProfile,
  req: PrivateCampusJoinRequest,
  schoolName: string
): Promise<void> {
  await updateRecord('privateCampusJoinRequests', req.id, {
    status: 'CONNECT_CODE_SENT',
    connectCodeSentBy: adminUser.uid,
    connectCodeSentAt: new Date().toISOString(),
    reviewNotes: `Private campus Connect Code emailed via Gmail to verified address ${req.applicantEmail}.`.slice(0, 500),
  });
  await logAuditEvent({
    actorId: adminUser.uid,
    actorName: adminUser.displayName,
    actorRole: adminUser.role,
    action: 'SEND_PRIVATE_CAMPUS_CONNECT_CODE',
    targetCollection: 'privateCampusJoinRequests',
    targetId: req.id,
    details: `Sent Private Campus Connect Code for ${schoolName} to Gmail-verified ${req.applicantEmail}`,
  });
}

export async function markPrivateCampusJoinRequestJoined(
  reqId: string
): Promise<void> {
  await updateRecord('privateCampusJoinRequests', reqId, {
    status: 'JOINED',
  });
}

// =============================================================================
// Hope Drive — Network Manager Service Layer
// =============================================================================

export function normalizeNetworkKey(raw: string): string {
  return normalizeSchoolJoinCode(raw);
}

export function formatNetworkKeyPreview(rawKey: string): string {
  const clean = normalizeNetworkKey(rawKey);
  if (clean.length <= 8) return clean;
  const parts = clean.split('-');
  if (parts.length >= 3) {
    return `${parts[0]}-••••-${parts[parts.length - 1]}`.slice(0, 24);
  }
  return `${clean.slice(0, 4)}••••${clean.slice(-4)}`.slice(0, 24);
}

export function generateDriveNetworkKey(prefix = 'NET'): string {
  return generateRandomJoinCode(prefix);
}

export function subscribeDriveNetworkItems(
  networkId: string,
  onData: (items: DriveNetworkItem[]) => void
): () => void {
  const itemsRef = collection(db, 'driveNetworks', networkId, 'items');
  return onSnapshot(
    itemsRef,
    (snapshot) => {
      const items = snapshot.docs.map((d) => ({
        ...(d.data() as DriveNetworkItem),
        id: d.id,
      }));
      onData(items);
    },
    (error) => {
      handleFirestoreError(error, OperationType.LIST, `driveNetworks/${networkId}/items`);
    }
  );
}

export async function createDriveNetwork(
  user: UserProfile,
  input: {
    name: string;
    description: string;
    department: string;
    subject: string;
    schoolId: string;
    schoolName: string;
    networkScope: DriveNetworkScope;
    discoveryMode: DriveNetworkDiscoveryMode;
    allowCrossSchool: boolean;
    customKey?: string;
    linkedFolders?: Array<{ folder: DriveFolder; resources: DriveResource[] }>;
  }
): Promise<{ networkId: string; rawKey: string }> {
  const cleanName = input.name.trim().slice(0, 140);
  if (cleanName.length < 2) {
    throw new Error('Network name must be at least 2 characters.');
  }
  const rawKey = input.customKey
    ? normalizeNetworkKey(input.customKey)
    : generateDriveNetworkKey(input.department || input.subject || 'NET');
  if (rawKey.length < 6) {
    throw new Error('Network key must be at least 6 alphanumeric characters.');
  }
  const keyHash = await sha256Hex(rawKey);
  const existingKeySnap = await getDoc(doc(db, 'driveNetworkKeyHashes', keyHash));
  if (existingKeySnap.exists()) {
    throw new Error('This network key is already assigned to another channel. Generate or enter a unique key.');
  }

  const networkRef = doc(collection(db, 'driveNetworks'));
  const networkId = networkRef.id;
  const linked = input.linkedFolders || [];
  const folderIds = linked.map((l) => l.folder.id).slice(0, 40);
  const shareableResources: Array<{ folderName: string; res: DriveResource }> = [];
  linked.forEach(({ folder, resources }) => {
    resources
      .filter((r) => r.visibility !== 'STAFF')
      .forEach((res) => shareableResources.push({ folderName: folder.name, res }));
  });

  const batch = writeBatch(db);
  const cleanDept = (input.department || 'General Studies').trim().slice(0, 80);
  const cleanSubj = (input.subject || cleanDept).trim().slice(0, 80);
  const cleanSchoolId = (input.schoolId || user.schoolId || 'sch_kigali_stem').slice(0, 128);
  const cleanSchoolName = (input.schoolName || user.schoolName || 'EduPulse Campus').slice(0, 120);

  batch.set(networkRef, {
    name: cleanName,
    description: input.description.trim().slice(0, 800),
    department: cleanDept,
    subject: cleanSubj,
    schoolId: cleanSchoolId,
    schoolName: cleanSchoolName,
    networkScope: input.networkScope,
    discoveryMode: input.discoveryMode,
    allowCrossSchool: input.allowCrossSchool,
    keyPreview: formatNetworkKeyPreview(rawKey),
    keyHash,
    folderIds,
    resourceCount: shareableResources.length,
    status: 'ACTIVE',
    ownerId: user.uid,
    ownerName: user.displayName.slice(0, 120),
    ownerRole: user.role,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  batch.set(doc(db, 'driveNetworkKeyHashes', keyHash), {
    networkId,
    networkName: cleanName,
    department: cleanDept,
    subject: cleanSubj,
    schoolId: cleanSchoolId,
    schoolName: cleanSchoolName,
    discoveryMode: input.discoveryMode,
    allowCrossSchool: input.allowCrossSchool,
    active: true,
    ownerId: user.uid,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  shareableResources.slice(0, 200).forEach(({ folderName, res }) => {
    const itemRef = doc(collection(db, 'driveNetworks', networkId, 'items'));
    const itemPayload: Record<string, unknown> = {
      networkId,
      folderLabel: folderName.slice(0, 120),
      linkedFolderId: res.folderId.slice(0, 128),
      linkedResourceId: res.id.slice(0, 128),
      title: res.title.slice(0, 160),
      fileType: res.fileType,
      sizeLabel: (res.sizeLabel || '120 KB').slice(0, 40),
      authorId: user.uid,
      authorName: user.displayName.slice(0, 120),
      authorRole: user.role,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    if (res.mimeType) itemPayload.mimeType = res.mimeType.slice(0, 140);
    if (res.url) itemPayload.url = res.url.slice(0, 260000);
    if (res.driveFileId) itemPayload.driveFileId = res.driveFileId.slice(0, 160);
    if (res.localBlobKey) itemPayload.localBlobKey = res.localBlobKey.slice(0, 160);
    if (res.contentHash) itemPayload.contentHash = res.contentHash.slice(0, 80);
    if (typeof res.sizeBytes === 'number') itemPayload.sizeBytes = res.sizeBytes;
    if (res.summaryNotes) itemPayload.summaryNotes = res.summaryNotes.slice(0, 5000);
    if (res.aiTags && res.aiTags.length > 0) itemPayload.aiTags = res.aiTags.slice(0, 12);
    batch.set(itemRef, itemPayload);
  });

  try {
    await batch.commit();
    await logAuditEvent({
      actorId: user.uid,
      actorName: user.displayName,
      actorRole: user.role,
      action: 'CREATE_DRIVE_NETWORK',
      targetCollection: 'driveNetworks',
      targetId: networkId,
      details: `Created Hope Drive network "${cleanName}" (${input.discoveryMode})`,
    });
    return { networkId, rawKey };
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, 'driveNetworks');
  }
}

export async function updateDriveNetworkMeta(
  network: DriveNetwork,
  updates: Partial<
    Pick<
      DriveNetwork,
      'name' | 'description' | 'department' | 'subject' | 'networkScope' | 'discoveryMode' | 'allowCrossSchool' | 'status'
    >
  >
): Promise<void> {
  const nextName = (updates.name ?? network.name).trim().slice(0, 140);
  const nextDept = (updates.department ?? network.department).trim().slice(0, 80);
  const nextSubj = (updates.subject ?? network.subject).trim().slice(0, 80);
  const nextDiscovery = updates.discoveryMode ?? network.discoveryMode;
  const nextCross = updates.allowCrossSchool ?? network.allowCrossSchool;
  const nextStatus = updates.status ?? network.status;

  const batch = writeBatch(db);
  batch.update(doc(db, 'driveNetworks', network.id), {
    name: nextName,
    description: (updates.description ?? network.description).trim().slice(0, 800),
    department: nextDept,
    subject: nextSubj,
    networkScope: updates.networkScope ?? network.networkScope,
    discoveryMode: nextDiscovery,
    allowCrossSchool: nextCross,
    status: nextStatus,
    updatedAt: serverTimestamp(),
  });
  batch.update(doc(db, 'driveNetworkKeyHashes', network.keyHash), {
    networkName: nextName,
    department: nextDept,
    subject: nextSubj,
    discoveryMode: nextDiscovery,
    allowCrossSchool: nextCross,
    active: nextStatus === 'ACTIVE',
    updatedAt: serverTimestamp(),
  });
  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `driveNetworks/${network.id}`);
  }
}

export async function rotateDriveNetworkKey(
  user: UserProfile,
  network: DriveNetwork,
  customKey?: string
): Promise<string> {
  const rawKey = customKey
    ? normalizeNetworkKey(customKey)
    : generateDriveNetworkKey(network.department || 'NET');
  if (rawKey.length < 6) {
    throw new Error('New network key must be at least 6 characters.');
  }
  const newHash = await sha256Hex(rawKey);
  if (newHash === network.keyHash) {
    throw new Error('Choose or generate a different network key.');
  }
  const collisionSnap = await getDoc(doc(db, 'driveNetworkKeyHashes', newHash));
  if (collisionSnap.exists()) {
    throw new Error('That key is already in use by another network.');
  }

  const batch = writeBatch(db);
  batch.delete(doc(db, 'driveNetworkKeyHashes', network.keyHash));
  batch.set(doc(db, 'driveNetworkKeyHashes', newHash), {
    networkId: network.id,
    networkName: network.name,
    department: network.department,
    subject: network.subject,
    schoolId: network.schoolId,
    schoolName: network.schoolName,
    discoveryMode: network.discoveryMode,
    allowCrossSchool: network.allowCrossSchool,
    active: network.status === 'ACTIVE',
    ownerId: network.ownerId,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  batch.update(doc(db, 'driveNetworks', network.id), {
    keyHash: newHash,
    keyPreview: formatNetworkKeyPreview(rawKey),
    updatedAt: serverTimestamp(),
  });

  try {
    await batch.commit();
    await logAuditEvent({
      actorId: user.uid,
      actorName: user.displayName,
      actorRole: user.role,
      action: 'ROTATE_DRIVE_NETWORK_KEY',
      targetCollection: 'driveNetworks',
      targetId: network.id,
      details: `Rotated network key for "${network.name}"`,
    });
    return rawKey;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `driveNetworks/${network.id}`);
  }
}

export async function deleteDriveNetwork(network: DriveNetwork): Promise<void> {
  try {
    const itemsSnap = await getDocs(collection(db, 'driveNetworks', network.id, 'items'));
    const batch = writeBatch(db);
    itemsSnap.docs.forEach((d) => batch.delete(d.ref));
    batch.delete(doc(db, 'driveNetworkKeyHashes', network.keyHash));
    batch.delete(doc(db, 'driveNetworks', network.id));
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `driveNetworks/${network.id}`);
  }
}

export async function lookupAndSubscribeNetworkByKey(
  user: UserProfile,
  rawKey: string,
  userAllowsCrossSchool = true
): Promise<DriveNetwork> {
  const cleanKey = normalizeNetworkKey(rawKey);
  if (cleanKey.length < 4) {
    throw new Error('Enter a valid network key (e.g., KSA-BIO-2026).');
  }
  const keyHash = await sha256Hex(cleanKey);
  const keyRef = doc(db, 'driveNetworkKeyHashes', keyHash);
  let keyData: DriveNetworkKeyHash | null = null;
  try {
    const keySnap = await getDoc(keyRef);
    if (keySnap.exists()) {
      keyData = { ...(keySnap.data() as DriveNetworkKeyHash), id: keySnap.id };
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, `driveNetworkKeyHashes/${keyHash}`);
  }

  if (!keyData || !keyData.active) {
    throw new Error('No active Hope Drive network matches that key. Check with your teacher, admin, or student lead.');
  }

  if (
    (!keyData.allowCrossSchool || !userAllowsCrossSchool) &&
    keyData.schoolId &&
    user.schoolId &&
    keyData.schoolId !== user.schoolId &&
    user.role !== 'ADMINISTRATOR'
  ) {
    throw new Error(
      `This network is restricted to ${keyData.schoolName}. Cross-school network sharing is disabled by campus policy.`
    );
  }

  const subId = `${keyData.networkId}_${user.uid}`;
  const subRef = doc(db, 'driveNetworkSubscriptions', subId);
  const safeSubscriberName = (user.displayName || user.email || 'EduPulse Member').trim().slice(0, 120);
  const safeNetworkName = ((keyData.networkName || 'Study Network').trim().length >= 2
    ? keyData.networkName.trim()
    : 'Study Network'
  ).slice(0, 140);
  try {
    const netRef = doc(db, 'driveNetworks', keyData.networkId);
    const netSnap = await getDoc(netRef);
    if (!netSnap.exists()) {
      throw new Error('This network channel is no longer available.');
    }
    const existingSubSnap = await getDoc(subRef).catch(() => null);
    if (existingSubSnap && existingSubSnap.exists()) {
      await updateDoc(subRef, {
        networkName: safeNetworkName,
        schoolId: (keyData.schoolId || '').slice(0, 128),
        schoolName: (keyData.schoolName || 'EduPulse Campus').slice(0, 120),
        department: (keyData.department || 'General').slice(0, 80),
        joinedVia: 'KEY',
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(subRef, {
        networkId: keyData.networkId,
        networkName: safeNetworkName,
        schoolId: (keyData.schoolId || '').slice(0, 128),
        schoolName: (keyData.schoolName || 'EduPulse Campus').slice(0, 120),
        department: (keyData.department || 'General').slice(0, 80),
        joinedVia: 'KEY',
        pinnedOffline: false,
        subscriberId: user.uid,
        subscriberName: safeSubscriberName,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    await logAuditEvent({
      actorId: user.uid,
      actorName: user.displayName,
      actorRole: user.role,
      action: 'SUBSCRIBE_DRIVE_NETWORK_KEY',
      targetCollection: 'driveNetworkSubscriptions',
      targetId: subId,
      details: `Subscribed via key to network "${keyData.networkName}"`,
    });
    if (netSnap.exists()) {
      return { ...(netSnap.data() as DriveNetwork), id: netSnap.id };
    }
    return {
      id: keyData.networkId,
      name: keyData.networkName,
      description: '',
      department: keyData.department,
      subject: keyData.subject,
      schoolId: keyData.schoolId,
      schoolName: keyData.schoolName,
      networkScope: 'DEPARTMENT',
      discoveryMode: keyData.discoveryMode,
      allowCrossSchool: keyData.allowCrossSchool,
      keyPreview: formatNetworkKeyPreview(cleanKey),
      keyHash,
      status: 'ACTIVE',
      ownerId: keyData.ownerId,
      ownerName: 'Publisher',
      ownerRole: 'TEACHER',
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `driveNetworkSubscriptions/${subId}`);
  }
}

export async function subscribeNetworkFromDirectory(
  user: UserProfile,
  network: DriveNetwork,
  userAllowsCrossSchool = true
): Promise<void> {
  if (
    (!network.allowCrossSchool || !userAllowsCrossSchool) &&
    network.schoolId &&
    user.schoolId &&
    network.schoolId !== user.schoolId &&
    user.role !== 'ADMINISTRATOR'
  ) {
    throw new Error(
      `Access to "${network.name}" is scoped exclusively to ${network.schoolName} by campus policy.`
    );
  }
  const subId = `${network.id}_${user.uid}`;
  const subRef = doc(db, 'driveNetworkSubscriptions', subId);
  const safeSubscriberName = (user.displayName || user.email || 'EduPulse Member').trim().slice(0, 120);
  const safeNetworkName = ((network.name || 'Study Network').trim().length >= 2
    ? network.name.trim()
    : 'Study Network'
  ).slice(0, 140);
  try {
    const netSnap = await getDoc(doc(db, 'driveNetworks', network.id));
    if (!netSnap.exists()) {
      throw new Error(`Channel "${safeNetworkName}" no longer exists in Firestore.`);
    }
    const existingSubSnap = await getDoc(subRef).catch(() => null);
    if (existingSubSnap && existingSubSnap.exists()) {
      await updateDoc(subRef, {
        networkName: safeNetworkName,
        schoolId: (network.schoolId || '').slice(0, 128),
        schoolName: (network.schoolName || 'EduPulse Campus').slice(0, 120),
        department: (network.department || 'General').slice(0, 80),
        joinedVia: 'DIRECTORY',
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(subRef, {
        networkId: network.id,
        networkName: safeNetworkName,
        schoolId: (network.schoolId || '').slice(0, 128),
        schoolName: (network.schoolName || 'EduPulse Campus').slice(0, 120),
        department: (network.department || 'General').slice(0, 80),
        joinedVia: 'DIRECTORY',
        pinnedOffline: false,
        subscriberId: user.uid,
        subscriberName: safeSubscriberName,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `driveNetworkSubscriptions/${subId}`);
  }
}

export async function unsubscribeFromNetwork(subscriptionId: string): Promise<void> {
  await deleteRecord('driveNetworkSubscriptions', subscriptionId);
}

export async function setNetworkSubscriptionPinned(
  subscriptionId: string,
  pinnedOffline: boolean
): Promise<void> {
  await updateRecord('driveNetworkSubscriptions', subscriptionId, { pinnedOffline });
}

export async function publishDriveNetworkItem(
  user: UserProfile,
  network: DriveNetwork,
  input: {
    folderLabel: string;
    linkedFolderId?: string;
    linkedResourceId?: string;
    title: string;
    fileType: DriveFileType;
    mimeType?: string;
    url?: string;
    driveFileId?: string;
    localBlobKey?: string;
    contentHash?: string;
    sizeBytes?: number;
    sizeLabel: string;
    summaryNotes?: string;
    aiTags?: string[];
  }
): Promise<string> {
  const itemRef = doc(collection(db, 'driveNetworks', network.id, 'items'));
  const payload: Record<string, unknown> = {
    networkId: network.id,
    folderLabel: (input.folderLabel || 'General Notes').trim().slice(0, 120),
    title: input.title.trim().slice(0, 160),
    fileType: input.fileType,
    sizeLabel: (input.sizeLabel || '120 KB').slice(0, 40),
    authorId: user.uid,
    authorName: user.displayName.slice(0, 120),
    authorRole: user.role,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
  if (input.linkedFolderId) payload.linkedFolderId = input.linkedFolderId.slice(0, 128);
  if (input.linkedResourceId) payload.linkedResourceId = input.linkedResourceId.slice(0, 128);
  if (input.mimeType) payload.mimeType = input.mimeType.slice(0, 140);
  if (input.url) payload.url = input.url.slice(0, 260000);
  if (input.driveFileId) payload.driveFileId = input.driveFileId.slice(0, 160);
  if (input.localBlobKey) payload.localBlobKey = input.localBlobKey.slice(0, 160);
  if (input.contentHash) payload.contentHash = input.contentHash.slice(0, 80);
  if (typeof input.sizeBytes === 'number') payload.sizeBytes = input.sizeBytes;
  if (input.summaryNotes) payload.summaryNotes = input.summaryNotes.slice(0, 5000);
  if (input.aiTags && input.aiTags.length > 0) payload.aiTags = input.aiTags.slice(0, 12);

  const batch = writeBatch(db);
  batch.set(itemRef, payload);
  batch.update(doc(db, 'driveNetworks', network.id), {
    resourceCount: Math.min(10000, (network.resourceCount || 0) + 1),
    updatedAt: serverTimestamp(),
  });
  try {
    await batch.commit();
    return itemRef.id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `driveNetworks/${network.id}/items`);
  }
}

export async function syncFolderToDriveNetwork(
  user: UserProfile,
  network: DriveNetwork,
  folder: DriveFolder,
  folderResources: DriveResource[]
): Promise<number> {
  try {
    const existingSnap = await getDocs(collection(db, 'driveNetworks', network.id, 'items'));
    const existingResIds = new Set(
      existingSnap.docs
        .map((d) => (d.data() as { linkedResourceId?: string }).linkedResourceId)
        .filter(Boolean)
    );
    const shareable = folderResources.filter(
      (r) => r.visibility !== 'STAFF' && !existingResIds.has(r.id)
    );
    const nextFolderIds = Array.from(new Set([...(network.folderIds || []), folder.id])).slice(0, 40);
    const batch = writeBatch(db);
    shareable.slice(0, 100).forEach((res) => {
      const itemRef = doc(collection(db, 'driveNetworks', network.id, 'items'));
      const itemPayload: Record<string, unknown> = {
        networkId: network.id,
        folderLabel: folder.name.slice(0, 120),
        linkedFolderId: folder.id.slice(0, 128),
        linkedResourceId: res.id.slice(0, 128),
        title: res.title.slice(0, 160),
        fileType: res.fileType,
        sizeLabel: (res.sizeLabel || '120 KB').slice(0, 40),
        authorId: user.uid,
        authorName: user.displayName.slice(0, 120),
        authorRole: user.role,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      if (res.mimeType) itemPayload.mimeType = res.mimeType.slice(0, 140);
      if (res.url) itemPayload.url = res.url.slice(0, 260000);
      if (res.driveFileId) itemPayload.driveFileId = res.driveFileId.slice(0, 160);
      if (res.localBlobKey) itemPayload.localBlobKey = res.localBlobKey.slice(0, 160);
      if (res.contentHash) itemPayload.contentHash = res.contentHash.slice(0, 80);
      if (typeof res.sizeBytes === 'number') itemPayload.sizeBytes = res.sizeBytes;
      if (res.summaryNotes) itemPayload.summaryNotes = res.summaryNotes.slice(0, 5000);
      if (res.aiTags && res.aiTags.length > 0) itemPayload.aiTags = res.aiTags.slice(0, 12);
      batch.set(itemRef, itemPayload);
    });
    batch.update(doc(db, 'driveNetworks', network.id), {
      folderIds: nextFolderIds,
      resourceCount: Math.min(10000, existingSnap.size + shareable.length),
      updatedAt: serverTimestamp(),
    });
    await batch.commit();
    return shareable.length;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `driveNetworks/${network.id}/items`);
  }
}

export async function deleteDriveNetworkItem(network: DriveNetwork, itemId: string): Promise<void> {
  const batch = writeBatch(db);
  batch.delete(doc(db, 'driveNetworks', network.id, 'items', itemId));
  batch.update(doc(db, 'driveNetworks', network.id), {
    resourceCount: Math.max(0, (network.resourceCount || 1) - 1),
    updatedAt: serverTimestamp(),
  });
  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `driveNetworks/${network.id}/items/${itemId}`);
  }
}

export async function saveNetworkItemPersonalCopy(
  user: UserProfile,
  networkName: string,
  item: DriveNetworkItem,
  opts: {
    offlinePinned: boolean;
    localBlobKey?: string;
    contentHash?: string;
    sizeBytes?: number;
    sizeLabel?: string;
  }
): Promise<string> {
  const copyId = `${user.uid}_${item.networkId}_${item.id}`.slice(0, 128);
  const copyRef = doc(db, 'driveSavedCopies', copyId);
  const safeOwnerName = (user.displayName || user.email || 'EduPulse Member').trim().slice(0, 120);
  const payload: Record<string, unknown> = {
    ownerId: user.uid,
    ownerName: safeOwnerName,
    sourceNetworkId: item.networkId,
    sourceNetworkName: (networkName || 'Study Network').trim().slice(0, 140),
    sourceItemId: item.id,
    title: item.title.slice(0, 160),
    fileType: item.fileType,
    sizeLabel: (opts.sizeLabel || item.sizeLabel || '120 KB').slice(0, 40),
    offlinePinned: opts.offlinePinned,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
  if (item.mimeType) payload.mimeType = item.mimeType.slice(0, 140);
  if (item.url) payload.url = item.url.slice(0, 260000);
  if (opts.localBlobKey || item.localBlobKey) {
    payload.localBlobKey = (opts.localBlobKey || item.localBlobKey || '').slice(0, 160);
  }
  if (opts.contentHash || item.contentHash) {
    payload.contentHash = (opts.contentHash || item.contentHash || '').slice(0, 80);
  }
  if (typeof (opts.sizeBytes ?? item.sizeBytes) === 'number') {
    payload.sizeBytes = opts.sizeBytes ?? item.sizeBytes;
  }
  if (item.summaryNotes) payload.summaryNotes = item.summaryNotes.slice(0, 5000);

  try {
    const existingCopySnap = await getDoc(copyRef);
    if (existingCopySnap.exists()) {
      const updatePayload: Record<string, unknown> = {
        title: payload.title,
        sizeLabel: payload.sizeLabel,
        offlinePinned: opts.offlinePinned,
        updatedAt: serverTimestamp(),
      };
      if (payload.summaryNotes !== undefined) updatePayload.summaryNotes = payload.summaryNotes;
      if (payload.localBlobKey !== undefined) updatePayload.localBlobKey = payload.localBlobKey;
      if (payload.contentHash !== undefined) updatePayload.contentHash = payload.contentHash;
      if (payload.sizeBytes !== undefined) updatePayload.sizeBytes = payload.sizeBytes;
      if (payload.url !== undefined) updatePayload.url = payload.url;
      await updateDoc(copyRef, updatePayload);
    } else {
      await setDoc(copyRef, payload);
    }
    return copyId;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `driveSavedCopies/${copyId}`);
  }
}

export async function deleteDriveSavedCopy(copyId: string): Promise<void> {
  await deleteRecord('driveSavedCopies', copyId);
}

export async function grantDriveNetworkLead(
  staffUser: UserProfile,
  target: {
    uid: string;
    displayName: string;
    email: string;
    schoolId?: string;
    schoolName?: string;
    department?: string;
  }
): Promise<void> {
  try {
    await setDoc(doc(db, 'driveNetworkLeads', target.uid), {
      uid: target.uid,
      displayName: target.displayName.slice(0, 120),
      email: target.email.trim().toLowerCase().slice(0, 200),
      schoolId: (target.schoolId || staffUser.schoolId || '').slice(0, 128),
      schoolName: (target.schoolName || staffUser.schoolName || '').slice(0, 120),
      department: (target.department || 'General Studies').slice(0, 80),
      grantedBy: staffUser.uid,
      grantedByName: staffUser.displayName.slice(0, 120),
      createdAt: serverTimestamp(),
    });
    await logAuditEvent({
      actorId: staffUser.uid,
      actorName: staffUser.displayName,
      actorRole: staffUser.role,
      action: 'GRANT_DRIVE_NETWORK_LEAD',
      targetCollection: 'driveNetworkLeads',
      targetId: target.uid,
      details: `Approved ${target.displayName} (${target.email}) as Hope Drive Network Lead`,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `driveNetworkLeads/${target.uid}`);
  }
}

export async function revokeDriveNetworkLead(
  staffUser: UserProfile,
  targetUid: string
): Promise<void> {
  await deleteRecord('driveNetworkLeads', targetUid);
  await logAuditEvent({
    actorId: staffUser.uid,
    actorName: staffUser.displayName,
    actorRole: staffUser.role,
    action: 'REVOKE_DRIVE_NETWORK_LEAD',
    targetCollection: 'driveNetworkLeads',
    targetId: targetUid,
    details: `Revoked Hope Drive Network Lead role for ${targetUid}`,
  });
}

// =============================================================================
// Hope Drive — Fillable Form Submissions (Saved to Firestore + Hope Drive)
// =============================================================================

export async function submitDriveFormResponse(
  user: UserProfile,
  input: {
    resourceId: string;
    resourceTitle: string;
    formTitle: string;
    answers: Record<string, string | string[]>;
    answeredCount: number;
    totalQuestions: number;
    score?: number;
    maxScore?: number;
    formattedSummary: string;
  }
): Promise<{ submissionId: string; savedDriveCopyId: string; vaultKey: string }> {
  const safeResourceId = input.resourceId.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 128) || 'form_res';
  const submissionId = `fsub_${safeResourceId.slice(0, 48)}_${user.uid.slice(0, 48)}`.slice(0, 128);
  const copyId = `fcopy_${safeResourceId.slice(0, 44)}_${user.uid.slice(0, 44)}`.slice(0, 128);
  const vaultKey = `form_resp_${safeResourceId.slice(0, 36)}_${Date.now().toString(36)}`;

  const receiptJson = JSON.stringify(
    {
      formTitle: input.formTitle,
      sourceResource: input.resourceTitle,
      respondent: {
        uid: user.uid,
        name: user.displayName,
        email: user.email,
        role: user.role,
      },
      submittedAt: new Date().toISOString(),
      answeredCount: input.answeredCount,
      totalQuestions: input.totalQuestions,
      ...(typeof input.score === 'number' ? { score: input.score, maxScore: input.maxScore } : {}),
      answers: input.answers,
    },
    null,
    2
  );

  const bytes = new TextEncoder().encode(receiptJson);
  const buf = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
  const contentHash = await computeBufferFingerprint(buf);
  const sizeBytes = buf.byteLength;
  const sizeLabel =
    sizeBytes < 1024 ? `${sizeBytes} B` : `${Math.max(1, Math.round(sizeBytes / 1024))} KB`;

  await saveBlobToVault({
    key: vaultKey,
    name: `${input.formTitle} — My Response.json`.slice(0, 150),
    mimeType: 'application/json',
    sizeBytes,
    contentHash,
    buffer: buf,
    textPreview: input.formattedSummary.slice(0, 4800),
  });

  const safeDataUrl =
    bytes.byteLength < 150_000
      ? `data:application/json;charset=utf-8,${encodeURIComponent(receiptJson)}`
      : undefined;

  const copyRef = doc(db, 'driveSavedCopies', copyId);
  const copyPayload: Record<string, unknown> = {
    ownerId: user.uid,
    ownerName: (user.displayName || user.email || 'EduPulse Member').slice(0, 120),
    sourceNetworkId: 'form_responses',
    sourceNetworkName: 'Hope Drive Form Responses',
    sourceItemId: safeResourceId,
    title: `${input.formTitle} — My Response.json`.slice(0, 160),
    fileType: 'CODE',
    mimeType: 'application/json',
    localBlobKey: vaultKey,
    contentHash,
    sizeBytes,
    sizeLabel,
    summaryNotes: input.formattedSummary.slice(0, 4900),
    offlinePinned: true,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
  if (safeDataUrl && safeDataUrl.length < 240_000) {
    copyPayload.url = safeDataUrl;
  }

  try {
    const existingCopy = await getDoc(copyRef).catch(() => null);
    if (existingCopy && existingCopy.exists()) {
      const patch: Record<string, unknown> = {
        title: copyPayload.title,
        summaryNotes: copyPayload.summaryNotes,
        localBlobKey: vaultKey,
        contentHash,
        sizeBytes,
        sizeLabel,
        offlinePinned: true,
        updatedAt: serverTimestamp(),
      };
      if (copyPayload.url) patch.url = copyPayload.url;
      await updateDoc(copyRef, patch);
    } else {
      await setDoc(copyRef, copyPayload);
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `driveSavedCopies/${copyId}`);
  }

  const subRef = doc(db, 'driveFormSubmissions', submissionId);
  const subPayload: Record<string, unknown> = {
    resourceId: safeResourceId,
    resourceTitle: input.resourceTitle.slice(0, 160),
    formTitle: input.formTitle.slice(0, 160),
    respondentId: user.uid,
    respondentName: (user.displayName || user.email || 'EduPulse Member').slice(0, 120),
    respondentEmail: user.email.trim().toLowerCase().slice(0, 200),
    respondentRole: user.role,
    answersJson: JSON.stringify(input.answers).slice(0, 19500),
    answeredCount: input.answeredCount,
    totalQuestions: input.totalQuestions,
    savedDriveCopyId: copyId,
    savedVaultKey: vaultKey,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
  if (typeof input.score === 'number') subPayload.score = input.score;
  if (typeof input.maxScore === 'number') subPayload.maxScore = input.maxScore;

  try {
    const existingSub = await getDoc(subRef).catch(() => null);
    if (existingSub && existingSub.exists()) {
      const patch: Record<string, unknown> = {
        resourceTitle: subPayload.resourceTitle,
        formTitle: subPayload.formTitle,
        respondentName: subPayload.respondentName,
        answersJson: subPayload.answersJson,
        answeredCount: subPayload.answeredCount,
        totalQuestions: subPayload.totalQuestions,
        savedDriveCopyId: copyId,
        savedVaultKey: vaultKey,
        updatedAt: serverTimestamp(),
      };
      if (typeof input.score === 'number') patch.score = input.score;
      if (typeof input.maxScore === 'number') patch.maxScore = input.maxScore;
      await updateDoc(subRef, patch);
    } else {
      await setDoc(subRef, subPayload);
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `driveFormSubmissions/${submissionId}`);
  }

  return { submissionId, savedDriveCopyId: copyId, vaultKey };
}

export async function listDriveFormSubmissionsForResource(
  resourceId: string,
  user: UserProfile
): Promise<DriveFormSubmission[]> {
  const safeResourceId = resourceId.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 128) || 'form_res';
  const isStaff = user.role === 'TEACHER' || user.role === 'ADMINISTRATOR';
  try {
    const q = isStaff
      ? query(collection(db, 'driveFormSubmissions'), where('resourceId', '==', safeResourceId))
      : query(
          collection(db, 'driveFormSubmissions'),
          where('resourceId', '==', safeResourceId),
          where('respondentId', '==', user.uid)
        );
    const snap = await getDocs(q);
    return snap.docs.map((d) => ({ ...(d.data() as DriveFormSubmission), id: d.id }));
  } catch {
    return [];
  }
}

// =============================================================================
// Partner Schools Management, Trusted Domains, Auto-Detected Workspaces & Classroom Attendance Sync
// =============================================================================

export async function addPartnerSchoolFromDirectory(
  adminUser: UserProfile,
  item: GlobalSchoolResult,
  overrides?: Partial<School>
): Promise<string> {
  const cleanCode =
    item.code ||
    item.name
      .replace(/[^a-zA-Z0-9\s]/g, '')
      .split(/\s+/)
      .filter(Boolean)
      .map((w) => w[0])
      .join('')
      .toUpperCase()
      .slice(0, 6) ||
    'SCH';
  const cleanDomain = (overrides?.domain ?? item.domain ?? '').trim().toLowerCase();
  const slug = item.name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 32);
  const schoolId = `sch_${slug || 'partner'}_${Date.now().toString(36).slice(-4)}`;
  const domains = Array.from(
    new Set([cleanDomain, ...(overrides?.trustedDomains || []), ...(overrides?.verifiedDomains || [])].filter(Boolean))
  );

  const payload: Omit<School, 'id'> = {
    name: (overrides?.name || item.name).trim().slice(0, 140),
    code: (overrides?.code || cleanCode).toUpperCase().slice(0, 12),
    domain: cleanDomain,
    city: (overrides?.city ?? item.city ?? '').trim(),
    country: (overrides?.country ?? item.country ?? 'Global').trim(),
    curriculum: overrides?.curriculum || item.curriculum || item.institutionType || 'Partner Institution',
    status: overrides?.status || 'PARTNER',
    policyMode: overrides?.policyMode || 'ORG_WORKSPACE_TIERED',
    visibilityMode: overrides?.visibilityMode || 'PUBLIC_PARTNER',
    verificationMethod: overrides?.verificationMethod || 'DOMAIN_AND_JOIN_CODE',
    privacyFramework: overrides?.privacyFramework || item.recommendedPrivacyFramework || 'GLOBAL_STANDARD',
    guardianConsentRequired: overrides?.guardianConsentRequired ?? item.ownershipCategory !== 'UNIVERSITY_HIGHER_ED',
    minimumAgeYears: 13,
    allowExternalMessaging: overrides?.allowExternalMessaging ?? false,
    allowCrossSchoolSharing: overrides?.allowCrossSchoolSharing ?? true,
    policyAgreementSummary:
      overrides?.policyAgreementSummary ||
      `${item.name} adheres to ${item.recommendedPrivacyFramework || 'GLOBAL_STANDARD'} student privacy safeguards and verified domain authentication.`,
    policyVersion: '2026.1',
    alwaysActiveOnSignIn: true,
    defaultRoleOnJoin: overrides?.defaultRoleOnJoin || 'STUDENT',
    allowWorkspaceSync: true,
    allowRestrictedScopes: overrides?.allowExternalMessaging ?? false,
    allowAiStudio: overrides?.allowAiStudio ?? true,
    verifiedDomains: domains,
    trustedDomains: domains,
    trustedSyncEnabled: true,
    autoTrustVerified: true,
    ownershipCategory: item.ownershipCategory || 'PARTNER',
    ...(typeof item.latitude === 'number' ? { latitude: item.latitude } : {}),
    ...(typeof item.longitude === 'number' ? { longitude: item.longitude } : {}),
    createdBy: adminUser.uid,
  };

  await createRecord('schools', payload as unknown as Record<string, unknown>, schoolId);
  await logAuditEvent({
    actorId: adminUser.uid,
    actorName: adminUser.displayName,
    actorRole: adminUser.role,
    action: 'ADD_PARTNER_SCHOOL',
    targetCollection: 'schools',
    targetId: schoolId,
    details: `Added ${payload.name} (${payload.country}) from Global Schools Directory (${item.source})`,
  });
  return schoolId;
}

export async function deletePartnerSchoolWithCleanup(
  adminUser: UserProfile,
  school: School
): Promise<void> {
  await deleteRecord('schools', school.id);
  await deleteDoc(doc(db, 'schoolSecrets', school.id)).catch(() => {});
  await deleteDoc(doc(db, 'schoolJoinCodes', school.id)).catch(() => {});
  await logAuditEvent({
    actorId: adminUser.uid,
    actorName: adminUser.displayName,
    actorRole: adminUser.role,
    action: 'REMOVE_PARTNER_SCHOOL',
    targetCollection: 'schools',
    targetId: school.id,
    details: `Removed partner school ${school.name} (${school.code || school.id})`,
  });
}

export async function addOrUpdateSchoolTrustedDomains(
  adminUser: UserProfile,
  school: School,
  updates: {
    trustedDomains?: string[];
    verifiedDomains?: string[];
    trustedSyncEnabled?: boolean;
    autoTrustVerified?: boolean;
  }
): Promise<void> {
  const cleanList = (arr?: string[]) =>
    Array.from(
      new Set(
        (arr || [])
          .map((d) => d.trim().toLowerCase().replace(/^@/, ''))
          .filter((d) => /^[a-z0-9.-]+\.[a-z]{2,}$/.test(d))
      )
    );

  const patch: Record<string, unknown> = {};
  if (updates.trustedDomains !== undefined) {
    patch.trustedDomains = cleanList(updates.trustedDomains);
  }
  if (updates.verifiedDomains !== undefined) {
    patch.verifiedDomains = cleanList(updates.verifiedDomains);
  }
  if (typeof updates.trustedSyncEnabled === 'boolean') {
    patch.trustedSyncEnabled = updates.trustedSyncEnabled;
  }
  if (typeof updates.autoTrustVerified === 'boolean') {
    patch.autoTrustVerified = updates.autoTrustVerified;
  }
  await updateRecord('schools', school.id, patch);
  await logAuditEvent({
    actorId: adminUser.uid,
    actorName: adminUser.displayName,
    actorRole: adminUser.role,
    action: 'UPDATE_TRUSTED_DOMAINS',
    targetCollection: 'schools',
    targetId: school.id,
    details: `Updated trusted domain settings for ${school.name}: ${(
      updates.trustedDomains ||
      school.trustedDomains ||
      []
    ).join(', ')}`,
  });
}

export async function createOrJoinDetectedSchoolWorkspace(
  user: UserProfile,
  detected: DetectedDomainInstitution,
  policyAcknowledged: boolean,
  options?: { preserveHomeIdentity?: boolean }
): Promise<School> {
  if (!policyAcknowledged) {
    throw new Error('Please review and accept the institutional privacy policy first.');
  }
  const cleanDomain = detected.domain.trim().toLowerCase();
  const domainKey = cleanDomain
    .replace(/[^a-z0-9]/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 60);
  const paddedKey = domainKey.length >= 3 ? domainKey : `${domainKey}_edu`;
  const schoolId = `sch_org_${paddedKey}`.slice(0, 80);

  const schoolRef = doc(db, 'schools', schoolId);
  const existing = await getDoc(schoolRef).catch(() => null);
  let targetSchool: School;

  if (existing && existing.exists()) {
    targetSchool = { ...(existing.data() as School), id: existing.id };
  } else {
    const newSchool: Omit<School, 'id'> = {
      name: detected.schoolName.trim().slice(0, 140),
      code: (detected.code || 'ORG').toUpperCase().slice(0, 12),
      domain: cleanDomain,
      city: detected.city || '',
      country: detected.country || 'Global',
      curriculum: detected.curriculum || 'Institutional Curriculum',
      status: 'PARTNER',
      policyMode: detected.policyMode || 'ORG_WORKSPACE_TIERED',
      visibilityMode: 'PUBLIC_PARTNER',
      verificationMethod: 'DOMAIN_SSO',
      privacyFramework: detected.privacyFramework || 'GLOBAL_STANDARD',
      guardianConsentRequired: Boolean(detected.guardianConsentRequired),
      minimumAgeYears: 13,
      allowExternalMessaging: Boolean(detected.allowExternalMessaging),
      allowCrossSchoolSharing: Boolean(detected.allowCrossSchoolSharing),
      policyAgreementSummary:
        detected.policySummary ||
        `${detected.schoolName} auto-detected institutional workspace under ${detected.privacyFramework}.`,
      policyVersion: '2026.1',
      alwaysActiveOnSignIn: true,
      defaultRoleOnJoin: 'STUDENT',
      allowWorkspaceSync: true,
      allowRestrictedScopes: Boolean(detected.allowExternalMessaging),
      allowAiStudio: detected.allowAiStudio !== false,
      verifiedDomains: detected.verifiedDomains?.length ? detected.verifiedDomains : [cleanDomain],
      trustedDomains: detected.trustedDomains?.length ? detected.trustedDomains : [cleanDomain],
      trustedSyncEnabled: true,
      autoTrustVerified: true,
      ownershipCategory: detected.ownershipCategory || 'PARTNER',
      ...(typeof detected.latitude === 'number' ? { latitude: detected.latitude } : {}),
      ...(typeof detected.longitude === 'number' ? { longitude: detected.longitude } : {}),
      autoDetected: true,
      createdBy: user.uid,
    };

    await setDoc(schoolRef, {
      ...newSchool,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    targetSchool = { id: schoolId, ...newSchool };
  }

  const preserveHomeIdentity = Boolean(options?.preserveHomeIdentity);
  await updateRecord('users', user.uid, {
    schoolId: targetSchool.id,
    schoolName: targetSchool.name,
    policyMatchedSchoolId: targetSchool.id,
    ...(preserveHomeIdentity
      ? { externalOrgVerified: false }
      : {
          orgDomain: cleanDomain,
          externalOrgVerified: !detected.isPersonalDomain,
        }),
    trustedDomainMatched: detected.trustedDomainEligible,
    autoDetectedSchoolName: targetSchool.name,
    verificationSource: 'DOMAIN_SSO',
    policyAcknowledgedSchoolId: targetSchool.id,
    policyAcknowledgedVersion: targetSchool.policyVersion || '2026.1',
    policyAcknowledgedAt: new Date().toISOString(),
  });

  await logAuditEvent({
    actorId: user.uid,
    actorName: user.displayName,
    actorRole: user.role,
    action: 'AUTO_DETECT_JOIN_WORKSPACE',
    targetCollection: 'schools',
    targetId: targetSchool.id,
    details: `${user.email} detected and joined workspace ${targetSchool.name} (${cleanDomain})`,
  });

  return targetSchool;
}

export async function syncGoogleClassroomCourseAndRoster(
  actor: UserProfile,
  course: ClassroomCourse,
  roster: ClassroomStudent[],
  schools: School[],
  subjects: Subject[],
  allUsers: UserProfile[]
): Promise<{ classId: string; syncedStudentsCount: number; matchedUserCount: number }> {
  const safeCourseId = course.id.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 64);
  const classId = `gcr_${safeCourseId}`;

  let targetSubject =
    subjects.find((s) =>
      course.name.toLowerCase().includes(s.name.toLowerCase().split(' ')[0] || '')
    ) || subjects[0];

  if (!targetSubject) {
    const generalRef = doc(db, 'subjects', 'subj_gcr_general');
    const existingGen = await getDoc(generalRef).catch(() => null);
    if (!existingGen || !existingGen.exists()) {
      await setDoc(generalRef, {
        code: 'GCR-101',
        name: 'Google Classroom Curriculum',
        department: 'Synced Workspace',
        description: 'Default subject wrapper for classes imported from Google Classroom.',
        createdBy: actor.uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    targetSubject = {
      id: 'subj_gcr_general',
      code: 'GCR-101',
      name: 'Google Classroom Curriculum',
      department: 'Synced Workspace',
      createdBy: actor.uid,
    };
  }

  const actorSchool =
    schools.find((s) => s.id === (actor.schoolId || actor.policyMatchedSchoolId)) || schools[0];
  const nowIso = new Date().toISOString();

  const classPayload: Record<string, unknown> = {
    name: course.name.slice(0, 120),
    gradeLevel: (course.section || 'Classroom').slice(0, 40),
    schoolId: actorSchool?.id || actor.schoolId || 'sch_kigali_stem',
    schoolName: actorSchool?.name || actor.schoolName || 'EduPulse Partner Campus',
    subjectId: targetSubject.id,
    subjectName: targetSubject.name,
    teacherId: actor.uid,
    teacherName: actor.displayName,
    room: (course.room || 'Google Classroom').slice(0, 60),
    schedule: 'Google Classroom Synced',
    classroomCourseId: course.id,
    externalSource: 'GOOGLE_CLASSROOM',
    syncedAt: nowIso,
    syncedStudentsCount: roster.length,
    status: 'ACTIVE',
    createdBy: actor.uid,
    updatedAt: serverTimestamp(),
  };

  const classRef = doc(db, 'classes', classId);
  const existingClass = await getDoc(classRef).catch(() => null);
  if (existingClass && existingClass.exists()) {
    await updateDoc(classRef, classPayload);
  } else {
    await setDoc(classRef, {
      ...classPayload,
      createdAt: serverTimestamp(),
    });
  }

  let matchedUserCount = 0;
  const userByEmail = new Map<string, UserProfile>();
  allUsers.forEach((u) => {
    if (u.email) userByEmail.set(u.email.trim().toLowerCase(), u);
  });

  const chunkSize = 200;
  for (let i = 0; i < roster.length; i += chunkSize) {
    const chunk = roster.slice(i, i + chunkSize);
    const batch = writeBatch(db);
    chunk.forEach((st) => {
      const emailClean = (st.profile?.emailAddress || '').trim().toLowerCase();
      const matched = emailClean ? userByEmail.get(emailClean) : undefined;
      if (matched) matchedUserCount += 1;
      const safeStudentKey = st.userId.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 32);
      const studentId = matched?.uid || `gcr_stu_${safeCourseId.slice(0, 20)}_${safeStudentKey}`;
      const enrollmentId = `enr_${classId.slice(0, 44)}_${studentId.slice(0, 48)}`.slice(0, 128);
      const studentName =
        matched?.displayName ||
        st.profile?.name?.fullName ||
        (emailClean ? emailClean.split('@')[0] : `Student ${st.userId.slice(-4)}`);

      batch.set(
        doc(db, 'enrollments', enrollmentId),
        {
          classId,
          className: course.name.slice(0, 120),
          studentId,
          studentName: studentName.slice(0, 120),
          ...(emailClean ? { studentEmail: emailClean } : {}),
          classroomUserId: st.userId,
          externalSource: 'GOOGLE_CLASSROOM',
          status: 'ACTIVE',
          enrolledBy: actor.uid,
          updatedAt: serverTimestamp(),
        },
        { merge: true }
      );
    });
    await batch.commit();
  }

  await logAuditEvent({
    actorId: actor.uid,
    actorName: actor.displayName,
    actorRole: actor.role,
    action: 'SYNC_GOOGLE_CLASSROOM_ROSTER',
    targetCollection: 'classes',
    targetId: classId,
    details: `Synced Google Classroom "${course.name}" with ${roster.length} students (${matchedUserCount} matched EduPulse accounts)`,
  });

  return {
    classId,
    syncedStudentsCount: roster.length,
    matchedUserCount,
  };
}

// =============================================================================
// Consumer Home Account Verification Gate + Private Notes + Timetables + To-Do
// =============================================================================

export async function verifyAndLinkHomeToSchoolAccount(
  user: UserProfile,
  options: {
    linkedEmail?: string;
    detectedOrg?: DetectedDomainInstitution;
    joinCode?: string;
    agreePolicy: boolean;
  }
): Promise<{ schoolId: string; schoolName: string; linkedSchoolEmail?: string }> {
  if (!options.agreePolicy) {
    throw new Error('Please review and accept the institutional privacy and usage policy first.');
  }

  const cleanLinkedEmail = (options.linkedEmail || '').trim().toLowerCase();
  const hasJoinCode = Boolean(options.joinCode && normalizeSchoolJoinCode(options.joinCode).length >= 6);

  if (hasJoinCode && options.joinCode) {
    const joined = await verifyAndJoinSchoolByCode(user, options.joinCode, true);
    await updateRecord('users', user.uid, {
      schoolAccountVerified: true,
      homeAccountMode: true,
      ...(cleanLinkedEmail && isAllowedSchoolEmail(cleanLinkedEmail)
        ? { linkedSchoolEmail: cleanLinkedEmail.slice(0, 200) }
        : {}),
    });
    return {
      schoolId: joined.schoolId,
      schoolName: joined.schoolName,
      linkedSchoolEmail: cleanLinkedEmail || undefined,
    };
  }

  if (!cleanLinkedEmail || !isAllowedSchoolEmail(cleanLinkedEmail)) {
    throw new Error('Enter a valid school .edu or .org email address or an Admin Private Join Code.');
  }

  const linkedDomain = cleanLinkedEmail.split('@')[1] || '';
  if (isPersonalDomain(linkedDomain)) {
    throw new Error('Please enter an institutional (.edu, .org, or campus) school account email—not a personal email.');
  }

  let detected = options.detectedOrg;
  if (!detected || detected.domain.toLowerCase() !== linkedDomain) {
    const res = await fetch('/api/schools/detect-domain', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: cleanLinkedEmail, domain: linkedDomain }),
    });
    const data = (await res.json()) as { detected?: DetectedDomainInstitution; error?: string };
    if (!res.ok || !data.detected) {
      throw new Error(data.error || 'Could not detect an institution for that domain.');
    }
    detected = data.detected;
  }

  const school = await createOrJoinDetectedSchoolWorkspace(user, detected, true, {
    preserveHomeIdentity: true,
  });
  await updateRecord('users', user.uid, {
    schoolAccountVerified: true,
    homeAccountMode: true,
    externalOrgVerified: false,
    linkedSchoolEmail: cleanLinkedEmail.slice(0, 200),
    policyMatchedSchoolId: school.id,
    schoolId: school.id,
    schoolName: school.name,
  });
  void refreshServerAuthContext();

  return {
    schoolId: school.id,
    schoolName: school.name,
    linkedSchoolEmail: cleanLinkedEmail,
  };
}

export async function createPrivateNote(
  uid: string,
  input: {
    title: string;
    content: string;
    category: PrivateNoteCategory;
    pinned?: boolean;
    subjectTag?: string;
  }
): Promise<string> {
  const title = input.title.trim().slice(0, 140) || 'Quick Note';
  const content = input.content.trim().slice(0, 8000);
  if (!content) throw new Error('Note content cannot be empty.');
  return createRecord('privateNotes', {
    uid,
    title,
    content,
    category: input.category,
    pinned: Boolean(input.pinned),
    ...(input.subjectTag?.trim() ? { subjectTag: input.subjectTag.trim().slice(0, 60) } : {}),
  });
}

export async function updatePrivateNote(
  noteId: string,
  patch: {
    title?: string;
    content?: string;
    category?: PrivateNoteCategory;
    pinned?: boolean;
    subjectTag?: string;
    aiSummary?: string;
    flashcardsJson?: string;
    mediaJson?: string;
    diagramsJson?: string;
  }
): Promise<void> {
  const payload: Record<string, unknown> = {};
  if (patch.title !== undefined) payload.title = patch.title.trim().slice(0, 140) || 'Quick Note';
  if (patch.content !== undefined) payload.content = patch.content.trim().slice(0, 8000);
  if (patch.category !== undefined) payload.category = patch.category;
  if (patch.pinned !== undefined) payload.pinned = patch.pinned;
  if (patch.subjectTag !== undefined) payload.subjectTag = patch.subjectTag.trim().slice(0, 60);
  if (patch.aiSummary !== undefined) payload.aiSummary = patch.aiSummary.slice(0, 2000);
  if (patch.flashcardsJson !== undefined) payload.flashcardsJson = patch.flashcardsJson.slice(0, 8000);
  if (patch.mediaJson !== undefined) payload.mediaJson = patch.mediaJson.slice(0, 180000);
  if (patch.diagramsJson !== undefined) payload.diagramsJson = patch.diagramsJson.slice(0, 60000);
  await updateRecord('privateNotes', noteId, payload);
}

export async function deletePrivateNote(noteId: string): Promise<void> {
  await deleteRecord('privateNotes', noteId);
}

export async function createTimetableSlot(
  actor: UserProfile,
  input: {
    schoolId: string;
    schoolName?: string;
    courseId: string;
    courseTitle: string;
    dayOfWeek: WeekdayCode;
    startTime: string;
    endTime: string;
    room: string;
    cohort: string;
    teacherId?: string;
    teacherName?: string;
  }
): Promise<string> {
  return createRecord('timetables', {
    schoolId: input.schoolId,
    ...(input.schoolName ? { schoolName: input.schoolName.slice(0, 120) } : {}),
    courseId: input.courseId,
    courseTitle: input.courseTitle.trim().slice(0, 140),
    dayOfWeek: input.dayOfWeek,
    startTime: input.startTime.trim().slice(0, 10),
    endTime: input.endTime.trim().slice(0, 10),
    room: input.room.trim().slice(0, 60),
    cohort: input.cohort.trim().slice(0, 60),
    teacherId: input.teacherId || actor.uid,
    teacherName: (input.teacherName || actor.displayName).trim().slice(0, 120),
    publishedToCalendar: false,
    createdBy: actor.uid,
  });
}

export async function updateTimetableSlot(
  slotId: string,
  patch: Partial<Omit<TimetableSlot, 'id' | 'createdBy' | 'createdAt' | 'updatedAt'>>
): Promise<void> {
  await updateRecord('timetables', slotId, patch as Record<string, unknown>);
}

export async function deleteTimetableSlot(slotId: string): Promise<void> {
  await deleteRecord('timetables', slotId);
}

const WEEKDAY_OFFSET: Record<WeekdayCode, number> = {
  SUN: 0,
  MON: 1,
  TUE: 2,
  WED: 3,
  THU: 4,
  FRI: 5,
  SAT: 6,
};

export function nextOccurrenceForWeekday(dayOfWeek: WeekdayCode): string {
  const now = new Date();
  const target = WEEKDAY_OFFSET[dayOfWeek] ?? 1;
  const diff = (target - now.getDay() + 7) % 7;
  const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() + diff);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export async function publishTimetableSlotToCalendar(
  actor: UserProfile,
  slot: TimetableSlot,
  googleEventId?: string
): Promise<{ eventId: string; date: string }> {
  const date = nextOccurrenceForWeekday(slot.dayOfWeek);
  const eventId = slot.calendarEventId || `ev_tt_${slot.id.slice(0, 48)}`;
  const eventPayload = {
    title: `${slot.courseTitle} (${slot.cohort || 'Class'})`.slice(0, 140),
    category: 'Academics' as const,
    date,
    time: `${slot.startTime} - ${slot.endTime}`.slice(0, 30),
    location: (slot.room || slot.schoolName || 'Campus Classroom').slice(0, 120),
    description: `Weekly Timetable (${slot.dayOfWeek} ${slot.startTime}-${slot.endTime}) · Instructor: ${slot.teacherName}`.slice(0, 1500),
    organizer: (slot.schoolName || 'EduPulse Timetable').slice(0, 120),
    ...(googleEventId ? { googleEventId: googleEventId.slice(0, 160) } : {}),
    authorId: actor.uid,
  };

  const evRef = doc(db, 'events', eventId);
  const existingEv = await getDoc(evRef).catch(() => null);
  if (existingEv && existingEv.exists()) {
    await updateDoc(evRef, {
      ...eventPayload,
      updatedAt: serverTimestamp(),
    });
  } else {
    await setDoc(evRef, {
      ...eventPayload,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  }

  await updateTimetableSlot(slot.id, {
    publishedToCalendar: true,
    calendarEventId: eventId,
  });

  return { eventId, date };
}

export async function createStudentTodo(
  uid: string,
  input: {
    schoolId?: string;
    title: string;
    notes?: string;
    subjectTag?: string;
    dueDate?: string;
    priority?: TodoPriority;
    sourceNoteId?: string;
  }
): Promise<string> {
  const title = input.title.trim().slice(0, 180);
  if (!title) throw new Error('To-do title cannot be empty.');
  return createRecord('studentTodos', {
    uid,
    ...(input.schoolId ? { schoolId: input.schoolId } : {}),
    title,
    ...(input.notes?.trim() ? { notes: input.notes.trim().slice(0, 1200) } : {}),
    ...(input.subjectTag?.trim() ? { subjectTag: input.subjectTag.trim().slice(0, 60) } : {}),
    ...(input.dueDate?.trim() ? { dueDate: input.dueDate.trim().slice(0, 24) } : {}),
    priority: input.priority || 'MEDIUM',
    completed: false,
    ...(input.sourceNoteId ? { sourceNoteId: input.sourceNoteId } : {}),
  });
}

export async function updateStudentTodo(
  todoId: string,
  patch: Partial<Pick<StudentTodo, 'title' | 'notes' | 'subjectTag' | 'dueDate' | 'priority' | 'completed'>>
): Promise<void> {
  const payload: Record<string, unknown> = {};
  if (patch.title !== undefined) payload.title = patch.title.trim().slice(0, 180);
  if (patch.notes !== undefined) payload.notes = patch.notes.trim().slice(0, 1200);
  if (patch.subjectTag !== undefined) payload.subjectTag = patch.subjectTag.trim().slice(0, 60);
  if (patch.dueDate !== undefined) payload.dueDate = patch.dueDate.trim().slice(0, 24);
  if (patch.priority !== undefined) payload.priority = patch.priority;
  if (patch.completed !== undefined) payload.completed = patch.completed;
  await updateRecord('studentTodos', todoId, payload);
}

export async function deleteStudentTodo(todoId: string): Promise<void> {
  await deleteRecord('studentTodos', todoId);
}

// =============================================================================
// Graders System: Cohort Promotions & Tamper-Evident Transcripts
// =============================================================================

export async function computeTranscriptSha256(input: {
  schoolId: string;
  studentId: string;
  gradeLevel: string;
  termName: string;
  academicYear: string;
  gpa: number;
  avgPercent: number;
  courseBreakdownJson: string;
}): Promise<string> {
  const canonical = [
    input.schoolId,
    input.studentId,
    input.gradeLevel,
    input.termName,
    input.academicYear,
    input.gpa.toFixed(2),
    input.avgPercent.toFixed(1),
    input.courseBreakdownJson,
  ].join('|');
  return sha256Hex(canonical);
}

export async function createGraderPromotion(
  proposer: UserProfile,
  input: {
    schoolId: string;
    schoolName?: string;
    studentId: string;
    studentName: string;
    fromGrade: string;
    toGrade: string;
    termName: string;
    gpaAverage: number;
    avgPercent: number;
    remarks?: string;
  }
): Promise<string> {
  const schoolId = (input.schoolId || proposer.schoolId || 'sch_kigali_stem').slice(0, 128);
  const id = `promo_${schoolId.slice(0, 24)}_${input.studentId.slice(0, 32)}_${Date.now().toString(36)}`.slice(0, 128);
  await setDoc(doc(db, 'gradersPromotions', id), {
    schoolId,
    schoolName: (input.schoolName || proposer.schoolName || 'EduPulse Campus').slice(0, 120),
    studentId: input.studentId.slice(0, 128),
    studentName: input.studentName.slice(0, 120),
    fromGrade: input.fromGrade.trim().slice(0, 40) || 'Grade 10',
    toGrade: input.toGrade.trim().slice(0, 40) || 'Grade 11',
    termName: input.termName.trim().slice(0, 60) || 'Current Term',
    gpaAverage: Math.max(0, Math.min(4.5, Number(input.gpaAverage.toFixed(2)))),
    avgPercent: Math.max(0, Math.min(100, Number(input.avgPercent.toFixed(1)))),
    decisionStatus: 'PROPOSED',
    proposedBy: proposer.uid,
    proposedByName: proposer.displayName.slice(0, 120),
    ...(input.remarks?.trim() ? { remarks: input.remarks.trim().slice(0, 600) } : {}),
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  await logAuditEvent({
    actorId: proposer.uid,
    actorName: proposer.displayName,
    actorRole: proposer.role,
    action: 'PROPOSE_GRADER_PROMOTION',
    targetCollection: 'gradersPromotions',
    targetId: id,
    details: `Proposed promotion for ${input.studentName} (${input.fromGrade} -> ${input.toGrade})`,
  });
  return id;
}

export async function decideGraderPromotion(
  adminUser: UserProfile,
  promotion: GraderPromotion,
  decision: 'APPROVED' | 'HELD' | 'REJECTED',
  remarks?: string
): Promise<void> {
  if (adminUser.role !== 'ADMINISTRATOR') {
    throw new Error('Only Administrators can approve, hold, or reject official cohort promotions.');
  }
  const batch = writeBatch(db);
  batch.update(doc(db, 'gradersPromotions', promotion.id), {
    decisionStatus: decision,
    approvedBy: adminUser.uid,
    approvedByName: adminUser.displayName.slice(0, 120),
    ...(remarks?.trim() ? { remarks: remarks.trim().slice(0, 600) } : {}),
    updatedAt: serverTimestamp(),
  });
  if (decision === 'APPROVED') {
    batch.update(doc(db, 'users', promotion.studentId), {
      gradeLevel: promotion.toGrade.slice(0, 40),
      updatedAt: serverTimestamp(),
    });
  }
  await batch.commit();
  await logAuditEvent({
    actorId: adminUser.uid,
    actorName: adminUser.displayName,
    actorRole: adminUser.role,
    action: `GRADER_PROMOTION_${decision}`,
    targetCollection: 'gradersPromotions',
    targetId: promotion.id,
    details: `${decision} cohort promotion for ${promotion.studentName} -> ${promotion.toGrade}`,
  });
}

export async function publishLockedTranscript(
  staffUser: UserProfile,
  input: {
    schoolId: string;
    schoolName: string;
    studentId: string;
    studentName: string;
    gradeLevel: string;
    termName: string;
    academicYear: string;
    gpa: number;
    avgPercent: number;
    totalCredits: number;
    courseBreakdown: Array<{ course: string; score: number; maxScore: number; pct: number; letter: string }>;
    lockOnPublish: boolean;
  }
): Promise<{ id: string; digest: string }> {
  const schoolId = (input.schoolId || staffUser.schoolId || 'sch_kigali_stem').slice(0, 128);
  const courseBreakdownJson = JSON.stringify(input.courseBreakdown).slice(0, 20000);
  const safeGpa = Math.max(0, Math.min(4.5, Number(input.gpa.toFixed(2))));
  const safeAvg = Math.max(0, Math.min(100, Number(input.avgPercent.toFixed(1))));
  const verificationDigest = await computeTranscriptSha256({
    schoolId,
    studentId: input.studentId,
    gradeLevel: input.gradeLevel,
    termName: input.termName,
    academicYear: input.academicYear,
    gpa: safeGpa,
    avgPercent: safeAvg,
    courseBreakdownJson,
  });

  const canLock = staffUser.role === 'ADMINISTRATOR' && Boolean(input.lockOnPublish);
  const docId = `tr_${schoolId.slice(0, 20)}_${input.studentId.slice(0, 32)}_${input.termName.replace(/[^a-zA-Z0-9]/g, '').slice(0, 18)}`.slice(0, 128);
  const ref = doc(db, 'transcriptRecords', docId);
  const existing = await getDoc(ref).catch(() => null);
  const publishedAt = new Date().toISOString();

  if (existing && existing.exists()) {
    const prev = existing.data() as TranscriptRecord;
    if (prev.locked && staffUser.role !== 'ADMINISTRATOR') {
      throw new Error('This transcript is locked by an Administrator and cannot be modified.');
    }
    await updateDoc(ref, {
      schoolName: input.schoolName.slice(0, 120),
      studentName: input.studentName.slice(0, 120),
      gradeLevel: input.gradeLevel.slice(0, 40),
      termName: input.termName.slice(0, 60),
      academicYear: input.academicYear.slice(0, 40),
      gpa: safeGpa,
      avgPercent: safeAvg,
      totalCredits: Math.max(0, Math.min(500, Math.round(input.totalCredits))),
      courseBreakdownJson,
      verificationDigest,
      locked: canLock,
      publishedBy: staffUser.uid,
      publishedByName: staffUser.displayName.slice(0, 120),
      publishedAt,
      updatedAt: serverTimestamp(),
    });
  } else {
    await setDoc(ref, {
      schoolId,
      schoolName: input.schoolName.slice(0, 120),
      studentId: input.studentId.slice(0, 128),
      studentName: input.studentName.slice(0, 120),
      gradeLevel: input.gradeLevel.slice(0, 40),
      termName: input.termName.slice(0, 60),
      academicYear: input.academicYear.slice(0, 40),
      gpa: safeGpa,
      avgPercent: safeAvg,
      totalCredits: Math.max(0, Math.min(500, Math.round(input.totalCredits))),
      courseBreakdownJson,
      verificationDigest,
      locked: canLock,
      publishedBy: staffUser.uid,
      publishedByName: staffUser.displayName.slice(0, 120),
      publishedAt,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  }

  if (staffUser.role === 'ADMINISTRATOR') {
    await updateDoc(doc(db, 'users', input.studentId), {
      transcriptLocked: canLock,
      updatedAt: serverTimestamp(),
    }).catch(() => {});
  }

  await logAuditEvent({
    actorId: staffUser.uid,
    actorName: staffUser.displayName,
    actorRole: staffUser.role,
    action: canLock ? 'PUBLISH_LOCKED_TRANSCRIPT' : 'PUBLISH_DRAFT_TRANSCRIPT',
    targetCollection: 'transcriptRecords',
    targetId: docId,
    details: `${canLock ? 'Locked & certified' : 'Published'} transcript for ${input.studentName} (GPA ${safeGpa.toFixed(2)}, digest ${verificationDigest.slice(0, 12)}…)`,
  });

  return { id: docId, digest: verificationDigest };
}

export interface ComputedLeaderboardRow {
  classId: string;
  className: string;
  schoolId: string;
  studentId: string;
  studentName: string;
  gradeAveragePct: number;
  gradedCount: number;
  pendingMarksCount: number;
  assignmentCompletionPct: number;
  completedAssignmentsCount: number;
  totalAssignmentsCount: number;
  compositeScore: number;
  classRank: number;
}

const VALID_DOC_ID_RE = /^[a-zA-Z0-9_-]{1,128}$/;

export function computeClassPerformanceRows(input: {
  schoolClass: SchoolClass;
  enrollments: Enrollment[];
  assignments: Assignment[];
  assessments: Assessment[];
  submissions: Submission[];
  grades: GradeRecord[];
  allUsers?: UserProfile[];
}): ComputedLeaderboardRow[] {
  const { schoolClass, enrollments, assignments, assessments, submissions, grades, allUsers = [] } = input;
  const classId = schoolClass.id;
  if (!classId || !VALID_DOC_ID_RE.test(classId)) return [];

  const studentNames = new Map<string, string>();
  enrollments
    .filter((e) => e.classId === classId && e.status === 'ACTIVE' && VALID_DOC_ID_RE.test(e.studentId))
    .forEach((e) => {
      studentNames.set(e.studentId, e.studentName || 'Student');
    });

  // Also include students with recorded class grades or submissions if enrollment doc isn't present yet
  grades
    .filter((g) => g.classId === classId && VALID_DOC_ID_RE.test(g.studentId))
    .forEach((g) => {
      if (!studentNames.has(g.studentId)) {
        const matched = allUsers.find((u) => u.uid === g.studentId);
        studentNames.set(g.studentId, matched?.displayName || g.studentName || 'Student');
      }
    });
  submissions
    .filter((s) => s.classId === classId && VALID_DOC_ID_RE.test(s.studentId))
    .forEach((s) => {
      if (!studentNames.has(s.studentId)) {
        const matched = allUsers.find((u) => u.uid === s.studentId);
        studentNames.set(s.studentId, matched?.displayName || s.studentName || 'Student');
      }
    });

  if (studentNames.size === 0) return [];

  const classAssignments = assignments.filter((a) => a.classId === classId && a.published !== false);
  const classAssessments = assessments.filter((a) => a.classId === classId && a.published !== false);

  const assignmentMaxMap = new Map<string, number>();
  assignments
    .filter((a) => a.classId === classId)
    .forEach((a) => assignmentMaxMap.set(a.id, Math.max(1, Number(a.maxScore) || 100)));

  const rawRows: ComputedLeaderboardRow[] = [];

  studentNames.forEach((name, studentId) => {
    const studentGrades = grades.filter((g) => g.classId === classId && g.studentId === studentId);
    const studentSubs = submissions.filter((s) => s.classId === classId && s.studentId === studentId);

    const recordedAssignmentGradeIds = new Set(
      studentGrades
        .filter((g) => g.sourceType === 'ASSIGNMENT')
        .map((g) => g.assessmentId)
    );
    const recordedAssessmentGradeIds = new Set(studentGrades.map((g) => g.assessmentId));

    const scorePcts: number[] = [];
    studentGrades.forEach((g) => {
      const max = Math.max(1, Number(g.maxScore) || 100);
      const pct = Math.max(0, Math.min(100, (Number(g.score) / max) * 100));
      scorePcts.push(pct);
    });

    const gradedSubAssignmentIds = new Set<string>();
    studentSubs.forEach((sub) => {
      if (sub.status === 'GRADED' && typeof sub.score === 'number') {
        gradedSubAssignmentIds.add(sub.assignmentId);
        if (!recordedAssignmentGradeIds.has(sub.assignmentId)) {
          const max = assignmentMaxMap.get(sub.assignmentId) || 100;
          const pct = Math.max(0, Math.min(100, (Number(sub.score) / max) * 100));
          scorePcts.push(pct);
        }
      }
    });

    const gradedCount = scorePcts.length;
    const gradeAveragePct =
      gradedCount > 0
        ? Math.round((scorePcts.reduce((sum, p) => sum + p, 0) / gradedCount) * 10) / 10
        : 0;

    const totalAssignmentsCount = classAssignments.length;
    const submittedAsgIds = new Set(studentSubs.map((s) => s.assignmentId));
    const completedAssignmentsCount = classAssignments.filter((a) => submittedAsgIds.has(a.id)).length;
    const assignmentCompletionPct =
      totalAssignmentsCount > 0
        ? Math.round((completedAssignmentsCount / totalAssignmentsCount) * 100 * 10) / 10
        : 0;

    const pendingAssignments = classAssignments.filter(
      (a) => !gradedSubAssignmentIds.has(a.id) && !recordedAssignmentGradeIds.has(a.id)
    ).length;
    const pendingAssessments = classAssessments.filter(
      (a) => !recordedAssessmentGradeIds.has(a.id)
    ).length;
    const pendingMarksCount = pendingAssignments + pendingAssessments;

    let compositeScore = 0;
    if (gradedCount > 0 && totalAssignmentsCount > 0) {
      compositeScore = Math.round((gradeAveragePct * 0.7 + assignmentCompletionPct * 0.3) * 10) / 10;
    } else if (gradedCount > 0) {
      compositeScore = gradeAveragePct;
    } else if (totalAssignmentsCount > 0) {
      compositeScore = assignmentCompletionPct;
    }

    rawRows.push({
      classId,
      className: (schoolClass.name || 'Class').slice(0, 120),
      schoolId: (schoolClass.schoolId || '').slice(0, 128),
      studentId,
      studentName: (name || 'Student').slice(0, 120),
      gradeAveragePct,
      gradedCount,
      pendingMarksCount,
      assignmentCompletionPct,
      completedAssignmentsCount,
      totalAssignmentsCount,
      compositeScore: Math.max(0, Math.min(100, compositeScore)),
      classRank: 1,
    });
  });

  rawRows.sort((a, b) => {
    if (b.compositeScore !== a.compositeScore) return b.compositeScore - a.compositeScore;
    if (b.gradeAveragePct !== a.gradeAveragePct) return b.gradeAveragePct - a.gradeAveragePct;
    if (b.assignmentCompletionPct !== a.assignmentCompletionPct) {
      return b.assignmentCompletionPct - a.assignmentCompletionPct;
    }
    if (b.gradedCount !== a.gradedCount) return b.gradedCount - a.gradedCount;
    return a.studentName.localeCompare(b.studentName);
  });

  rawRows.forEach((row, idx) => {
    if (
      idx > 0 &&
      rawRows[idx - 1].compositeScore === row.compositeScore &&
      rawRows[idx - 1].gradeAveragePct === row.gradeAveragePct &&
      rawRows[idx - 1].assignmentCompletionPct === row.assignmentCompletionPct
    ) {
      row.classRank = rawRows[idx - 1].classRank;
    } else {
      row.classRank = idx + 1;
    }
  });

  return rawRows;
}

export async function syncClassLeaderboardSnapshot(
  staffUser: UserProfile,
  input: {
    schoolClass: SchoolClass;
    enrollments: Enrollment[];
    assignments: Assignment[];
    assessments: Assessment[];
    submissions: Submission[];
    grades: GradeRecord[];
    allUsers?: UserProfile[];
  }
): Promise<ClassLeaderboardEntry[]> {
  if (staffUser.role !== 'TEACHER' && staffUser.role !== 'ADMINISTRATOR') {
    return [];
  }

  const rows = computeClassPerformanceRows(input);
  if (rows.length === 0) return [];

  try {
    const existingSnap = await getDocs(
      query(collection(db, 'classLeaderboardEntries'), where('classId', '==', input.schoolClass.id))
    ).catch(() => null);

    const existingCreatedMap = new Map<string, unknown>();
    if (existingSnap) {
      existingSnap.docs.forEach((d) => {
        existingCreatedMap.set(d.id, (d.data() as { createdAt?: unknown }).createdAt || null);
      });
    }

    const batch = writeBatch(db);
    const saved: ClassLeaderboardEntry[] = [];

    for (const row of rows.slice(0, 250)) {
      const entryId = `${row.classId}_${row.studentId}`;
      if (!VALID_DOC_ID_RE.test(entryId)) continue;
      const ref = doc(db, 'classLeaderboardEntries', entryId);
      const existingCreated = existingCreatedMap.get(entryId);
      const payload: Record<string, unknown> = {
        classId: row.classId,
        className: row.className,
        ...(row.schoolId ? { schoolId: row.schoolId } : {}),
        ...(input.schoolClass.orgDomain ? { orgDomain: input.schoolClass.orgDomain } : {}),
        ...(Array.isArray(input.schoolClass.allowedDomains) && input.schoolClass.allowedDomains.length > 0
          ? { allowedDomains: input.schoolClass.allowedDomains }
          : {}),
        ...(Array.isArray(input.schoolClass.invitedStudentIds) && input.schoolClass.invitedStudentIds.length > 0
          ? { invitedStudentIds: input.schoolClass.invitedStudentIds }
          : {}),
        studentId: row.studentId,
        studentName: row.studentName,
        gradeAveragePct: row.gradeAveragePct,
        gradedCount: row.gradedCount,
        pendingMarksCount: row.pendingMarksCount,
        assignmentCompletionPct: row.assignmentCompletionPct,
        completedAssignmentsCount: row.completedAssignmentsCount,
        totalAssignmentsCount: row.totalAssignmentsCount,
        compositeScore: row.compositeScore,
        classRank: row.classRank,
        updatedBy: staffUser.uid,
        createdAt: existingCreated || serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      batch.set(ref, payload);
      saved.push({
        id: entryId,
        ...row,
        updatedBy: staffUser.uid,
      });
    }

    await batch.commit();
    return saved;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `classLeaderboardEntries/${input.schoolClass.id}`);
  }
}

export async function recordOfficialGrade(
  staffUser: UserProfile,
  input: {
    classId: string;
    schoolId?: string;
    orgDomain?: string;
    gradebookId?: string;
    gradebookName?: string;
    workColumnId?: string;
    assessmentId: string;
    assessmentTitle: string;
    sourceType: 'ASSESSMENT' | 'ASSIGNMENT' | 'GOOGLE_FORM' | 'GRADEBOOK';
    studentId: string;
    studentName: string;
    score: number;
    maxScore: number;
    letterGrade: string;
    remarks?: string;
  }
): Promise<string> {
  if (staffUser.role !== 'TEACHER' && staffUser.role !== 'ADMINISTRATOR') {
    throw new Error('Only Teachers and Administrators can record grades.');
  }

  const safeMax = Math.max(1, Math.min(1000, Number(input.maxScore) || 100));
  const safeScore = Math.max(0, Math.min(safeMax, Number(input.score) || 0));
  const rawId = input.gradebookId && input.workColumnId
    ? `gb_${input.gradebookId.slice(0, 24)}_${input.workColumnId.slice(0, 28)}_${input.studentId.slice(0, 36)}`
    : `${input.classId.slice(0, 36)}_${input.assessmentId.slice(0, 44)}_${input.studentId.slice(0, 40)}`;
  const deterministicId = rawId.replace(/[^a-zA-Z0-9_-]/g, '_');
  const resolvedDomain = (
    input.orgDomain ||
    staffUser.orgDomain ||
    staffUser.email.split('@')[1] ||
    ''
  )
    .trim()
    .toLowerCase();

  try {
    const ref = doc(db, 'grades', deterministicId);
    const existing = await getDoc(ref).catch(() => null);
    const baseData: Record<string, unknown> = {
      classId: input.classId.slice(0, 128),
      ...(input.schoolId ? { schoolId: input.schoolId.slice(0, 128) } : {}),
      ...(resolvedDomain ? { orgDomain: resolvedDomain.slice(0, 120) } : {}),
      ...(input.gradebookId ? { gradebookId: input.gradebookId.slice(0, 128) } : {}),
      ...(input.gradebookName ? { gradebookName: input.gradebookName.slice(0, 140) } : {}),
      ...(input.workColumnId ? { workColumnId: input.workColumnId.slice(0, 128) } : {}),
      assessmentId: input.assessmentId.slice(0, 128),
      assessmentTitle: input.assessmentTitle.slice(0, 160),
      sourceType: input.sourceType,
      studentId: input.studentId.slice(0, 128),
      studentName: input.studentName.slice(0, 120),
      score: safeScore,
      maxScore: safeMax,
      letterGrade: input.letterGrade.slice(0, 10),
      remarks: (input.remarks || '').trim().slice(0, 600),
      recordedBy: staffUser.uid,
      recordedByName: staffUser.displayName.slice(0, 120),
      recordedByRole: staffUser.role,
      updatedAt: serverTimestamp(),
    };

    if (existing && existing.exists()) {
      await updateDoc(ref, baseData);
    } else {
      await setDoc(ref, {
        ...baseData,
        createdAt: serverTimestamp(),
      });
    }
    return deterministicId;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `grades/${deterministicId}`);
  }
}

export function normalizeDomainFromEmail(emailOrDomain?: string | null): string {
  const clean = (emailOrDomain || '').trim().toLowerCase();
  if (!clean) return 'edupulse.edu';
  if (clean.includes('@')) {
    return clean.split('@')[1] || 'edupulse.edu';
  }
  return clean.replace(/^https?:\/\//, '').split('/')[0];
}

export function resolveClassAllowedDomains(user: UserProfile, chosenSchool?: School): string[] {
  const userDomain = normalizeDomainFromEmail(user.orgDomain || user.email);
  const schoolDomains = [
    chosenSchool?.domain || '',
    ...(chosenSchool?.verifiedDomains || []),
    ...(chosenSchool?.trustedDomains || []),
  ]
    .map((d) => normalizeDomainFromEmail(d))
    .filter((d) => d && d !== 'edupulse.edu');
  return Array.from(new Set([userDomain, ...schoolDomains].filter(Boolean))).slice(0, 20);
}

export async function createDomainClassWithInvite(
  staffUser: UserProfile,
  input: {
    name: string;
    gradeLevel: string;
    subjectId: string;
    subjectName: string;
    school?: School;
    room: string;
    schedule: string;
    visibilityScope?: 'DOMAIN_ONLY' | 'DOMAIN_AND_JOIN_CODE';
    generateInviteCode?: boolean;
  }
): Promise<{ classId: string; inviteCode?: string }> {
  if (staffUser.role !== 'TEACHER' && staffUser.role !== 'ADMINISTRATOR') {
    throw new Error('Only Teachers and Administrators can create classes.');
  }
  const orgDomain = normalizeDomainFromEmail(staffUser.orgDomain || staffUser.email);
  const allowedDomains = resolveClassAllowedDomains(staffUser, input.school);
  const visibilityScope = input.visibilityScope || 'DOMAIN_AND_JOIN_CODE';
  const shouldGenerateCode = input.generateInviteCode ?? visibilityScope === 'DOMAIN_AND_JOIN_CODE';

  let rawCode = '';
  let codePreview = '';
  let codeHash = '';
  if (shouldGenerateCode) {
    rawCode = normalizeSchoolJoinCode(generateRandomJoinCode('CLS'));
    codePreview = `${rawCode.slice(0, 5)}••••${rawCode.slice(-3)}`;
    codeHash = await sha256Hex(rawCode);
  }

  const classId = await createRecord('classes', {
    name: input.name.trim().slice(0, 100),
    gradeLevel: input.gradeLevel.trim().slice(0, 40) || 'S2',
    ...(input.school ? { schoolId: input.school.id, schoolName: input.school.name } : {}),
    orgDomain,
    allowedDomains,
    visibilityScope,
    ...(codePreview ? { inviteCodePreview: codePreview } : {}),
    invitedStudentIds: [],
    subjectId: input.subjectId,
    subjectName: input.subjectName.slice(0, 100),
    teacherId: staffUser.uid,
    teacherName: staffUser.displayName.slice(0, 120),
    room: input.room.trim().slice(0, 60),
    schedule: input.schedule.trim().slice(0, 160),
    status: 'ACTIVE',
    createdBy: staffUser.uid,
  });

  if (shouldGenerateCode && codeHash) {
    await setDoc(doc(db, 'classJoinCodes', codeHash), {
      classId,
      className: input.name.trim().slice(0, 100),
      ...(input.school ? { schoolId: input.school.id, schoolName: input.school.name } : {}),
      orgDomain,
      teacherId: staffUser.uid,
      teacherName: staffUser.displayName.slice(0, 120),
      codePreview,
      active: true,
      usesCount: 0,
      createdBy: staffUser.uid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  }

  return { classId, inviteCode: rawCode || undefined };
}

export async function createClassJoinInvite(
  staffUser: UserProfile,
  schoolClass: SchoolClass
): Promise<{ inviteCode: string; codePreview: string }> {
  if (staffUser.role !== 'TEACHER' && staffUser.role !== 'ADMINISTRATOR') {
    throw new Error('Only Teachers and Administrators can issue class join codes.');
  }
  const orgDomain = normalizeDomainFromEmail(
    schoolClass.orgDomain || staffUser.orgDomain || staffUser.email
  );
  const rawCode = normalizeSchoolJoinCode(generateRandomJoinCode('CLS'));
  const codePreview = `${rawCode.slice(0, 5)}••••${rawCode.slice(-3)}`;
  const codeHash = await sha256Hex(rawCode);

  await setDoc(doc(db, 'classJoinCodes', codeHash), {
    classId: schoolClass.id,
    className: schoolClass.name.slice(0, 100),
    ...(schoolClass.schoolId ? { schoolId: schoolClass.schoolId } : {}),
    ...(schoolClass.schoolName ? { schoolName: schoolClass.schoolName } : {}),
    orgDomain,
    teacherId: schoolClass.teacherId || staffUser.uid,
    teacherName: schoolClass.teacherName || staffUser.displayName,
    codePreview,
    active: true,
    usesCount: 0,
    createdBy: staffUser.uid,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  await updateDoc(doc(db, 'classes', schoolClass.id), {
    inviteCodePreview: codePreview,
    visibilityScope: 'DOMAIN_AND_JOIN_CODE',
    updatedAt: serverTimestamp(),
  });

  return { inviteCode: rawCode, codePreview };
}

export async function redeemClassJoinCode(
  studentUser: UserProfile,
  rawCode: string,
  relatedGradebookIds: string[] = []
): Promise<{ classId: string; className: string }> {
  const normalized = normalizeSchoolJoinCode(rawCode);
  if (normalized.length < 6) {
    throw new Error('Enter a valid class invite code.');
  }
  const codeHash = await sha256Hex(normalized);
  const inviteRef = doc(db, 'classJoinCodes', codeHash);
  const inviteSnap = await getDoc(inviteRef);
  if (!inviteSnap.exists()) {
    throw new Error('Invalid class invite code. Double-check with your teacher.');
  }
  const inviteData = inviteSnap.data() as ClassJoinInvite;
  if (!inviteData.active) {
    throw new Error('This class invite code has been deactivated by the teacher.');
  }

  const enrollmentId = `${inviteData.classId}_${studentUser.uid}`;
  const enrollmentRef = doc(db, 'enrollments', enrollmentId);
  const existingEnroll = await getDoc(enrollmentRef).catch(() => null);
  if (!existingEnroll || !existingEnroll.exists()) {
    await setDoc(enrollmentRef, {
      classId: inviteData.classId,
      className: inviteData.className,
      ...(inviteData.schoolId ? { schoolId: inviteData.schoolId } : {}),
      ...(inviteData.orgDomain ? { orgDomain: inviteData.orgDomain } : {}),
      inviteCodeHash: codeHash,
      studentId: studentUser.uid,
      studentName: studentUser.displayName.slice(0, 120),
      studentEmail: studentUser.email.slice(0, 200),
      status: 'ACTIVE',
      enrolledBy: studentUser.uid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  }

  await updateDoc(doc(db, 'classes', inviteData.classId), {
    invitedStudentIds: arrayUnion(studentUser.uid),
    updatedAt: serverTimestamp(),
  });

  await updateDoc(inviteRef, {
    usesCount: (Number(inviteData.usesCount) || 0) + 1,
    updatedAt: serverTimestamp(),
  }).catch(() => {});

  // Also add student to any related gradebooks' invitedStudentIds so connected gradebooks appear live
  if (relatedGradebookIds.length > 0) {
    await Promise.all(
      relatedGradebookIds.map((gbId) =>
        updateDoc(doc(db, 'gradebooks', gbId), {
          invitedStudentIds: arrayUnion(studentUser.uid),
          updatedAt: serverTimestamp(),
        }).catch(() => {})
      )
    );
  }

  return { classId: inviteData.classId, className: inviteData.className };
}

export async function createNamedGradebook(
  staffUser: UserProfile,
  input: {
    title: string;
    description?: string;
    termLabel?: string;
    schoolClass: SchoolClass;
    initialColumns?: GradebookWorkColumn[];
  }
): Promise<string> {
  if (staffUser.role !== 'TEACHER' && staffUser.role !== 'ADMINISTRATOR') {
    throw new Error('Only Teachers and Administrators can create named gradebooks.');
  }
  const cleanTitle = input.title.trim().slice(0, 140);
  if (cleanTitle.length < 2) {
    throw new Error('Enter a name for the gradebook.');
  }
  const orgDomain = normalizeDomainFromEmail(
    input.schoolClass.orgDomain || staffUser.orgDomain || staffUser.email
  );
  const allowedDomains = Array.from(
    new Set([orgDomain, ...(input.schoolClass.allowedDomains || [])].filter(Boolean))
  ).slice(0, 20);

  return createRecord('gradebooks', {
    title: cleanTitle,
    ...(input.description?.trim() ? { description: input.description.trim().slice(0, 600) } : {}),
    ...(input.termLabel?.trim() ? { termLabel: input.termLabel.trim().slice(0, 60) } : {}),
    classId: input.schoolClass.id,
    className: input.schoolClass.name.slice(0, 100),
    ...(input.schoolClass.schoolId ? { schoolId: input.schoolClass.schoolId } : {}),
    ...(input.schoolClass.schoolName ? { schoolName: input.schoolClass.schoolName } : {}),
    orgDomain,
    allowedDomains,
    ...(Array.isArray(input.schoolClass.invitedStudentIds) && input.schoolClass.invitedStudentIds.length > 0
      ? { invitedStudentIds: input.schoolClass.invitedStudentIds }
      : {}),
    teacherId: input.schoolClass.teacherId || staffUser.uid,
    createdBy: staffUser.uid,
    createdByName: staffUser.displayName.slice(0, 120),
    createdByRole: staffUser.role,
    workColumns: (input.initialColumns || []).slice(0, 80),
    status: 'ACTIVE',
  });
}

export async function addGradebookWorkColumn(
  staffUser: UserProfile,
  gradebook: Gradebook,
  input: {
    title: string;
    category: GradebookWorkCategory;
    maxScore: number;
    date?: string;
    weightPct?: number;
  }
): Promise<GradebookWorkColumn> {
  if (staffUser.role !== 'TEACHER' && staffUser.role !== 'ADMINISTRATOR') {
    throw new Error('Only Teachers and Administrators can add work columns to a gradebook.');
  }
  const cleanTitle = input.title.trim().slice(0, 120);
  if (!cleanTitle) {
    throw new Error('Work column name is required (e.g. Quiz 1 or Midterm Exam).');
  }
  const newCol: GradebookWorkColumn = {
    id: `col_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
    title: cleanTitle,
    category: input.category,
    maxScore: Math.max(1, Math.min(1000, Number(input.maxScore) || 100)),
    ...(input.date ? { date: input.date } : {}),
    ...(typeof input.weightPct === 'number' && input.weightPct > 0
      ? { weightPct: Math.min(100, Math.round(input.weightPct)) }
      : {}),
  };
  const nextCols = [...(gradebook.workColumns || []), newCol].slice(0, 80);
  await updateRecord('gradebooks', gradebook.id, { workColumns: nextCols });
  return newCol;
}

export async function removeGradebookWorkColumn(
  staffUser: UserProfile,
  gradebook: Gradebook,
  columnId: string
): Promise<void> {
  if (staffUser.role !== 'TEACHER' && staffUser.role !== 'ADMINISTRATOR') {
    throw new Error('Only Teachers and Administrators can edit gradebook columns.');
  }
  const nextCols = (gradebook.workColumns || []).filter((c) => c.id !== columnId);
  await updateRecord('gradebooks', gradebook.id, { workColumns: nextCols });
}

export async function recordGradebookWorkMark(
  staffUser: UserProfile,
  input: {
    gradebook: Gradebook;
    workColumn: GradebookWorkColumn;
    studentId: string;
    studentName: string;
    score: number;
    remarks?: string;
    letterGrade: string;
  }
): Promise<string> {
  return recordOfficialGrade(staffUser, {
    classId: input.gradebook.classId,
    schoolId: input.gradebook.schoolId,
    orgDomain: input.gradebook.orgDomain,
    gradebookId: input.gradebook.id,
    gradebookName: input.gradebook.title,
    workColumnId: input.workColumn.id,
    assessmentId: input.workColumn.id,
    assessmentTitle: input.workColumn.title,
    sourceType: 'GRADEBOOK',
    studentId: input.studentId,
    studentName: input.studentName,
    score: input.score,
    maxScore: input.workColumn.maxScore,
    letterGrade: input.letterGrade,
    remarks: input.remarks,
  });
}

function generateAttendanceCodeToken(): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let out = '';
  if (typeof globalThis !== 'undefined' && globalThis.crypto?.getRandomValues) {
    const bytes = new Uint8Array(6);
    globalThis.crypto.getRandomValues(bytes);
    for (let i = 0; i < 6; i += 1) {
      out += alphabet[bytes[i] % alphabet.length];
    }
    return out;
  }
  for (let i = 0; i < 6; i += 1) {
    out += alphabet[Math.floor(Math.random() * alphabet.length)];
  }
  return out;
}

export async function createSecureAttendanceSession(
  staffUser: UserProfile,
  schoolClass: SchoolClass,
  sessionDate: string,
  durationMinutes = 20
): Promise<{ session: AttendanceSession; qrToken: string }> {
  if (staffUser.role !== 'TEACHER' && staffUser.role !== 'ADMINISTRATOR') {
    throw new Error('Only Teachers and Administrators can open SmartAttend sessions.');
  }
  const safeDuration = Math.max(5, Math.min(180, Number(durationMinutes) || 20));
  const expiresMs = Date.now() + safeDuration * 60_000;
  const expiresAt = new Date(expiresMs).toISOString();
  const expiresAtTs = Timestamp.fromMillis(expiresMs);

  const qrToken = generateAttendanceCodeToken();
  const tokenHash = await sha256Hex(qrToken);
  const orgDomain = normalizeDomainFromEmail(
    schoolClass.orgDomain || staffUser.orgDomain || staffUser.email
  );
  const allowedDomains = Array.from(
    new Set([orgDomain, ...(schoolClass.allowedDomains || [])].filter(Boolean))
  ).slice(0, 20);
  const invitedStudentIds = Array.isArray(schoolClass.invitedStudentIds)
    ? schoolClass.invitedStudentIds.slice(0, 1000)
    : [];

  const sessionRef = doc(collection(db, 'attendanceSessions'));
  const sessionId = sessionRef.id;
  const batch = writeBatch(db);

  batch.set(sessionRef, {
    classId: schoolClass.id,
    className: schoolClass.name.slice(0, 100),
    teacherId: staffUser.uid,
    sessionDate: sessionDate.slice(0, 20),
    tokenHash,
    expiresAt,
    expiresAtTs,
    status: 'OPEN',
    orgDomain,
    allowedDomains,
    ...(invitedStudentIds.length > 0 ? { invitedStudentIds } : {}),
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  batch.set(doc(db, 'attendanceSessionSecrets', sessionId), {
    sessionId,
    classId: schoolClass.id,
    teacherId: staffUser.uid,
    qrToken,
    tokenHash,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  batch.set(doc(db, 'attendanceCodeTickets', tokenHash), {
    sessionId,
    classId: schoolClass.id,
    className: schoolClass.name.slice(0, 100),
    teacherId: staffUser.uid,
    sessionDate: sessionDate.slice(0, 20),
    expiresAt,
    expiresAtTs,
    status: 'OPEN',
    active: true,
    orgDomain,
    allowedDomains,
    ...(invitedStudentIds.length > 0 ? { invitedStudentIds } : {}),
    createdBy: staffUser.uid,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  await batch.commit();

  return {
    qrToken,
    session: {
      id: sessionId,
      classId: schoolClass.id,
      className: schoolClass.name.slice(0, 100),
      teacherId: staffUser.uid,
      sessionDate: sessionDate.slice(0, 20),
      tokenHash,
      expiresAt,
      expiresAtTs,
      status: 'OPEN',
      orgDomain,
      allowedDomains,
      ...(invitedStudentIds.length > 0 ? { invitedStudentIds } : {}),
    },
  };
}

export async function toggleSecureAttendanceSessionStatus(
  staffUser: UserProfile,
  session: AttendanceSession,
  nextStatus: 'OPEN' | 'CLOSED'
): Promise<void> {
  if (staffUser.role !== 'TEACHER' && staffUser.role !== 'ADMINISTRATOR') {
    throw new Error('Only Teachers and Administrators can update attendance sessions.');
  }
  await updateDoc(doc(db, 'attendanceSessions', session.id), {
    status: nextStatus,
    updatedAt: serverTimestamp(),
  });
  if (session.tokenHash) {
    await updateDoc(doc(db, 'attendanceCodeTickets', session.tokenHash), {
      status: nextStatus,
      active: nextStatus === 'OPEN',
      updatedAt: serverTimestamp(),
    }).catch(() => {});
  }
}

export async function submitStudentAttendanceCheckIn(
  studentUser: UserProfile,
  rawInput: string,
  liveSessions: AttendanceSession[],
  liveRecords: AttendanceRecord[]
): Promise<{ status: 'CHECKED_IN' | 'ALREADY_CHECKED_IN'; className: string; sessionDate: string }> {
  const trimmed = rawInput.trim();
  if (!trimmed) {
    throw new Error('Enter your 6-character attendance code or scan a QR code.');
  }
  const cleanToken = (trimmed.includes(':') ? trimmed.split(':').pop() || trimmed : trimmed)
    .trim()
    .toUpperCase();
  if (cleanToken.length < 4) {
    throw new Error('Attendance code is incomplete. Enter the full classroom code.');
  }

  const codeHash = await sha256Hex(cleanToken);
  let targetSessionId = '';
  let targetClassId = '';
  let targetClassName = '';
  let targetSessionDate = '';
  let targetExpiresAt = '';
  let targetStatus: 'OPEN' | 'CLOSED' = 'CLOSED';
  let hasHashedTicket = false;

  const ticketSnap = await getDoc(doc(db, 'attendanceCodeTickets', codeHash)).catch(() => null);
  if (ticketSnap && ticketSnap.exists()) {
    const ticket = ticketSnap.data() as AttendanceCodeTicket;
    targetSessionId = ticket.sessionId;
    targetClassId = ticket.classId;
    targetClassName = ticket.className;
    targetSessionDate = ticket.sessionDate;
    targetExpiresAt = ticket.expiresAt;
    targetStatus = ticket.active && ticket.status === 'OPEN' ? 'OPEN' : 'CLOSED';
    hasHashedTicket = true;
  } else {
    const legacyMatch = liveSessions.find(
      (s) =>
        s.status === 'OPEN' &&
        ((s.qrToken && s.qrToken.toUpperCase() === cleanToken) || s.id === trimmed)
    );
    if (legacyMatch) {
      targetSessionId = legacyMatch.id;
      targetClassId = legacyMatch.classId;
      targetClassName = legacyMatch.className;
      targetSessionDate = legacyMatch.sessionDate;
      targetExpiresAt = legacyMatch.expiresAt;
      targetStatus = legacyMatch.status;
    }
  }

  if (!targetSessionId || targetStatus !== 'OPEN') {
    throw new Error(
      'No open attendance session matches that code. Double-check the code or ask your teacher if the session was closed.'
    );
  }
  if (targetExpiresAt && new Date(targetExpiresAt).getTime() < Date.now()) {
    throw new Error('This attendance code has expired. Ask your teacher to open a new session.');
  }

  const deterministicId = `${targetSessionId}_${studentUser.uid}`;
  const alreadyPresent = liveRecords.some(
    (r) => r.id === deterministicId || (r.sessionId === targetSessionId && r.studentId === studentUser.uid)
  );
  if (alreadyPresent) {
    return {
      status: 'ALREADY_CHECKED_IN',
      className: targetClassName || 'your class',
      sessionDate: targetSessionDate,
    };
  }

  const orgDomain = normalizeDomainFromEmail(studentUser.orgDomain || studentUser.email);
  const batch = writeBatch(db);

  batch.set(doc(db, 'attendanceRecords', deterministicId), {
    sessionId: targetSessionId,
    classId: targetClassId,
    className: targetClassName,
    ...(studentUser.schoolId ? { schoolId: studentUser.schoolId } : {}),
    ...(orgDomain ? { orgDomain } : {}),
    ...(hasHashedTicket ? { submittedTokenHash: codeHash } : {}),
    studentId: studentUser.uid,
    studentName: studentUser.displayName,
    status: 'PRESENT',
    method: 'QR_SCAN',
    markedBy: studentUser.uid,
    sessionDate: targetSessionDate,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  batch.set(doc(collection(db, 'attendanceAuditLogs')), {
    recordId: deterministicId,
    sessionId: targetSessionId,
    classId: targetClassId,
    studentId: studentUser.uid,
    previousStatus: 'UNMARKED',
    newStatus: 'PRESENT',
    reason: 'Verified student QR / attendance code check-in',
    actorId: studentUser.uid,
    actorName: studentUser.displayName,
    createdAt: serverTimestamp(),
  });

  try {
    await batch.commit();
  } catch (err: unknown) {
    const rawMsg = err instanceof Error ? err.message : String(err);
    if (rawMsg.toLowerCase().includes('permission') || rawMsg.toLowerCase().includes('insufficient')) {
      throw new Error(
        'Check-in denied: ensure you are enrolled in this class (or signed into the same school domain) and the code is still open.'
      );
    }
    throw err;
  }

  return {
    status: 'CHECKED_IN',
    className: targetClassName || 'your class',
    sessionDate: targetSessionDate,
  };
}









