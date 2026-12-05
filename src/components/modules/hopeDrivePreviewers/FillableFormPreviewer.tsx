import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  ClipboardCheck,
  ExternalLink,
  HardDrive,
  History,
  RotateCcw,
  Send,
} from 'lucide-react';
import {
  listDriveFormSubmissionsForResource,
  submitDriveFormResponse,
} from '../../../lib/firestoreService';
import { ParsedFormDefinition } from '../../../lib/hopeDriveVault';
import {
  DriveFormSubmission,
  DriveResource,
  UserProfile,
} from '../../../types/academic';

interface FillableFormPreviewerProps {
  resource: DriveResource;
  formDef: ParsedFormDefinition;
  user: UserProfile;
  notify: (msg: string, type?: 'success' | 'error' | 'info') => void;
}

export const FillableFormPreviewer: React.FC<FillableFormPreviewerProps> = ({
  resource,
  formDef,
  user,
  notify,
}) => {
  const [answers, setAnswers] = useState<Record<string, string | string[]>>({});
  const [saving, setSaving] = useState(false);
  const [validationTriggered, setValidationTriggered] = useState(false);
  const fieldRefs = useRef<Record<string, HTMLDivElement | null>>({});
  const [result, setResult] = useState<{
    submitted: boolean;
    score?: number;
    maxScore?: number;
    answeredCount: number;
    totalQuestions: number;
    savedDriveCopyId?: string;
    submissionId?: string;
  } | null>(null);
  const [submissions, setSubmissions] = useState<DriveFormSubmission[]>([]);
  const [showHistory, setShowHistory] = useState(false);

  const isStaff = user.role === 'TEACHER' || user.role === 'ADMINISTRATOR';

  const { answeredCount, missingRequiredQuestions, progressPct } = useMemo(() => {
    let answered = 0;
    const missing: Array<{ id: string; index: number; title: string }> = [];
    formDef.questions.forEach((q, idx) => {
      const val = answers[q.id];
      const hasValue = Array.isArray(val) ? val.length > 0 : Boolean(String(val || '').trim());
      if (hasValue) answered += 1;
      if (q.required && !hasValue) {
        missing.push({ id: q.id, index: idx + 1, title: q.title });
      }
    });
    const total = Math.max(1, formDef.questions.length);
    return {
      answeredCount: answered,
      missingRequiredQuestions: missing,
      progressPct: Math.round((answered / total) * 100),
    };
  }, [formDef.questions, answers]);

  useEffect(() => {
    setAnswers({});
    setResult(null);
    setValidationTriggered(false);
    let cancelled = false;
    void listDriveFormSubmissionsForResource(resource.id, user).then((rows) => {
      if (cancelled) return;
      setSubmissions(rows);
      const mine = rows.find((r) => r.respondentId === user.uid);
      if (mine) {
        try {
          const parsed = JSON.parse(mine.answersJson) as Record<string, string | string[]>;
          setAnswers(parsed);
        } catch {
          // Ignore malformed past JSON
        }
      }
    });
    return () => {
      cancelled = true;
    };
  }, [resource.id, user]);

  const setField = (qId: string, val: string | string[]) => {
    setAnswers((prev) => ({ ...prev, [qId]: val }));
  };

  const toggleCheckbox = (qId: string, option: string) => {
    const cur = Array.isArray(answers[qId]) ? (answers[qId] as string[]) : [];
    const next = cur.includes(option) ? cur.filter((x) => x !== option) : [...cur, option];
    setField(qId, next);
  };

  const jumpToQuestion = (qId: string) => {
    fieldRefs.current[qId]?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setValidationTriggered(true);
    let missingRequired = 0;
    let answeredTotal = 0;
    let score = 0;
    let maxScore = 0;

    for (const q of formDef.questions) {
      const val = answers[q.id];
      const hasValue = Array.isArray(val) ? val.length > 0 : Boolean(String(val || '').trim());
      if (hasValue) answeredTotal += 1;
      if (q.required && !hasValue) missingRequired += 1;
      if (q.correctAnswer) {
        const pts = q.points || 1;
        maxScore += pts;
        const normalized = Array.isArray(val) ? val.join(', ') : String(val || '');
        if (normalized.trim().toLowerCase() === q.correctAnswer.trim().toLowerCase()) {
          score += pts;
        }
      }
    }

    if (missingRequired > 0) {
      if (missingRequiredQuestions[0]) {
        jumpToQuestion(missingRequiredQuestions[0].id);
      }
      notify(`Please complete ${missingRequired} required field(s) before submitting.`, 'error');
      return;
    }

    setSaving(true);
    try {
      const summaryLines = [
        `Form: ${formDef.title}`,
        `Respondent: ${user.displayName} (${user.email})`,
        `Submitted: ${new Date().toLocaleString()}`,
        ...(maxScore > 0 ? [`Score: ${score} / ${maxScore}`] : []),
        '',
        ...formDef.questions.map((q, i) => {
          const val = answers[q.id];
          const formatted = Array.isArray(val) ? val.join(', ') : String(val || '—');
          return `${i + 1}. ${q.title}\n   Answer: ${formatted}`;
        }),
      ].join('\n');

      const saved = await submitDriveFormResponse(user, {
        resourceId: resource.id,
        resourceTitle: resource.title,
        formTitle: formDef.title,
        answers,
        answeredCount: answeredTotal,
        totalQuestions: formDef.questions.length,
        ...(maxScore > 0 ? { score, maxScore } : {}),
        formattedSummary: summaryLines,
      });

      setResult({
        submitted: true,
        ...(maxScore > 0 ? { score, maxScore } : {}),
        answeredCount: answeredTotal,
        totalQuestions: formDef.questions.length,
        savedDriveCopyId: saved.savedDriveCopyId,
        submissionId: saved.submissionId,
      });

      const refreshed = await listDriveFormSubmissionsForResource(resource.id, user);
      setSubmissions(refreshed);
      notify('Response saved to Firestore and your Hope Drive Vault.', 'success');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Unable to submit form response.', 'error');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="flex h-full flex-col bg-slate-100 dark:bg-slate-950">
      {/* Form Header Controls */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-4 py-2 text-xs">
        <div className="flex items-center gap-2">
          <span className="inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-md bg-violet-50 dark:bg-violet-950/60 px-2.5 py-1 text-[11px] font-bold text-violet-700 dark:text-violet-300 border border-violet-200 dark:border-violet-800">
            <ClipboardCheck className="h-3.5 w-3.5" />
            <span>Interactive Fillable Form</span>
          </span>
          <span className="whitespace-nowrap font-mono text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
            {answeredCount}/{formDef.questions.length} answered ({progressPct}%)
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setShowHistory((v) => !v)}
            className={`inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-md border px-2.5 py-1 text-[11px] font-semibold transition ${
              showHistory
                ? 'border-blue-600 bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300'
                : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800'
            }`}
          >
            <History className="h-3.5 w-3.5" />
            <span>
              {isStaff ? `Responses (${submissions.length})` : `My Submissions (${submissions.length})`}
            </span>
          </button>
          <button
            type="button"
            onClick={() => {
              setAnswers({});
              setResult(null);
              setValidationTriggered(false);
            }}
            className="inline-flex items-center gap-1 whitespace-nowrap shrink-0 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1 text-[11px] font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800"
          >
            <RotateCcw className="h-3 w-3" />
            <span>Clear</span>
          </button>
          {formDef.responderUri && (
            <a
              href={formDef.responderUri}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 whitespace-nowrap shrink-0 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1 text-[11px] font-semibold text-blue-600 dark:text-blue-400 hover:bg-slate-50 dark:hover:bg-slate-800"
            >
              <span>Open Live Google Form</span>
              <ExternalLink className="h-3 w-3" />
            </a>
          )}
        </div>
      </div>

      {/* Main Fillable Form + Optional Submissions Drawer */}
      <div className="flex min-h-0 flex-1 overflow-hidden">
        <form onSubmit={handleSubmit} className="flex-1 overflow-y-auto p-4 sm:p-8">
          <div className="mx-auto max-w-[700px] space-y-4">
            {/* Title & Live Completion Progress Card */}
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 border-t-4 border-t-blue-600 bg-white dark:bg-slate-900 p-6 shadow-xs">
              <h2 className="font-display text-lg font-bold text-slate-900 dark:text-slate-100">{formDef.title}</h2>
              <p className="mt-1.5 text-xs leading-relaxed text-slate-600 dark:text-slate-300">{formDef.description}</p>
              <div className="mt-3 flex flex-wrap items-center gap-2 text-[11px] text-slate-500 dark:text-slate-400">
                <span className="inline-flex items-center gap-1 rounded bg-slate-100 dark:bg-slate-800 px-2 py-0.5 font-medium text-slate-700 dark:text-slate-200">
                  <HardDrive className="h-3 w-3 text-blue-600 dark:text-blue-400" />
                  Saves to Firestore &amp; Hope Drive Vault
                </span>
                <span>Signed in as {user.displayName}</span>
              </div>

              <div className="mt-4 space-y-1.5">
                <div className="flex items-center justify-between text-[11px] font-semibold text-slate-600 dark:text-slate-300 tabular-nums">
                  <span>Completion Progress</span>
                  <span>
                    {answeredCount} / {formDef.questions.length} ({progressPct}%)
                  </span>
                </div>
                <div className="h-2 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                  <div
                    className="h-full rounded-full bg-blue-600 transition-all duration-300"
                    style={{ width: `${progressPct}%` }}
                  />
                </div>
              </div>

              {missingRequiredQuestions.length > 0 && (validationTriggered || answeredCount > 0) && (
                <div className="mt-3 flex flex-wrap items-center gap-1.5 rounded-lg border border-amber-200 dark:border-amber-900/50 bg-amber-50/70 dark:bg-amber-950/30 px-3 py-2 text-[11px]">
                  <span className="inline-flex items-center gap-1 font-semibold text-amber-800 dark:text-amber-300">
                    <AlertCircle className="h-3.5 w-3.5" />
                    Missing Required:
                  </span>
                  {missingRequiredQuestions.map((mq) => (
                    <button
                      key={mq.id}
                      type="button"
                      onClick={() => jumpToQuestion(mq.id)}
                      className="rounded border border-amber-300 dark:border-amber-700 bg-white dark:bg-slate-900 px-2 py-0.5 font-mono text-[10px] font-semibold text-amber-800 dark:text-amber-200 hover:bg-amber-100 dark:hover:bg-amber-900/50"
                    >
                      Jump to Q{mq.index}
                    </button>
                  ))}
                </div>
              )}
            </div>

            {result?.submitted && (
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/60 px-5 py-4 text-xs text-emerald-900 dark:text-emerald-200">
                <div className="flex items-start gap-2.5">
                  <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
                  <div>
                    <p className="font-bold">Response Saved to Firestore &amp; Hope Drive Vault</p>
                    <p className="mt-0.5 text-emerald-800 dark:text-emerald-300">
                      Completed {result.answeredCount} of {result.totalQuestions} fields.
                      {typeof result.maxScore === 'number' && result.maxScore > 0
                        ? ` Auto-check score: ${result.score} / ${result.maxScore}.`
                        : ''}
                    </p>
                  </div>
                </div>
              </div>
            )}

            {/* Question Fields */}
            {formDef.questions.map((q, idx) => {
              const val = answers[q.id];
              const hasValue = Array.isArray(val) ? val.length > 0 : Boolean(String(val || '').trim());
              const showMissingError = validationTriggered && Boolean(q.required) && !hasValue;
              return (
                <div
                  key={q.id}
                  ref={(el) => {
                    fieldRefs.current[q.id] = el;
                  }}
                  className={`rounded-xl border bg-white dark:bg-slate-900 p-5 shadow-xs transition ${
                    showMissingError
                      ? 'border-rose-400 dark:border-rose-600 ring-2 ring-rose-500/15'
                      : 'border-slate-200 dark:border-slate-800'
                  }`}
                >
                  <div className="mb-3 flex items-start justify-between gap-2">
                    <p className="text-sm font-semibold leading-snug text-slate-900 dark:text-slate-100">
                      {idx + 1}. {q.title}
                      {q.required && <span className="ml-1 text-rose-600 dark:text-rose-400">*</span>}
                    </p>
                    {q.correctAnswer && (
                      <span className="whitespace-nowrap shrink-0 rounded bg-slate-100 dark:bg-slate-800 px-2 py-0.5 font-mono text-[10px] font-semibold text-slate-600 dark:text-slate-300">
                        {q.points || 1} pt{(q.points || 1) === 1 ? '' : 's'}
                      </span>
                    )}
                  </div>

                  {q.type === 'choice' && (
                    <div className="space-y-2">
                      {q.options.map((opt) => {
                        const checked = val === opt;
                        return (
                          <label
                            key={opt}
                            className={`flex cursor-pointer items-center gap-2.5 rounded-lg border px-3.5 py-2.5 text-xs transition ${
                              checked
                                ? 'border-blue-600 bg-blue-50/70 dark:bg-blue-950/60 font-semibold text-blue-900 dark:text-blue-200'
                                : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800'
                            }`}
                          >
                            <input
                              type="radio"
                              name={q.id}
                              checked={checked}
                              onChange={() => setField(q.id, opt)}
                              className="h-3.5 w-3.5 accent-blue-600"
                            />
                            <span>{opt}</span>
                          </label>
                        );
                      })}
                    </div>
                  )}

                  {q.type === 'checkbox' && (
                    <div className="space-y-2">
                      {q.options.map((opt) => {
                        const checked = Array.isArray(val) && val.includes(opt);
                        return (
                          <label
                            key={opt}
                            className={`flex cursor-pointer items-center gap-2.5 rounded-lg border px-3.5 py-2.5 text-xs transition ${
                              checked
                                ? 'border-blue-600 bg-blue-50/70 dark:bg-blue-950/60 font-semibold text-blue-900 dark:text-blue-200'
                                : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800'
                            }`}
                          >
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() => toggleCheckbox(q.id, opt)}
                              className="h-3.5 w-3.5 rounded accent-blue-600"
                            />
                            <span>{opt}</span>
                          </label>
                        );
                      })}
                    </div>
                  )}

                  {q.type === 'select' && (
                    <select
                      value={typeof val === 'string' ? val : ''}
                      onChange={(e) => setField(q.id, e.target.value)}
                      className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs text-slate-900 dark:text-slate-100 outline-none focus:border-blue-600 focus:ring-2 focus:ring-blue-600/10"
                    >
                      <option value="">Select an option...</option>
                      {q.options.map((opt) => (
                        <option key={opt} value={opt}>
                          {opt}
                        </option>
                      ))}
                    </select>
                  )}

                  {q.type === 'scale' && (
                    <div className="flex flex-wrap items-center gap-2">
                      {['1', '2', '3', '4', '5'].map((n) => (
                        <button
                          key={n}
                          type="button"
                          onClick={() => setField(q.id, n)}
                          className={`h-9 w-11 rounded-lg border font-mono text-xs font-bold transition ${
                            val === n
                              ? 'border-blue-600 bg-blue-600 text-white'
                              : 'border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700'
                          }`}
                        >
                          {n}
                        </button>
                      ))}
                    </div>
                  )}

                  {q.type === 'date' && (
                    <input
                      type="date"
                      value={typeof val === 'string' ? val : ''}
                      onChange={(e) => setField(q.id, e.target.value)}
                      className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs text-slate-900 dark:text-slate-100 outline-none focus:border-blue-600"
                    />
                  )}

                  {q.type === 'paragraph' && (
                    <textarea
                      rows={3}
                      value={typeof val === 'string' ? val : ''}
                      onChange={(e) => setField(q.id, e.target.value)}
                      placeholder="Write your detailed response..."
                      className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs leading-relaxed text-slate-900 dark:text-slate-100 outline-none focus:border-blue-600 focus:ring-2 focus:ring-blue-600/10"
                    />
                  )}

                  {q.type === 'text' && (
                    <input
                      type="text"
                      value={typeof val === 'string' ? val : ''}
                      onChange={(e) => setField(q.id, e.target.value)}
                      placeholder="Type your response..."
                      className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs text-slate-900 dark:text-slate-100 outline-none focus:border-blue-600 focus:ring-2 focus:ring-blue-600/10"
                    />
                  )}
                </div>
              );
            })}

            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-5 py-4 shadow-xs">
              <span className="text-[11px] text-slate-500 dark:text-slate-400">
                Creates an editable Firestore submission &amp; saves a JSON receipt inside Vault.
              </span>
              <button
                type="submit"
                disabled={saving}
                className="inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-700 disabled:opacity-50"
              >
                <Send className="h-3.5 w-3.5" />
                <span>{saving ? 'Saving Response...' : 'Submit & Save to Drive + Firestore'}</span>
              </button>
            </div>
          </div>
        </form>

        {/* Saved Submissions Drawer */}
        {showHistory && (
          <aside className="w-72 shrink-0 overflow-y-auto border-l border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
            <h3 className="font-display text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Saved Submissions ({submissions.length})
            </h3>
            {submissions.length === 0 ? (
              <p className="mt-4 text-xs text-slate-500 dark:text-slate-400">No responses recorded yet.</p>
            ) : (
              <div className="mt-3 space-y-2.5">
                {submissions.map((sub) => (
                  <div
                    key={sub.id}
                    className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950 p-3 text-xs"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="truncate font-semibold text-slate-900 dark:text-slate-100">
                        {sub.respondentName}
                      </span>
                      {typeof sub.maxScore === 'number' && sub.maxScore > 0 && (
                        <span className="whitespace-nowrap rounded bg-emerald-100 dark:bg-emerald-950 px-1.5 py-0.5 font-mono text-[10px] font-bold text-emerald-800 dark:text-emerald-300">
                          {sub.score ?? 0}/{sub.maxScore}
                        </span>
                      )}
                    </div>
                    <p className="mt-0.5 truncate text-[11px] text-slate-500 dark:text-slate-400">
                      {sub.answeredCount}/{sub.totalQuestions} answered · Saved to Vault
                    </p>
                  </div>
                ))}
              </div>
            )}
          </aside>
        )}
      </div>
    </div>
  );
};
