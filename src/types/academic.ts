export type UserRole = 'STUDENT' | 'TEACHER' | 'ADMINISTRATOR';
export type AccountStatus = 'ACTIVE' | 'SUSPENDED' | 'PENDING';
export type AccountKind = 'GOOGLE_WORKSPACE_ORG' | 'MICROSOFT_ENTRA_ORG' | 'PERSONAL_VERIFIED';
export type SchoolPolicyMode = 'ALWAYS_ACTIVE_FULL' | 'ORG_WORKSPACE_TIERED' | 'RESTRICTED_EXTERNAL_COMMS';

export type SchoolVisibilityMode = 'PUBLIC_PARTNER' | 'PRIVATE_PORTAL' | 'UNLISTED_INVITE_ONLY';
export type SchoolVerificationMethod = 'DOMAIN_SSO' | 'PRIVATE_JOIN_CODE' | 'DOMAIN_AND_JOIN_CODE';
export type UserVerificationSource = 'DOMAIN_SSO' | 'PRIVATE_JOIN_CODE' | 'ADMIN_ASSIGNED' | 'SELF_SELECTED';
export type AIPriorityTier = 'EXECUTIVE' | 'PRIORITY' | 'STANDARD' | 'LIMITED' | 'BLOCKED';
export type AIThinkingTier = 'HIGH' | 'MEDIUM' | 'LOW';
export type ArcadeGameKey = 'word_lab' | 'math_sprint' | 'flashcards' | 'memory_match';
export type ArcadeDifficulty = 'FOUNDATION' | 'STANDARD' | 'MASTERY';
export type PartnershipOutreachMethod = 'GMAIL_API' | 'MAILTO_DRAFT' | 'COPIED_INVITE' | 'NONE';

export type BellRingtoneId =
  | 'brass_school_bell'
  | 'campus_carillon'
  | 'crystal_chime'
  | 'digital_exam_alert'
  | 'warm_marimba'
  | 'dual_hallway_bell'
  | 'urgent_exam_siren'
  | 'gentle_harp'
  | 'broadcast_ping'
  | 'zen_temple_bowl';

export interface NotificationPrefs {
  assignments: boolean;
  announcements: boolean;
  grades: boolean;
  attendance: boolean;
  calendar: boolean;
  projects: boolean;
  bellRingtone?: BellRingtoneId;
  bellVolumePct?: number;
  bellRepeat?: boolean;
}

export interface School {
  id: string;
  name: string;
  code: string;
  domain?: string;
  city?: string;
  country?: string;
  curriculum?: string;
  status: 'ACTIVE' | 'PARTNER' | 'ARCHIVED';
  policyMode?: SchoolPolicyMode;
  visibilityMode?: SchoolVisibilityMode;
  verificationMethod?: SchoolVerificationMethod;
  privacyFramework?: string;
  guardianConsentRequired?: boolean;
  minimumAgeYears?: number;
  allowExternalMessaging?: boolean;
  allowCrossSchoolSharing?: boolean;
  policyAgreementSummary?: string;
  policyVersion?: string;
  alwaysActiveOnSignIn?: boolean;
  defaultRoleOnJoin?: UserRole;
  allowWorkspaceSync?: boolean;
  allowRestrictedScopes?: boolean;
  allowAiStudio?: boolean;
  verifiedDomains?: string[];
  trustedDomains?: string[];
  trustedSyncEnabled?: boolean;
  autoTrustVerified?: boolean;
  ownershipCategory?: SchoolOwnershipCategory;
  latitude?: number;
  longitude?: number;
  autoDetected?: boolean;
  microsoftEnabled?: boolean;
  microsoftTenantId?: string;
  microsoftMultiTenant?: boolean;
  microsoftAllowedDomains?: string[];
  brandAccentColor?: string;
  logoUrl?: string;
  createdBy: string;
}

export interface SchoolSecret {
  id: string;
  schoolId: string;
  schoolName: string;
  joinCode: string;
  codeHash: string;
  defaultRoleOnJoin: 'STUDENT' | 'TEACHER';
  active: boolean;
  usesCount: number;
  updatedBy: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface SchoolJoinCodeRecord {
  id: string;
  schoolId: string;
  schoolName: string;
  codePreview: string;
  defaultRoleOnJoin: 'STUDENT' | 'TEACHER';
  active: boolean;
  privacyFramework?: string;
  guardianConsentRequired?: boolean;
  allowAiStudio?: boolean;
  allowWorkspaceSync?: boolean;
  allowExternalMessaging?: boolean;
  policyAgreementSummary?: string;
  policyVersion?: string;
  createdBy: string;
}

export interface SchoolConnectionRequest {
  id: string;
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
  requesterUid: string;
  requesterName: string;
  requesterEmail: string;
  requesterRole: UserRole;
  rationale: string;
  contactEmail?: string;
  outreachMethod?: PartnershipOutreachMethod;
  outreachSubject?: string;
  outreachSentAt?: string;
  status: 'PENDING' | 'IN_REVIEW' | 'APPROVED' | 'REJECTED';
  reviewedBy?: string;
  reviewNotes?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export type PrivateCampusJoinStatus =
  | 'PENDING_ADMIN_OTP'
  | 'OTP_SENT'
  | 'GMAIL_VERIFIED'
  | 'CONNECT_CODE_SENT'
  | 'JOINED'
  | 'DECLINED';

export interface PrivateCampusJoinRequest {
  id: string;
  schoolId: string;
  schoolName: string;
  applicantUid: string;
  applicantName: string;
  applicantEmail: string;
  requestedRole: 'STUDENT' | 'TEACHER';
  rationale: string;
  status: PrivateCampusJoinStatus;
  otpCodeHash?: string;
  otpExpiresAt?: string;
  otpAttemptCount?: number;
  otpSentBy?: string;
  otpSentAt?: string;
  gmailVerifiedAt?: string;
  connectCodeSentBy?: string;
  connectCodeSentAt?: string;
  reviewNotes?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export type SchoolOwnershipCategory =
  | 'PUBLIC_NATIONAL'
  | 'PRIVATE_INDEPENDENT'
  | 'UNIVERSITY_HIGHER_ED'
  | 'PARTNER';

export interface GlobalSchoolResult {
  externalId: string;
  name: string;
  country: string;
  countryCode?: string;
  city: string;
  formattedAddress?: string;
  domain: string;
  homepageUrl?: string;
  placeId?: string;
  googleMapsUri?: string;
  latitude?: number;
  longitude?: number;
  rating?: number;
  userRatingCount?: number;
  businessStatus?: string;
  types?: string[];
  ownershipCategory?: SchoolOwnershipCategory;
  suggestedContactEmail?: string;
  rorId?: string;
  institutionType: string;
  code?: string;
  curriculum?: string;
  matchScore?: number;
  source: 'EDUPULSE_PARTNER' | 'CURATED_DIRECTORY' | 'GOOGLE_PLACES' | 'OPENSTREETMAP' | 'WIKIDATA_GLOBAL' | 'OPENALEX_GLOBAL' | 'HIPOLABS_GLOBAL';
  partnerSchool?: School;
  recommendedPrivacyFramework: string;
}

export interface DetectedDomainInstitution {
  domain: string;
  isPersonalDomain: boolean;
  trustedDomainEligible: boolean;
  detectedSource: string;
  schoolName: string;
  code: string;
  city: string;
  country: string;
  ownershipCategory: SchoolOwnershipCategory;
  curriculum?: string;
  privacyFramework: string;
  policyMode: SchoolPolicyMode;
  policySummary: string;
  guardianConsentRequired: boolean;
  allowExternalMessaging: boolean;
  allowCrossSchoolSharing: boolean;
  allowAiStudio: boolean;
  latitude?: number;
  longitude?: number;
  homepageUrl?: string;
  logoUrl?: string;
  verifiedDomains: string[];
  trustedDomains: string[];
}

export interface GlobalSchoolCrawlReport {
  url: string;
  title: string;
  description: string;
  summary: string;
  institutionCategory: string;
  programs: string[];
  admissionsInfo: string;
  contactEmails: string[];
  portalLinks: Array<{ label: string; url: string }>;
  policyNotes: string;
  sourceUrls: string[];
  crawledAt: string;
}

export interface AIPrivilegeRule {
  id: string;
  email: string;
  priorityTier: AIPriorityTier;
  thinkingTier: AIThinkingTier;
  maxRequestsPerMinute: number;
  allowTutor: boolean;
  allowDiagramSvg: boolean;
  allowTeacherAssistant: boolean;
  allowQuizBuilder: boolean;
  allowDocExport: boolean;
  notes?: string;
  updatedBy: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface ArcadeScore {
  id: string;
  uid: string;
  displayName: string;
  schoolId?: string;
  schoolName?: string;
  gameKey: ArcadeGameKey;
  difficulty?: ArcadeDifficulty;
  bestScore: number;
  bestStreak: number;
  bestMoves?: number;
  roundsPlayed: number;
  updatedAt?: unknown;
}

export interface UserProfile {
  uid: string;
  email: string;
  displayName: string;
  photoURL?: string;
  role: UserRole;
  status: AccountStatus;
  authProvider?: string;
  accountKind?: AccountKind;
  orgDomain?: string;
  trustedDomainMatched?: boolean;
  autoDetectedSchoolName?: string;
  externalOrgVerified?: boolean;
  policyMatchedSchoolId?: string;
  policyStatusReason?: string;
  verificationSource?: UserVerificationSource;
  policyAcknowledgedSchoolId?: string;
  policyAcknowledgedVersion?: string;
  policyAcknowledgedAt?: string;
  schoolId?: string;
  schoolName?: string;
  classId?: string;
  className?: string;
  department?: string;
  studentNumber?: string;
  schoolAccountVerified?: boolean;
  linkedSchoolEmail?: string;
  homeAccountMode?: boolean;
  gradeLevel?: string;
  transcriptLocked?: boolean;
  notifPrefs?: NotificationPrefs;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface SystemGovernanceSettings {
  schoolName: string;
  domain: string;
  attendanceThresholdPct?: number;
  aiStudioDirectives?: string;
  bootstrappedAdminUid?: string;
  microsoftTenantId?: string;
  microsoftMultiTenant?: boolean;
  microsoftAllowedDomains?: string[];
  lastOAuthAuditAt?: string;
  updatedBy?: string;
  updatedAt?: unknown;
}

export interface EffectivePermissions {
  effectiveRole: UserRole;
  effectiveStatus: AccountStatus;
  accountKind: AccountKind;
  authProvider: string;
  orgDomain: string;
  isManagedOrg: boolean;
  matchedSchool: School | null;
  policyMode: SchoolPolicyMode;
  canAccessPortal: boolean;
  canUseAiStudio: boolean;
  canUseTeacherAi: boolean;
  canUseAdminAi: boolean;
  canRunMultiWorkflows: boolean;
  canBatchGradeAndNotify: boolean;
  canConnectWorkspaceTier1: boolean;
  canConnectWorkspaceTier2: boolean;
  canManagePolicies: boolean;
  trustedDomainMatched: boolean;
  trustedSyncEligible: boolean;
  allowExternalMessaging: boolean;
  allowCrossSchoolSharing: boolean;
  guardianConsentRequired: boolean;
  restrictions: string[];
  policySummary: string;
}

export interface WorkflowRunStep {
  label: string;
  status: 'COMPLETED' | 'SKIPPED' | 'FAILED';
  detail?: string;
}

export interface WorkflowRun {
  id: string;
  actorId: string;
  actorName: string;
  actorRole: UserRole;
  workflowKey: string;
  title: string;
  orgDomain?: string;
  status: 'COMPLETED' | 'PARTIAL' | 'FAILED';
  stepsCompleted: number;
  totalSteps: number;
  steps?: WorkflowRunStep[];
  summary: string;
  createdAt?: unknown;
}

export interface UserPrivate {
  uid: string;
  email: string;
  phone?: string;
  guardianName?: string;
  guardianPhone?: string;
  address?: string;
  emergencyNotes?: string;
  updatedAt?: unknown;
}

export interface AcademicYear {
  id: string;
  name: string;
  startDate: string;
  endDate: string;
  isCurrent: boolean;
  createdBy: string;
}

export interface Term {
  id: string;
  academicYearId: string;
  name: string;
  startDate: string;
  endDate: string;
  status: 'UPCOMING' | 'ACTIVE' | 'COMPLETED';
  createdBy: string;
}

export interface Subject {
  id: string;
  code: string;
  name: string;
  department: string;
  description?: string;
  createdBy: string;
}

export interface SchoolClass {
  id: string;
  name: string;
  gradeLevel: string;
  schoolId?: string;
  schoolName?: string;
  orgDomain?: string;
  allowedDomains?: string[];
  visibilityScope?: 'DOMAIN_ONLY' | 'DOMAIN_AND_JOIN_CODE' | 'PUBLIC';
  inviteCodePreview?: string;
  invitedStudentIds?: string[];
  subjectId: string;
  subjectName?: string;
  teacherId: string;
  teacherName: string;
  room?: string;
  schedule?: string;
  classroomCourseId?: string;
  externalSource?: string;
  syncedAt?: string;
  syncedStudentsCount?: number;
  status: 'ACTIVE' | 'ARCHIVED';
  createdBy: string;
}

export interface ClassJoinInvite {
  id: string;
  classId: string;
  className: string;
  schoolId?: string;
  schoolName?: string;
  orgDomain?: string;
  teacherId: string;
  teacherName: string;
  codePreview: string;
  active: boolean;
  usesCount: number;
  createdBy: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface Enrollment {
  id: string;
  classId: string;
  className?: string;
  schoolId?: string;
  orgDomain?: string;
  inviteCodeHash?: string;
  studentId: string;
  studentName: string;
  studentEmail?: string;
  classroomUserId?: string;
  externalSource?: string;
  status: 'ACTIVE' | 'DROPPED';
  enrolledBy: string;
}

export interface Assignment {
  id: string;
  classId: string;
  className?: string;
  schoolId?: string;
  teacherId: string;
  teacherName: string;
  title: string;
  description: string;
  dueDate: string;
  maxScore: number;
  materialUrl?: string;
  driveFileId?: string;
  driveFileName?: string;
  aiAssisted?: boolean;
  published: boolean;
  createdAt?: unknown;
}

export interface Submission {
  id: string;
  assignmentId: string;
  classId: string;
  schoolId?: string;
  studentId: string;
  studentName: string;
  content: string;
  driveFileId?: string;
  driveFileName?: string;
  attachmentUrl?: string;
  status: 'SUBMITTED' | 'GRADED' | 'RESUBMITTED';
  score?: number;
  feedback?: string;
  gradedBy?: string;
  submittedAt?: unknown;
}

export interface QuizQuestion {
  question: string;
  questionType?: 'MCQ' | 'SHORT_ANSWER' | 'RUBRIC';
  options: string[];
  correctAnswer: string;
  explanation: string;
  rubricCriteria?: string;
  points: number;
}

export interface Assessment {
  id: string;
  classId: string;
  className?: string;
  schoolId?: string;
  teacherId: string;
  title: string;
  description?: string;
  rubricSummary?: string;
  type: 'QUIZ' | 'EXAM' | 'LAB_PRACTICAL';
  scheduledDate: string;
  durationMinutes?: number;
  maxScore: number;
  questions?: QuizQuestion[];
  published: boolean;
  resultsApproved: boolean;
  createdAt?: unknown;
}

export type GradebookWorkCategory = 'ASSIGNMENT' | 'QUIZ' | 'TEST' | 'EXAM' | 'LAB_PRACTICAL' | 'PROJECT';

export interface GradebookWorkColumn {
  id: string;
  title: string;
  category: GradebookWorkCategory;
  maxScore: number;
  date?: string;
  weightPct?: number;
}

export interface Gradebook {
  id: string;
  title: string;
  description?: string;
  termLabel?: string;
  classId: string;
  className: string;
  schoolId?: string;
  schoolName?: string;
  orgDomain: string;
  allowedDomains: string[];
  invitedStudentIds?: string[];
  teacherId: string;
  createdBy: string;
  createdByName: string;
  createdByRole: 'TEACHER' | 'ADMINISTRATOR';
  workColumns: GradebookWorkColumn[];
  status: 'ACTIVE' | 'ARCHIVED';
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface GradeRecord {
  id: string;
  classId: string;
  schoolId?: string;
  orgDomain?: string;
  gradebookId?: string;
  gradebookName?: string;
  workColumnId?: string;
  assessmentId: string;
  assessmentTitle?: string;
  sourceType?: 'ASSESSMENT' | 'ASSIGNMENT' | 'GOOGLE_FORM' | 'GRADEBOOK';
  studentId: string;
  studentName: string;
  score: number;
  maxScore: number;
  letterGrade?: string;
  remarks?: string;
  recordedBy: string;
  recordedByName?: string;
  recordedByRole?: 'TEACHER' | 'ADMINISTRATOR';
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface ClassLeaderboardEntry {
  id: string;
  classId: string;
  className?: string;
  schoolId?: string;
  orgDomain?: string;
  allowedDomains?: string[];
  invitedStudentIds?: string[];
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
  updatedBy: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface AttendanceSession {
  id: string;
  classId: string;
  className: string;
  teacherId: string;
  sessionDate: string;
  qrToken?: string;
  tokenHash?: string;
  expiresAt: string;
  expiresAtTs?: unknown;
  status: 'OPEN' | 'CLOSED';
  orgDomain?: string;
  allowedDomains?: string[];
  invitedStudentIds?: string[];
}

export interface AttendanceSessionSecret {
  id: string;
  sessionId: string;
  classId: string;
  teacherId: string;
  qrToken: string;
  tokenHash: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface AttendanceCodeTicket {
  id: string;
  sessionId: string;
  classId: string;
  className: string;
  teacherId: string;
  sessionDate: string;
  expiresAt: string;
  expiresAtTs: unknown;
  status: 'OPEN' | 'CLOSED';
  active: boolean;
  orgDomain?: string;
  allowedDomains?: string[];
  invitedStudentIds?: string[];
  createdBy: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface AttendanceRecord {
  id: string;
  sessionId: string;
  classId: string;
  className?: string;
  schoolId?: string;
  orgDomain?: string;
  submittedTokenHash?: string;
  studentId: string;
  studentName: string;
  status: 'PRESENT' | 'LATE' | 'ABSENT' | 'EXCUSED';
  method: 'QR_SCAN' | 'TEACHER_MANUAL' | 'ADMIN_OVERRIDE';
  markedBy: string;
  sessionDate: string;
}

export interface AttendanceAuditLog {
  id: string;
  recordId: string;
  sessionId: string;
  classId: string;
  studentId: string;
  previousStatus: string;
  newStatus: string;
  reason: string;
  actorId: string;
  actorName: string;
  createdAt?: unknown;
}

export interface LibraryBook {
  id: string;
  title: string;
  author: string;
  category: string;
  description?: string;
  resourceType: 'PHYSICAL_BOOK' | 'DIGITAL_TEXTBOOK' | 'PDF_GUIDE';
  resourceUrl?: string;
  driveFileId?: string;
  totalCopies: number;
  availableCopies: number;
  summaryMarkdown?: string;
  createdBy: string;
}

export interface BorrowingRecord {
  id: string;
  bookId: string;
  bookTitle: string;
  studentId: string;
  studentName: string;
  status: 'REQUESTED' | 'BORROWED' | 'RETURNED' | 'OVERDUE' | 'REJECTED';
  dueDate?: string;
  readingProgress: number;
  approvedBy?: string;
}

export interface LabEquipment {
  id: string;
  code: string;
  name: string;
  category: 'Biology' | 'Chemistry' | 'Physics' | 'Electronics';
  condition: string;
  totalUnits: number;
  availableUnits: number;
  createdBy: string;
}

export interface LabReservation {
  id: string;
  equipmentId: string;
  equipmentName: string;
  bundleName?: string;
  quantity: number;
  date: string;
  startTime: string;
  endTime: string;
  purpose?: string;
  requesterId: string;
  requesterName: string;
  status: 'PENDING' | 'CONFIRMED' | 'REJECTED' | 'CANCELLED' | 'COMPLETED';
  reviewedBy?: string;
}

export interface StudyPlan {
  id: string;
  studentId: string;
  title: string;
  subject: string;
  targetDate: string;
  dailyMinutes: number;
  pomodoroMinutes: number;
  completed: boolean;
  steps?: string[];
}

export interface AIStudioCreation {
  id: string;
  ownerId: string;
  ownerRole: UserRole;
  mode: 'TEXT' | 'DIAGRAM_SVG' | 'QUIZ' | 'LESSON_PLAN';
  title: string;
  prompt: string;
  outputText?: string;
  svgMarkup?: string;
  driveFileId?: string;
  docId?: string;
  createdAt?: unknown;
}

export interface WellbeingEntry {
  id: string;
  studentId: string;
  mood: 'CALM' | 'FOCUSED' | 'TIRED' | 'STRESSED' | 'ANXIOUS' | 'HOPEFUL';
  energyLevel: number;
  reflection: string;
  tags?: string[];
  createdAt?: unknown;
}

export interface WellbeingRequest {
  id: string;
  studentId: string;
  studentName: string;
  category: 'ACADEMIC_STRESS' | 'PERSONAL_SUPPORT' | 'PEER_CONCERN' | 'WELLBEING_CHECKIN';
  urgency: 'ROUTINE' | 'PRIORITY' | 'URGENT';
  summary: string;
  status: 'OPEN' | 'IN_REVIEW' | 'RESOLVED';
  assignedCounselorId?: string;
  counselorNotes?: string;
  createdAt?: unknown;
}

export interface Club {
  id: string;
  name: string;
  description: string;
  schedule: string;
  presidentName?: string;
  supervisorName?: string;
  status: 'Recruiting' | 'Active' | 'Archived';
  openRoles?: string[];
  createdBy: string;
}

export interface InnovationProject {
  id: string;
  title: string;
  category: string;
  clubName?: string;
  authorId: string;
  authorName: string;
  summary: string;
  techStack?: string[];
  codeSnippet?: string;
  fileName?: string;
  readmeMarkdown?: string;
  driveFileId?: string;
  attachmentUrl?: string;
  isPublicPortfolio: boolean;
  status: 'DRAFT' | 'SUBMITTED' | 'APPROVED' | 'FEATURED' | 'CHANGES_REQUESTED';
}

export interface Announcement {
  id: string;
  title: string;
  message: string;
  audience: 'everyone' | 'students' | 'staff' | 'class';
  targetClassId?: string;
  priority: 'Normal' | 'Urgent';
  expiresAt?: string;
  authorId: string;
  authorName: string;
  createdAt?: unknown;
}

export interface SchoolEvent {
  id: string;
  title: string;
  category: 'Academics' | 'Sports' | 'Clubs' | 'School Holiday' | 'Urgent';
  date: string;
  endDate?: string;
  time?: string;
  location: string;
  description?: string;
  organizer: string;
  capacity?: number;
  googleEventId?: string;
  authorId: string;
}

export interface CalendarNote {
  id: string;
  ownerId: string;
  date: string;
  endDate?: string;
  title: string;
  details?: string;
}

export interface CalendarReminder {
  id: string;
  ownerId: string;
  title: string;
  notes?: string;
  targetDate: string;
  triggerAtIso: string;
  leadMinutes: number;
  linkedItemType?: 'EVENT' | 'ASSIGNMENT' | 'ASSESSMENT' | 'NOTE' | 'AI_STUDY';
  linkedItemId?: string;
  channelInApp: boolean;
  channelBrowser: boolean;
  soundEnabled: boolean;
  ringtone?: BellRingtoneId;
  volumePct?: number;
  repeatUntilDismissed?: boolean;
  recurrence: 'NONE' | 'DAILY' | 'WEEKLY';
  status: 'SCHEDULED' | 'TRIGGERED' | 'SNOOZED' | 'DISMISSED';
  triggeredAt?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface NotificationItem {
  id: string;
  recipientId: string;
  type: 'ASSIGNMENT' | 'ANNOUNCEMENT' | 'GRADE' | 'ATTENDANCE' | 'CALENDAR' | 'PROJECT' | 'SYSTEM';
  title: string;
  body: string;
  read: boolean;
  linkTab?: string;
  createdAt?: unknown;
}

export interface AuditLogEntry {
  id: string;
  actorId: string;
  actorName: string;
  actorRole: UserRole;
  action: string;
  targetCollection: string;
  targetId?: string;
  details: string;
  createdAt?: unknown;
}

export interface DriveFolder {
  id: string;
  name: string;
  parentFolderId?: string;
  classId: string;
  className?: string;
  subject: string;
  term: string;
  visibility: 'STAFF' | 'CLASS' | 'SCHOOL';
  description?: string;
  ownerId: string;
  ownerName: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export type DriveFileType =
  | 'PDF'
  | 'DOC'
  | 'CSV'
  | 'SLIDE'
  | 'HTML'
  | 'CODE'
  | 'IMAGE'
  | 'VIDEO'
  | 'ARCHIVE'
  | 'LINK';

export interface DriveResource {
  id: string;
  folderId: string;
  classId: string;
  className?: string;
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
  isPastPaper?: boolean;
  paperCountry?: string;
  examBoard?: string;
  educationLevel?: string;
  examYear?: number;
  paperCode?: string;
  trustedSourceUrl?: string;
  trustedVerified?: boolean;
  visibility: 'STAFF' | 'CLASS' | 'SCHOOL';
  ownerId: string;
  ownerName: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export type DriveNetworkDiscoveryMode = 'DISCOVERABLE' | 'KEY_ONLY';
export type DriveNetworkScope = 'SCHOOL' | 'DEPARTMENT' | 'PEER_CIRCLE' | 'CROSS_SCHOOL';

export interface DriveNetworkLead {
  id: string;
  uid: string;
  displayName: string;
  email: string;
  schoolId?: string;
  schoolName?: string;
  department?: string;
  grantedBy: string;
  grantedByName: string;
  createdAt?: unknown;
}

export interface DriveNetwork {
  id: string;
  name: string;
  description: string;
  department: string;
  subject: string;
  schoolId: string;
  schoolName: string;
  networkScope: DriveNetworkScope;
  discoveryMode: DriveNetworkDiscoveryMode;
  allowCrossSchool: boolean;
  keyPreview: string;
  keyHash: string;
  folderIds?: string[];
  resourceCount?: number;
  status: 'ACTIVE' | 'ARCHIVED';
  ownerId: string;
  ownerName: string;
  ownerRole: UserRole;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface DriveNetworkKeyHash {
  id: string;
  networkId: string;
  networkName: string;
  department: string;
  subject: string;
  schoolId: string;
  schoolName: string;
  discoveryMode: DriveNetworkDiscoveryMode;
  allowCrossSchool: boolean;
  active: boolean;
  ownerId: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface DriveNetworkSubscription {
  id: string;
  networkId: string;
  networkName: string;
  schoolId: string;
  schoolName: string;
  department: string;
  joinedVia: 'KEY' | 'DIRECTORY';
  pinnedOffline: boolean;
  subscriberId: string;
  subscriberName: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface DriveNetworkItem {
  id: string;
  networkId: string;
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
  authorId: string;
  authorName: string;
  authorRole: UserRole;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface DriveSavedCopy {
  id: string;
  ownerId: string;
  ownerName: string;
  sourceNetworkId: string;
  sourceNetworkName: string;
  sourceItemId: string;
  title: string;
  fileType: DriveFileType;
  mimeType?: string;
  url?: string;
  localBlobKey?: string;
  contentHash?: string;
  sizeBytes?: number;
  sizeLabel: string;
  summaryNotes?: string;
  offlinePinned: boolean;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface DriveFormSubmission {
  id: string;
  resourceId: string;
  resourceTitle: string;
  formTitle: string;
  respondentId: string;
  respondentName: string;
  respondentEmail: string;
  respondentRole: UserRole;
  answersJson: string;
  answeredCount: number;
  totalQuestions: number;
  score?: number;
  maxScore?: number;
  savedDriveCopyId?: string;
  savedVaultKey?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface ClassChatMessage {
  id: string;
  channelId: string;
  classId?: string;
  channelName: string;
  senderId: string;
  senderName: string;
  senderRole: UserRole;
  text: string;
  attachmentResourceId?: string;
  attachmentTitle?: string;
  attachmentFileType?: DriveFileType;
  attachmentUrl?: string;
  createdAt?: unknown;
}

export interface CounselorMarker {
  uid: string;
  email: string;
  displayName?: string;
  grantedBy?: string;
  createdAt?: unknown;
}

export type PrivateNoteCategory = 'QUICK_PAD' | 'STUDY' | 'CLASS_PREP' | 'ADMIN_NOTE';

export interface PrivateNote {
  id: string;
  uid: string;
  title: string;
  content: string;
  category: PrivateNoteCategory;
  pinned: boolean;
  subjectTag?: string;
  aiSummary?: string;
  flashcardsJson?: string;
  mediaJson?: string;
  diagramsJson?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface GraderPromotion {
  id: string;
  schoolId: string;
  schoolName?: string;
  studentId: string;
  studentName: string;
  fromGrade: string;
  toGrade: string;
  termName: string;
  gpaAverage: number;
  avgPercent: number;
  decisionStatus: 'PROPOSED' | 'APPROVED' | 'HELD' | 'REJECTED';
  proposedBy: string;
  proposedByName: string;
  approvedBy?: string;
  approvedByName?: string;
  remarks?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface TranscriptRecord {
  id: string;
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
  courseBreakdownJson: string;
  verificationDigest: string;
  locked: boolean;
  publishedBy: string;
  publishedByName: string;
  publishedAt?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export type WeekdayCode = 'MON' | 'TUE' | 'WED' | 'THU' | 'FRI' | 'SAT' | 'SUN';

export interface TimetableSlot {
  id: string;
  schoolId: string;
  schoolName?: string;
  courseId: string;
  courseTitle: string;
  dayOfWeek: WeekdayCode;
  startTime: string;
  endTime: string;
  room: string;
  cohort: string;
  teacherId: string;
  teacherName: string;
  publishedToCalendar: boolean;
  calendarEventId?: string;
  createdBy: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export type TodoPriority = 'LOW' | 'MEDIUM' | 'HIGH';

export interface StudentTodo {
  id: string;
  uid: string;
  schoolId?: string;
  title: string;
  notes?: string;
  subjectTag?: string;
  dueDate?: string;
  priority: TodoPriority;
  completed: boolean;
  sourceNoteId?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export type PortalTab =
  | 'overview'
  | 'home_hub'
  | 'actions'
  | 'learning'
  | 'classes'
  | 'students'
  | 'assignments'
  | 'assessments'
  | 'gradebook'
  | 'timetable'
  | 'todos'
  | 'edu_drive'
  | 'class_chat'
  | 'ai_studio'
  | 'studyflow'
  | 'library'
  | 'attendance'
  | 'studentwell'
  | 'innovation'
  | 'schoolconnect'
  | 'calendar'
  | 'users'
  | 'academics'
  | 'reports'
  | 'audit'
  | 'notifications'
  | 'profile'
  | 'settings'
  | 'legal'
  | 'global_schools'
  | 'trust_center';

