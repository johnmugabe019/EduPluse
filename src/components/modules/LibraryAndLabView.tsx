import React, { useMemo, useState } from 'react';
import {
  Beaker,
  BookOpen,
  CheckCircle2,
  ExternalLink,
  FlaskConical,
  Plus,
  Search,
  Sparkles,
  XCircle,
} from 'lucide-react';
import { createRecord, updateRecord } from '../../lib/firestoreService';
import { AttachedUploadItem } from '../../lib/fileUpload';
import { todayIso } from '../../lib/holidays';
import { ModuleContextProps } from '../../lib/roleTheme';
import { BorrowingRecord, LabEquipment, LabReservation, LibraryBook } from '../../types/academic';
import { DualFileUploadPicker } from '../DualFileUploadPicker';
import { IllustratedEmptyState, MemphisIllustration } from '../MemphisIllustration';

const EXPERIMENT_BUNDLES = [
  {
    name: 'Biology Microscopy Kit',
    category: 'Biology',
    items: 'Compound Microscopes + Prepared Slide Set',
  },
  {
    name: 'Robotics & Sensors Kit',
    category: 'Electronics',
    items: 'Arduino & Circuit Kits + Soil Moisture & Ultrasonic Sensors',
  },
  {
    name: 'Acid-Base Titration Pack',
    category: 'Chemistry',
    items: 'Graduated Measuring Cylinders + Burettes & pH Strips',
  },
  {
    name: 'Thermal Physics Station',
    category: 'Physics',
    items: 'Digital Thermometers + Calorimeter Vessel',
  },
];

export const LibraryAndLabView: React.FC<
  ModuleContextProps & {
    books: LibraryBook[];
    borrowings: BorrowingRecord[];
    equipment: LabEquipment[];
    reservations: LabReservation[];
  }
> = ({ user, palette, notify, askConfirm, books, borrowings, equipment, reservations }) => {
  const isStaff = user.role === 'TEACHER' || user.role === 'ADMINISTRATOR';
  const [section, setSection] = useState<'library' | 'labs'>('library');
  const [search, setSearch] = useState('');
  const [readingBook, setReadingBook] = useState<LibraryBook | null>(null);

  // Add Book (Staff)
  const [bTitle, setBTitle] = useState('');
  const [bAuthor, setBAuthor] = useState('');
  const [bCategory, setBCategory] = useState('Science');
  const [bType, setBType] = useState<LibraryBook['resourceType']>('DIGITAL_TEXTBOOK');
  const [bSummary, setBSummary] = useState('');
  const [bookAttachment, setBookAttachment] = useState<AttachedUploadItem | null>(null);

  // Book Lab Equipment
  const [eqId, setEqId] = useState(equipment[0]?.id || '');
  const [bundleName, setBundleName] = useState('');
  const [qty, setQty] = useState(1);
  const [resDate, setResDate] = useState(todayIso());
  const [startTime, setStartTime] = useState('10:00');
  const [endTime, setEndTime] = useState('11:30');
  const [purpose, setPurpose] = useState('');

  // Add Equipment (Staff)
  const [eqCode, setEqCode] = useState('');
  const [eqName, setEqName] = useState('');
  const [eqCategory, setEqCategory] = useState<LabEquipment['category']>('Biology');
  const [eqUnits, setEqUnits] = useState(10);

  const filteredBooks = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return books;
    return books.filter(
      (b) =>
        b.title.toLowerCase().includes(q) ||
        b.author.toLowerCase().includes(q) ||
        b.category.toLowerCase().includes(q)
    );
  }, [books, search]);

  const handleRequestBorrow = async (book: LibraryBook) => {
    try {
      await createRecord('borrowingRecords', {
        bookId: book.id,
        bookTitle: book.title,
        studentId: user.uid,
        studentName: user.displayName,
        status: 'REQUESTED',
        readingProgress: 0,
      });
      notify(`Borrow request submitted for "${book.title}".`, 'success');
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Unable to request book.', 'error');
    }
  };

  const handleUpdateBorrowStatus = async (rec: BorrowingRecord, status: BorrowingRecord['status']) => {
    try {
      const dueDate = new Date(Date.now() + 14 * 86400_000).toISOString().slice(0, 10);
      await updateRecord('borrowingRecords', rec.id, {
        status,
        ...(status === 'BORROWED' ? { dueDate } : {}),
        approvedBy: user.uid,
      });
      notify(`Updated "${rec.bookTitle}" status to ${status}.`, 'success');
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Status update failed.', 'error');
    }
  };

  const handleAddBook = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!bTitle.trim() || !bAuthor.trim()) return;
    try {
      await createRecord('books', {
        title: bTitle.trim().slice(0, 180),
        author: bAuthor.trim().slice(0, 120),
        category: bCategory.trim().slice(0, 60),
        resourceType: bType,
        ...(bookAttachment?.url ? { resourceUrl: bookAttachment.url } : {}),
        ...(bookAttachment?.driveFileId ? { driveFileId: bookAttachment.driveFileId.slice(0, 160) } : {}),
        totalCopies: 15,
        availableCopies: 15,
        summaryMarkdown: bSummary.trim().slice(0, 5800),
        createdBy: user.uid,
      });
      setBTitle('');
      setBAuthor('');
      setBSummary('');
      setBookAttachment(null);
      notify('Book added to Digital Library.', 'success');
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Failed to add book.', 'error');
    }
  };

  const handleReserveLab = async (e: React.FormEvent) => {
    e.preventDefault();
    const targetEq = equipment.find((item) => item.id === eqId) || equipment[0];
    if (!targetEq) {
      notify('No lab equipment catalog entries found.', 'error');
      return;
    }

    // Overlap stock conflict check
    const overlapping = reservations.filter(
      (r) =>
        r.equipmentId === targetEq.id &&
        r.date === resDate &&
        r.status !== 'REJECTED' &&
        r.status !== 'CANCELLED' &&
        !(endTime <= r.startTime || startTime >= r.endTime)
    );
    const reservedUnits = overlapping.reduce((acc, r) => acc + r.quantity, 0);
    if (reservedUnits + qty > targetEq.totalUnits) {
      notify(
        `Conflict: Only ${Math.max(0, targetEq.totalUnits - reservedUnits)} units of ${targetEq.name} are free during ${startTime}–${endTime} on ${resDate}.`,
        'error'
      );
      return;
    }

    try {
      await createRecord('labReservations', {
        equipmentId: targetEq.id,
        equipmentName: targetEq.name,
        ...(bundleName ? { bundleName } : {}),
        quantity: Number(qty) || 1,
        date: resDate,
        startTime,
        endTime,
        purpose: purpose.trim(),
        requesterId: user.uid,
        requesterName: user.displayName,
        status: 'PENDING',
      });
      setPurpose('');
      setBundleName('');
      notify(`Lab booking requested for ${targetEq.name}.`, 'success');
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Unable to submit lab booking.', 'error');
    }
  };

  const handleAddEquipment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!eqCode.trim() || !eqName.trim()) return;
    try {
      await createRecord('labEquipment', {
        code: eqCode.trim().toUpperCase(),
        name: eqName.trim(),
        category: eqCategory,
        condition: 'Excellent',
        totalUnits: Number(eqUnits) || 5,
        availableUnits: Number(eqUnits) || 5,
        createdBy: user.uid,
      });
      setEqCode('');
      setEqName('');
      notify('Equipment added to Lab Inventory.', 'success');
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Failed to add equipment.', 'error');
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
        <div className="flex items-center gap-4">
          <MemphisIllustration
            scene="library"
            className="hidden h-20 w-28 shrink-0 sm:block"
            imgClassName="h-full w-full object-contain bg-white p-1"
          />
          <div>
            <h2 className="font-display text-xl font-bold text-slate-900 dark:text-white">
              Digital Library & STEM Lab Resources
            </h2>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              Digital textbooks · Book borrowing · Experiment bundles & conflict-checked lab reservations
            </p>
          </div>
        </div>

        <div className="flex gap-2">
          <button
            type="button"
            onClick={() => setSection('library')}
            className={`inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-semibold transition ${
              section === 'library'
                ? `${palette.primaryBg} text-white`
                : 'border border-slate-200 bg-slate-50 text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300'
            }`}
          >
            <BookOpen className="h-3.5 w-3.5" />
            <span>Digital Library ({books.length})</span>
          </button>
          <button
            type="button"
            onClick={() => setSection('labs')}
            className={`inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-semibold transition ${
              section === 'labs'
                ? `${palette.primaryBg} text-white`
                : 'border border-slate-200 bg-slate-50 text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300'
            }`}
          >
            <FlaskConical className="h-3.5 w-3.5" />
            <span>Lab Equipment & Bookings ({equipment.length})</span>
          </button>
        </div>
      </div>

      {section === 'library' ? (
        <div className="space-y-6">
          <div className="flex items-center gap-2 rounded-2xl border border-slate-200 bg-white px-4 py-2.5 dark:border-slate-800 dark:bg-slate-900">
            <Search className="h-4 w-4 text-slate-400" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search textbooks, authors, or subjects..."
              className="w-full bg-transparent text-xs text-slate-800 outline-none dark:text-slate-100"
            />
          </div>

          {isStaff && (
            <form
              onSubmit={handleAddBook}
              className="space-y-3 rounded-2xl border border-slate-200 bg-white p-5 text-xs dark:border-slate-800 dark:bg-slate-900"
            >
              <div className="grid gap-3 sm:grid-cols-4">
                <input
                  required
                  value={bTitle}
                  onChange={(e) => setBTitle(e.target.value)}
                  placeholder="Book / Guide Title"
                  className="rounded-xl border border-slate-200 px-3 py-2 dark:border-slate-700 dark:bg-slate-950"
                />
                <input
                  required
                  value={bAuthor}
                  onChange={(e) => setBAuthor(e.target.value)}
                  placeholder="Author / Department"
                  className="rounded-xl border border-slate-200 px-3 py-2 dark:border-slate-700 dark:bg-slate-950"
                />
                <input
                  value={bCategory}
                  onChange={(e) => setBCategory(e.target.value)}
                  placeholder="Category"
                  className="rounded-xl border border-slate-200 px-3 py-2 dark:border-slate-700 dark:bg-slate-950"
                />
                <select
                  value={bType}
                  onChange={(e) => setBType(e.target.value as LibraryBook['resourceType'])}
                  className="rounded-xl border border-slate-200 px-3 py-2 dark:border-slate-700 dark:bg-slate-950"
                >
                  <option value="DIGITAL_TEXTBOOK">Digital Textbook</option>
                  <option value="PDF_GUIDE">PDF Study Guide</option>
                  <option value="PHYSICAL_BOOK">Physical Library Copy</option>
                </select>
                <input
                  value={bSummary}
                  onChange={(e) => setBSummary(e.target.value)}
                  placeholder="Chapter summary or key notes..."
                  className="sm:col-span-3 rounded-xl border border-slate-200 px-3 py-2 dark:border-slate-700 dark:bg-slate-950"
                />
                <button
                  type="submit"
                  className={`inline-flex items-center justify-center gap-1.5 rounded-xl px-4 py-2 font-semibold text-white ${palette.primaryBg}`}
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>Add Resource</span>
                </button>
              </div>
              <DualFileUploadPicker
                compact
                value={bookAttachment}
                onChange={(item) => {
                  setBookAttachment(item);
                  if (!item) return;
                  if (!bTitle.trim()) setBTitle(item.name.replace(/\.[^.]+$/, '').slice(0, 180));
                  if (!bSummary.trim() && item.textContent) setBSummary(item.textContent.slice(0, 5800));
                  if (item.fileType === 'PDF') setBType('PDF_GUIDE');
                }}
                notify={notify}
                deviceLabel="Upload Book / Guide"
                driveLabel="Attach from Google Drive"
              />
            </form>
          )}

          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {filteredBooks.map((b) => (
              <div
                key={b.id}
                className="flex flex-col justify-between rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900"
              >
                <div>
                  <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                    {b.category} · {b.resourceType.replace('_', ' ')}
                  </div>
                  <h4 className="mt-1 font-display text-base font-bold text-slate-900 dark:text-white">
                    {b.title}
                  </h4>
                  <div className="text-xs text-slate-500">{b.author}</div>
                  <p className="mt-2 line-clamp-2 text-xs text-slate-600 dark:text-slate-400">
                    {b.summaryMarkdown || b.description || 'EduPulse Inter-School curated reading resource.'}
                  </p>
                </div>
                <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3 text-xs dark:border-slate-800">
                  <div className="flex items-center gap-3">
                    <button
                      type="button"
                      onClick={() => setReadingBook(b)}
                      className="font-semibold text-blue-600 hover:underline dark:text-blue-400"
                    >
                      Read Summary
                    </button>
                    {b.resourceUrl && (
                      <a
                        href={b.resourceUrl}
                        target="_blank"
                        rel="noreferrer"
                        download={b.resourceUrl.startsWith('data:') ? b.title : undefined}
                        className="inline-flex items-center gap-1 font-semibold text-emerald-600 hover:underline dark:text-emerald-400"
                      >
                        <ExternalLink className="h-3 w-3" />
                        <span>Open File</span>
                      </a>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => handleRequestBorrow(b)}
                    className={`rounded-lg px-3 py-1.5 font-semibold text-white ${palette.primaryBg}`}
                  >
                    Request Borrow
                  </button>
                </div>
              </div>
            ))}
            {filteredBooks.length === 0 && (
              <div className="sm:col-span-2 lg:col-span-3">
                <IllustratedEmptyState
                  scene="library"
                  title="No digital textbooks or guides match your search"
                  description="Try another subject keyword or upload a PDF study guide from your device or Google Drive."
                />
              </div>
            )}
          </div>

          {readingBook && (
            <div className="rounded-2xl border border-blue-200 bg-white p-6 dark:border-blue-900/50 dark:bg-slate-900">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h3 className="font-display text-lg font-bold text-slate-900 dark:text-white">
                    {readingBook.title}
                  </h3>
                  <p className="text-xs text-slate-500">
                    {readingBook.author} · {readingBook.category}
                  </p>
                </div>
                <div className="flex items-center gap-3">
                  {readingBook.resourceUrl && (
                    <a
                      href={readingBook.resourceUrl}
                      target="_blank"
                      rel="noreferrer"
                      download={readingBook.resourceUrl.startsWith('data:') ? readingBook.title : undefined}
                      className="inline-flex items-center gap-1 text-xs font-semibold text-blue-600 hover:underline dark:text-blue-400"
                    >
                      <ExternalLink className="h-3.5 w-3.5" />
                      <span>Open Attached File</span>
                    </a>
                  )}
                  <button
                    type="button"
                    onClick={() => setReadingBook(null)}
                    className="text-xs font-semibold text-slate-500 hover:underline"
                  >
                    Close Reader
                  </button>
                </div>
              </div>
              <div className="mt-4 whitespace-pre-wrap rounded-xl bg-slate-50 p-4 text-xs leading-relaxed text-slate-700 dark:bg-slate-950 dark:text-slate-300">
                {readingBook.summaryMarkdown || readingBook.description || 'No digital summary uploaded yet.'}
              </div>
            </div>
          )}

          {/* Borrowing Records */}
          <div className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
            <h3 className="font-display text-base font-bold text-slate-900 dark:text-white">
              Borrowing & Reading Progress ({borrowings.length})
            </h3>
            <div className="mt-3 space-y-2.5">
              {borrowings.map((rec) => (
                <div
                  key={rec.id}
                  className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200/80 p-3 text-xs dark:border-slate-800"
                >
                  <div>
                    <div className="font-semibold text-slate-900 dark:text-white">{rec.bookTitle}</div>
                    <div className="text-[11px] text-slate-500">
                      {rec.studentName} · Status: <strong>{rec.status}</strong>
                      {rec.dueDate ? ` · Due ${rec.dueDate}` : ''}
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-3">
                    {rec.studentId === user.uid && (
                      <label className="flex items-center gap-2 text-[11px] text-slate-500">
                        <span>Progress {rec.readingProgress}%</span>
                        <input
                          type="range"
                          min={0}
                          max={100}
                          value={rec.readingProgress}
                          onChange={(e) =>
                            void updateRecord('borrowingRecords', rec.id, {
                              readingProgress: Number(e.target.value),
                            }).catch((err) =>
                              notify(err instanceof Error ? err.message : 'Unable to save reading progress.', 'error')
                            )
                          }
                        />
                      </label>
                    )}
                    {isStaff && rec.status === 'REQUESTED' && (
                      <button
                        type="button"
                        onClick={() => handleUpdateBorrowStatus(rec, 'BORROWED')}
                        className="rounded-lg bg-emerald-600 px-3 py-1.5 font-semibold text-white"
                      >
                        Approve Borrow
                      </button>
                    )}
                    {isStaff && rec.status === 'BORROWED' && (
                      <button
                        type="button"
                        onClick={() => handleUpdateBorrowStatus(rec, 'RETURNED')}
                        className="rounded-lg border border-slate-200 px-3 py-1.5 font-semibold dark:border-slate-700"
                      >
                        Mark Returned
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      ) : (
        <div className="space-y-6">
          {/* Experiment Bundles */}
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {EXPERIMENT_BUNDLES.map((bundle) => (
              <button
                key={bundle.name}
                type="button"
                onClick={() => {
                  const match = equipment.find((e) => e.category === bundle.category);
                  if (match) setEqId(match.id);
                  setBundleName(bundle.name);
                  setPurpose(`Experiment Bundle: ${bundle.name} (${bundle.items})`);
                  notify(`Loaded preset bundle "${bundle.name}".`, 'info');
                }}
                className="rounded-2xl border border-slate-200 bg-white p-4 text-left transition hover:border-blue-400 dark:border-slate-800 dark:bg-slate-900"
              >
                <div className="flex items-center gap-2">
                  <Sparkles className={`h-4 w-4 ${palette.primaryText}`} />
                  <span className="font-display text-sm font-bold text-slate-900 dark:text-white">
                    {bundle.name}
                  </span>
                </div>
                <p className="mt-1.5 text-[11px] text-slate-500">{bundle.items}</p>
              </button>
            ))}
          </div>

          <div className="grid gap-6 lg:grid-cols-12">
            {/* Request Reservation */}
            <form
              onSubmit={handleReserveLab}
              className="space-y-3 rounded-2xl border border-slate-200 bg-white p-5 text-xs lg:col-span-5 dark:border-slate-800 dark:bg-slate-900"
            >
              <div className="flex items-center gap-2">
                <Beaker className={`h-4 w-4 ${palette.primaryText}`} />
                <h3 className="font-display text-base font-bold text-slate-900 dark:text-white">
                  Book Lab Equipment
                </h3>
              </div>
              <select
                value={eqId || equipment[0]?.id || ''}
                onChange={(e) => setEqId(e.target.value)}
                className="w-full rounded-xl border border-slate-200 px-3 py-2 dark:border-slate-700 dark:bg-slate-950"
              >
                {equipment.map((eq) => (
                  <option key={eq.id} value={eq.id}>
                    {eq.code} — {eq.name} ({eq.availableUnits}/{eq.totalUnits} units)
                  </option>
                ))}
              </select>
              <div className="grid grid-cols-2 gap-2">
                <input
                  type="date"
                  value={resDate}
                  onChange={(e) => setResDate(e.target.value)}
                  className="rounded-xl border border-slate-200 px-3 py-2 dark:border-slate-700 dark:bg-slate-950"
                />
                <input
                  type="number"
                  min={1}
                  max={50}
                  value={qty}
                  onChange={(e) => setQty(Number(e.target.value))}
                  className="rounded-xl border border-slate-200 px-3 py-2 dark:border-slate-700 dark:bg-slate-950"
                />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <input
                  type="time"
                  value={startTime}
                  onChange={(e) => setStartTime(e.target.value)}
                  className="rounded-xl border border-slate-200 px-3 py-2 dark:border-slate-700 dark:bg-slate-950"
                />
                <input
                  type="time"
                  value={endTime}
                  onChange={(e) => setEndTime(e.target.value)}
                  className="rounded-xl border border-slate-200 px-3 py-2 dark:border-slate-700 dark:bg-slate-950"
                />
              </div>
              <textarea
                rows={2}
                value={purpose}
                onChange={(e) => setPurpose(e.target.value)}
                placeholder="Experiment purpose / class lab..."
                className="w-full rounded-xl border border-slate-200 p-2.5 dark:border-slate-700 dark:bg-slate-950"
              />
              <button
                type="submit"
                className={`w-full rounded-xl py-2.5 font-semibold text-white ${palette.primaryBg}`}
              >
                Submit Booking Request
              </button>
            </form>

            {/* Reservations & Staff Add Equipment */}
            <div className="space-y-4 lg:col-span-7">
              {isStaff && (
                <form
                  onSubmit={handleAddEquipment}
                  className="grid gap-2.5 rounded-2xl border border-slate-200 bg-white p-4 text-xs sm:grid-cols-5 dark:border-slate-800 dark:bg-slate-900"
                >
                  <input
                    required
                    value={eqCode}
                    onChange={(e) => setEqCode(e.target.value)}
                    placeholder="Code (EQ-105)"
                    className="rounded-xl border border-slate-200 px-3 py-2 dark:border-slate-700 dark:bg-slate-950"
                  />
                  <input
                    required
                    value={eqName}
                    onChange={(e) => setEqName(e.target.value)}
                    placeholder="Equipment Name"
                    className="sm:col-span-2 rounded-xl border border-slate-200 px-3 py-2 dark:border-slate-700 dark:bg-slate-950"
                  />
                  <select
                    value={eqCategory}
                    onChange={(e) => setEqCategory(e.target.value as LabEquipment['category'])}
                    className="rounded-xl border border-slate-200 px-3 py-2 dark:border-slate-700 dark:bg-slate-950"
                  >
                    <option value="Biology">Biology</option>
                    <option value="Chemistry">Chemistry</option>
                    <option value="Physics">Physics</option>
                    <option value="Electronics">Electronics</option>
                  </select>
                  <div className="flex gap-1.5">
                    <input
                      type="number"
                      min={1}
                      value={eqUnits}
                      onChange={(e) => setEqUnits(Number(e.target.value))}
                      className="w-16 rounded-xl border border-slate-200 px-2 py-2 dark:border-slate-700 dark:bg-slate-950"
                    />
                    <button
                      type="submit"
                      className={`flex-1 rounded-xl px-3 py-2 font-semibold text-white ${palette.primaryBg}`}
                    >
                      Add
                    </button>
                  </div>
                </form>
              )}

              <div className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
                <h3 className="font-display text-base font-bold text-slate-900 dark:text-white">
                  Lab Reservations ({reservations.length})
                </h3>
                <div className="mt-3 space-y-2.5">
                  {reservations.map((r) => (
                    <div
                      key={r.id}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200/80 p-3 text-xs dark:border-slate-800"
                    >
                      <div>
                        <div className="font-semibold text-slate-900 dark:text-white">
                          {r.equipmentName} (x{r.quantity}) · {r.status}
                        </div>
                        <div className="text-[11px] text-slate-500">
                          {r.requesterName} · {r.date} {r.startTime}–{r.endTime}
                        </div>
                      </div>
                      <div className="flex gap-1.5">
                        {isStaff && r.status === 'PENDING' && (
                          <>
                            <button
                              type="button"
                              onClick={() =>
                                void updateRecord('labReservations', r.id, { status: 'CONFIRMED', reviewedBy: user.uid })
                                  .then(() => notify(`Confirmed reservation for ${r.equipmentName}.`, 'success'))
                                  .catch((err) => notify(err instanceof Error ? err.message : 'Failed to confirm reservation.', 'error'))
                              }
                              className="inline-flex items-center gap-1 whitespace-nowrap shrink-0 rounded-lg bg-emerald-600 px-2.5 py-1 text-[11px] font-semibold text-white"
                            >
                              <CheckCircle2 className="h-3 w-3" />
                              <span>Confirm</span>
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                void updateRecord('labReservations', r.id, { status: 'REJECTED', reviewedBy: user.uid })
                                  .then(() => notify(`Rejected reservation for ${r.equipmentName}.`, 'info'))
                                  .catch((err) => notify(err instanceof Error ? err.message : 'Failed to reject reservation.', 'error'))
                              }
                              className="inline-flex items-center gap-1 whitespace-nowrap shrink-0 rounded-lg bg-rose-600 px-2.5 py-1 text-[11px] font-semibold text-white"
                            >
                              <XCircle className="h-3 w-3" />
                              <span>Reject</span>
                            </button>
                          </>
                        )}
                        {r.requesterId === user.uid && (r.status === 'PENDING' || r.status === 'CONFIRMED') && (
                          <button
                            type="button"
                            onClick={() =>
                              askConfirm({
                                title: 'Cancel Lab Reservation',
                                description: `Cancel your reservation for ${r.equipmentName} on ${r.date}?`,
                                confirmLabel: 'Cancel Reservation',
                                variant: 'danger',
                                onConfirm: async () => {
                                  try {
                                    await updateRecord('labReservations', r.id, { status: 'CANCELLED' });
                                    notify('Lab reservation cancelled.', 'info');
                                  } catch (err: unknown) {
                                    notify(err instanceof Error ? err.message : 'Unable to cancel reservation.', 'error');
                                  }
                                },
                              })
                            }
                            className="whitespace-nowrap shrink-0 rounded-lg border border-slate-200 px-2.5 py-1 text-[11px] font-medium dark:border-slate-700"
                          >
                            Cancel
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
