import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  BellRing,
  Building2,
  Camera,
  CheckCircle2,
  Download,
  Image as ImageIcon,
  Printer,
  QrCode,
  RefreshCw,
  Search,
  ShieldCheck,
  UserCheck,
  UserPlus,
  Users,
  XCircle,
} from 'lucide-react';
import jsQR from 'jsqr';
import QRCode from 'qrcode';
import { addDoc, collection, doc, serverTimestamp, setDoc } from 'firebase/firestore';
import {
  connectWorkspaceScopes,
  db,
} from '../../lib/firebase';
import {
  createRecord,
  createSecureAttendanceSession,
  logAuditEvent,
  submitStudentAttendanceCheckIn,
  syncGoogleClassroomCourseAndRoster,
  toggleSecureAttendanceSessionStatus,
  updateRecord,
} from '../../lib/firestoreService';
import { trackAsyncActivity } from '../../lib/portalActivityBus';
import { listClassroomCourses, listClassroomStudents } from '../../lib/workspace';
import { BrandLogo, resolveSchoolLogo } from '../../lib/branding';
import { exportToCsv, printReportPdf } from '../../lib/exportUtils';
import { todayIso } from '../../lib/holidays';
import { ModuleContextProps } from '../../lib/roleTheme';
import {
  AttendanceAuditLog,
  AttendanceRecord,
  AttendanceSession,
  AttendanceSessionSecret,
  Enrollment,
  School,
  SchoolClass,
  Subject,
  UserProfile,
} from '../../types/academic';
import { ClassicProportionPieChart } from '../ClassicProportionPieChart';
import { MemphisIllustration } from '../MemphisIllustration';

type RosterFilterStatus = 'ALL' | 'UNMARKED' | AttendanceRecord['status'];

const STATUS_BUTTONS: Array<{
  value: AttendanceRecord['status'];
  label: string;
  activeCls: string;
}> = [
  {
    value: 'PRESENT',
    label: 'Present',
    activeCls: 'border-emerald-600 bg-emerald-600 text-white shadow-xs',
  },
  {
    value: 'LATE',
    label: 'Late',
    activeCls: 'border-amber-500 bg-amber-500 text-white shadow-xs',
  },
  {
    value: 'ABSENT',
    label: 'Absent',
    activeCls: 'border-rose-600 bg-rose-600 text-white shadow-xs',
  },
  {
    value: 'EXCUSED',
    label: 'Excused',
    activeCls: 'border-sky-600 bg-sky-600 text-white shadow-xs',
  },
];

export const SmartAttendView: React.FC<
  ModuleContextProps & {
    schools: School[];
    classes: SchoolClass[];
    subjects?: Subject[];
    enrollments: Enrollment[];
    sessions: AttendanceSession[];
    sessionSecrets?: AttendanceSessionSecret[];
    records: AttendanceRecord[];
    auditLogs: AttendanceAuditLog[];
    allUsers: UserProfile[];
  }
> = ({
  user,
  palette,
  notify,
  askConfirm,
  schools,
  classes,
  subjects = [],
  enrollments,
  sessions,
  sessionSecrets = [],
  records,
  auditLogs,
  allUsers,
}) => {
  const isAdmin = user.role === 'ADMINISTRATOR';
  const isStaff = user.role === 'TEACHER' || isAdmin;
  const students = useMemo(() => allUsers.filter((u) => u.role === 'STUDENT'), [allUsers]);

  // ---------------------------------------------------------------------------
  // Account-Scoped School & Class Filtering
  // ---------------------------------------------------------------------------
  const defaultSchoolId = useMemo(() => {
    if (user.schoolId && schools.some((s) => s.id === user.schoolId)) {
      return user.schoolId;
    }
    if (user.policyMatchedSchoolId && schools.some((s) => s.id === user.policyMatchedSchoolId)) {
      return user.policyMatchedSchoolId;
    }
    return isAdmin ? 'ALL' : schools.find((s) => s.status !== 'ARCHIVED')?.id || '';
  }, [user.schoolId, user.policyMatchedSchoolId, schools, isAdmin]);

  const [selectedSchoolId, setSelectedSchoolId] = useState<string>(defaultSchoolId);
  const [teacherScope, setTeacherScope] = useState<'SCHOOL' | 'MINE'>('SCHOOL');

  useEffect(() => {
    if (!isAdmin && defaultSchoolId && selectedSchoolId !== defaultSchoolId) {
      setSelectedSchoolId(defaultSchoolId);
    }
  }, [isAdmin, defaultSchoolId, selectedSchoolId]);

  const accountSchool = useMemo(
    () => schools.find((s) => s.id === selectedSchoolId) || null,
    [schools, selectedSchoolId]
  );

  const visibleClasses = useMemo(() => {
    const activeClasses = classes.filter((c) => c.status !== 'ARCHIVED');
    if (user.role === 'STUDENT') {
      const enrolledIds = new Set(
        enrollments
          .filter((e) => e.studentId === user.uid && e.status === 'ACTIVE')
          .map((e) => e.classId)
      );
      const schoolScoped = activeClasses.filter(
        (c) =>
          enrolledIds.has(c.id) ||
          !selectedSchoolId ||
          !c.schoolId ||
          c.schoolId === selectedSchoolId
      );
      return schoolScoped;
    }
    if (isAdmin) {
      if (!selectedSchoolId || selectedSchoolId === 'ALL') return activeClasses;
      return activeClasses.filter((c) => c.schoolId === selectedSchoolId || !c.schoolId);
    }
    // Teacher: scoped to account school OR classes they directly teach
    const schoolClasses = activeClasses.filter(
      (c) =>
        c.teacherId === user.uid ||
        !selectedSchoolId ||
        !c.schoolId ||
        c.schoolId === selectedSchoolId
    );
    return teacherScope === 'MINE'
      ? schoolClasses.filter((c) => c.teacherId === user.uid)
      : schoolClasses;
  }, [classes, enrollments, user.role, user.uid, isAdmin, selectedSchoolId, teacherScope]);

  const [selectedClassId, setSelectedClassId] = useState<string>(visibleClasses[0]?.id || '');
  const [selectedDate, setSelectedDate] = useState<string>(todayIso());
  const [manualSessionOverrideId, setManualSessionOverrideId] = useState<string>('');

  useEffect(() => {
    if (visibleClasses.length === 0) {
      setSelectedClassId('');
      return;
    }
    if (!visibleClasses.some((c) => c.id === selectedClassId)) {
      setSelectedClassId(visibleClasses[0].id);
    }
  }, [visibleClasses, selectedClassId]);

  const activeClass = useMemo(
    () => visibleClasses.find((c) => c.id === selectedClassId) || null,
    [visibleClasses, selectedClassId]
  );

  // Matching sessions for selected class & date
  const classSessions = useMemo(
    () =>
      sessions
        .filter((s) => s.classId === selectedClassId)
        .sort((a, b) => b.sessionDate.localeCompare(a.sessionDate)),
    [sessions, selectedClassId]
  );

  const activeSession = useMemo(() => {
    if (manualSessionOverrideId) {
      const explicit = classSessions.find((s) => s.id === manualSessionOverrideId);
      if (explicit) return explicit;
    }
    const forDate = classSessions.filter((s) => s.sessionDate === selectedDate);
    return forDate.find((s) => s.status === 'OPEN') || forDate[0] || null;
  }, [classSessions, manualSessionOverrideId, selectedDate]);

  useEffect(() => {
    setManualSessionOverrideId('');
  }, [selectedClassId, selectedDate]);

  // ---------------------------------------------------------------------------
  // QR Session Generator & Student Scanner State
  // ---------------------------------------------------------------------------
  const [durationMins, setDurationMins] = useState(20);
  const [creatingSession, setCreatingSession] = useState(false);
  const [qrImages, setQrImages] = useState<Record<string, string>>({});
  const [localSecretTokens, setLocalSecretTokens] = useState<Record<string, string>>({});

  const [tokenInput, setTokenInput] = useState('');
  const [cameraActive, setCameraActive] = useState(false);
  const [scanningPhoto, setScanningPhoto] = useState(false);
  const [checkingIn, setCheckingIn] = useState(false);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const scanRafRef = useRef<number | null>(null);
  const qrCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const qrPhotoInputRef = useRef<HTMLInputElement | null>(null);

  // ---------------------------------------------------------------------------
  // Student Roster Table State
  // ---------------------------------------------------------------------------
  const [rosterSearch, setRosterSearch] = useState('');
  const [rosterStatusFilter, setRosterStatusFilter] = useState<RosterFilterStatus>('ALL');
  const [savingStudentId, setSavingStudentId] = useState<string | null>(null);
  const [bulkBusy, setBulkBusy] = useState(false);
  const [enrollCandidateId, setEnrollCandidateId] = useState('');
  const [enrolling, setEnrolling] = useState(false);
  const [historySearch, setHistorySearch] = useState('');
  const [syncingClassroom, setSyncingClassroom] = useState(false);
  const [classroomSyncError, setClassroomSyncError] = useState<string | null>(null);

  const sessionTokenMap = useMemo(() => {
    const map: Record<string, string> = { ...localSecretTokens };
    sessionSecrets.forEach((sec) => {
      if (sec.sessionId && sec.qrToken) {
        map[sec.sessionId] = sec.qrToken;
      }
    });
    sessions.forEach((s) => {
      if (!map[s.id] && s.qrToken) {
        map[s.id] = s.qrToken;
      }
    });
    return map;
  }, [localSecretTokens, sessionSecrets, sessions]);

  useEffect(() => {
    if (!isStaff) return;
    sessions.slice(0, 6).forEach((s) => {
      const token = sessionTokenMap[s.id];
      if (token && !qrImages[s.id]) {
        QRCode.toDataURL(`EDU:${s.id}:${token}`, { width: 220, margin: 1 })
          .then((url) => setQrImages((prev) => ({ ...prev, [s.id]: url })))
          .catch(() => {});
      }
    });
  }, [isStaff, sessions, sessionTokenMap, qrImages]);

  const extractTokenFromQrPayload = (rawValue: string): string => {
    const trimmed = rawValue.trim();
    if (trimmed.startsWith('EDU:')) {
      const parts = trimmed.split(':');
      return (parts[parts.length - 1] || trimmed).trim();
    }
    return trimmed;
  };

  const stopCamera = () => {
    if (scanRafRef.current !== null) {
      cancelAnimationFrame(scanRafRef.current);
      scanRafRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setCameraActive(false);
  };

  useEffect(() => {
    return () => {
      if (scanRafRef.current !== null) cancelAnimationFrame(scanRafRef.current);
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((t) => t.stop());
      }
    };
  }, []);

  useEffect(() => {
    if (!cameraActive || !streamRef.current) return;
    let active = true;
    const vid = videoRef.current;
    if (vid && vid.srcObject !== streamRef.current) {
      vid.srcObject = streamRef.current;
      void vid.play().catch(() => {});
    }

    const win = window as unknown as {
      BarcodeDetector?: new (opts: { formats: string[] }) => {
        detect: (src: HTMLVideoElement) => Promise<Array<{ rawValue: string }>>;
      };
    };
    const detector = win.BarcodeDetector
      ? new win.BarcodeDetector({ formats: ['qr_code'] })
      : null;
    let lastDecodeMs = 0;

    const scanTick = async (ts: number) => {
      if (!active || !streamRef.current) return;
      const v = videoRef.current;
      if (v && v.readyState >= 2 && v.videoWidth > 0 && v.videoHeight > 0 && ts - lastDecodeMs >= 130) {
        lastDecodeMs = ts;
        let decodedValue = '';

        if (detector) {
          try {
            const codes = await detector.detect(v);
            if (codes.length > 0 && codes[0].rawValue) {
              decodedValue = codes[0].rawValue;
            }
          } catch {
            // Fall through to jsQR
          }
        }

        if (!decodedValue) {
          try {
            const canvas = qrCanvasRef.current || document.createElement('canvas');
            qrCanvasRef.current = canvas;
            const targetW = Math.min(640, v.videoWidth);
            const targetH = Math.round((targetW / v.videoWidth) * v.videoHeight);
            if (canvas.width !== targetW || canvas.height !== targetH) {
              canvas.width = targetW;
              canvas.height = targetH;
            }
            const ctx = canvas.getContext('2d', { willReadFrequently: true });
            if (ctx) {
              ctx.drawImage(v, 0, 0, targetW, targetH);
              const imgData = ctx.getImageData(0, 0, targetW, targetH);
              const code = jsQR(imgData.data, imgData.width, imgData.height, {
                inversionAttempts: 'dontInvert',
              });
              if (code?.data) {
                decodedValue = code.data;
              }
            }
          } catch {
            // Ignore frame error
          }
        }

        if (decodedValue) {
          setTokenInput(extractTokenFromQrPayload(decodedValue));
          stopCamera();
          notify('QR code scanned! Confirm check-in below.', 'success');
          return;
        }
      }
      if (active && streamRef.current) {
        scanRafRef.current = requestAnimationFrame(scanTick);
      }
    };

    scanRafRef.current = requestAnimationFrame(scanTick);
    return () => {
      active = false;
      if (scanRafRef.current !== null) {
        cancelAnimationFrame(scanRafRef.current);
        scanRafRef.current = null;
      }
    };
  }, [cameraActive]);

  const startCamera = async () => {
    if (!navigator.mediaDevices?.getUserMedia) {
      notify('Live camera unavailable in this browser. Upload a QR photo or enter the code manually.', 'info');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } },
        audio: false,
      });
      streamRef.current = stream;
      setCameraActive(true);
    } catch {
      notify('Camera permission denied or blocked. Use "Scan QR Photo" or enter the code manually.', 'error');
    }
  };

  const handleScanQrPhoto = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setScanningPhoto(true);
    try {
      const bitmapUrl = URL.createObjectURL(file);
      const img = await new Promise<HTMLImageElement>((resolve, reject) => {
        const el = new Image();
        el.onload = () => resolve(el);
        el.onerror = () => reject(new Error('Invalid image file.'));
        el.src = bitmapUrl;
      });
      URL.revokeObjectURL(bitmapUrl);

      const scale = Math.min(1, 960 / Math.max(img.width, img.height, 1));
      const w = Math.max(1, Math.round(img.width * scale));
      const h = Math.max(1, Math.round(img.height * scale));
      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('Canvas unavailable.');
      ctx.drawImage(img, 0, 0, w, h);
      const imageData = ctx.getImageData(0, 0, w, h);
      const result = jsQR(imageData.data, imageData.width, imageData.height, {
        inversionAttempts: 'attemptBoth',
      });
      if (!result?.data) {
        notify('No QR code detected in that photo. Try a clearer crop or enter the 6-character code.', 'error');
        return;
      }
      setTokenInput(extractTokenFromQrPayload(result.data));
      notify('QR decoded from photo! Click Check In below.', 'success');
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Unable to scan QR photo.', 'error');
    } finally {
      setScanningPhoto(false);
    }
  };

  // Ensure an attendance session exists for (selectedClassId, selectedDate)
  const ensureSessionForRoster = async (): Promise<AttendanceSession> => {
    if (activeSession) return activeSession;
    const cls = activeClass;
    if (!cls) {
      throw new Error('Select a class before marking student attendance.');
    }
    const created = await createSecureAttendanceSession(user, cls, selectedDate, durationMins);
    setLocalSecretTokens((prev) => ({ ...prev, [created.session.id]: created.qrToken }));
    return created.session;
  };

  const handleGenerateSession = async () => {
    const cls = activeClass || visibleClasses[0];
    if (!cls) {
      notify('Create or seed classes before generating a SmartAttend session.', 'error');
      return;
    }
    setCreatingSession(true);
    try {
      const created = await createSecureAttendanceSession(user, cls, selectedDate, durationMins);
      setLocalSecretTokens((prev) => ({ ...prev, [created.session.id]: created.qrToken }));
      setManualSessionOverrideId(created.session.id);
      notify(`SmartAttend QR session opened for ${cls.name} (Code: ${created.qrToken}).`, 'success');
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Unable to open attendance session.', 'error');
    } finally {
      setCreatingSession(false);
    }
  };

  const handleStudentCheckIn = async (e: React.FormEvent) => {
    e.preventDefault();
    const raw = tokenInput.trim();
    if (!raw) return;

    setCheckingIn(true);
    try {
      const result = await trackAsyncActivity(
        'Verifying attendance code & class enrollment...',
        () => submitStudentAttendanceCheckIn(user, raw, sessions, records)
      );
      setTokenInput('');
      if (result.status === 'ALREADY_CHECKED_IN') {
        notify(`You are already checked in PRESENT for ${result.className}.`, 'info');
      } else {
        notify(`Checked in PRESENT for ${result.className}!`, 'success');
      }
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Unable to check in right now.', 'error');
    } finally {
      setCheckingIn(false);
    }
  };

  // ---------------------------------------------------------------------------
  // Student Roster Derivation for Active Class
  // ---------------------------------------------------------------------------
  interface RosterStudentRow {
    uid: string;
    name: string;
    email: string;
    studentNumber: string;
    externalSource?: string;
    currentRecord: AttendanceRecord | null;
    ratePct: number | null;
    attendedCount: number;
    totalCount: number;
  }

  const classRosterRows = useMemo<RosterStudentRow[]>(() => {
    if (!selectedClassId) return [];
    const userMap = new Map(allUsers.map((u) => [u.uid, u]));
    const activeSessionRecords = activeSession
      ? records.filter((r) => r.sessionId === activeSession.id)
      : [];
    const sessionRecordMap = new Map(activeSessionRecords.map((r) => [r.studentId, r]));

    // Historical class attendance counts per student
    const historyByStudent = new Map<string, { attended: number; total: number }>();
    records
      .filter((r) => r.classId === selectedClassId)
      .forEach((r) => {
        const entry = historyByStudent.get(r.studentId) || { attended: 0, total: 0 };
        entry.total += 1;
        if (r.status === 'PRESENT' || r.status === 'LATE' || r.status === 'EXCUSED') {
          entry.attended += 1;
        }
        historyByStudent.set(r.studentId, entry);
      });

    const studentMap = new Map<
      string,
      { fallbackName: string; email?: string; externalSource?: string }
    >();
    enrollments
      .filter((e) => e.classId === selectedClassId && e.status === 'ACTIVE')
      .forEach((e) =>
        studentMap.set(e.studentId, {
          fallbackName: e.studentName,
          email: e.studentEmail,
          externalSource: e.externalSource,
        })
      );
    activeSessionRecords.forEach((r) => {
      if (!studentMap.has(r.studentId)) {
        studentMap.set(r.studentId, { fallbackName: r.studentName });
      }
    });

    const rows: RosterStudentRow[] = [];
    studentMap.forEach((meta, uid) => {
      const profile = userMap.get(uid);
      const hist = historyByStudent.get(uid);
      const ratePct = hist && hist.total > 0 ? Math.round((hist.attended / hist.total) * 100) : null;
      rows.push({
        uid,
        name: profile?.displayName || meta.fallbackName,
        email: profile?.email || meta.email || '',
        studentNumber: profile?.studentNumber || '',
        externalSource: meta.externalSource,
        currentRecord: sessionRecordMap.get(uid) || null,
        ratePct,
        attendedCount: hist?.attended || 0,
        totalCount: hist?.total || 0,
      });
    });

    return rows.sort((a, b) => a.name.localeCompare(b.name));
  }, [selectedClassId, allUsers, enrollments, records, activeSession]);

  const rosterCounts = useMemo(() => {
    const summary = { TOTAL: classRosterRows.length, UNMARKED: 0, PRESENT: 0, LATE: 0, ABSENT: 0, EXCUSED: 0 };
    classRosterRows.forEach((row) => {
      if (!row.currentRecord) {
        summary.UNMARKED += 1;
      } else {
        summary[row.currentRecord.status] += 1;
      }
    });
    return summary;
  }, [classRosterRows]);

  const filteredRosterRows = useMemo(() => {
    const q = rosterSearch.trim().toLowerCase();
    return classRosterRows.filter((row) => {
      if (rosterStatusFilter === 'UNMARKED' && row.currentRecord) return false;
      if (
        rosterStatusFilter !== 'ALL' &&
        rosterStatusFilter !== 'UNMARKED' &&
        row.currentRecord?.status !== rosterStatusFilter
      ) {
        return false;
      }
      if (!q) return true;
      return (
        row.name.toLowerCase().includes(q) ||
        row.email.toLowerCase().includes(q) ||
        row.studentNumber.toLowerCase().includes(q)
      );
    });
  }, [classRosterRows, rosterSearch, rosterStatusFilter]);

  const enrollableSchoolStudents = useMemo(() => {
    if (!activeClass) return [];
    const enrolledIds = new Set(classRosterRows.map((r) => r.uid));
    return students
      .filter((st) => {
        if (enrolledIds.has(st.uid)) return false;
        if (!activeClass.schoolId || !st.schoolId) return true;
        return st.schoolId === activeClass.schoolId;
      })
      .sort((a, b) => a.displayName.localeCompare(b.displayName));
  }, [activeClass, classRosterRows, students]);

  // ---------------------------------------------------------------------------
  // Table Persistence Handlers (Create vs Update Preserving createdAt)
  // ---------------------------------------------------------------------------
  const persistStudentMark = async (
    sess: AttendanceSession,
    studentUid: string,
    studentName: string,
    nextStatus: AttendanceRecord['status'],
    existingRecord: AttendanceRecord | null
  ) => {
    const recordId = `${sess.id}_${studentUid}`;
    const method: AttendanceRecord['method'] = isAdmin ? 'ADMIN_OVERRIDE' : 'TEACHER_MANUAL';

    if (existingRecord) {
      if (existingRecord.status === nextStatus) return;
      await updateRecord('attendanceRecords', recordId, {
        status: nextStatus,
        method,
        markedBy: user.uid,
        className: sess.className,
        studentName,
        sessionDate: sess.sessionDate,
      });
      await addDoc(collection(db, 'attendanceAuditLogs'), {
        recordId,
        sessionId: sess.id,
        classId: sess.classId,
        studentId: studentUid,
        previousStatus: existingRecord.status,
        newStatus: nextStatus,
        reason: 'SmartAttend roster table status update',
        actorId: user.uid,
        actorName: user.displayName,
        createdAt: serverTimestamp(),
      });
    } else {
      await setDoc(doc(db, 'attendanceRecords', recordId), {
        sessionId: sess.id,
        classId: sess.classId,
        className: sess.className,
        studentId: studentUid,
        studentName,
        status: nextStatus,
        method,
        markedBy: user.uid,
        sessionDate: sess.sessionDate,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  };

  const handleRowStatusClick = async (
    row: RosterStudentRow,
    nextStatus: AttendanceRecord['status']
  ) => {
    if (!isStaff || savingStudentId === row.uid) return;
    setSavingStudentId(row.uid);
    try {
      const sess = await ensureSessionForRoster();
      await persistStudentMark(sess, row.uid, row.name, nextStatus, row.currentRecord);
      notify(`${row.name} marked ${nextStatus}.`, 'success');
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Unable to save attendance status.', 'error');
    } finally {
      setSavingStudentId(null);
    }
  };

  const handleBulkMarkPresent = () => {
    if (!activeClass || filteredRosterRows.length === 0) return;
    const targets = filteredRosterRows.filter((r) => r.currentRecord?.status !== 'PRESENT');
    if (targets.length === 0) {
      notify('All visible students are already marked PRESENT.', 'info');
      return;
    }
    askConfirm({
      title: 'Mark All Visible Students Present',
      description: `Mark ${targets.length} student(s) in ${activeClass.name} (${selectedDate}) as PRESENT?`,
      confirmLabel: `Mark ${targets.length} Present`,
      onConfirm: async () => {
        setBulkBusy(true);
        try {
          const sess = await ensureSessionForRoster();
          for (const row of targets) {
            await persistStudentMark(sess, row.uid, row.name, 'PRESENT', row.currentRecord);
          }
          notify(`Marked ${targets.length} student(s) PRESENT in ${activeClass.name}.`, 'success');
        } catch (err: unknown) {
          notify(err instanceof Error ? err.message : 'Bulk attendance update failed.', 'error');
        } finally {
          setBulkBusy(false);
        }
      },
    });
  };

  const handleSaveRosterAndNotifyAbsent = () => {
    if (!activeClass || classRosterRows.length === 0) return;
    const unmarkedRows = classRosterRows.filter((r) => !r.currentRecord);
    const alreadyAbsent = classRosterRows.filter((r) => r.currentRecord?.status === 'ABSENT');
    const totalToNotify = unmarkedRows.length + alreadyAbsent.length;

    askConfirm({
      title: 'Finalize Class Roll & Notify Absent Students',
      description: `Save roster for ${activeClass.name} (${selectedDate}): mark ${unmarkedRows.length} unmarked student(s) ABSENT and send attendance notifications to all ${totalToNotify} absent student(s)?`,
      confirmLabel: 'Finalize & Notify Absent',
      onConfirm: async () => {
        setBulkBusy(true);
        try {
          const sess = await ensureSessionForRoster();
          for (const row of unmarkedRows) {
            await persistStudentMark(sess, row.uid, row.name, 'ABSENT', null);
          }
          const absentTargets = [...unmarkedRows, ...alreadyAbsent];
          for (const row of absentTargets) {
            await createRecord('notifications', {
              recipientId: row.uid,
              type: 'ATTENDANCE',
              title: `Attendance Notice: ABSENT — ${activeClass.name}`,
              body: `You were marked ABSENT for ${activeClass.name} on ${selectedDate}. Contact ${user.displayName} if excused.`,
              read: false,
              linkTab: 'attendance',
            });
          }
          if (sess.status === 'OPEN') {
            await toggleSecureAttendanceSessionStatus(user, sess, 'CLOSED');
          }
          await logAuditEvent({
            actorId: user.uid,
            actorName: user.displayName,
            actorRole: user.role,
            action: 'FINALIZE_CLASS_ATTENDANCE',
            targetCollection: 'attendanceRecords',
            targetId: sess.id,
            details: `Finalized ${activeClass.name} (${selectedDate}) and notified ${absentTargets.length} absent student(s)`,
          });
          notify(
            `Roster finalized for ${activeClass.name}. ${absentTargets.length} absent student(s) notified.`,
            'success'
          );
        } catch (err: unknown) {
          notify(err instanceof Error ? err.message : 'Failed to finalize roster.', 'error');
        } finally {
          setBulkBusy(false);
        }
      },
    });
  };

  const handleQuickEnrollStudent = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeClass || !enrollCandidateId) return;
    const student = students.find((s) => s.uid === enrollCandidateId);
    if (!student) return;
    setEnrolling(true);
    try {
      await createRecord(
        'enrollments',
        {
          classId: activeClass.id,
          className: activeClass.name,
          studentId: student.uid,
          studentName: student.displayName,
          status: 'ACTIVE',
          enrolledBy: user.uid,
        },
        `${activeClass.id}_${student.uid}`
      );
      setEnrollCandidateId('');
      notify(`Enrolled ${student.displayName} into ${activeClass.name}.`, 'success');
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Unable to enroll student.', 'error');
    } finally {
      setEnrolling(false);
    }
  };

  const handleSyncClassroomAttendance = async (onlyActiveCourse = false) => {
    if (!isStaff) return;
    setSyncingClassroom(true);
    setClassroomSyncError(null);
    try {
      const courses = await listClassroomCourses();
      if (courses.length === 0) {
        notify('No active Google Classroom courses found on this account.', 'info');
        return;
      }

      const targets =
        onlyActiveCourse && activeClass?.classroomCourseId
          ? courses.filter((c) => c.id === activeClass.classroomCourseId)
          : courses;
      const syncList = targets.length > 0 ? targets : courses;

      let firstSyncedClassId = '';
      let totalStudents = 0;

      for (const course of syncList) {
        let roster: Awaited<ReturnType<typeof listClassroomStudents>> = [];
        try {
          roster = await listClassroomStudents(course.id);
        } catch {
          roster = [];
        }
        const synced = await syncGoogleClassroomCourseAndRoster(
          user,
          course,
          roster,
          schools,
          subjects,
          allUsers
        );
        if (!firstSyncedClassId) firstSyncedClassId = synced.classId;
        totalStudents += synced.syncedStudentsCount;
      }

      if (firstSyncedClassId) {
        setSelectedClassId(firstSyncedClassId);
      }
      setRosterStatusFilter('ALL');
      notify(
        `Loaded ${syncList.length} Google Classroom class(es) and ${totalStudents} student attendance roster record(s)!`,
        'success'
      );
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Unable to load Google Classroom attendance roster.';
      if (msg === 'WORKSPACE_AUTH_REQUIRED') {
        setClassroomSyncError(
          'Google Classroom permission is needed to sync classes and load student rosters.'
        );
      } else {
        setClassroomSyncError(msg);
        notify(msg, 'error');
      }
    } finally {
      setSyncingClassroom(false);
    }
  };

  // Filtered Attendance History (Scoped to selected class or search)
  const scopedHistoryRecords = useMemo(() => {
    const q = historySearch.trim().toLowerCase();
    return records
      .filter((r) => {
        if (selectedClassId && r.classId !== selectedClassId) return false;
        if (!q) return true;
        return (
          r.studentName.toLowerCase().includes(q) ||
          (r.className || '').toLowerCase().includes(q) ||
          r.sessionDate.includes(q) ||
          r.status.toLowerCase().includes(q)
        );
      })
      .sort((a, b) => b.sessionDate.localeCompare(a.sessionDate));
  }, [records, selectedClassId, historySearch]);

  const statsChart = useMemo(() => {
    const counts = { PRESENT: 0, LATE: 0, ABSENT: 0, EXCUSED: 0 };
    scopedHistoryRecords.forEach((r) => {
      counts[r.status] = (counts[r.status] || 0) + 1;
    });
    return [
      { label: 'Present', value: counts.PRESENT, color: '#9EBD77' },
      { label: 'Late', value: counts.LATE, color: '#D6C67D' },
      { label: 'Excused', value: counts.EXCUSED, color: '#8BA4C0' },
      { label: 'Absent', value: counts.ABSENT, color: '#E0A27A' },
    ];
  }, [scopedHistoryRecords]);

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
        <div className="flex items-center gap-3">
          <div className="flex h-11 w-14 shrink-0 items-center justify-center rounded-xl border border-slate-200 bg-white p-1 dark:border-slate-700">
            {(() => {
              const attendBrand = resolveSchoolLogo({
                school: accountSchool || undefined,
                schoolId: activeClass?.schoolId || user.schoolId,
                schoolName: activeClass?.schoolName || user.schoolName,
                schools,
              });
              return (
                <BrandLogo
                  src={attendBrand.src}
                  alt={attendBrand.alt}
                  schoolName={activeClass?.schoolName || accountSchool?.name || user.schoolName || 'EduPulse'}
                  schoolCode={accountSchool?.code}
                  className="max-h-full max-w-full object-contain"
                />
              );
            })()}
          </div>
          <MemphisIllustration
            scene="attendance"
            className="hidden h-14 w-24 shrink-0 md:block"
            imgClassName="h-full w-full object-cover bg-white"
          />
          <div>
            <h2 className="font-display text-xl font-bold text-slate-900 dark:text-white">
              SmartAttend QR &amp; Class Attendance Roster
            </h2>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              {activeClass?.schoolName || accountSchool?.name ? `${activeClass?.schoolName || accountSchool?.name} · ` : ''}
              Account-scoped school &amp; class selection · Live student roll table · Auditable attendance records
            </p>
          </div>
        </div>
        {isStaff && (
          <div className="flex flex-wrap items-center gap-2 no-print">
            <button
              type="button"
              onClick={() =>
                exportToCsv(
                  `smartattend-${activeClass?.name.replace(/\s+/g, '-').toLowerCase() || 'network'}-${selectedDate}.csv`,
                  ['Date', 'Class', 'Student', 'Status', 'Method'],
                  scopedHistoryRecords.map((r) => [
                    r.sessionDate,
                    r.className || r.classId,
                    r.studentName,
                    r.status,
                    r.method,
                  ])
                )
              }
              className="inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-xl border border-slate-200 px-3.5 py-2 text-xs font-semibold hover:bg-slate-50 dark:border-slate-700 dark:hover:bg-slate-800"
            >
              <Download className="h-3.5 w-3.5" />
              <span>Export CSV</span>
            </button>
            <button
              type="button"
              onClick={() =>
                printReportPdf(
                  `SmartAttend-${activeClass?.name.replace(/\s+/g, '-') || 'Register'}-${selectedDate}`
                )
              }
              className="inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-xl border border-slate-200 px-3.5 py-2 text-xs font-semibold hover:bg-slate-50 dark:border-slate-700 dark:hover:bg-slate-800"
            >
              <Printer className="h-3.5 w-3.5" />
              <span>Print Register</span>
            </button>
          </div>
        )}
      </div>

      {/* Account-Scoped School, Class & Date Filter Bar */}
      <div className="rounded-2xl border border-slate-200 bg-white p-5 text-xs dark:border-slate-800 dark:bg-slate-900">
        <div className="grid gap-3 md:grid-cols-12">
          <div className="md:col-span-4">
            <label className="mb-1 flex items-center gap-1.5 font-semibold text-slate-700 dark:text-slate-200">
              <Building2 className="h-3.5 w-3.5 text-slate-400" />
              <span>School Scope ({isAdmin ? 'Admin Network' : 'Account School'})</span>
            </label>
            {isAdmin ? (
              <select
                value={selectedSchoolId}
                onChange={(e) => setSelectedSchoolId(e.target.value)}
                className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 dark:border-slate-700 dark:bg-slate-950"
              >
                <option value="ALL">All Partner Schools ({schools.filter((s) => s.status !== 'ARCHIVED').length})</option>
                {schools
                  .filter((s) => s.status !== 'ARCHIVED')
                  .map((sch) => (
                    <option key={sch.id} value={sch.id}>
                      {sch.name} ({sch.code})
                    </option>
                  ))}
              </select>
            ) : (
              <div className="flex h-[38px] items-center justify-between rounded-xl border border-slate-200 bg-slate-50 px-3 font-medium text-slate-800 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200">
                <span className="truncate">
                  {accountSchool?.name || user.schoolName || 'Assigned Partner School'}
                </span>
                {accountSchool?.code && (
                  <span className="ml-2 font-mono text-[10px] text-slate-500">{accountSchool.code}</span>
                )}
              </div>
            )}
          </div>

          <div className="md:col-span-5">
            <div className="mb-1 flex items-center justify-between">
              <label className="font-semibold text-slate-700 dark:text-slate-200">
                Select Class ({visibleClasses.length})
              </label>
              {user.role === 'TEACHER' && (
                <div className="flex items-center gap-1 rounded-lg bg-slate-100 p-0.5 text-[10px] font-semibold dark:bg-slate-800">
                  <button
                    type="button"
                    onClick={() => setTeacherScope('SCHOOL')}
                    className={`rounded-md px-2 py-0.5 transition ${
                      teacherScope === 'SCHOOL'
                        ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-700 dark:text-white'
                        : 'text-slate-500'
                    }`}
                  >
                    School Classes
                  </button>
                  <button
                    type="button"
                    onClick={() => setTeacherScope('MINE')}
                    className={`rounded-md px-2 py-0.5 transition ${
                      teacherScope === 'MINE'
                        ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-700 dark:text-white'
                        : 'text-slate-500'
                    }`}
                  >
                    My Classes
                  </button>
                </div>
              )}
            </div>
            <select
              value={selectedClassId}
              onChange={(e) => setSelectedClassId(e.target.value)}
              className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 dark:border-slate-700 dark:bg-slate-950"
            >
              {visibleClasses.length === 0 && (
                <option value="">No classes in this school yet</option>
              )}
              {visibleClasses.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name} · {c.gradeLevel} {c.schoolName ? `(${c.schoolName})` : ''}
                </option>
              ))}
            </select>
          </div>

          <div className="md:col-span-3">
            <label className="mb-1 block font-semibold text-slate-700 dark:text-slate-200">
              Roll Call Date
            </label>
            <input
              type="date"
              value={selectedDate}
              onChange={(e) => setSelectedDate(e.target.value)}
              className="w-full rounded-xl border border-slate-200 px-3 py-2 font-mono tabular-nums dark:border-slate-700 dark:bg-slate-950"
            />
          </div>
        </div>

        {/* Trusted Domain & Google Classroom Sync Loader Bar */}
        {isStaff && (
          <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-3.5 dark:border-slate-800">
            <div className="flex flex-wrap items-center gap-2 text-[11px]">
              <span
                className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 font-semibold ${
                  user.trustedDomainMatched || accountSchool?.autoTrustVerified || accountSchool?.trustedSyncEnabled
                    ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300'
                    : 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300'
                }`}
              >
                <ShieldCheck className="h-3.5 w-3.5" />
                <span>
                  {user.trustedDomainMatched || accountSchool?.autoTrustVerified
                    ? `Trusted Domain Sync (${user.orgDomain || accountSchool?.domain || 'Verified'})`
                    : 'Google Classroom Sync'}
                </span>
              </span>
              <span className="text-slate-500 dark:text-slate-400">
                Sync Google Classroom courses and load enrolled student rosters straight into SmartAttend.
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {activeClass?.externalSource === 'GOOGLE_CLASSROOM' && (
                <button
                  type="button"
                  disabled={syncingClassroom}
                  onClick={() => void handleSyncClassroomAttendance(true)}
                  className="inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-xl border border-blue-200 bg-blue-50/70 px-3 py-1.5 text-xs font-semibold text-blue-700 hover:bg-blue-100 disabled:opacity-50 dark:border-blue-900/50 dark:bg-blue-950/40 dark:text-blue-300"
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${syncingClassroom ? 'animate-spin' : ''}`} />
                  <span>Reload Class Roster</span>
                </button>
              )}
              <button
                type="button"
                disabled={syncingClassroom}
                onClick={() => void handleSyncClassroomAttendance(false)}
                className={`inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-xl px-3.5 py-1.5 text-xs font-semibold text-white disabled:opacity-50 ${palette.primaryBg}`}
              >
                <RefreshCw className={`h-3.5 w-3.5 ${syncingClassroom ? 'animate-spin' : ''}`} />
                <span>{syncingClassroom ? 'Loading Rosters...' : 'Sync Google Classroom Rosters'}</span>
              </button>
            </div>
          </div>
        )}

        {isStaff && classroomSyncError && (
          <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-800 dark:border-amber-900/50 dark:bg-amber-950/30 dark:text-amber-300">
            <span>{classroomSyncError}</span>
            <button
              type="button"
              onClick={async () => {
                try {
                  await connectWorkspaceScopes('classroom');
                  await handleSyncClassroomAttendance(false);
                } catch (err: unknown) {
                  notify(err instanceof Error ? err.message : 'Google Classroom consent cancelled.', 'error');
                }
              }}
              className="whitespace-nowrap shrink-0 rounded-lg bg-amber-600 px-3 py-1 text-[11px] font-semibold text-white hover:bg-amber-700"
            >
              Connect &amp; Load Classroom Attendance
            </button>
          </div>
        )}
      </div>

      {/* Student QR Check-in */}
      {user.role === 'STUDENT' && (
        <div className="grid gap-6 lg:grid-cols-12">
          <div className="rounded-2xl border border-slate-200 bg-white p-5 lg:col-span-6 dark:border-slate-800 dark:bg-slate-900">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="font-display text-base font-bold text-slate-900 dark:text-white">
                Check In to Class
              </h3>
              <div className="flex flex-wrap items-center gap-1.5">
                <input
                  ref={qrPhotoInputRef}
                  type="file"
                  accept="image/*"
                  capture="environment"
                  onChange={handleScanQrPhoto}
                  className="hidden"
                />
                <button
                  type="button"
                  onClick={() => qrPhotoInputRef.current?.click()}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 px-3 py-1.5 text-xs font-semibold hover:bg-slate-50 dark:border-slate-700"
                >
                  <ImageIcon className="h-3.5 w-3.5 text-blue-600 dark:text-blue-400" />
                  <span>Scan QR Photo</span>
                </button>
                <button
                  type="button"
                  onClick={cameraActive ? stopCamera : startCamera}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 px-3 py-1.5 text-xs font-semibold hover:bg-slate-50 dark:border-slate-700"
                >
                  <Camera className="h-3.5 w-3.5" />
                  <span>{cameraActive ? 'Stop Camera' : 'Scan with Camera'}</span>
                </button>
              </div>
            </div>

            {cameraActive && (
              <div className="relative mt-3 overflow-hidden rounded-xl border border-slate-200 bg-black dark:border-slate-800">
                <video ref={videoRef} autoPlay playsInline muted className="h-52 w-full object-cover" />
                <span aria-hidden="true" className="scan-beam-line pointer-events-none" />
                <div className="bg-slate-900/90 px-3 py-1.5 text-center font-mono text-[10px] text-emerald-300">
                  Point camera at teacher&apos;s QR code — auto-detecting across all browsers
                </div>
              </div>
            )}

            {scanningPhoto && (
              <div className="mt-3 space-y-1.5 rounded-xl border border-blue-200 bg-blue-50/70 px-3 py-2 text-xs text-blue-800 dark:border-blue-900/60 dark:bg-blue-950/35 dark:text-blue-200">
                <span>Scanning QR photo locally...</span>
                <div className="scan-sweep-bar h-1.5 w-full bg-blue-100 dark:bg-slate-800" />
              </div>
            )}

            <form onSubmit={handleStudentCheckIn} className="mt-4 space-y-3 text-xs">
              <label className="font-medium text-slate-600 dark:text-slate-300">
                Enter Classroom QR Token (e.g. from Teacher Screen)
              </label>
              <div className="flex gap-2">
                <input
                  required
                  value={tokenInput}
                  onChange={(e) => setTokenInput(e.target.value)}
                  placeholder="Enter 6-character code or EduPulse QR token"
                  className="flex-1 rounded-xl border border-slate-200 px-3.5 py-2.5 font-mono uppercase dark:border-slate-700 dark:bg-slate-950"
                />
                <button
                  type="submit"
                  disabled={checkingIn}
                  className={`inline-flex items-center gap-1.5 rounded-xl px-4 py-2.5 font-semibold text-white disabled:opacity-50 ${palette.primaryBg}`}
                >
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  <span>{checkingIn ? 'Checking...' : 'Check In'}</span>
                </button>
              </div>
            </form>

            {sessions.filter((s) => s.status === 'OPEN').length > 0 && (
              <div className="mt-4 border-t border-slate-100 pt-3 dark:border-slate-800">
                <div className="text-[11px] font-semibold text-slate-500">Open Campus Sessions Today</div>
                <div className="mt-2 space-y-1.5">
                  {sessions
                    .filter((s) => s.status === 'OPEN')
                    .map((s) => (
                      <div key={s.id} className="flex items-center justify-between rounded-lg bg-slate-50 px-3 py-2 text-xs dark:bg-slate-950">
                        <span className="font-medium text-slate-800 dark:text-slate-200">{s.className}</span>
                        <span className="font-mono text-[11px] text-emerald-600">OPEN · {s.sessionDate}</span>
                      </div>
                    ))}
                </div>
              </div>
            )}
          </div>

          <div className="rounded-2xl border border-slate-200 bg-white p-5 lg:col-span-6 dark:border-slate-800 dark:bg-slate-900">
            <ClassicProportionPieChart
              title={`My Attendance Breakdown${activeClass ? ` — ${activeClass.name}` : ''} (%)`}
              slices={statsChart}
              combineSmallBelowPct={0}
              emptyText="No attendance records recorded for this class yet."
              height={260}
            />
          </div>
        </div>
      )}

      {/* Staff: Interactive Student Roster Attendance Table + QR Session Card */}
      {isStaff && (
        <>
          <div className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
            <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-100 pb-4 dark:border-slate-800">
              <div>
                <div className="flex items-center gap-2">
                  <Users className={`h-4 w-4 ${palette.primaryText}`} />
                  <h3 className="font-display text-base font-bold text-slate-900 dark:text-white">
                    {activeClass ? `${activeClass.name} — Student Attendance Table` : 'Class Student Roster'}
                  </h3>
                </div>
                <p className="mt-1 font-mono text-[11px] text-slate-500 tabular-nums dark:text-slate-400">
                  {activeClass?.schoolName || accountSchool?.name || 'Partner School'} · {selectedDate} ·{' '}
                  {activeSession
                    ? `Session ${sessionTokenMap[activeSession.id] || 'SECURED'} (${activeSession.status})`
                    : 'Auto-creates session on first mark'}
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2 text-xs">
                <button
                  type="button"
                  disabled={bulkBusy || !activeClass || filteredRosterRows.length === 0}
                  onClick={handleBulkMarkPresent}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-200 bg-emerald-50/70 px-3.5 py-2 font-semibold text-emerald-700 hover:bg-emerald-100 disabled:opacity-50 dark:border-emerald-900/50 dark:bg-emerald-950/30 dark:text-emerald-300"
                >
                  <UserCheck className="h-3.5 w-3.5" />
                  <span>Mark All Present</span>
                </button>
                <button
                  type="button"
                  disabled={bulkBusy || !activeClass || classRosterRows.length === 0}
                  onClick={handleSaveRosterAndNotifyAbsent}
                  className={`inline-flex items-center gap-1.5 rounded-xl px-4 py-2 font-semibold text-white disabled:opacity-50 ${palette.primaryBg}`}
                >
                  <BellRing className="h-3.5 w-3.5" />
                  <span>{bulkBusy ? 'Saving...' : 'Save Roster & Notify Absent'}</span>
                </button>
              </div>
            </div>

            {/* Search, Status Filter Tabs & Summary Metrics */}
            <div className="mt-4 flex flex-wrap items-center justify-between gap-3 text-xs">
              <div className="relative min-w-[220px] flex-1 sm:max-w-xs">
                <Search className="pointer-events-none absolute left-3 top-2.5 h-3.5 w-3.5 text-slate-400" />
                <input
                  value={rosterSearch}
                  onChange={(e) => setRosterSearch(e.target.value)}
                  placeholder="Search student name, ID, or email..."
                  className="w-full rounded-xl border border-slate-200 py-2 pl-8 pr-3 dark:border-slate-700 dark:bg-slate-950"
                />
              </div>

              <div className="flex flex-wrap items-center gap-1 rounded-xl bg-slate-100 p-1 dark:bg-slate-800">
                {(
                  [
                    { id: 'ALL', label: `All (${rosterCounts.TOTAL})` },
                    { id: 'UNMARKED', label: `Unmarked (${rosterCounts.UNMARKED})` },
                    { id: 'PRESENT', label: `Present (${rosterCounts.PRESENT})` },
                    { id: 'LATE', label: `Late (${rosterCounts.LATE})` },
                    { id: 'ABSENT', label: `Absent (${rosterCounts.ABSENT})` },
                    { id: 'EXCUSED', label: `Excused (${rosterCounts.EXCUSED})` },
                  ] as Array<{ id: RosterFilterStatus; label: string }>
                ).map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setRosterStatusFilter(tab.id)}
                    className={`rounded-lg px-2.5 py-1 text-[11px] font-semibold transition whitespace-nowrap ${
                      rosterStatusFilter === tab.id
                        ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-700 dark:text-white'
                        : 'text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Quick-Enroll School Student Bar (when class needs students) */}
            {activeClass && enrollableSchoolStudents.length > 0 && (
              <form
                onSubmit={handleQuickEnrollStudent}
                className="mt-3 flex flex-wrap items-center gap-2 rounded-xl border border-slate-200/80 bg-slate-50/70 px-3 py-2 text-xs dark:border-slate-800 dark:bg-slate-950/60"
              >
                <UserPlus className="h-3.5 w-3.5 text-slate-400" />
                <span className="font-medium text-slate-600 dark:text-slate-300">Add student to class roster:</span>
                <select
                  value={enrollCandidateId}
                  onChange={(e) => setEnrollCandidateId(e.target.value)}
                  className="min-w-[200px] flex-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 dark:border-slate-700 dark:bg-slate-900"
                >
                  <option value="">Select school student...</option>
                  {enrollableSchoolStudents.map((st) => (
                    <option key={st.uid} value={st.uid}>
                      {st.displayName} ({st.studentNumber || st.email})
                    </option>
                  ))}
                </select>
                <button
                  type="submit"
                  disabled={!enrollCandidateId || enrolling}
                  className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 font-semibold text-slate-800 hover:bg-slate-100 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                >
                  {enrolling ? 'Adding...' : 'Enroll Student'}
                </button>
              </form>
            )}

            {/* Roster Data Table */}
            <div className="mt-4 overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-200 text-slate-500 dark:border-slate-800">
                    <th className="py-2.5 pr-3 font-semibold">Student Name</th>
                    <th className="py-2.5 pr-3 text-right font-semibold">Attendance Rate</th>
                    <th className="py-2.5 pr-3 font-semibold">Session Status</th>
                    <th className="py-2.5 text-right font-semibold">Mark Attendance</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {filteredRosterRows.map((row) => {
                    const currentStatus = row.currentRecord?.status || null;
                    const isSaving = savingStudentId === row.uid;
                    return (
                      <tr key={row.uid} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/30">
                        <td className="py-2.5 pr-3">
                          <div className="flex flex-wrap items-center gap-1.5 font-semibold text-slate-900 dark:text-white">
                            <span>{row.name}</span>
                            {row.externalSource === 'GOOGLE_CLASSROOM' && (
                              <span className="rounded bg-blue-50 px-1.5 py-0.5 text-[10px] font-bold text-blue-700 dark:bg-blue-950/60 dark:text-blue-300">
                                Classroom
                              </span>
                            )}
                          </div>
                          <div className="font-mono text-[11px] text-slate-500">
                            {[row.studentNumber, row.email].filter(Boolean).join(' · ') || 'Enrolled Student'}
                          </div>
                        </td>
                        <td className="py-2.5 pr-3 text-right font-mono tabular-nums">
                          {row.ratePct !== null ? (
                            <span
                              className={`font-semibold ${
                                row.ratePct >= 85
                                  ? 'text-emerald-600 dark:text-emerald-400'
                                  : row.ratePct >= 70
                                  ? 'text-amber-600 dark:text-amber-400'
                                  : 'text-rose-600 dark:text-rose-400'
                              }`}
                            >
                              {row.ratePct}% ({row.attendedCount}/{row.totalCount})
                            </span>
                          ) : (
                            <span className="text-slate-400">— (0/0)</span>
                          )}
                        </td>
                        <td className="py-2.5 pr-3">
                          {currentStatus ? (
                            <div>
                              <span
                                className={`font-semibold ${
                                  currentStatus === 'PRESENT'
                                    ? 'text-emerald-600 dark:text-emerald-400'
                                    : currentStatus === 'LATE'
                                    ? 'text-amber-600 dark:text-amber-400'
                                    : currentStatus === 'ABSENT'
                                    ? 'text-rose-600 dark:text-rose-400'
                                    : 'text-sky-600 dark:text-sky-400'
                                }`}
                              >
                                {currentStatus}
                              </span>
                              <span className="ml-1.5 font-mono text-[10px] text-slate-400">
                                · {row.currentRecord?.method === 'QR_SCAN' ? 'QR Scan' : 'Staff'}
                              </span>
                            </div>
                          ) : (
                            <span className="text-slate-400">Unmarked</span>
                          )}
                        </td>
                        <td className="py-2.5 text-right">
                          <div className="inline-flex flex-wrap justify-end gap-1">
                            {STATUS_BUTTONS.map((btn) => {
                              const isSelected = currentStatus === btn.value;
                              return (
                                <button
                                  key={btn.value}
                                  type="button"
                                  disabled={isSaving || bulkBusy}
                                  onClick={() => handleRowStatusClick(row, btn.value)}
                                  className={`min-h-[34px] rounded-lg border px-2.5 py-1 text-[11px] font-semibold transition whitespace-nowrap disabled:opacity-50 ${
                                    isSelected
                                      ? btn.activeCls
                                      : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200 dark:hover:bg-slate-800'
                                  }`}
                                >
                                  {isSaving && isSelected ? 'Saving...' : btn.label}
                                </button>
                              );
                            })}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                  {filteredRosterRows.length === 0 && (
                    <tr>
                      <td colSpan={4} className="py-8 text-center text-slate-500">
                        {classRosterRows.length === 0
                          ? activeClass
                            ? `No students are enrolled in ${activeClass.name} yet. Use the "Add student to class roster" bar above to enroll students.`
                            : 'Select a class above to display its student attendance table.'
                          : 'No students match your current search or status filter.'}
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>

          {/* QR Session Generator & Audit Trail */}
          <div className="grid gap-6 lg:grid-cols-12">
            <div className="rounded-2xl border border-slate-200 bg-white p-5 lg:col-span-5 dark:border-slate-800 dark:bg-slate-900">
              <h3 className="font-display text-base font-bold text-slate-900 dark:text-white">
                QR Check-In Session ({activeClass?.name || 'Class'})
              </h3>
              <div className="mt-3 space-y-3 text-xs">
                <div className="flex items-center gap-2">
                  <span className="text-slate-500">Valid duration (mins):</span>
                  <input
                    type="number"
                    min={5}
                    max={120}
                    value={durationMins}
                    onChange={(e) => setDurationMins(Number(e.target.value))}
                    className="w-24 rounded-xl border border-slate-200 px-3 py-2 font-mono tabular-nums dark:border-slate-700 dark:bg-slate-950"
                  />
                </div>
                {classSessions.length > 0 && (
                  <select
                    value={activeSession?.id || ''}
                    onChange={(e) => setManualSessionOverrideId(e.target.value)}
                    className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 dark:border-slate-700 dark:bg-slate-950"
                  >
                    <option value="">Auto-select session for {selectedDate}</option>
                    {classSessions.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.sessionDate} · {sessionTokenMap[s.id] || 'SECURED'} ({s.status})
                      </option>
                    ))}
                  </select>
                )}
                <button
                  type="button"
                  disabled={creatingSession || !activeClass}
                  onClick={handleGenerateSession}
                  className={`inline-flex w-full items-center justify-center gap-2 rounded-xl py-2.5 text-xs font-semibold text-white disabled:opacity-50 ${palette.primaryBg}`}
                >
                  <QrCode className="h-4 w-4" />
                  <span>{creatingSession ? 'Opening Session...' : 'Open New QR Session'}</span>
                </button>
              </div>

              {classSessions.slice(0, 2).map((s) => {
                const displayToken = sessionTokenMap[s.id] || 'SECURED';
                return (
                  <div
                    key={s.id}
                    className="mt-4 flex items-center gap-4 rounded-xl border border-slate-200 bg-slate-50 p-3 dark:border-slate-800 dark:bg-slate-950"
                  >
                    {qrImages[s.id] && (
                      <img src={qrImages[s.id]} alt={`QR ${displayToken}`} className="h-24 w-24 rounded-lg bg-white p-1" />
                    )}
                    <div className="min-w-0 flex-1 text-xs">
                      <div className="font-bold text-slate-900 dark:text-white">{s.className}</div>
                      <div className="mt-1 font-mono text-sm font-bold text-teal-600 dark:text-teal-400">
                        Code: {displayToken}
                      </div>
                      <div className="mt-1 font-mono text-[11px] text-slate-500 tabular-nums">
                        {s.status} · {s.sessionDate}
                      </div>
                      <button
                        type="button"
                        onClick={() =>
                          void toggleSecureAttendanceSessionStatus(
                            user,
                            s,
                            s.status === 'OPEN' ? 'CLOSED' : 'OPEN'
                          ).catch((err: unknown) =>
                            notify(err instanceof Error ? err.message : 'Unable to update session.', 'error')
                          )
                        }
                        className="mt-2 inline-flex items-center gap-1 text-[11px] font-semibold text-blue-600 hover:underline"
                      >
                        <XCircle className="h-3 w-3" />
                        <span>{s.status === 'OPEN' ? 'Close Session' : 'Reopen Session'}</span>
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>

            <div className="rounded-2xl border border-slate-200 bg-white p-5 lg:col-span-7 dark:border-slate-800 dark:bg-slate-900">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-1.5">
                  <ShieldCheck className="h-4 w-4 text-emerald-600" />
                  <h3 className="font-display text-base font-bold text-slate-900 dark:text-white">
                    Class Attendance Breakdown &amp; Audit Trail
                  </h3>
                </div>
                <span className="font-mono text-[11px] text-slate-500 tabular-nums">
                  {auditLogs.length} audit events
                </span>
              </div>

              <div className="mt-3 w-full">
                <ClassicProportionPieChart
                  title="Class Attendance Distribution (%)"
                  slices={statsChart}
                  combineSmallBelowPct={0}
                  emptyText="Mark attendance or sync a class roster to see status proportions."
                  height={250}
                />
              </div>

              <div className="mt-4 max-h-40 space-y-1.5 overflow-y-auto border-t border-slate-100 pt-3 text-[11px] dark:border-slate-800">
                {auditLogs.slice(0, 8).map((log) => (
                  <div key={log.id} className="rounded-lg bg-slate-50 px-2.5 py-1.5 dark:bg-slate-950">
                    <span className="font-semibold">{log.actorName}</span> changed {log.previousStatus} &rarr;{' '}
                    <span className="font-semibold">{log.newStatus}</span> ({log.reason})
                  </div>
                ))}
                {auditLogs.length === 0 && (
                  <p className="py-2 text-slate-400">
                    Attendance status overrides are automatically recorded here for accountability.
                  </p>
                )}
              </div>
            </div>
          </div>
        </>
      )}

      {/* Attendance History Table */}
      <div className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h3 className="font-display text-base font-bold text-slate-900 dark:text-white">
            Attendance History {activeClass ? `— ${activeClass.name}` : ''} ({scopedHistoryRecords.length})
          </h3>
          <input
            value={historySearch}
            onChange={(e) => setHistorySearch(e.target.value)}
            placeholder="Filter history by student, date, or status..."
            className="w-full max-w-xs rounded-xl border border-slate-200 px-3 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-950"
          />
        </div>
        <div className="mt-3 overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-slate-200 text-slate-500 dark:border-slate-800">
                <th className="py-2 pr-3 font-semibold">Date</th>
                <th className="py-2 pr-3 font-semibold">Class</th>
                <th className="py-2 pr-3 font-semibold">Student</th>
                <th className="py-2 pr-3 font-semibold">Status</th>
                <th className="py-2 font-semibold">Method</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {scopedHistoryRecords.map((r) => (
                <tr key={r.id}>
                  <td className="py-2.5 pr-3 font-mono tabular-nums">{r.sessionDate}</td>
                  <td className="py-2.5 pr-3">{r.className || r.classId}</td>
                  <td className="py-2.5 pr-3 font-medium text-slate-900 dark:text-white">{r.studentName}</td>
                  <td className="py-2.5 pr-3 font-semibold">{r.status}</td>
                  <td className="py-2.5 text-slate-500">{r.method}</td>
                </tr>
              ))}
              {scopedHistoryRecords.length === 0 && (
                <tr>
                  <td colSpan={5} className="py-6 text-center text-slate-400">
                    No attendance records for the selected class yet.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
