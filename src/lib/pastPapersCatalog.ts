export type PastPaperCountry =
  | 'Rwanda'
  | 'United States'
  | 'UK & International'
  | 'Higher Education';

export type PastPaperEducationLevel =
  | 'Primary'
  | 'O-Level / Middle'
  | 'A-Level / High School'
  | 'TVET'
  | 'University';

export interface PastPaperCatalogEntry {
  id: string;
  country: PastPaperCountry;
  examBoard: string;
  educationLevel: PastPaperEducationLevel;
  subject: string;
  paperCode: string;
  examYear: number;
  title: string;
  summary: string;
  trustedSourceUrl: string;
  officialPortalName: string;
  fileType: 'PDF' | 'DOC' | 'LINK';
  sampleStudyContent: string;
}

export interface OfficialExamPortal {
  country: PastPaperCountry;
  board: string;
  levels: string;
  domain: string;
  url: string;
  description: string;
}

export interface TrustedPaperBundleEntry {
  filename: string;
  title: string;
  country: string;
  examBoard: string;
  educationLevel: string;
  examYear: number;
  paperCode: string;
  trustedSourceUrl?: string;
  sha256: string;
  sizeBytes: number;
  mimeType: string;
}

export interface TrustedPaperBundleManifest {
  format: 'edupulse-trusted-paper-bundle';
  version: '1.0';
  exportedAt: string;
  exportedBy: string;
  issuerTrustLevel: 'OFFICIAL_CATALOG' | 'CAMPUS_STAFF' | 'STUDENT_VAULT';
  entries: TrustedPaperBundleEntry[];
  manifestDigest?: string;
}

export const TRUSTED_EXAM_DOMAINS: string[] = [
  'reb.rw',
  'nesa.gov.rw',
  'rtb.gov.rw',
  'mineduc.gov.rw',
  'collegeboard.org',
  'apcentral.collegeboard.org',
  'satsuite.collegeboard.org',
  'nysedregents.org',
  'act.org',
  'cambridgeinternational.org',
  'ibo.org',
  'ocw.mit.edu',
  'waeconline.org.ng',
  'knec.ac.ke',
  'edupulse.edu',
];

export function isTrustedPaperUrl(rawUrl: string): {
  valid: boolean;
  trusted: boolean;
  hostname: string;
  reason: string;
} {
  const trimmed = rawUrl.trim();
  if (!trimmed) {
    return { valid: false, trusted: false, hostname: '', reason: 'Enter a URL starting with https://' };
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:') {
      return {
        valid: false,
        trusted: false,
        hostname: parsed.hostname,
        reason: 'Only encrypted HTTPS links are permitted for past paper imports.',
      };
    }
    const host = parsed.hostname.toLowerCase();
    const matchedBoard = TRUSTED_EXAM_DOMAINS.some(
      (domain) => host === domain || host.endsWith(`.${domain}`)
    );
    const matchedAcademicSuffix =
      host.endsWith('.gov.rw') ||
      host.endsWith('.edu') ||
      host.endsWith('.ac.rw') ||
      host.endsWith('.ac.uk') ||
      host.endsWith('.gov');

    const trusted = matchedBoard || matchedAcademicSuffix;
    return {
      valid: true,
      trusted,
      hostname: host,
      reason: trusted
        ? `Verified official examination or academic domain (${host})`
        : `Unverified external domain (${host}) — verify source authenticity before importing`,
    };
  } catch {
    return {
      valid: false,
      trusted: false,
      hostname: '',
      reason: 'Invalid URL format.',
    };
  }
}

export const OFFICIAL_EXAM_PORTALS: OfficialExamPortal[] = [
  {
    country: 'Rwanda',
    board: 'NESA (National Examination & School Inspection Authority)',
    levels: 'Primary P6 · O-Level S3 · A-Level S6 · TTC',
    domain: 'nesa.gov.rw',
    url: 'https://www.nesa.gov.rw',
    description: 'Official Rwandan national examination schedules, past papers, and marking guides.',
  },
  {
    country: 'Rwanda',
    board: 'REB (Rwanda Basic Education Board)',
    levels: 'Primary P1-P6 · Secondary S1-S6 CBC',
    domain: 'reb.rw',
    url: 'https://www.reb.rw',
    description: 'Competence-Based Curriculum textbooks, e-learning notes, and national assessment revisions.',
  },
  {
    country: 'Rwanda',
    board: 'RTB (Rwanda TVET Board)',
    levels: 'TVET Level 3, Level 4, Level 5',
    domain: 'rtb.gov.rw',
    url: 'https://www.rtb.gov.rw',
    description: 'Technical & vocational practical trades, software development, and engineering exam portfolios.',
  },
  {
    country: 'United States',
    board: 'College Board (AP & Digital SAT)',
    levels: 'High School Honors · AP · SAT',
    domain: 'apcentral.collegeboard.org',
    url: 'https://apcentral.collegeboard.org/courses',
    description: 'Released AP Free-Response Questions (FRQs), scoring guidelines, and Digital SAT practice sets.',
  },
  {
    country: 'United States',
    board: 'NYSED Regents Examinations',
    levels: 'US High School (Grades 9-12)',
    domain: 'nysedregents.org',
    url: 'https://www.nysedregents.org',
    description: 'Complete archive of New York State Regents Mathematics, Sciences, and Humanities exams + keys.',
  },
  {
    country: 'United States',
    board: 'ACT Official Assessments',
    levels: 'High School College Readiness',
    domain: 'act.org',
    url: 'https://www.act.org',
    description: 'Official ACT timed English, Mathematics, Reading, and Science Reasoning practice resources.',
  },
  {
    country: 'UK & International',
    board: 'Cambridge Assessment International Education',
    levels: 'IGCSE · O-Level · AS & A-Level',
    domain: 'cambridgeinternational.org',
    url: 'https://www.cambridgeinternational.org',
    description: 'International specimen papers, examiner reports, and syllabus marking schemes.',
  },
  {
    country: 'UK & International',
    board: 'International Baccalaureate (IB Diploma)',
    levels: 'IB DP SL / HL',
    domain: 'ibo.org',
    url: 'https://www.ibo.org',
    description: 'IB Diploma Programme subject briefs, assessment objectives, and sample papers.',
  },
  {
    country: 'Higher Education',
    board: 'MIT OpenCourseWare Exams',
    levels: 'University Undergraduate & STEM',
    domain: 'ocw.mit.edu',
    url: 'https://ocw.mit.edu',
    description: 'Open university midterms, finals, and full solution sets across STEM and Computer Science.',
  },
];

export const OFFICIAL_PAST_PAPERS_CATALOG: PastPaperCatalogEntry[] = [
  // RWANDA — REB / NESA / RTB (All Levels)
  {
    id: 'rw_nesa_p6_math_2024',
    country: 'Rwanda',
    examBoard: 'NESA',
    educationLevel: 'Primary',
    subject: 'Mathematics (PLE)',
    paperCode: 'PLE-MTH-2024',
    examYear: 2024,
    title: 'NESA P6 Primary Leaving Exam — Mathematics 2024',
    summary: 'Fractions, ratios, percentages, speed/distance word problems, geometry areas, and data charts.',
    trustedSourceUrl: 'https://www.nesa.gov.rw',
    officialPortalName: 'NESA Official Portal',
    fileType: 'PDF',
    sampleStudyContent: `NESA Rwanda Primary Leaving Examination (P6) — Mathematics Revision Brief
Section A (55 Marks): Whole numbers, LCM/GCF, fractions, decimals, percentage profit/loss, simple interest, metric conversions, perimeter & area of composite shapes.
Section B (45 Marks): Multi-step word problems on speed/time/distance, ratio sharing, pie chart interpretation, and geometric constructions.
Marking Guidance: Award method marks (M1) for clear intermediate equations even if final rounding varies.`,
  },
  {
    id: 'rw_reb_p6_sci_2023',
    country: 'Rwanda',
    examBoard: 'REB',
    educationLevel: 'Primary',
    subject: 'Science & Elementary Technology',
    paperCode: 'REB-SET-P6-2023',
    examYear: 2023,
    title: 'REB P6 Science & Elementary Technology (SET) Revision Paper',
    summary: 'Simple machines, electrical circuits, soil conservation, human respiratory & digestive systems, and ICT basics.',
    trustedSourceUrl: 'https://www.reb.rw',
    officialPortalName: 'REB eLearning Portal',
    fileType: 'PDF',
    sampleStudyContent: `REB P6 Science & Elementary Technology Study Guide
Key Topics:
1. Mechanics & Carpentry Tools: Levers (1st, 2nd, 3rd class), pulleys, inclined planes.
2. Electricity & Magnetism: Series vs parallel bulb circuits, conductors vs insulators.
3. Living World & Hygiene: Balanced nutrition, photosynthesis, water purification, soil erosion prevention in Rwanda.`,
  },
  {
    id: 'rw_nesa_s3_math_2024',
    country: 'Rwanda',
    examBoard: 'NESA',
    educationLevel: 'O-Level / Middle',
    subject: 'Mathematics (O-Level)',
    paperCode: 'NESA-S3-MTH-2024',
    examYear: 2024,
    title: 'NESA S3 Ordinary Level National Exam — Mathematics 2024',
    summary: 'Quadratic equations, simultaneous inequalities, circle theorems, trigonometry, vectors, and statistics.',
    trustedSourceUrl: 'https://www.nesa.gov.rw',
    officialPortalName: 'NESA Official Portal',
    fileType: 'PDF',
    sampleStudyContent: `NESA Rwanda O-Level (S3) Mathematics Exam Practice Framework
Section A (Compulsory 55 Marks): Algebraic factorization, indices & surds, linear inequalities, gradient & equation of line, set theory Venn diagrams, mean/median/mode from grouped frequency tables.
Section B (3 Questions out of 5, 45 Marks): Quadratic modeling, right-angled & non-right trigonometry (sine/cosine rules), 2D vectors & transformations, circle geometry theorems.`,
  },
  {
    id: 'rw_nesa_s3_phy_2024',
    country: 'Rwanda',
    examBoard: 'NESA',
    educationLevel: 'O-Level / Middle',
    subject: 'Physics (O-Level)',
    paperCode: 'NESA-S3-PHY-2024',
    examYear: 2024,
    title: 'NESA S3 Ordinary Level National Exam — Physics 2024',
    summary: 'Newtonian mechanics, pressure in fluids, geometric optics, heat capacity, and Ohm’s law circuits.',
    trustedSourceUrl: 'https://www.nesa.gov.rw',
    officialPortalName: 'NESA Official Portal',
    fileType: 'PDF',
    sampleStudyContent: `NESA Rwanda O-Level (S3) Physics Exam Notes
Core Formulas: v = u + at; F = ma; P = rho * g * h; Q = m * c * dT; V = I * R; 1/f = 1/u + 1/v.
Practical Tip: Always state SI units (N, Pa, J, W, Ohm) and draw ray diagrams with arrow directions on incident and refracted rays.`,
  },
  {
    id: 'rw_nesa_s6_math_2024',
    country: 'Rwanda',
    examBoard: 'NESA',
    educationLevel: 'A-Level / High School',
    subject: 'Mathematics Principal (S6)',
    paperCode: 'NESA-S6-MTH-2024',
    examYear: 2024,
    title: 'NESA S6 Advanced Level National Exam — Mathematics 2024',
    summary: 'Differential equations, complex numbers, integration by parts, Taylor series, matrices, and probability distributions.',
    trustedSourceUrl: 'https://www.nesa.gov.rw',
    officialPortalName: 'NESA Official Portal',
    fileType: 'PDF',
    sampleStudyContent: `NESA Rwanda A-Level (S6) Principal Mathematics Guide
Core Syllabus Coverage:
1. Complex Numbers: Polar form r(cos θ + i sin θ), De Moivre’s Theorem, roots of unity.
2. Calculus: Implicit differentiation, integration by substitution & parts, 1st & 2nd order ODEs.
3. Linear Algebra & Vectors: 3x3 determinants, eigenvalues, equations of planes & skew lines.
4. Probability: Binomial, Poisson, Normal distribution Z-tables.`,
  },
  {
    id: 'rw_reb_s6_cs_2024',
    country: 'Rwanda',
    examBoard: 'REB',
    educationLevel: 'A-Level / High School',
    subject: 'Computer Science (S6)',
    paperCode: 'REB-S6-CSC-2024',
    examYear: 2024,
    title: 'REB / NESA S6 Computer Science Past Paper & Marking Guide',
    summary: 'Data structures, SQL normalization, OOP in Java/C++, Boolean logic gates, and TCP/IP networking.',
    trustedSourceUrl: 'https://www.reb.rw',
    officialPortalName: 'REB eLearning Portal',
    fileType: 'PDF',
    sampleStudyContent: `REB / NESA A-Level Computer Science Paper Summary
Topics Tested:
- Algorithms & Data Structures: Binary search trees, stack/queue operations, Big-O complexity.
- Relational Databases: 1NF -> 2NF -> 3NF normalization, SQL JOIN & GROUP BY queries.
- Systems & Logic: Karnaugh maps, full-adder circuits, OSI 7-layer vs TCP/IP model.`,
  },
  {
    id: 'rw_rtb_tvet_l5_swd_2024',
    country: 'Rwanda',
    examBoard: 'RTB / TVET',
    educationLevel: 'TVET',
    subject: 'Software Development (Level 5)',
    paperCode: 'RTB-L5-SWD-2024',
    examYear: 2024,
    title: 'RTB TVET Level 5 Integrated Assessment — Software Development',
    summary: 'RESTful backend architecture, relational schema design, frontend state validation, and security testing.',
    trustedSourceUrl: 'https://www.rtb.gov.rw',
    officialPortalName: 'Rwanda TVET Board',
    fileType: 'PDF',
    sampleStudyContent: `RTB TVET Level 5 Software Development Assessment Guide
Competencies Assessed:
1. Requirements & ERD Modeling with primary/foreign keys.
2. Secure API endpoints with input sanitization and role-based access checks.
3. Automated unit testing and deployment documentation.`,
  },

  // UNITED STATES — College Board (AP / SAT), NY Regents, ACT
  {
    id: 'us_cb_ap_calc_bc_2024',
    country: 'United States',
    examBoard: 'College Board AP',
    educationLevel: 'A-Level / High School',
    subject: 'AP Calculus BC',
    paperCode: 'AP-CALCBC-FRQ-2024',
    examYear: 2024,
    title: 'College Board AP Calculus BC — 2024 Free-Response & Scoring Guide',
    summary: 'Parametric/polar derivatives, Euler’s method, Taylor & Maclaurin series convergence, and FTC accumulation.',
    trustedSourceUrl: 'https://apcentral.collegeboard.org/courses/ap-calculus-bc/exam/past-exam-questions',
    officialPortalName: 'AP Central (College Board)',
    fileType: 'PDF',
    sampleStudyContent: `AP Calculus BC Free-Response Scoring Strategy
- FRQ 1-2 (Graphing Calculator Active): Accumulation rates, average value, arc length in polar/parametric coordinates.
- FRQ 3-6 (No Calculator): Separation of variables, ratio test for radius & interval of convergence, Lagrange error bound.
Scoring Rule: Always justify extrema with sign changes of f'(x) and verify endpoints for absolute max/min.`,
  },
  {
    id: 'us_cb_ap_cs_a_2024',
    country: 'United States',
    examBoard: 'College Board AP',
    educationLevel: 'A-Level / High School',
    subject: 'AP Computer Science A',
    paperCode: 'AP-CSA-FRQ-2024',
    examYear: 2024,
    title: 'College Board AP Computer Science A — Java FRQ Set 2024',
    summary: 'Classes & inheritance, ArrayList traversal, 2D arrays, and algorithmic string parsing in Java.',
    trustedSourceUrl: 'https://apcentral.collegeboard.org/courses/ap-computer-science-a/exam/past-exam-questions',
    officialPortalName: 'AP Central (College Board)',
    fileType: 'PDF',
    sampleStudyContent: `AP Computer Science A (Java) FRQ Checklist
Q1 Methods & Control Structures: Watch loop bounds and edge cases when modifying state.
Q2 Class Design: Declare private instance variables, constructors, and public accessor methods cleanly.
Q3 ArrayList: Remember backward indexing when calling list.remove(i) to avoid skipping elements.
Q4 2D Arrays: Row-major grid[r][c] traversal with bounds checks.`,
  },
  {
    id: 'us_cb_digital_sat_2024',
    country: 'United States',
    examBoard: 'College Board SAT',
    educationLevel: 'A-Level / High School',
    subject: 'Digital SAT (Math & R/W)',
    paperCode: 'SAT-DIG-MOD12-2024',
    examYear: 2024,
    title: 'College Board Digital SAT Full Practice Modules & Answer Explanations',
    summary: 'Adaptive Reading & Writing craft/structure modules plus Desmos-ready algebra, quadratics, and geometry.',
    trustedSourceUrl: 'https://satsuite.collegeboard.org/practice',
    officialPortalName: 'College Board SAT Suite',
    fileType: 'PDF',
    sampleStudyContent: `Digital SAT Preparation Outline
Reading & Writing (2 x 32 min modules): Craft & Structure, Information & Ideas, Standard English Conventions, Expression of Ideas.
Math (2 x 35 min modules): Linear equations/systems, nonlinear functions, percentages & ratios, right-triangle trigonometry & circle equations.`,
  },
  {
    id: 'us_ny_regents_alg1_2024',
    country: 'United States',
    examBoard: 'NY Regents',
    educationLevel: 'O-Level / Middle',
    subject: 'Algebra I (Common Core)',
    paperCode: 'NYSED-ALG1-2024',
    examYear: 2024,
    title: 'NYSED Regents Examination — Algebra I (2024 + Scoring Key)',
    summary: 'Linear vs exponential growth, residuals & correlation, factoring quadratics, and system inequalities.',
    trustedSourceUrl: 'https://www.nysedregents.org/algebraone/',
    officialPortalName: 'NYSED Regents Archive',
    fileType: 'PDF',
    sampleStudyContent: `NY State Regents Algebra I Key Competencies
Part I (24 Multiple Choice): Functions, domain/range, box plots & IQR, solving literal equations.
Part II-IV (Constructed Response): Show algebraic steps explicitly; graphical solutions must label axes and state intersection coordinates clearly.`,
  },
  {
    id: 'us_ny_regents_chem_2024',
    country: 'United States',
    examBoard: 'NY Regents',
    educationLevel: 'A-Level / High School',
    subject: 'Chemistry (Physical Setting)',
    paperCode: 'NYSED-CHEM-2024',
    examYear: 2024,
    title: 'NYSED Regents Chemistry — Exam Booklet & Reference Tables',
    summary: 'Stoichiometry, atomic orbitals, intermolecular forces, equilibrium Le Chatelier shifts, redox & electrochemistry.',
    trustedSourceUrl: 'https://www.nysedregents.org/chemistry/',
    officialPortalName: 'NYSED Regents Archive',
    fileType: 'PDF',
    sampleStudyContent: `NY Regents Chemistry Exam Strategy
Use Reference Tables T, S, F, J, and N:
- Gas Laws: (P1*V1)/T1 = (P2*V2)/T2 (Kelvin always!).
- Acids/Bases: Titration M_A * V_A = M_B * V_B.
- Electrochemistry: Anode = Oxidation (AN OX), Cathode = Reduction (RED CAT).`,
  },
  {
    id: 'us_act_stem_2024',
    country: 'United States',
    examBoard: 'ACT',
    educationLevel: 'A-Level / High School',
    subject: 'ACT Mathematics & Science Reasoning',
    paperCode: 'ACT-STEM-2024',
    examYear: 2024,
    title: 'ACT Official Practice — Mathematics & Science Data Representation',
    summary: '60-minute math pacing drills + experimental variable analysis and conflicting scientist passages.',
    trustedSourceUrl: 'https://www.act.org',
    officialPortalName: 'ACT Official Portal',
    fileType: 'LINK',
    sampleStudyContent: `ACT Math & Science Pacing Guide
Science Section (40 Questions in 35 Minutes): Scan axes units and independent/dependent variables first before reading dense background paragraphs.`,
  },

  // UK & INTERNATIONAL — Cambridge IGCSE / A-Level, IB Diploma, WAEC
  {
    id: 'intl_cambridge_igcse_0580_2024',
    country: 'UK & International',
    examBoard: 'Cambridge IGCSE',
    educationLevel: 'O-Level / Middle',
    subject: 'Mathematics (0580 Extended)',
    paperCode: 'CIE-0580-P42-2024',
    examYear: 2024,
    title: 'Cambridge IGCSE Mathematics (0580) Paper 4 Extended + Mark Scheme',
    summary: 'Mensuration, vectors & matrices, bearings, probability trees, and sequences.',
    trustedSourceUrl: 'https://www.cambridgeinternational.org/programmes-and-qualifications/cambridge-igcse-mathematics-0580/past-papers/',
    officialPortalName: 'Cambridge International',
    fileType: 'PDF',
    sampleStudyContent: `Cambridge IGCSE 0580 Extended Paper 4 Notes
Rounding Rule: Give non-exact numerical answers correct to 3 significant figures (or 1 decimal place for angles in degrees) unless specified otherwise.`,
  },
  {
    id: 'intl_cambridge_alevel_9702_2024',
    country: 'UK & International',
    examBoard: 'Cambridge A-Level',
    educationLevel: 'A-Level / High School',
    subject: 'Physics (9702)',
    paperCode: 'CIE-9702-P42-2024',
    examYear: 2024,
    title: 'Cambridge International A-Level Physics (9702) Paper 4 Structured',
    summary: 'Gravitational & electric fields, quantum photoelectric effect, nuclear binding energy, and SHM.',
    trustedSourceUrl: 'https://www.cambridgeinternational.org/programmes-and-qualifications/cambridge-international-as-and-a-level-physics-9702/past-papers/',
    officialPortalName: 'Cambridge International',
    fileType: 'PDF',
    sampleStudyContent: `Cambridge A-Level Physics 9702 Paper 4 Essentials
Focus Areas: Gauss/Coulomb field equivalence, electromagnetic induction (Faraday + Lenz), medical imaging (X-ray attenuation & ultrasound), and astrophysics Hubble/Stefan-Boltzmann laws.`,
  },
  {
    id: 'intl_ib_math_aa_hl_2023',
    country: 'UK & International',
    examBoard: 'IB Diploma',
    educationLevel: 'A-Level / High School',
    subject: 'Mathematics: Analysis & Approaches HL',
    paperCode: 'IB-MAA-HL-2023',
    examYear: 2023,
    title: 'IB Diploma Mathematics AA HL — Specimen Paper 1 & 3 Investigation',
    summary: 'Mathematical induction proofs, Maclaurin series, differential equations, and extended problem investigations.',
    trustedSourceUrl: 'https://www.ibo.org/programmes/diploma-programme/curriculum/mathematics/',
    officialPortalName: 'IB Organization',
    fileType: 'PDF',
    sampleStudyContent: `IB Diploma Math AA HL Assessment Structure
Paper 1: No Technology (Proof by Induction, Complex Numbers, Calculus).
Paper 2: GDC Calculator Active.
Paper 3: Two extended problem-solving investigations requiring mathematical generalization.`,
  },

  // HIGHER EDUCATION — MIT OpenCourseWare
  {
    id: 'uni_mit_1801_calc_2023',
    country: 'Higher Education',
    examBoard: 'MIT OCW',
    educationLevel: 'University',
    subject: 'Single Variable Calculus (18.01)',
    paperCode: 'MIT-1801-FINAL',
    examYear: 2023,
    title: 'MIT OpenCourseWare 18.01 — Final Exam & Complete Solutions',
    summary: 'Limits, related rates, Riemann sums, improper integrals, Taylor approximations, and polar volumes.',
    trustedSourceUrl: 'https://ocw.mit.edu/courses/18-01sc-single-variable-calculus-fall-2010/',
    officialPortalName: 'MIT OpenCourseWare',
    fileType: 'PDF',
    sampleStudyContent: `MIT OCW 18.01 Single Variable Calculus Exam Overview
Includes practice midterms 1–4 and cumulative final exam with full step-by-step derivations under CC-BY-NC-SA license.`,
  },
  {
    id: 'uni_mit_6006_algo_2023',
    country: 'Higher Education',
    examBoard: 'MIT OCW',
    educationLevel: 'University',
    subject: 'Introduction to Algorithms (6.006)',
    paperCode: 'MIT-6006-FINAL',
    examYear: 2023,
    title: 'MIT OpenCourseWare 6.006 — Algorithms Quiz & Final Archive',
    summary: 'Asymptotic recurrences, AVL trees, Dijkstra/Bellman-Ford shortest paths, and dynamic programming.',
    trustedSourceUrl: 'https://ocw.mit.edu/courses/6-006-introduction-to-algorithms-spring-2020/',
    officialPortalName: 'MIT OpenCourseWare',
    fileType: 'PDF',
    sampleStudyContent: `MIT OCW 6.006 Algorithms Study Topics
- Divide & Conquer Master Theorem
- Hashing & Amortized Analysis
- Graph BFS/DFS, Topological Sort, Shortest Paths
- Dynamic Programming (SRTBOT framework)`,
  },
];

import { BellRingtoneId } from '../types/academic';
import { playBellOnce } from './bellAudio';

export function playReminderChime(
  ringtone: BellRingtoneId = 'brass_school_bell',
  volumePct = 140
): void {
  playBellOnce(ringtone, volumePct);
}

export function formatReminderCountdown(triggerAtIso: string, nowMs = Date.now()): string {
  const targetMs = new Date(triggerAtIso).getTime();
  if (!Number.isFinite(targetMs)) return 'Invalid time';
  const diffSec = Math.round((targetMs - nowMs) / 1000);
  if (diffSec <= 0) {
    const agoSec = Math.abs(diffSec);
    if (agoSec < 60) return 'Due now';
    if (agoSec < 3600) return `${Math.floor(agoSec / 60)}m ago`;
    if (agoSec < 86400) return `${Math.floor(agoSec / 3600)}h ago`;
    return `${Math.floor(agoSec / 86400)}d ago`;
  }
  if (diffSec < 60) return `In ${diffSec}s`;
  const mins = Math.floor(diffSec / 60);
  if (mins < 60) return `In ${mins}m`;
  const hrs = Math.floor(mins / 60);
  const remMins = mins % 60;
  if (hrs < 24) return remMins > 0 ? `In ${hrs}h ${remMins}m` : `In ${hrs}h`;
  const days = Math.floor(hrs / 24);
  const remHrs = hrs % 24;
  return remHrs > 0 ? `In ${days}d ${remHrs}h` : `In ${days}d`;
}
