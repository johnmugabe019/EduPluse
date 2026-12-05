import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CalendarCheck,
  CalendarPlus,
  CheckCircle2,
  Clock,
  ListTodo,
  MapPin,
  Plus,
  StickyNote,
  Trash2,
} from 'lucide-react';
import { BrandLogo, resolveSchoolLogo } from '../../lib/branding';
import { MemphisIllustration } from '../MemphisIllustration';
import {
  createStudentTodo,
  createTimetableSlot,
  deleteStudentTodo,
  deleteTimetableSlot,
  nextOccurrenceForWeekday,
  publishTimetableSlotToCalendar,
  updateStudentTodo,
} from '../../lib/firestoreService';
import { RolePalette, ToastKind } from '../../lib/roleTheme';
import { pushEventToGoogleCalendar } from '../../lib/workspace';
import {
  School,
  SchoolClass,
  StudentTodo,
  TimetableSlot,
  TodoPriority,
  UserProfile,
  WeekdayCode,
} from '../../types/academic';

const WEEKDAYS: Array<{ code: WeekdayCode; label: string }> = [
  { code: 'MON', label: 'Monday' },
  { code: 'TUE', label: 'Tuesday' },
  { code: 'WED', label: 'Wednesday' },
  { code: 'THU', label: 'Thursday' },
  { code: 'FRI', label: 'Friday' },
  { code: 'SAT', label: 'Saturday' },
  { code: 'SUN', label: 'Sunday' },
];

export const TimetableView: React.FC<{
  user: UserProfile;
  palette: RolePalette;
  schools: School[];
  classes: SchoolClass[];
  timetables: TimetableSlot[];
  notify: (message: string, kind?: ToastKind) => void;
}> = ({ user, palette, schools, classes, timetables, notify }) => {
  const isStaff = user.role === 'ADMINISTRATOR' || user.role === 'TEACHER';

  const activeSchool = useMemo(
    () =>
      schools.find((s) => s.id === (user.schoolId || user.policyMatchedSchoolId)) ||
      schools[0] ||
      null,
    [schools, user.schoolId, user.policyMatchedSchoolId]
  );

  const visibleSlots = useMemo(() => {
    if (user.role === 'ADMINISTRATOR') return timetables;
    if (user.schoolId) {
      return timetables.filter((t) => !t.schoolId || t.schoolId === user.schoolId);
    }
    return timetables;
  }, [timetables, user.role, user.schoolId]);

  const [courseId, setCourseId] = useState(classes[0]?.id || 'cls_general');

  useEffect(() => {
    if (courseId === 'cls_general' && classes.length > 0) {
      setCourseId(classes[0].id);
    }
  }, [classes, courseId]);
  const [customCourseTitle, setCustomCourseTitle] = useState('');
  const [dayOfWeek, setDayOfWeek] = useState<WeekdayCode>('MON');
  const [startTime, setStartTime] = useState('08:30');
  const [endTime, setEndTime] = useState('09:30');
  const [room, setRoom] = useState('Room 101');
  const [cohort, setCohort] = useState('S2 Section A');
  const [saving, setSaving] = useState(false);
  const [schedulingId, setSchedulingId] = useState<string | null>(null);
  const [syncGoogleCalendar, setSyncGoogleCalendar] = useState(false);

  const selectedClass = useMemo(
    () => classes.find((c) => c.id === courseId) || null,
    [classes, courseId]
  );

  const overlapWarning = useMemo(() => {
    const cleanStart = startTime.trim();
    const cleanEnd = endTime.trim();
    if (!cleanStart || !cleanEnd || cleanStart >= cleanEnd) {
      return 'End time should be later than start time.';
    }
    const targetSchoolId = selectedClass?.schoolId || activeSchool?.id || 'sch_kigali_stem';
    const clash = visibleSlots.find(
      (s) =>
        s.schoolId === targetSchoolId &&
        s.dayOfWeek === dayOfWeek &&
        ((cleanStart >= s.startTime && cleanStart < s.endTime) ||
          (cleanEnd > s.startTime && cleanEnd <= s.endTime) ||
          (cleanStart <= s.startTime && cleanEnd >= s.endTime)) &&
        (s.room.toLowerCase() === room.trim().toLowerCase() ||
          s.cohort.toLowerCase() === cohort.trim().toLowerCase())
    );
    return clash
      ? `Potential overlap with "${clash.courseTitle}" (${clash.startTime}-${clash.endTime} · ${clash.room}).`
      : null;
  }, [startTime, endTime, dayOfWeek, room, cohort, visibleSlots, selectedClass, activeSchool]);

  const handleAddSlot = async (e: React.FormEvent) => {
    e.preventDefault();
    const title = customCourseTitle.trim() || selectedClass?.name || 'Scheduled Session';
    const schoolId = selectedClass?.schoolId || activeSchool?.id || 'sch_kigali_stem';
    const schoolName = selectedClass?.schoolName || activeSchool?.name || 'EduPulse Campus';

    if (startTime >= endTime) {
      notify('End time must be after start time.', 'error');
      return;
    }

    setSaving(true);
    try {
      await createTimetableSlot(user, {
        schoolId,
        schoolName,
        courseId: selectedClass?.id || courseId || 'cls_general',
        courseTitle: title,
        dayOfWeek,
        startTime,
        endTime,
        room: room.trim() || 'Campus Hall',
        cohort: cohort.trim() || selectedClass?.gradeLevel || 'All Cohorts',
        teacherId: selectedClass?.teacherId || user.uid,
        teacherName: selectedClass?.teacherName || user.displayName,
      });
      setCustomCourseTitle('');
      notify(`Added ${title} (${dayOfWeek} ${startTime}-${endTime}) to Timetable.`, 'success');
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Unable to save timetable slot.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleScheduleSlotToCalendar = async (slot: TimetableSlot) => {
    setSchedulingId(slot.id);
    try {
      let googleEventId: string | undefined;
      if (syncGoogleCalendar) {
        try {
          const nextDate = nextOccurrenceForWeekday(slot.dayOfWeek);
          const gRes = await pushEventToGoogleCalendar({
            summary: `${slot.courseTitle} (${slot.cohort || 'Class'})`,
            date: nextDate,
            time: slot.startTime,
            location: slot.room || slot.schoolName,
            description: `EduPulse Timetable · ${slot.dayOfWeek} ${slot.startTime}-${slot.endTime} · Instructor: ${slot.teacherName}`,
          });
          googleEventId = gRes.id;
        } catch {
          notify('Published to EduPulse Calendar (connect Google Calendar OAuth to push externally).', 'info');
        }
      }
      const { date } = await publishTimetableSlotToCalendar(user, slot, googleEventId);
      notify(`Scheduled "${slot.courseTitle}" to Calendar (${date}).`, 'success');
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Failed to schedule slot to calendar.', 'error');
    } finally {
      setSchedulingId(null);
    }
  };

  const handleScheduleAll = async () => {
    const unpublished = visibleSlots.filter((s) => !s.publishedToCalendar);
    const targets = unpublished.length > 0 ? unpublished : visibleSlots;
    if (targets.length === 0) return;

    setSchedulingId('ALL');
    let count = 0;
    try {
      for (const slot of targets) {
        await publishTimetableSlotToCalendar(user, slot);
        count += 1;
      }
      notify(`Synced ${count} timetable session(s) to Campus Calendar.`, 'success');
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Failed batch calendar sync.', 'error');
    } finally {
      setSchedulingId(null);
    }
  };

  const brand = resolveSchoolLogo({
    school: activeSchool,
    schoolId: user.schoolId,
    schoolName: user.schoolName,
    schools,
  });

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
        <div className="flex items-center gap-3">
          <BrandLogo
            src={brand.src}
            alt={brand.alt}
            schoolName={brand.schoolName}
            schoolCode={activeSchool?.code}
            className="h-12 w-12 rounded-xl border border-slate-200 bg-white p-1 object-contain"
          />
          <MemphisIllustration
            scene="timetable"
            className="hidden h-14 w-24 shrink-0 sm:block"
            imgClassName="h-full w-full object-cover"
          />
          <div>
            <h1 className="font-display text-lg font-bold text-slate-900 dark:text-white">
              Weekly Timetable &amp; Calendar Scheduler
            </h1>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {brand.schoolName} · {visibleSlots.length} scheduled block(s)
              {isStaff ? ' · Create recurring class blocks and publish to Campus Calendar' : ' · Read-only campus timetable'}
            </p>
          </div>
        </div>
        {isStaff && visibleSlots.length > 0 && (
          <div className="flex flex-wrap items-center gap-3">
            <label className="flex cursor-pointer items-center gap-1.5 text-xs text-slate-600 dark:text-slate-300">
              <input
                type="checkbox"
                checked={syncGoogleCalendar}
                onChange={(e) => setSyncGoogleCalendar(e.target.checked)}
                className="h-3.5 w-3.5 rounded border-slate-300"
              />
              <span>Push to Google Calendar</span>
            </label>
            <button
              type="button"
              disabled={schedulingId !== null}
              onClick={handleScheduleAll}
              className={`inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-semibold text-white disabled:opacity-50 ${palette.primaryBg} ${palette.primaryHover}`}
            >
              <CalendarPlus className="h-3.5 w-3.5" />
              <span>{schedulingId === 'ALL' ? 'Scheduling...' : 'Schedule All to Calendar'}</span>
            </button>
          </div>
        )}
      </div>

      {/* Builder Form (Admin & Teacher only) */}
      {isStaff && (
        <form
          onSubmit={handleAddSlot}
          className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900"
        >
          <h2 className="font-display text-sm font-bold text-slate-900 dark:text-white">
            Add Weekly Timetable Slot
          </h2>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            <div>
              <label className="mb-1 block text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                Class / Course
              </label>
              <select
                value={courseId}
                onChange={(e) => setCourseId(e.target.value)}
                className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
              >
                {classes.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name} ({c.gradeLevel})
                  </option>
                ))}
                {classes.length === 0 && <option value="cls_general">General Class Session</option>}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                Custom Session Title (optional)
              </label>
              <input
                type="text"
                value={customCourseTitle}
                onChange={(e) => setCustomCourseTitle(e.target.value)}
                placeholder={selectedClass?.name || 'e.g., Physics Lab Practical'}
                maxLength={140}
                className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
              />
            </div>
            <div>
              <label className="mb-1 block text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                Day of Week
              </label>
              <select
                value={dayOfWeek}
                onChange={(e) => setDayOfWeek(e.target.value as WeekdayCode)}
                className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
              >
                {WEEKDAYS.map((d) => (
                  <option key={d.code} value={d.code}>
                    {d.label}
                  </option>
                ))}
              </select>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="mb-1 block text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                  Start Time
                </label>
                <input
                  type="time"
                  value={startTime}
                  onChange={(e) => setStartTime(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                  End Time
                </label>
                <input
                  type="time"
                  value={endTime}
                  onChange={(e) => setEndTime(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                />
              </div>
            </div>
            <div>
              <label className="mb-1 block text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                Room / Location
              </label>
              <input
                type="text"
                value={room}
                onChange={(e) => setRoom(e.target.value)}
                maxLength={60}
                className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
              />
            </div>
            <div>
              <label className="mb-1 block text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                Cohort / Section
              </label>
              <input
                type="text"
                value={cohort}
                onChange={(e) => setCohort(e.target.value)}
                maxLength={60}
                className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
              />
            </div>
          </div>

          {overlapWarning && (
            <div className="flex items-center gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2 text-xs text-amber-800 dark:border-amber-900/50 dark:bg-amber-950/40 dark:text-amber-300">
              <AlertTriangle className="h-4 w-4 shrink-0" />
              <span>{overlapWarning}</span>
            </div>
          )}

          <div className="flex justify-end">
            <button
              type="submit"
              disabled={saving}
              className={`inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-semibold text-white disabled:opacity-50 ${palette.primaryBg} ${palette.primaryHover}`}
            >
              <Plus className="h-3.5 w-3.5" />
              <span>{saving ? 'Adding...' : 'Add Timetable Slot'}</span>
            </button>
          </div>
        </form>
      )}

      {/* Weekly Schedule Grid */}
      <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
        {WEEKDAYS.map((day) => {
          const daySlots = visibleSlots
            .filter((s) => s.dayOfWeek === day.code)
            .sort((a, b) => a.startTime.localeCompare(b.startTime));
          if (daySlots.length === 0 && (day.code === 'SAT' || day.code === 'SUN')) return null;

          return (
            <div
              key={day.code}
              className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900"
            >
              <div className="flex items-center justify-between border-b border-slate-100 pb-2.5 dark:border-slate-800">
                <h3 className="font-display text-sm font-bold text-slate-900 dark:text-white">
                  {day.label}
                </h3>
                <span className="font-mono text-[11px] text-slate-500">
                  {daySlots.length} {daySlots.length === 1 ? 'class' : 'classes'}
                </span>
              </div>

              <div className="mt-3 space-y-2.5">
                {daySlots.length === 0 ? (
                  <p className="py-4 text-center text-xs text-slate-400">No sessions scheduled.</p>
                ) : (
                  daySlots.map((slot) => (
                    <div
                      key={slot.id}
                      className="rounded-xl border border-slate-200 bg-slate-50/70 p-3 text-xs dark:border-slate-800 dark:bg-slate-950/60"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <div className="font-bold text-slate-900 dark:text-white">
                            {slot.courseTitle}
                          </div>
                          <div className="mt-1 flex flex-wrap items-center gap-2 text-[11px] text-slate-500 dark:text-slate-400">
                            <span className="inline-flex items-center gap-1 font-mono tabular-nums">
                              <Clock className="h-3 w-3" />
                              {slot.startTime}–{slot.endTime}
                            </span>
                            {slot.room && (
                              <span className="inline-flex items-center gap-1">
                                <MapPin className="h-3 w-3" />
                                {slot.room}
                              </span>
                            )}
                          </div>
                          <div className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                            {slot.cohort || 'All'} · {slot.teacherName}
                          </div>
                        </div>

                        {isStaff &&
                          (user.role === 'ADMINISTRATOR' ||
                            slot.teacherId === user.uid ||
                            slot.createdBy === user.uid) && (
                            <button
                              type="button"
                              onClick={() =>
                                deleteTimetableSlot(slot.id)
                                  .then(() => notify('Removed timetable slot.', 'info'))
                                  .catch((e: Error) => notify(e.message, 'error'))
                              }
                              aria-label={`Delete ${slot.courseTitle}`}
                              className="rounded-md p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-950/40"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          )}
                      </div>

                      <div className="mt-2.5 flex items-center justify-between border-t border-slate-200/70 pt-2 dark:border-slate-800">
                        <span
                          className={`inline-flex items-center gap-1 text-[11px] font-semibold ${
                            slot.publishedToCalendar
                              ? 'text-emerald-700 dark:text-emerald-400'
                              : 'text-slate-500'
                          }`}
                        >
                          <CalendarCheck className="h-3 w-3" />
                          <span>
                            {slot.publishedToCalendar ? 'Synced to Calendar' : 'Draft Block'}
                          </span>
                        </span>
                        {isStaff && (
                          <button
                            type="button"
                            disabled={schedulingId !== null}
                            onClick={() => handleScheduleSlotToCalendar(slot)}
                            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
                          >
                            <CalendarPlus className="h-3 w-3" />
                            <span>
                              {schedulingId === slot.id
                                ? 'Scheduling...'
                                : slot.publishedToCalendar
                                ? 'Re-sync'
                                : 'Schedule'}
                            </span>
                          </button>
                        )}
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};

export const StudentTodoView: React.FC<{
  user: UserProfile;
  palette: RolePalette;
  todos: StudentTodo[];
  onOpenPrivatePad: () => void;
  notify: (message: string, kind?: ToastKind) => void;
}> = ({ user, palette, todos, onOpenPrivatePad, notify }) => {
  const [title, setTitle] = useState('');
  const [subjectTag, setSubjectTag] = useState('');
  const [dueDate, setDueDate] = useState('');
  const [priority, setPriority] = useState<TodoPriority>('MEDIUM');
  const [notes, setNotes] = useState('');
  const [filter, setFilter] = useState<'ALL' | 'OPEN' | 'COMPLETED'>('ALL');
  const [creating, setCreating] = useState(false);

  const todayStr = new Date().toISOString().slice(0, 10);

  const visibleTodos = useMemo(() => {
    return todos
      .filter((t) => {
        if (filter === 'OPEN') return !t.completed;
        if (filter === 'COMPLETED') return t.completed;
        return true;
      })
      .sort((a, b) => Number(a.completed) - Number(b.completed));
  }, [todos, filter]);

  const openCount = useMemo(() => todos.filter((t) => !t.completed).length, [todos]);
  const doneCount = todos.length - openCount;

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) {
      notify('Enter a task title first.', 'error');
      return;
    }
    setCreating(true);
    try {
      await createStudentTodo(user.uid, {
        schoolId: user.schoolId,
        title,
        subjectTag,
        dueDate,
        priority,
        notes,
      });
      setTitle('');
      setNotes('');
      notify('Added to your personal To-Do list.', 'success');
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Unable to add task.', 'error');
    } finally {
      setCreating(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
        <div className="flex items-center gap-3">
          <div className={`flex h-11 w-11 items-center justify-center rounded-xl ${palette.softBg}`}>
            <ListTodo className={`h-5 w-5 ${palette.primaryText}`} />
          </div>
          <MemphisIllustration
            scene="todos"
            className="hidden h-14 w-24 shrink-0 sm:block"
            imgClassName="h-full w-full object-cover"
          />
          <div>
            <h1 className="font-display text-lg font-bold text-slate-900 dark:text-white">
              My Student To-Do List
            </h1>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {openCount} open task(s) · {doneCount} completed · Private to {user.displayName}
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={onOpenPrivatePad}
          className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
        >
          <StickyNote className="h-3.5 w-3.5" />
          <span>Extract Tasks from Private Notes</span>
        </button>
      </div>

      {/* Add Form */}
      <form
        onSubmit={handleCreate}
        className="space-y-3 rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900"
      >
        <div className="grid gap-3 sm:grid-cols-4">
          <div className="sm:col-span-2">
            <label className="mb-1 block text-[11px] font-semibold text-slate-600 dark:text-slate-300">
              Task Title
            </label>
            <input
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g., Complete Calculus problem set 4"
              maxLength={180}
              className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
            />
          </div>
          <div>
            <label className="mb-1 block text-[11px] font-semibold text-slate-600 dark:text-slate-300">
              Subject
            </label>
            <input
              type="text"
              value={subjectTag}
              onChange={(e) => setSubjectTag(e.target.value)}
              placeholder="Biology / Math"
              maxLength={60}
              className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
            />
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="mb-1 block text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                Due Date
              </label>
              <input
                type="date"
                value={dueDate}
                onChange={(e) => setDueDate(e.target.value)}
                className="w-full rounded-xl border border-slate-200 bg-white px-2.5 py-2 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
              />
            </div>
            <div>
              <label className="mb-1 block text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                Priority
              </label>
              <select
                value={priority}
                onChange={(e) => setPriority(e.target.value as TodoPriority)}
                className="w-full rounded-xl border border-slate-200 bg-white px-2 py-2 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
              >
                <option value="HIGH">High</option>
                <option value="MEDIUM">Medium</option>
                <option value="LOW">Low</option>
              </select>
            </div>
          </div>
        </div>
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
          <input
            type="text"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="Optional checklist notes..."
            maxLength={1200}
            className="flex-1 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
          />
          <button
            type="submit"
            disabled={creating || !title.trim()}
            className={`inline-flex items-center justify-center gap-1.5 rounded-xl px-4 py-2 text-xs font-semibold text-white disabled:opacity-50 ${palette.primaryBg} ${palette.primaryHover}`}
          >
            <Plus className="h-3.5 w-3.5" />
            <span>{creating ? 'Adding...' : 'Add Task'}</span>
          </button>
        </div>
      </form>

      {/* Filter & Task List */}
      <div className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
        <div className="mb-4 flex items-center justify-between gap-2">
          <div className="flex gap-1.5">
            {(['ALL', 'OPEN', 'COMPLETED'] as const).map((f) => (
              <button
                key={f}
                type="button"
                onClick={() => setFilter(f)}
                className={`rounded-lg px-3 py-1.5 text-xs font-semibold ${
                  filter === f
                    ? palette.activeNav
                    : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300'
                }`}
              >
                {f === 'ALL' ? `All (${todos.length})` : f === 'OPEN' ? `Open (${openCount})` : `Done (${doneCount})`}
              </button>
            ))}
          </div>
        </div>

        <div className="space-y-2.5">
          {visibleTodos.length === 0 ? (
            <div className="rounded-xl border border-dashed border-slate-200 p-8 text-center text-xs text-slate-500 dark:border-slate-800">
              No tasks in this view. Add a study task above or convert items from your Private Notes Pad.
            </div>
          ) : (
            visibleTodos.map((todo) => {
              const isOverdue = !todo.completed && Boolean(todo.dueDate) && todo.dueDate! < todayStr;
              return (
                <div
                  key={todo.id}
                  className="flex items-start justify-between gap-3 rounded-xl border border-slate-200 p-3.5 dark:border-slate-800"
                >
                  <label className="flex flex-1 cursor-pointer items-start gap-3">
                    <input
                      type="checkbox"
                      checked={todo.completed}
                      onChange={() =>
                        updateStudentTodo(todo.id, { completed: !todo.completed }).catch((e: Error) =>
                          notify(e.message, 'error')
                        )
                      }
                      className="mt-0.5 h-4 w-4 rounded border-slate-300 text-emerald-600"
                    />
                    <div className="min-w-0 flex-1">
                      <div
                        className={`text-xs font-bold ${
                          todo.completed
                            ? 'line-through text-slate-400'
                            : 'text-slate-900 dark:text-white'
                        }`}
                      >
                        {todo.title}
                      </div>
                      {todo.notes && (
                        <p className="mt-0.5 text-[11px] text-slate-600 dark:text-slate-300">
                          {todo.notes}
                        </p>
                      )}
                      <div className="mt-1 flex flex-wrap items-center gap-2 text-[11px] text-slate-500">
                        <span
                          className={`font-semibold ${
                            todo.priority === 'HIGH'
                              ? 'text-rose-600 dark:text-rose-400'
                              : todo.priority === 'MEDIUM'
                              ? 'text-amber-600 dark:text-amber-400'
                              : 'text-slate-500'
                          }`}
                        >
                          {todo.priority}
                        </span>
                        {todo.subjectTag && <span>· {todo.subjectTag}</span>}
                        {todo.dueDate && (
                          <span className={isOverdue ? 'font-semibold text-rose-600' : 'font-mono'}>
                            · Due {todo.dueDate}
                            {isOverdue ? ' (Overdue)' : ''}
                          </span>
                        )}
                        {todo.completed && (
                          <span className="inline-flex items-center gap-1 text-emerald-600">
                            · <CheckCircle2 className="h-3 w-3" /> Completed
                          </span>
                        )}
                      </div>
                    </div>
                  </label>
                  <button
                    type="button"
                    onClick={() =>
                      deleteStudentTodo(todo.id)
                        .then(() => notify('Deleted task.', 'info'))
                        .catch((e: Error) => notify(e.message, 'error'))
                    }
                    aria-label={`Delete ${todo.title}`}
                    className="rounded-md p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-950/40"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
};
