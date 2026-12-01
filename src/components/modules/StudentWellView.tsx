import React, { useEffect, useState } from 'react';
import {
  CheckCircle2,
  HeartHandshake,
  Lock,
  Pause,
  Play,
  RotateCcw,
  ShieldCheck,
  Sparkles,
  Trash2,
  Wind,
} from 'lucide-react';
import { createRecord, deleteRecord, updateRecord } from '../../lib/firestoreService';
import { ModuleContextProps } from '../../lib/roleTheme';
import { WellbeingEntry, WellbeingRequest } from '../../types/academic';
import { MemphisIllustration } from '../MemphisIllustration';

const WELLBEING_RESOURCES = [
  {
    title: '4-7-8 Calm Breathing',
    summary: 'Inhale gently for 4 seconds, hold for 7 seconds, exhale slowly for 8 seconds before exams.',
  },
  {
    title: 'Exam Stress & Time Pacing',
    summary: 'Break large revision topics into 25-minute StudyFlow blocks with real rest away from screens.',
  },
  {
    title: 'EduPulse Student Support Network',
    summary: 'Confidential counseling office hours run Mon–Fri 08:30–16:00 alongside private online check-ins.',
  },
];

const MOOD_LABELS: Record<WellbeingEntry['mood'], string> = {
  CALM: 'Calm',
  FOCUSED: 'Focused',
  HOPEFUL: 'Optimistic',
  TIRED: 'Tired',
  STRESSED: 'Stressed',
  ANXIOUS: 'Anxious',
};

const BREATH_PHASES: Array<{ label: string; seconds: number }> = [
  { label: 'Inhale slowly', seconds: 4 },
  { label: 'Hold gently', seconds: 7 },
  { label: 'Exhale steadily', seconds: 8 },
];

export const StudentWellView: React.FC<
  ModuleContextProps & {
    entries: WellbeingEntry[];
    requests: WellbeingRequest[];
    isCounselor: boolean;
  }
> = ({ user, palette, notify, entries, requests, isCounselor }) => {
  // Student private journal
  const [mood, setMood] = useState<WellbeingEntry['mood']>('CALM');
  const [energy, setEnergy] = useState(4);
  const [reflection, setReflection] = useState('');
  const [savingEntry, setSavingEntry] = useState(false);

  // Guided 4-7-8 Breathing timer
  const [breathRunning, setBreathRunning] = useState(false);
  const [breathPhaseIdx, setBreathPhaseIdx] = useState(0);
  const [breathSecLeft, setBreathSecLeft] = useState(BREATH_PHASES[0].seconds);
  const [breathCycles, setBreathCycles] = useState(0);

  // Confidential support request
  const [category, setCategory] = useState<WellbeingRequest['category']>('ACADEMIC_STRESS');
  const [urgency, setUrgency] = useState<WellbeingRequest['urgency']>('ROUTINE');
  const [summary, setSummary] = useState('');
  const [savingReq, setSavingReq] = useState(false);

  // Counselor triage edits
  const [notesEdits, setNotesEdits] = useState<Record<string, string>>({});

  const canTriage = user.role === 'ADMINISTRATOR' || isCounselor;

  useEffect(() => {
    if (!breathRunning) return;
    const timer = window.setInterval(() => {
      setBreathSecLeft((prev) => {
        if (prev > 1) return prev - 1;
        setBreathPhaseIdx((phase) => {
          const nextPhase = (phase + 1) % BREATH_PHASES.length;
          if (nextPhase === 0) {
            setBreathCycles((c) => c + 1);
          }
          setBreathSecLeft(BREATH_PHASES[nextPhase].seconds);
          return nextPhase;
        });
        return 1;
      });
    }, 1000);
    return () => window.clearInterval(timer);
  }, [breathRunning]);

  const handleResetBreathing = () => {
    setBreathRunning(false);
    setBreathPhaseIdx(0);
    setBreathSecLeft(BREATH_PHASES[0].seconds);
    setBreathCycles(0);
  };

  const handleSaveJournal = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!reflection.trim()) return;
    setSavingEntry(true);
    try {
      await createRecord('wellbeingEntries', {
        studentId: user.uid,
        mood,
        energyLevel: Number(energy),
        reflection: reflection.trim(),
      });
      setReflection('');
      notify('Private reflection saved strictly to your personal journal.', 'success');
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Unable to save journal entry.', 'error');
    } finally {
      setSavingEntry(false);
    }
  };

  const handleSendSupportRequest = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!summary.trim()) return;
    setSavingReq(true);
    try {
      await createRecord('wellbeingRequests', {
        studentId: user.uid,
        studentName: user.displayName,
        category,
        urgency,
        summary: summary.trim(),
        status: 'OPEN',
      });
      setSummary('');
      notify('Confidential counselor check-in request submitted.', 'success');
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Could not send check-in request.', 'error');
    } finally {
      setSavingReq(false);
    }
  };

  const handleUpdateRequest = async (req: WellbeingRequest, status: WellbeingRequest['status']) => {
    try {
      await updateRecord('wellbeingRequests', req.id, {
        status,
        assignedCounselorId: user.uid,
        counselorNotes: (notesEdits[req.id] ?? req.counselorNotes ?? '').trim(),
      });
      notify(`Support request marked ${status}.`, 'success');
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Update failed.', 'error');
    }
  };

  return (
    <div className="space-y-6">
      <div className="workspace-surface p-5">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <div className="flex items-center gap-2">
              <HeartHandshake className={`h-5 w-5 ${palette.primaryText}`} />
              <h2 className="font-display text-xl font-bold text-slate-900 dark:text-white">
                StudentWell — Wellbeing &amp; Confidential Support
              </h2>
            </div>
            <p className="mt-1 flex items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400">
              <Lock className="h-3.5 w-3.5 text-emerald-600" />
              <span>
                Personal mood reflections are 100% private to the student author. Only designated School Counselors and
                Administrators can triage formal support check-in requests.
              </span>
            </p>
          </div>
          <MemphisIllustration
            scene="wellbeing"
            className="hidden h-24 w-32 shrink-0 sm:block"
            imgClassName="h-full w-full object-contain bg-white p-1"
          />
        </div>
      </div>

      {/* Healthy Resources + Interactive Breathing Timer */}
      <div className="grid gap-4 lg:grid-cols-12">
        <div className="grid gap-4 sm:grid-cols-3 lg:col-span-8">
          {WELLBEING_RESOURCES.map((r) => (
            <div key={r.title} className="workspace-surface p-5">
              <div className="flex items-center gap-2 text-sm font-bold text-slate-900 dark:text-white">
                <Sparkles className="h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
                <span>{r.title}</span>
              </div>
              <p className="mt-2 text-xs leading-relaxed text-slate-600 dark:text-slate-400">{r.summary}</p>
            </div>
          ))}
        </div>

        <div className="workspace-surface-accent flex flex-col justify-between p-5 lg:col-span-4">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-sm font-bold text-slate-900 dark:text-white">
              <Wind className="h-4 w-4 text-blue-600 dark:text-blue-400" />
              <span>Guided Breathing Reset</span>
            </div>
            <span className="font-mono text-[11px] font-semibold text-slate-500 tabular-nums dark:text-slate-400">
              {breathCycles} cycles
            </span>
          </div>
          <div className="my-3 flex items-center justify-between rounded-xl border border-slate-200 bg-white px-4 py-3 dark:border-slate-700 dark:bg-slate-900">
            <div>
              <div className="text-xs font-bold text-slate-900 dark:text-white">
                {BREATH_PHASES[breathPhaseIdx].label}
              </div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400">4-7-8 calm cadence</div>
            </div>
            <div className="font-mono text-2xl font-bold text-blue-600 tabular-nums dark:text-blue-400">
              {breathSecLeft}s
            </div>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setBreathRunning((r) => !r)}
              className={`inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl py-2 text-xs font-semibold text-white ${palette.primaryBg} ${palette.primaryHover}`}
            >
              {breathRunning ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
              <span>{breathRunning ? 'Pause' : 'Start Reset'}</span>
            </button>
            <button
              type="button"
              onClick={handleResetBreathing}
              aria-label="Reset breathing timer"
              className="rounded-xl border border-slate-200 bg-white p-2 text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300"
            >
              <RotateCcw className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      </div>

      {user.role === 'STUDENT' && (
        <div className="grid gap-6 lg:grid-cols-12">
          {/* Private Student Journal */}
          <div className="workspace-surface space-y-4 p-5 lg:col-span-6">
            <div className="flex items-center justify-between">
              <h3 className="font-display text-base font-bold text-slate-900 dark:text-white">
                My Private Wellbeing Journal
              </h3>
              <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-600 dark:text-emerald-400">
                <Lock className="h-3 w-3" />
                Only Visible to You
              </span>
            </div>

            <form onSubmit={handleSaveJournal} className="space-y-3 text-xs">
              <div className="grid grid-cols-2 gap-3">
                <select
                  value={mood}
                  onChange={(e) => setMood(e.target.value as WellbeingEntry['mood'])}
                  className="workspace-input rounded-xl px-3 py-2"
                >
                  <option value="CALM">Calm</option>
                  <option value="FOCUSED">Focused</option>
                  <option value="HOPEFUL">Optimistic</option>
                  <option value="TIRED">Tired</option>
                  <option value="STRESSED">Stressed</option>
                  <option value="ANXIOUS">Anxious</option>
                </select>
                <label className="workspace-input flex items-center justify-between rounded-xl px-3 py-2">
                  <span>Energy: {energy}/5</span>
                  <input
                    type="range"
                    min={1}
                    max={5}
                    value={energy}
                    onChange={(e) => setEnergy(Number(e.target.value))}
                    className="w-20"
                  />
                </label>
              </div>
              <textarea
                required
                rows={3}
                value={reflection}
                onChange={(e) => setReflection(e.target.value)}
                placeholder="Write a private reflection about your day, energy, or study balance..."
                className="workspace-input w-full rounded-xl p-3"
              />
              <button
                type="submit"
                disabled={savingEntry}
                className={`w-full rounded-xl py-2.5 font-semibold text-white ${palette.primaryBg} ${palette.primaryHover}`}
              >
                {savingEntry ? 'Saving...' : 'Save Private Reflection'}
              </button>
            </form>

            <div className="space-y-2 border-t border-slate-200 pt-3 dark:border-slate-800">
              {entries.map((e) => (
                <div key={e.id} className="rounded-xl border border-slate-200 p-3 text-xs dark:border-slate-800">
                  <div className="flex items-center justify-between">
                    <span className="font-semibold text-slate-900 dark:text-white">
                      {MOOD_LABELS[e.mood] || e.mood} · Energy {e.energyLevel}/5
                    </span>
                    <button
                      type="button"
                      onClick={() => deleteRecord('wellbeingEntries', e.id)}
                      className="text-slate-400 hover:text-rose-600"
                      aria-label="Delete journal entry"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                  <p className="mt-1 whitespace-pre-wrap text-slate-600 dark:text-slate-300">{e.reflection}</p>
                </div>
              ))}
            </div>
          </div>

          {/* Confidential Support Request */}
          <div className="workspace-surface space-y-4 p-5 lg:col-span-6">
            <h3 className="font-display text-base font-bold text-slate-900 dark:text-white">
              Request Confidential Counselor Support
            </h3>
            <form onSubmit={handleSendSupportRequest} className="space-y-3 text-xs">
              <div className="grid grid-cols-2 gap-3">
                <select
                  value={category}
                  onChange={(e) => setCategory(e.target.value as WellbeingRequest['category'])}
                  className="workspace-input rounded-xl px-3 py-2"
                >
                  <option value="ACADEMIC_STRESS">Academic Stress</option>
                  <option value="PERSONAL_SUPPORT">Personal Support</option>
                  <option value="PEER_CONCERN">Peer Concern</option>
                  <option value="WELLBEING_CHECKIN">Wellbeing Check-In</option>
                </select>
                <select
                  value={urgency}
                  onChange={(e) => setUrgency(e.target.value as WellbeingRequest['urgency'])}
                  className="workspace-input rounded-xl px-3 py-2"
                >
                  <option value="ROUTINE">Routine Check-in</option>
                  <option value="PRIORITY">Priority (This Week)</option>
                  <option value="URGENT">Urgent (Today)</option>
                </select>
              </div>
              <textarea
                required
                rows={3}
                value={summary}
                onChange={(e) => setSummary(e.target.value)}
                placeholder="Share what you would like to speak with a school counselor about..."
                className="workspace-input w-full rounded-xl p-3"
              />
              <button
                type="submit"
                disabled={savingReq}
                className={`w-full rounded-xl py-2.5 font-semibold text-white ${palette.primaryBg} ${palette.primaryHover}`}
              >
                {savingReq ? 'Submitting...' : 'Send Confidential Request'}
              </button>
            </form>

            <div className="space-y-2 border-t border-slate-200 pt-3 dark:border-slate-800">
              {requests.map((r) => (
                <div key={r.id} className="rounded-xl border border-slate-200 p-3 text-xs dark:border-slate-800">
                  <div className="flex items-center justify-between">
                    <span className="font-semibold text-slate-900 dark:text-white">
                      {r.category.replace('_', ' ')} · {r.urgency}
                    </span>
                    <span className="rounded-lg bg-slate-100 px-2 py-0.5 text-[11px] font-semibold dark:bg-slate-800">
                      {r.status}
                    </span>
                  </div>
                  <p className="mt-1 text-slate-600 dark:text-slate-300">{r.summary}</p>
                  {r.counselorNotes && (
                    <div className="mt-2 rounded-lg bg-emerald-50 p-2 text-[11px] text-emerald-800 dark:bg-emerald-950/30 dark:text-emerald-300">
                      Counselor Response: {r.counselorNotes}
                    </div>
                  )}
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Counselor / Admin Confidential Queue */}
      {user.role !== 'STUDENT' && (
        <div className="workspace-surface p-5">
          {!canTriage ? (
            <div className="flex items-center gap-3 rounded-xl border border-slate-200 bg-slate-50 p-4 text-xs text-slate-600 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-300">
              <ShieldCheck className="h-5 w-5 shrink-0 text-emerald-600" />
              <span>
                Counselor Confidentiality Enforced: Only designated School Counselors and Administrators may access
                StudentWell support requests. Contact an Administrator if you hold a formal counseling role.
              </span>
            </div>
          ) : (
            <div className="space-y-3">
              <h3 className="font-display text-base font-bold text-slate-900 dark:text-white">
                Confidential Counselor Triage Queue ({requests.length})
              </h3>
              {requests.length === 0 ? (
                <p className="text-xs text-slate-500">No student wellbeing requests pending.</p>
              ) : (
                requests.map((r) => (
                  <div key={r.id} className="rounded-xl border border-slate-200 p-4 text-xs dark:border-slate-800">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <span className="font-bold text-slate-900 dark:text-white">{r.studentName}</span> ·{' '}
                        <span>{r.category.replace('_', ' ')}</span> ·{' '}
                        <span className="font-semibold text-amber-600">{r.urgency}</span>
                      </div>
                      <span className="rounded-lg bg-slate-100 px-2 py-0.5 font-semibold dark:bg-slate-800">
                        {r.status}
                      </span>
                    </div>
                    <p className="mt-1.5 text-slate-700 dark:text-slate-300">{r.summary}</p>
                    <div className="mt-3 flex flex-wrap gap-2">
                      <input
                        value={notesEdits[r.id] ?? r.counselorNotes ?? ''}
                        onChange={(e) => setNotesEdits((prev) => ({ ...prev, [r.id]: e.target.value }))}
                        placeholder="Counselor response / follow-up note..."
                        className="workspace-input min-w-[240px] flex-1 rounded-xl px-3 py-1.5"
                      />
                      <button
                        type="button"
                        onClick={() => handleUpdateRequest(r, 'IN_REVIEW')}
                        className="rounded-xl border border-slate-200 px-3 py-1.5 font-semibold hover:bg-slate-50 dark:border-slate-700 dark:hover:bg-slate-800"
                      >
                        In Review
                      </button>
                      <button
                        type="button"
                        onClick={() => handleUpdateRequest(r, 'RESOLVED')}
                        className="inline-flex items-center gap-1 rounded-xl bg-emerald-600 px-3 py-1.5 font-semibold text-white hover:bg-emerald-700"
                      >
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        <span>Resolve</span>
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
