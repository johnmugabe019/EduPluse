import React, { useState } from 'react';
import {
  Award,
  CheckCircle2,
  Code2,
  Download,
  ExternalLink,
  Lightbulb,
  MessageSquare,
  Paperclip,
  Plus,
  Printer,
  Sparkles,
  Users,
  ZoomIn,
} from 'lucide-react';
import { addDoc, collection, deleteDoc, doc, serverTimestamp, setDoc } from 'firebase/firestore';
import { callServerAI, db, handleFirestoreError, OperationType } from '../../lib/firebase';
import { createRecord, updateRecord } from '../../lib/firestoreService';
import { downloadTextFile, printReportPdf } from '../../lib/exportUtils';
import { AttachedUploadItem } from '../../lib/fileUpload';
import { ModuleContextProps } from '../../lib/roleTheme';
import { Club, InnovationProject } from '../../types/academic';
import { DualFileUploadPicker } from '../DualFileUploadPicker';
import { ImageLightboxModal } from '../ImageLightboxModal';
import { IllustratedEmptyState, MemphisIllustration } from '../MemphisIllustration';

export const InnovationHubView: React.FC<
  ModuleContextProps & {
    clubs: Club[];
    projects: InnovationProject[];
  }
> = ({ user, palette, notify, clubs, projects }) => {
  const isStaff = user.role === 'TEACHER' || user.role === 'ADMINISTRATOR';
  const [joinedClubs, setJoinedClubs] = useState<Record<string, boolean>>({});

  // Create Innovation Project
  const [title, setTitle] = useState('');
  const [category, setCategory] = useState('Robotics & IoT');
  const [clubName, setClubName] = useState(clubs[0]?.name || '');
  const [summary, setSummary] = useState('');
  const [techStackStr, setTechStackStr] = useState('Arduino, TypeScript, Sensors');
  const [codeSnippet, setCodeSnippet] = useState('');
  const [readmeMarkdown, setReadmeMarkdown] = useState('');
  const [projectAttachment, setProjectAttachment] = useState<AttachedUploadItem | null>(null);
  const [isPublicPortfolio, setIsPublicPortfolio] = useState(true);
  const [savingProj, setSavingProj] = useState(false);
  const [aiBusy, setAiBusy] = useState(false);

  // Mentor feedback
  const [feedbackDraft, setFeedbackDraft] = useState<Record<string, string>>({});

  // Create Club (Staff)
  const [newClubName, setNewClubName] = useState('');
  const [newClubDesc, setNewClubDesc] = useState('');
  const [newClubSched, setNewClubSched] = useState('Every Thursday · 3:30 PM');
  const [lightbox, setLightbox] = useState<{ src: string; title: string; subtitle?: string } | null>(null);

  const handleToggleClub = async (club: Club) => {
    const memberRef = doc(db, 'clubs', club.id, 'members', user.uid);
    const isJoined = joinedClubs[club.id];
    try {
      if (isJoined) {
        await deleteDoc(memberRef);
        setJoinedClubs((prev) => ({ ...prev, [club.id]: false }));
        notify(`Left ${club.name}.`, 'info');
      } else {
        await setDoc(memberRef, {
          uid: user.uid,
          displayName: user.displayName,
          role: 'Member',
          joinedAt: serverTimestamp(),
        });
        setJoinedClubs((prev) => ({ ...prev, [club.id]: true }));
        notify(`Joined ${club.name}!`, 'success');
      }
    } catch (err) {
      try {
        handleFirestoreError(err, OperationType.WRITE, `clubs/${club.id}/members/${user.uid}`);
      } catch {
        notify(err instanceof Error ? err.message : 'Unable to update club membership.', 'error');
      }
    }
  };

  const handleGenerateReadme = async () => {
    if (user.status !== 'ACTIVE') {
      notify(`AI Studio requires ACTIVE account status (current: ${user.status}).`, 'error');
      return;
    }
    if (!title.trim() || !summary.trim()) {
      notify('Enter a project title and brief summary first.', 'error');
      return;
    }
    setAiBusy(true);
    try {
      const res = await callServerAI<{ outputText: string }>('/api/ai/studio', {
        mode: 'TEXT',
        title: `${title} — Portfolio README`,
        subject: category,
        prompt: `Write a clean, impressive student innovation portfolio README.md and 3-bullet CV/resume highlight for an EduPulse Inter-School project titled "${title}". Tech stack: ${techStackStr}. Summary: ${summary}`,
      });
      setReadmeMarkdown(res.outputText || '');
      notify('AI generated project README & CV highlights!', 'success');
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'README generation failed.', 'error');
    } finally {
      setAiBusy(false);
    }
  };

  const handleCreateProject = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || !summary.trim()) return;
    setSavingProj(true);
    try {
      await createRecord('innovationProjects', {
        title: title.trim(),
        category,
        ...(clubName ? { clubName } : {}),
        authorId: user.uid,
        authorName: user.displayName,
        summary: summary.trim(),
        techStack: techStackStr
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean),
        ...(codeSnippet.trim() ? { codeSnippet: codeSnippet.trim().slice(0, 8000) } : {}),
        ...(readmeMarkdown.trim() ? { readmeMarkdown: readmeMarkdown.trim().slice(0, 8000) } : {}),
        ...(projectAttachment
          ? {
              fileName: projectAttachment.name.slice(0, 200),
              ...(projectAttachment.driveFileId
                ? { driveFileId: projectAttachment.driveFileId.slice(0, 160) }
                : {}),
              ...(projectAttachment.url ? { attachmentUrl: projectAttachment.url } : {}),
            }
          : {}),
        isPublicPortfolio,
        status: 'SUBMITTED',
      });
      setTitle('');
      setSummary('');
      setCodeSnippet('');
      setReadmeMarkdown('');
      setProjectAttachment(null);
      notify('Innovation project submitted for mentor review!', 'success');
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Could not submit project.', 'error');
    } finally {
      setSavingProj(false);
    }
  };

  const handleAddMentorFeedback = async (proj: InnovationProject) => {
    const comment = (feedbackDraft[proj.id] || '').trim();
    if (!comment) return;
    try {
      await addDoc(collection(db, 'innovationProjects', proj.id, 'feedback'), {
        projectId: proj.id,
        authorId: user.uid,
        authorName: user.displayName,
        authorRole: user.role === 'ADMINISTRATOR' ? 'ADMINISTRATOR' : 'TEACHER',
        comment,
        createdAt: serverTimestamp(),
      });
      setFeedbackDraft((prev) => ({ ...prev, [proj.id]: '' }));
      notify('Mentor feedback posted.', 'success');
    } catch (err) {
      try {
        handleFirestoreError(err, OperationType.CREATE, `innovationProjects/${proj.id}/feedback`);
      } catch {
        notify(err instanceof Error ? err.message : 'Unable to post mentor feedback.', 'error');
      }
    }
  };

  const handleCreateClub = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newClubName.trim()) return;
    try {
      await createRecord('clubs', {
        name: newClubName.trim(),
        description: newClubDesc.trim() || 'Student-led inter-school club on EduPulse.',
        schedule: newClubSched.trim(),
        supervisorName: user.displayName,
        status: 'Recruiting',
        openRoles: ['Member', 'Project Lead'],
        createdBy: user.uid,
      });
      setNewClubName('');
      setNewClubDesc('');
      notify('Club created in directory.', 'success');
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Unable to create club.', 'error');
    }
  };

  const exportPortfolioMarkdown = () => {
    const myProjects = projects.filter((p) => p.authorId === user.uid || p.isPublicPortfolio);
    const md = [
      `# ${user.displayName} — EduPulse Innovation Portfolio`,
      `Email: ${user.email}`,
      '',
      ...myProjects.map(
        (p) =>
          `## ${p.title} (${p.category} · ${p.status})\n${p.summary}\n\n**Tech Stack:** ${(p.techStack || []).join(', ')}\n\n${p.readmeMarkdown || ''}\n`
      ),
    ].join('\n---\n');
    downloadTextFile(`${user.displayName.replace(/\s+/g, '-').toLowerCase()}-portfolio.md`, md);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
        <div className="flex items-center gap-4">
          <MemphisIllustration
            scene="makers"
            className="hidden h-20 w-28 shrink-0 sm:block"
            imgClassName="h-full w-full object-contain bg-white p-1"
          />
          <div>
            <h2 className="font-display text-xl font-bold text-slate-900 dark:text-white">
              Innovation Hub, Clubs & Portfolios
            </h2>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              Campus clubs · Student projects · Mentor reviews · AI README & CV portfolio export
            </p>
          </div>
        </div>
        <div className="flex gap-2">
          <button
            type="button"
            onClick={exportPortfolioMarkdown}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 px-3 py-2 text-xs font-semibold hover:bg-slate-50 dark:border-slate-700"
          >
            <Download className="h-3.5 w-3.5" />
            <span>Export .MD Portfolio</span>
          </button>
          <button
            type="button"
            onClick={() => printReportPdf(`EduPulse-Innovation-Portfolio-${new Date().toISOString().slice(0, 10)}`)}
            className="inline-flex whitespace-nowrap shrink-0 items-center gap-1.5 rounded-xl border border-slate-200 px-3 py-2 text-xs font-semibold hover:bg-slate-50 dark:border-slate-700"
          >
            <Printer className="h-3.5 w-3.5" />
            <span>Print PDF</span>
          </button>
        </div>
      </div>

      {/* Clubs Directory */}
      <div className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="font-display text-base font-bold text-slate-900 dark:text-white">
            Campus Clubs & Societies ({clubs.length})
          </h3>
        </div>

        {isStaff && (
          <form onSubmit={handleCreateClub} className="mt-3 grid gap-2 text-xs sm:grid-cols-4">
            <input
              required
              value={newClubName}
              onChange={(e) => setNewClubName(e.target.value)}
              placeholder="New club name"
              className="rounded-xl border border-slate-200 px-3 py-2 dark:border-slate-700 dark:bg-slate-950"
            />
            <input
              value={newClubDesc}
              onChange={(e) => setNewClubDesc(e.target.value)}
              placeholder="Mission & focus"
              className="rounded-xl border border-slate-200 px-3 py-2 dark:border-slate-700 dark:bg-slate-950"
            />
            <input
              value={newClubSched}
              onChange={(e) => setNewClubSched(e.target.value)}
              placeholder="Meeting schedule"
              className="rounded-xl border border-slate-200 px-3 py-2 dark:border-slate-700 dark:bg-slate-950"
            />
            <button
              type="submit"
              className={`inline-flex items-center justify-center gap-1.5 rounded-xl px-4 py-2 font-semibold text-white ${palette.primaryBg}`}
            >
              <Plus className="h-3.5 w-3.5" />
              <span>Add Club</span>
            </button>
          </form>
        )}

        <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {clubs.map((c) => (
            <div
              key={c.id}
              className="flex flex-col justify-between rounded-xl border border-slate-200/80 p-4 text-xs dark:border-slate-800"
            >
              <div>
                <div className="flex items-center justify-between">
                  <span className="font-display text-sm font-bold text-slate-900 dark:text-white">{c.name}</span>
                  <span className="text-[11px] font-semibold text-emerald-600">{c.status}</span>
                </div>
                <p className="mt-1.5 text-slate-600 dark:text-slate-400">{c.description}</p>
                <div className="mt-2 text-[11px] text-slate-500">{c.schedule}</div>
              </div>
              <button
                type="button"
                onClick={() => handleToggleClub(c)}
                className={`mt-3 inline-flex items-center justify-center gap-1.5 rounded-xl py-2 font-semibold transition ${
                  joinedClubs[c.id]
                    ? 'border border-emerald-300 bg-emerald-50 text-emerald-700 dark:border-emerald-800 dark:bg-emerald-950/30 dark:text-emerald-300'
                    : `${palette.primaryBg} text-white`
                }`}
              >
                <Users className="h-3.5 w-3.5" />
                <span>{joinedClubs[c.id] ? 'Joined (Click to Leave)' : 'Join Club'}</span>
              </button>
            </div>
          ))}
        </div>
      </div>

      {/* Submit Innovation Project */}
      <form
        onSubmit={handleCreateProject}
        className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900"
      >
        <div className="flex items-center gap-2">
          <Lightbulb className={`h-5 w-5 ${palette.primaryText}`} />
          <h3 className="font-display text-base font-bold text-slate-900 dark:text-white">
            Submit Innovation Project & Portfolio Entry
          </h3>
        </div>
        <div className="mt-3 grid gap-3 text-xs sm:grid-cols-3">
          <input
            required
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="Project Title (e.g. Smart Irrigation Controller)"
            className="rounded-xl border border-slate-200 px-3 py-2 dark:border-slate-700 dark:bg-slate-950"
          />
          <select
            value={category}
            onChange={(e) => setCategory(e.target.value)}
            className="rounded-xl border border-slate-200 px-3 py-2 dark:border-slate-700 dark:bg-slate-950"
          >
            <option>Robotics & IoT</option>
            <option>Web & Mobile Software</option>
            <option>Environmental Science</option>
            <option>Civic & Social Impact</option>
          </select>
          <input
            value={techStackStr}
            onChange={(e) => setTechStackStr(e.target.value)}
            placeholder="Tech stack (comma-separated)"
            className="rounded-xl border border-slate-200 px-3 py-2 dark:border-slate-700 dark:bg-slate-950"
          />
        </div>
        <textarea
          required
          rows={3}
          value={summary}
          onChange={(e) => setSummary(e.target.value)}
          placeholder="Describe the campus or community problem solved, prototype design, and testing outcomes..."
          className="mt-3 w-full rounded-xl border border-slate-200 p-3 text-xs dark:border-slate-700 dark:bg-slate-950"
        />
        <div className="mt-3 grid gap-3 text-xs sm:grid-cols-2">
          <textarea
            rows={4}
            value={codeSnippet}
            onChange={(e) => setCodeSnippet(e.target.value)}
            placeholder="Optional source code snippet or architecture notes..."
            className="rounded-xl border border-slate-200 p-3 font-mono dark:border-slate-700 dark:bg-slate-950"
          />
          <textarea
            rows={4}
            value={readmeMarkdown}
            onChange={(e) => setReadmeMarkdown(e.target.value)}
            placeholder="Portfolio README.md & CV highlights (or click AI Generate README)..."
            className="rounded-xl border border-slate-200 p-3 dark:border-slate-700 dark:bg-slate-950"
          />
        </div>
        <div className="mt-3">
          <DualFileUploadPicker
            value={projectAttachment}
            onChange={(item) => {
              setProjectAttachment(item);
              if (item?.textContent && !codeSnippet.trim()) {
                setCodeSnippet(item.textContent.slice(0, 7800));
              }
            }}
            notify={notify}
            deviceLabel="Attach Prototype / Code File"
            driveLabel="Attach from Google Drive"
            maxTextChars={7800}
          />
        </div>
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-xs">
          <label className="flex items-center gap-2 text-slate-600 dark:text-slate-300">
            <input
              type="checkbox"
              checked={isPublicPortfolio}
              onChange={(e) => setIsPublicPortfolio(e.target.checked)}
            />
            <span>Include in Public Campus Portfolio Showcase</span>
          </label>
          <div className="flex gap-2">
            <button
              type="button"
              disabled={aiBusy}
              onClick={handleGenerateReadme}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 px-3.5 py-2 font-semibold hover:bg-slate-50 dark:border-slate-700"
            >
              <Sparkles className="h-3.5 w-3.5 text-violet-600" />
              <span>{aiBusy ? 'Generating...' : 'AI Generate README & CV'}</span>
            </button>
            <button
              type="submit"
              disabled={savingProj}
              className={`rounded-xl px-5 py-2 font-semibold text-white ${palette.primaryBg}`}
            >
              {savingProj ? 'Submitting...' : 'Submit Project'}
            </button>
          </div>
        </div>
      </form>

      {/* Projects Gallery & Review */}
      <div className="grid gap-4 lg:grid-cols-2">
        {projects.map((p) => (
          <div
            key={p.id}
            className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900"
          >
            <div className="flex items-start justify-between gap-2">
              <div>
                <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                  {p.category} · {p.authorName}
                </div>
                <h4 className="mt-1 font-display text-lg font-bold text-slate-900 dark:text-white">{p.title}</h4>
              </div>
              <span
                className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-[11px] font-semibold ${
                  p.status === 'FEATURED'
                    ? 'bg-amber-50 text-amber-700 dark:bg-amber-950/40 dark:text-amber-300'
                    : p.status === 'APPROVED'
                    ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300'
                    : 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300'
                }`}
              >
                {p.status === 'FEATURED' && <Award className="h-3 w-3" />}
                {p.status}
              </span>
            </div>

            <p className="mt-2 text-xs leading-relaxed text-slate-600 dark:text-slate-300">{p.summary}</p>
            {p.techStack && p.techStack.length > 0 && (
              <div className="mt-2 flex flex-wrap gap-1.5 text-[11px] font-mono text-slate-500">
                <Code2 className="h-3.5 w-3.5" />
                <span>{p.techStack.join(' · ')}</span>
              </div>
            )}
            {(p.fileName || p.attachmentUrl) && (() => {
              const isImg = Boolean(
                p.attachmentUrl &&
                  (p.attachmentUrl.startsWith('data:image/') ||
                    /\.(png|jpe?g|webp|gif)(\?|$)/i.test(p.fileName || p.attachmentUrl))
              );
              return isImg && p.attachmentUrl ? (
                <button
                  type="button"
                  onClick={() =>
                    setLightbox({
                      src: p.attachmentUrl!,
                      title: p.fileName || p.title,
                      subtitle: `${p.category} · ${p.authorName}`,
                    })
                  }
                  className="group mt-2.5 block w-full overflow-hidden rounded-xl border border-slate-200 bg-slate-50 text-left dark:border-slate-800 dark:bg-slate-950"
                >
                  <img
                    src={p.attachmentUrl}
                    alt={p.fileName || p.title}
                    referrerPolicy="no-referrer"
                    className="max-h-52 w-full bg-white object-contain"
                  />
                  <div className="flex items-center justify-between gap-2 px-3 py-1.5 text-[11px] font-semibold text-slate-700 dark:text-slate-200">
                    <span className="truncate">{p.fileName || 'Prototype Image'}</span>
                    <span className="inline-flex shrink-0 items-center gap-1 text-blue-600 dark:text-blue-400">
                      <ZoomIn className="h-3 w-3" />
                      <span>Preview</span>
                    </span>
                  </div>
                </button>
              ) : (
                <div className="mt-2.5 flex items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-[11px] dark:border-slate-800 dark:bg-slate-950">
                  <span className="flex items-center gap-1.5 truncate font-semibold text-slate-700 dark:text-slate-200">
                    <Paperclip className="h-3.5 w-3.5 shrink-0 text-blue-600" />
                    <span className="truncate">{p.fileName || 'Attached Prototype File'}</span>
                  </span>
                  {p.attachmentUrl && (
                    <a
                      href={p.attachmentUrl}
                      target="_blank"
                      rel="noreferrer"
                      download={p.attachmentUrl.startsWith('data:') ? p.fileName || p.title : undefined}
                      className="inline-flex shrink-0 items-center gap-1 font-semibold text-blue-600 hover:underline dark:text-blue-400"
                    >
                      <ExternalLink className="h-3 w-3" />
                      <span>Open</span>
                    </a>
                  )}
                </div>
              );
            })()}

            {isStaff && (
              <div className="mt-4 space-y-2 border-t border-slate-100 pt-3 text-xs dark:border-slate-800">
                <div className="flex flex-wrap gap-1.5">
                  <button
                    type="button"
                    onClick={() =>
                      void updateRecord('innovationProjects', p.id, { status: 'APPROVED' })
                        .then(() => notify('Project approved.', 'success'))
                        .catch((err) => notify(err instanceof Error ? err.message : 'Failed to approve project.', 'error'))
                    }
                    className="inline-flex items-center gap-1 whitespace-nowrap shrink-0 rounded-lg bg-emerald-600 px-2.5 py-1 text-[11px] font-semibold text-white"
                  >
                    <CheckCircle2 className="h-3 w-3" />
                    <span>Approve</span>
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      void updateRecord('innovationProjects', p.id, { status: 'FEATURED' })
                        .then(() => notify('Project featured in showcase!', 'success'))
                        .catch((err) => notify(err instanceof Error ? err.message : 'Failed to feature project.', 'error'))
                    }
                    className="inline-flex items-center gap-1 whitespace-nowrap shrink-0 rounded-lg bg-amber-600 px-2.5 py-1 text-[11px] font-semibold text-white"
                  >
                    <Award className="h-3 w-3" />
                    <span>Feature Showcase</span>
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      void updateRecord('innovationProjects', p.id, { status: 'CHANGES_REQUESTED' })
                        .then(() => notify('Requested project revisions.', 'info'))
                        .catch((err) => notify(err instanceof Error ? err.message : 'Failed to update project status.', 'error'))
                    }
                    className="whitespace-nowrap shrink-0 rounded-lg border border-slate-200 px-2.5 py-1 text-[11px] font-semibold dark:border-slate-700"
                  >
                    Request Changes
                  </button>
                </div>
                <div className="flex gap-2">
                  <input
                    value={feedbackDraft[p.id] || ''}
                    onChange={(e) => setFeedbackDraft((prev) => ({ ...prev, [p.id]: e.target.value }))}
                    placeholder="Add mentor comment..."
                    className="flex-1 rounded-lg border border-slate-200 px-2.5 py-1.5 dark:border-slate-700 dark:bg-slate-950"
                  />
                  <button
                    type="button"
                    onClick={() => handleAddMentorFeedback(p)}
                    className="inline-flex items-center gap-1 rounded-lg bg-slate-900 px-3 py-1.5 font-semibold text-white dark:bg-slate-100 dark:text-slate-900"
                  >
                    <MessageSquare className="h-3 w-3" />
                    <span>Post</span>
                  </button>
                </div>
              </div>
            )}
          </div>
        ))}
        {projects.length === 0 && (
          <div className="lg:col-span-2">
            <IllustratedEmptyState
              scene="makers"
              title="No innovation projects showcased yet"
              description="Submit your robotics build, software prototype, or science fair project above with source files from your device or Google Drive."
            />
          </div>
        )}
      </div>

      {lightbox && (
        <ImageLightboxModal
          src={lightbox.src}
          title={lightbox.title}
          subtitle={lightbox.subtitle}
          onClose={() => setLightbox(null)}
        />
      )}
    </div>
  );
};
