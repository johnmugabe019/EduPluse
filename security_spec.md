# EduPulse Security Specification & Payload TDD

## 1. Core Data Invariants
1. **Verified Identity & Zero-Trust Authentication**: Every authenticated read/write requires `request.auth != null`, `request.auth.token.email_verified == true`, and a valid email address (`isAllowedEmailStr`).
2. **Zero Self-Role Escalation**: Non-admin users may never set or modify `role`, `status`, `classId`, `studentNumber`, `/admins/*`, or `/counselors/*` markers. Only verified Admins (or the single-use atomic governance bootstrap) can assign `TEACHER` or `ADMINISTRATOR` roles. Self-updates to `/users/{uid}` are strictly allowlisted (`affectedKeys().hasOnly(...)`) and require `incoming().role == existing().role && incoming().status == existing().status`.
3. **Private Campus Secret Isolation & Zero-Enumeration Join Codes**:
   - `/schoolSecrets/{schoolId}` stores plaintext private join codes for Administrator vault management and is strictly `isAdmin()` for all reads and writes.
   - `/schoolJoinCodes/{codeHash}` is keyed by the 64-char SHA-256 hex digest of a normalized join code. Verified signed-in users may perform targeted `get` lookups for a single known hash, while `list` queries are restricted strictly to `isAdmin()` to make code enumeration impossible.
4. **Global School Connection Requests & Mandatory Policy Acknowledgement**:
   - `/schoolConnectionRequests/{requestId}` requires `incoming().policyAcknowledged == true`, `incoming().requesterUid == request.auth.uid`, and `incoming().status == 'PENDING'` on create. Only Admins can approve/reject requests.
5. **Per-Email AI Studio Priority & Feature Matrix**:
   - `/aiPrivileges/{privilegeId}` is keyed by the 64-char SHA-256 hex digest of the lowercased email address. Only Admins can create/update/delete AI privilege policies; a non-admin signed-in user may only read their own email's rule (`existing().email.lower() == request.auth.token.email.lower()`).
6. **Privacy-Safe Campus Arcade Leaderboard**:
   - `/arcadeScores/{scoreId}` uses deterministic ID `${gameKey}_${uid}`, rejects any email/PII keys via `keys().hasOnly(...)`, and binds writes strictly to `request.auth.uid`.
7. **PII Split Isolation & StudentWell Strict Confidentiality**:
   - `/userPrivate/{userId}` containing phone, guardian contacts, address, and emergency notes is readable/writable strictly by `userId` or Admins.
   - `/wellbeingEntries/{entryId}` is readable/writable strictly by the owning student (`studentId == request.auth.uid`).
   - `/wellbeingRequests/{requestId}` is readable only by the requesting student, verified counselors (`/counselors/{uid}`), or Admins.
8. **Relational, Temporal & Volumetric Integrity**: All `create` writes enforce `createdAt == request.time`, all `update` writes enforce `updatedAt == request.time` and immutable `createdAt`, all string fields enforce bounded `.size()` limits, and all document IDs match `^[a-zA-Z0-9_\-]+$`.

## 2. Adversarial Payloads (Expected: PERMISSION_DENIED)
1. **Unverified Email Spoof**: Token with `email: "admin@edupulse.edu"`, `email_verified: false` -> attempt write on `/announcements/a1` -> **DENIED**.
2. **Self-Role Escalation on Registration**: Student creates `/users/{uid}` with `{ role: "ADMINISTRATOR", status: "ACTIVE" }` after governance lock exists -> **DENIED**.
3. **Shadow Update on Profile**: Student updates `/users/{uid}` with `{ schoolId: "sch_1", role: "TEACHER" }` -> **DENIED** by `affectedKeys().hasOnly(...)` and `role == existing().role`.
4. **Private Campus Secret Snooping**: Teacher or Student calls `get` or `list` on `/schoolSecrets` -> **DENIED** (Admin-only).
5. **Join Code Enumeration Attack**: Student or Teacher calls `list` on `/schoolJoinCodes` -> **DENIED** (`allow list: if isAdmin()`).
6. **Unacknowledged Organization Connection Request**: User creates `/schoolConnectionRequests/req1` with `policyAcknowledged: false` -> **DENIED**.
7. **AI Privilege Self-Upgrade**: Teacher or Student writes `/aiPrivileges/{sha256}` setting `priorityTier: "EXECUTIVE"` -> **DENIED** (`isAdmin()` required).
8. **AI Privilege Cross-User Snooping**: Student reads another user's `/aiPrivileges/{otherHash}` -> **DENIED**.
9. **Arcade Leaderboard PII Injection / Spoofing**: User writes `/arcadeScores/word_lab_otherUid` or injects `{ email: "leak@school.edu" }` -> **DENIED** by deterministic `scoreId` guard and `keys().hasOnly(...)`.
10. **StudentWell Journal Snooping**: Teacher or Admin calls `get` or `list` on `/wellbeingEntries` belonging to `student_1` -> **DENIED**.
11. **Student Self-Grading Submission**: Student updates `/submissions/sub1` with `{ score: 100, status: "GRADED" }` -> **DENIED**.
12. **Audit Log Tampering**: Teacher or Admin attempts `update` or `delete` on `/auditLogs/log1` or `/attendanceAuditLogs/al1` -> **DENIED** (append-only immutable logs).
