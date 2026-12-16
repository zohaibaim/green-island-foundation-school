import * as XLSX from 'xlsx';
import { ClassGrade, Examination, ExamSubjectGroup, Student, StudentMarkRecord, User } from '../types';

export function isElectiveClassName(className: string): boolean {
  const n = className.trim().toLowerCase();
  return /\b(ix|9|x|10)\b/.test(n) && !/\b(xi|xii|11|12|v|vi|vii|viii)\b/.test(n.replace(/\b(ix|x)\b/g, ''));
}

export function isElectivePriorityScope(className: string, sectionId: string): boolean {
  if (!isElectiveClassName(className)) return false;
  const s = sectionId.trim().toUpperCase();
  return s === 'B' || s === 'D' || s === 'ALL';
}

export function isStudentEnrolledInPaper(
  exam: Examination,
  student: Student,
  subjectName: string
): boolean {
  const key = subjectName.trim().toLowerCase();
  const examList = exam.studentSubjectMap?.[student.id];
  if (Array.isArray(examList)) {
    return examList.some((s) => s.trim().toLowerCase() === key);
  }
  if (Array.isArray(student.enrolledSubjects) && student.enrolledSubjects.length > 0) {
    const examPaperKeys = new Set((exam.subjects || []).map((p) => p.subjectName.trim().toLowerCase()));
    const hasOverlap = student.enrolledSubjects.some((es) => examPaperKeys.has(es.trim().toLowerCase()));
    if (hasOverlap) {
      return student.enrolledSubjects.some((s) => s.trim().toLowerCase() === key);
    }
  }
  return true;
}

export function getStudentEnrolledPapers(
  exam: Examination,
  student: Student
): Examination['subjects'] {
  const papers = exam.subjects || [];
  const filtered = papers.filter((p) => isStudentEnrolledInPaper(exam, student, p.subjectName));
  return filtered.length > 0 || Array.isArray(exam.studentSubjectMap?.[student.id]) ? filtered : papers;
}

export function getStudentExamGroupLabel(exam: Examination, student: Student): string {
  const grp = (exam.subjectGroups || []).find((g) => g.studentIds.includes(student.id));
  if (grp) return grp.name;
  if (student.subjectGroupName) return student.subjectGroupName;
  if (exam.studentSubjectMap?.[student.id]) return 'Custom Subjects';
  return 'All Subjects';
}

export interface ParsedExamSubjectCell {
  subjectName: string;
  totalMarks: number;
  obtainedMarks: number | null;
  rawInput: string;
  percentage: number | null;
  grade: string;
  attendanceStatus?: 'Present' | 'Absent' | 'Leave';
  allowed: boolean;
  notEnrolled?: boolean;
  error?: string;
}

export interface ParsedExamStudentRow {
  rowNumber: number;
  sourceFileName?: string;
  sheetName?: string;
  excelClass?: string;
  excelSection?: string;
  examName?: string;
  matchedStudent: Student | null;
  excelRollNo: string;
  excelAdmissionNo: string;
  excelName: string;
  cells: Record<string, ParsedExamSubjectCell>;
  totalObtained: number;
  totalMaxEntered: number;
  examGrandTotal: number;
  overallPct: number | null;
  overallGrade: string;
  overallResult: 'PASS' | 'FAIL' | 'PENDING';
  enteredSubjectsCount: number;
  errors: string[];
  warnings: string[];
  isValid: boolean;
}

export interface ParsedExamWorkbookResult {
  sheetUsed: string;
  filesProcessed?: number;
  matchedSubjectNames: string[];
  missingSubjectColumns: string[];
  lockedSubjectColumns: string[];
  rows: ParsedExamStudentRow[];
  recordsToSave: Omit<StudentMarkRecord, 'id'>[];
  validStudentsCount: number;
  errorRowsCount: number;
  scopeSummary?: string;
}

export function truncateTo2Decimals(val: number): number {
  if (!isFinite(val) || isNaN(val)) return 0;
  const scaled = Number((val * 100).toFixed(9));
  return Math.trunc(scaled) / 100;
}

export function calculateExactPercentage(
  obtained: number | null | undefined,
  total: number | null | undefined
): number | null {
  if (obtained === null || obtained === undefined || total === null || total === undefined) return null;
  const obt = Number(obtained);
  const tot = Number(total);
  if (isNaN(obt) || isNaN(tot) || tot <= 0) return null;
  const scaled = Number((((obt * 100) / tot) * 100).toFixed(9));
  return Math.trunc(scaled) / 100;
}

export function isMarkAbsent(
  mark: Pick<StudentMarkRecord, 'attendanceStatus' | 'grade'> | null | undefined
): boolean {
  if (!mark) return false;
  if (mark.attendanceStatus === 'Absent') return true;
  return /^(absent|ab)$/i.test(String(mark.grade || '').trim());
}

export function isMarkLeave(
  mark: Pick<StudentMarkRecord, 'attendanceStatus' | 'grade'> | null | undefined
): boolean {
  if (!mark) return false;
  if (mark.attendanceStatus === 'Leave') return true;
  return /^(leave|lv)$/i.test(String(mark.grade || '').trim());
}

export function classifyMarkInput(raw: any): {
  value: number | null;
  status: 'Present' | 'Absent' | 'Leave' | 'Blank';
  rawText: string;
  invalid: boolean;
} {
  if (raw === undefined || raw === null) {
    return { value: null, status: 'Blank', rawText: '', invalid: false };
  }
  if (typeof raw === 'number') {
    if (isNaN(raw)) return { value: null, status: 'Blank', rawText: '', invalid: true };
    return { value: Math.round(raw * 100) / 100, status: 'Present', rawText: String(raw), invalid: false };
  }
  const text = String(raw).trim();
  if (
    text === '' ||
    /^[-–—]+$/.test(text) ||
    /^n\s*\/?\s*a$/i.test(text) ||
    /^(nil|nill|none|null)$/i.test(text)
  ) {
    return { value: null, status: 'Blank', rawText: text, invalid: false };
  }

  // Detect Absent / Leave inputs (letters only, no digits)
  if (!/\d/.test(text)) {
    const letters = text.toLowerCase().replace(/[^a-z]/g, '');
    if (
      letters === 'a' ||
      letters === 'ab' ||
      letters === 'abs' ||
      letters === 'abnt' ||
      letters === 'absnt' ||
      letters === 'absen' ||
      letters === 'absent' ||
      letters === 'absentee' ||
      letters === 'asben' ||
      letters === 'asbent' ||
      letters === 'abset' ||
      letters === 'absant' ||
      letters === 'abcent' ||
      letters === 'abent' ||
      letters.startsWith('abs') ||
      letters.startsWith('asb') ||
      letters.startsWith('abn') ||
      letters.startsWith('abe')
    ) {
      return { value: 0, status: 'Absent', rawText: text, invalid: false };
    }
    if (
      letters === 'l' ||
      letters === 'lv' ||
      letters === 'lev' ||
      letters === 'leav' ||
      letters === 'leave' ||
      letters === 'exempt' ||
      letters.startsWith('leav') ||
      letters.endsWith('leave')
    ) {
      return { value: null, status: 'Leave', rawText: text, invalid: false };
    }
  }

  // Support "42/50" or "42/50 (84%)" format gracefully
  const slashMatch = text.match(/^(-?\d+(?:\.\d+)?)\s*\//);
  const candidate = slashMatch ? slashMatch[1] : text;
  const num = Number(candidate);
  if (isNaN(num) || candidate === '') {
    return { value: null, status: 'Blank', rawText: text, invalid: true };
  }
  return { value: Math.round(num * 100) / 100, status: 'Present', rawText: text, invalid: false };
}

export function getMarkExactPercentage(
  mark: Pick<StudentMarkRecord, 'obtainedMarks' | 'totalMarks' | 'percentage' | 'attendanceStatus' | 'grade'>
): number | null {
  if (isMarkLeave(mark)) return null;
  if (isMarkAbsent(mark)) return 0;
  if (mark.obtainedMarks !== null && mark.obtainedMarks !== undefined && mark.totalMarks > 0) {
    return calculateExactPercentage(mark.obtainedMarks, mark.totalMarks);
  }
  return mark.percentage !== null && mark.percentage !== undefined
    ? truncateTo2Decimals(Number(mark.percentage))
    : null;
}

export function calculateExamGradeInfo(
  pct: number | null,
  passingPct: number
): { grade: string; isLow: boolean; result: 'PASS' | 'FAIL' | 'PENDING' } {
  if (pct === null || isNaN(pct)) {
    return { grade: 'N/A', isLow: false, result: 'PENDING' };
  }
  const isLow = pct < passingPct;
  if (pct >= 90) return { grade: 'A*', isLow, result: isLow ? 'FAIL' : 'PASS' };
  if (pct >= 80) return { grade: 'A', isLow, result: isLow ? 'FAIL' : 'PASS' };
  if (pct >= 70) return { grade: 'B', isLow, result: isLow ? 'FAIL' : 'PASS' };
  if (pct >= 60) return { grade: 'C', isLow, result: isLow ? 'FAIL' : 'PASS' };
  if (!isLow) return { grade: 'Pass', isLow: false, result: 'PASS' };
  return { grade: 'Fail / U', isLow: true, result: 'FAIL' };
}

function colIndexToLetter(index: number): string {
  let n = index;
  let letter = '';
  while (n >= 0) {
    letter = String.fromCharCode((n % 26) + 65) + letter;
    n = Math.floor(n / 26) - 1;
  }
  return letter;
}

function sortStudentsByRoll(students: Student[]): Student[] {
  return [...students].sort((a, b) => {
    const na = parseInt(a.rollNo, 10);
    const nb = parseInt(b.rollNo, 10);
    if (!isNaN(na) && !isNaN(nb) && na !== nb) return na - nb;
    return a.rollNo.localeCompare(b.rollNo);
  });
}

function buildSectionMarksSheet(
  exam: Examination,
  classObj: ClassGrade,
  sectionLabel: string,
  sectionStudents: Student[],
  existingMarks: StudentMarkRecord[],
  customPapers?: Examination['subjects'],
  groupTitle?: string
): XLSX.WorkSheet {
  const papers = customPapers && customPapers.length > 0 ? customPapers : exam.subjects || [];
  const passingPct = exam.passingPercentage ?? 60;
  const fullPapersGrandTotal = papers.reduce((sum, p) => sum + (Number(p.totalMarks) || 0), 0);

  const sortedStudents = sortStudentsByRoll(sectionStudents);

  const headers = [
    'Roll No',
    'Admission No (GR #)',
    'Student Name',
    "Father's Name",
    'Class',
    'Section',
    'Subject Group',
    'Exam Name',
    ...papers.map((p) => `${p.subjectName} (Max: ${p.totalMarks})`),
    'Total Obtained',
    'Exam Total Marks',
    'Percentage (%)',
    'Grade',
    'Result',
  ];

  const bannerTitle = groupTitle
    ? `GREEN ISLAND FOUNDATION SCHOOL — GROUP MARKS TEMPLATE (${groupTitle.toUpperCase()})`
    : 'GREEN ISLAND FOUNDATION SCHOOL — CLASS & SECTION EXAM MARKS TEMPLATE';

  const aoa: any[][] = [
    [bannerTitle],
    [
      `Exam: ${exam.name} | Term: ${exam.category} | Date: ${exam.date} | Class: ${classObj.name} | Scope: ${sectionLabel}${groupTitle ? ` | Group: ${groupTitle}` : ''} | Passing %: ${passingPct}%`,
    ],
    [
      'Instructions: Enter obtained marks (0 to Max), type AB / Absent (counts as 0 in percentage), or type L / Leave (excludes subject from total & percentage). Leave "N/A" subjects untouched.',
    ],
    headers,
  ];

  const firstSubjColIdx = 8;
  const lastSubjColIdx = 8 + Math.max(0, papers.length - 1);
  const totalObtColIdx = 8 + papers.length;
  const examMaxColIdx = totalObtColIdx + 1;
  const pctColIdx = totalObtColIdx + 2;

  const firstSubjCol = colIndexToLetter(firstSubjColIdx);
  const lastSubjCol = colIndexToLetter(lastSubjColIdx);
  const totalObtCol = colIndexToLetter(totalObtColIdx);
  const examMaxCol = colIndexToLetter(examMaxColIdx);
  const pctCol = colIndexToLetter(pctColIdx);

  const rowsToPopulate =
    sortedStudents.length > 0
      ? sortedStudents
      : [
          {
            id: '__sample__',
            rollNo: '01',
            admissionNo: 'SAMPLE-NO-STUDENTS',
            name: 'No active students in this group/section yet',
            fatherName: '-',
            className: classObj.name,
            sectionId: sectionLabel.replace(/^Section\s+/i, ''),
            sectionName: sectionLabel,
          } as Student,
        ];

  rowsToPopulate.forEach((std, idx) => {
    const excelRow = 5 + idx; // 1-indexed Excel row number
    const isSample = std.id === '__sample__';

    let existingTotalObt = 0;
    let hasAnyExisting = false;
    let studentMaxTotal = 0;

    const subjectCells = papers.map((paper) => {
      if (isSample) {
        studentMaxTotal += Number(paper.totalMarks) || 0;
        return '';
      }
      const enrolled = customPapers ? true : isStudentEnrolledInPaper(exam, std, paper.subjectName);
      if (!enrolled) {
        return 'N/A';
      }
      studentMaxTotal += Number(paper.totalMarks) || 0;

      const found = existingMarks.find(
        (m) =>
          m.examinationId === exam.id &&
          m.studentId === std.id &&
          m.subjectName.toLowerCase() === paper.subjectName.toLowerCase()
      );
      if (found) {
        if (isMarkLeave(found)) {
          studentMaxTotal -= Number(paper.totalMarks) || 0;
          return 'Leave';
        }
        if (isMarkAbsent(found)) {
          hasAnyExisting = true;
          return 'AB';
        }
        if (found.obtainedMarks !== null && !isNaN(Number(found.obtainedMarks))) {
          const val = Number(found.obtainedMarks);
          existingTotalObt += val;
          hasAnyExisting = true;
          return val;
        }
      }
      return '';
    });

    const effectiveStudentTotal = Math.max(0, studentMaxTotal);
    const subjRange =
      papers.length > 0 ? `${firstSubjCol}${excelRow}:${lastSubjCol}${excelRow}` : '';
    const existingPct =
      hasAnyExisting && effectiveStudentTotal > 0
        ? calculateExactPercentage(existingTotalObt, effectiveStudentTotal)
        : null;
    const existingGradeInfo = calculateExamGradeInfo(existingPct, passingPct);

    const totalObtCell =
      papers.length > 0
        ? {
            t: hasAnyExisting ? 'n' : 's',
            f: `IF(COUNT(${subjRange})+COUNTIF(${subjRange},"a*")>0,SUM(${subjRange}),"")`,
            v: hasAnyExisting ? existingTotalObt : '',
          }
        : 0;

    const maxSumTerms = papers.map((paper, pIdx) => {
      const colRef = `${colIndexToLetter(firstSubjColIdx + pIdx)}${excelRow}`;
      const maxVal = Number(paper.totalMarks) || 0;
      return `IF(OR(LOWER(TRIM(${colRef}))="n/a",LOWER(TRIM(${colRef}))="l",LOWER(TRIM(${colRef}))="lv",LOWER(TRIM(${colRef}))="lev",LEFT(LOWER(TRIM(${colRef})),4)="leav",LOWER(TRIM(${colRef}))="exempt"),0,${maxVal})`;
    });
    const examMaxCell =
      papers.length > 0
        ? {
            t: 'n',
            f: maxSumTerms.join('+'),
            v: effectiveStudentTotal || fullPapersGrandTotal,
          }
        : 0;

    const pctCell = {
      t: hasAnyExisting && existingPct !== null ? 'n' : 's',
      f: `IF(OR(${totalObtCol}${excelRow}="",${examMaxCol}${excelRow}<=0),"",ROUNDDOWN(ROUND(${totalObtCol}${excelRow}/${examMaxCol}${excelRow}*100,9),2))`,
      v: hasAnyExisting && existingPct !== null ? existingPct : '',
    };

    const gradeCell = {
      t: 's',
      f: `IF(${pctCol}${excelRow}="","",IF(${pctCol}${excelRow}>=90,"A*",IF(${pctCol}${excelRow}>=80,"A",IF(${pctCol}${excelRow}>=70,"B",IF(${pctCol}${excelRow}>=60,"C",IF(${pctCol}${excelRow}>=${passingPct},"Pass","Fail / U"))))))`,
      v: hasAnyExisting ? existingGradeInfo.grade : '',
    };

    const resultCell = {
      t: 's',
      f: `IF(${pctCol}${excelRow}="","",IF(${pctCol}${excelRow}>=${passingPct},"PASS","FAIL"))`,
      v: hasAnyExisting && existingGradeInfo.result !== 'PENDING' ? existingGradeInfo.result : '',
    };

    const secDisplay = std.sectionId ? `Section ${std.sectionId}` : sectionLabel;
    const grpLabel = isSample ? groupTitle || 'All Subjects' : groupTitle || getStudentExamGroupLabel(exam, std);

    aoa.push([
      std.rollNo,
      std.admissionNo,
      std.name,
      std.fatherName,
      classObj.name,
      secDisplay,
      grpLabel,
      exam.name,
      ...subjectCells,
      totalObtCell,
      examMaxCell,
      pctCell,
      gradeCell,
      resultCell,
    ]);
  });

  const ws = XLSX.utils.aoa_to_sheet(aoa);
  ws['!cols'] = [
    { wch: 9 }, // Roll No
    { wch: 19 }, // Admission No
    { wch: 24 }, // Student Name
    { wch: 22 }, // Father's Name
    { wch: 11 }, // Class
    { wch: 11 }, // Section
    { wch: 18 }, // Subject Group
    { wch: 22 }, // Exam Name
    ...papers.map((p) => ({ wch: Math.max(16, p.subjectName.length + 12) })),
    { wch: 15 }, // Total Obtained
    { wch: 16 }, // Exam Total Marks
    { wch: 15 }, // Percentage
    { wch: 12 }, // Grade
    { wch: 11 }, // Result
  ];

  const lastCol = headers.length - 1;
  ws['!merges'] = [
    { s: { r: 0, c: 0 }, e: { r: 0, c: lastCol } },
    { s: { r: 1, c: 0 }, e: { r: 1, c: lastCol } },
    { s: { r: 2, c: 0 }, e: { r: 2, c: lastCol } },
  ];

  return ws;
}

function buildExamDetailsSheet(exam: Examination, classObj: ClassGrade, sectionLabel: string): XLSX.WorkSheet {
  const papers = exam.subjects || [];
  const grandTotal =
    exam.totalExamMarks ?? papers.reduce((sum, p) => sum + (Number(p.totalMarks) || 0), 0);

  const infoRows = [
    { Field: 'Examination Title', Value: exam.name },
    { Field: 'Exam Term / Category', Value: exam.category },
    { Field: 'Exam Date', Value: exam.date },
    { Field: 'Academic Year', Value: exam.academicYear },
    { Field: 'Class', Value: classObj.name },
    { Field: 'Section Scope', Value: sectionLabel },
    { Field: 'Passing Percentage', Value: `${exam.passingPercentage ?? 60}%` },
    { Field: 'Grand Total Marks', Value: grandTotal },
    { Field: 'Total Allowed Subjects', Value: papers.length },
  ];

  const subjectRows = papers.map((p, idx) => ({
    '#': idx + 1,
    'Allowed Subject Name': p.subjectName,
    'Max Marks': p.totalMarks,
    'Pass Marks': p.passMarks,
  }));

  const ws = XLSX.utils.json_to_sheet(infoRows);
  XLSX.utils.sheet_add_json(ws, subjectRows, { origin: `A${infoRows.length + 3}` });
  ws['!cols'] = [{ wch: 24 }, { wch: 32 }, { wch: 14 }, { wch: 14 }];
  return ws;
}

export function exportExamSectionTemplateWorkbook(
  exam: Examination,
  classObj: ClassGrade,
  sectionId: string,
  allStudents: Student[],
  existingMarks: StudentMarkRecord[]
): void {
  const normTargetSec = normalizeSectionCode(sectionId);
  const sectionStudents = allStudents.filter(
    (s) =>
      s.classId === classObj.id &&
      normalizeSectionCode(s.sectionId) === normTargetSec &&
      String(s.status || 'Active').toLowerCase() !== 'inactive'
  );

  const wb = XLSX.utils.book_new();
  const sheetName = `Sec_${normTargetSec || sectionId}_Marks`.slice(0, 31);
  const wsMain = buildSectionMarksSheet(exam, classObj, `Section ${normTargetSec || sectionId}`, sectionStudents, existingMarks);
  const wsDetails = buildExamDetailsSheet(exam, classObj, `Section ${normTargetSec || sectionId}`);

  XLSX.utils.book_append_sheet(wb, wsMain, sheetName);
  XLSX.utils.book_append_sheet(wb, wsDetails, 'Exam_Details');

  const safeExam = exam.name.replace(/[^a-zA-Z0-9]+/g, '_').replace(/^_|_$/g, '');
  const safeCls = classObj.name.replace(/[^a-zA-Z0-9]+/g, '_').replace(/^_|_$/g, '');
  XLSX.writeFile(wb, `GIFS_${safeExam}_${safeCls}_Sec_${normTargetSec || sectionId}_Marks_Template.xlsx`);
}

export function exportExamAllSectionsWorkbook(
  exam: Examination,
  classObj: ClassGrade,
  allStudents: Student[],
  existingMarks: StudentMarkRecord[]
): { exportedSections: string[] } {
  const sectionsToInclude =
    exam.sectionId && exam.sectionId !== 'ALL'
      ? [normalizeSectionCode(exam.sectionId)]
      : classObj.sections
          .map((sec) => normalizeSectionCode(sec))
          .filter((sec) =>
            allStudents.some(
              (s) =>
                s.classId === classObj.id &&
                normalizeSectionCode(s.sectionId) === sec &&
                String(s.status || 'Active').toLowerCase() !== 'inactive'
            )
          );

  const finalSections =
    sectionsToInclude.length > 0
      ? Array.from(new Set(sectionsToInclude))
      : exam.sectionId && exam.sectionId !== 'ALL'
      ? [normalizeSectionCode(exam.sectionId)]
      : [normalizeSectionCode(classObj.sections[0] || 'A')];

  const wb = XLSX.utils.book_new();

  finalSections.forEach((sec) => {
    const secStudents = allStudents.filter(
      (s) =>
        s.classId === classObj.id &&
        normalizeSectionCode(s.sectionId) === sec &&
        String(s.status || 'Active').toLowerCase() !== 'inactive'
    );
    const ws = buildSectionMarksSheet(exam, classObj, `Section ${sec}`, secStudents, existingMarks);
    XLSX.utils.book_append_sheet(wb, ws, `Section_${sec}_Marks`.slice(0, 31));
  });

  const wsDetails = buildExamDetailsSheet(
    exam,
    classObj,
    finalSections.map((s) => `Section ${s}`).join(', ')
  );
  XLSX.utils.book_append_sheet(wb, wsDetails, 'Exam_Details');

  const safeExam = exam.name.replace(/[^a-zA-Z0-9]+/g, '_').replace(/^_|_$/g, '');
  const safeCls = classObj.name.replace(/[^a-zA-Z0-9]+/g, '_').replace(/^_|_$/g, '');
  XLSX.writeFile(wb, `GIFS_${safeExam}_${safeCls}_All_Sections_Marks_Template.xlsx`);

  return { exportedSections: finalSections };
}

export function exportExamSelectedScopeWorkbook(
  targetExams: Examination[],
  targetClasses: ClassGrade[],
  selectedSections: string[],
  allStudents: Student[],
  existingMarks: StudentMarkRecord[]
): { exportedSheets: number } {
  if (targetExams.length === 0 || targetClasses.length === 0) {
    return { exportedSheets: 0 };
  }

  const wb = XLSX.utils.book_new();
  const usedSheetNames = new Set<string>();
  let exportedSheets = 0;

  const makeUniqueSheetName = (raw: string): string => {
    const clean = raw.replace(/[\\/?*[\]:]/g, '_').trim() || 'Marks';
    let candidate = clean.slice(0, 31);
    let idx = 2;
    while (usedSheetNames.has(candidate.toLowerCase())) {
      const suffix = `_${idx}`;
      candidate = `${clean.slice(0, 31 - suffix.length)}${suffix}`;
      idx++;
    }
    usedSheetNames.add(candidate.toLowerCase());
    return candidate;
  };

  const normalizedSelectedSecs = selectedSections.map((s) => normalizeSectionCode(s)).filter(Boolean);

  targetClasses.forEach((cls) => {
    const clsNormSections = (cls.sections || []).map((s) => normalizeSectionCode(s)).filter(Boolean);
    const sectionsForClass = (
      normalizedSelectedSecs.length > 0 ? normalizedSelectedSecs : clsNormSections
    ).filter((sec) => clsNormSections.includes(sec));
    const effectiveSections = sectionsForClass.length > 0 ? sectionsForClass : clsNormSections;

    effectiveSections.forEach((sec) => {
      const matchedExam =
        targetExams.find(
          (ex) => ex.classId === cls.id && normalizeSectionCode(ex.sectionId) === sec
        ) ||
        targetExams.find((ex) => ex.classId === cls.id && ex.sectionId === 'ALL') ||
        targetExams.find((ex) => ex.classId === cls.id);
      if (!matchedExam) return;

      const secStudents = allStudents.filter(
        (s) =>
          s.classId === cls.id &&
          normalizeSectionCode(s.sectionId) === sec &&
          String(s.status || 'Active').toLowerCase() !== 'inactive'
      );
      const ws = buildSectionMarksSheet(matchedExam, cls, `Section ${sec}`, secStudents, existingMarks);
      const shortCls = cls.name.replace(/\s*\([^)]*\)/g, '').replace(/\s+/g, '_');
      const sheetName =
        targetClasses.length === 1
          ? makeUniqueSheetName(`Section_${sec}_Marks`)
          : makeUniqueSheetName(`${shortCls}_Sec_${sec}`);
      XLSX.utils.book_append_sheet(wb, ws, sheetName);
      exportedSheets++;
    });
  });

  if (exportedSheets === 0) {
    return { exportedSheets: 0 };
  }

  const primaryExam = targetExams[0];
  const wsDetails = buildExamDetailsSheet(
    primaryExam,
    targetClasses[0],
    `${targetClasses.map((c) => c.name).join(', ')} • Sections: ${selectedSections.join(', ') || 'All'}`
  );
  XLSX.utils.book_append_sheet(wb, wsDetails, 'Exam_Details');

  const safeExam = primaryExam.name.replace(/[^a-zA-Z0-9]+/g, '_').replace(/^_|_$/g, '');
  const clsTag =
    targetClasses.length === 1
      ? targetClasses[0].name.replace(/[^a-zA-Z0-9]+/g, '_').replace(/^_|_$/g, '')
      : 'Multi_Class';
  const secTag =
    selectedSections.length === 1 ? `Sec_${selectedSections[0]}` : 'Multi_Sections';
  XLSX.writeFile(wb, `GIFS_${safeExam}_${clsTag}_${secTag}_Marks_Template.xlsx`);

  return { exportedSheets };
}

export function clusterExamStudentGroups(
  exam: Examination,
  scopedStudents: Student[]
): { name: string; subjectNames: string[]; students: Student[] }[] {
  const papers = exam.subjects || [];
  const allPaperNames = papers.map((p) => p.subjectName);
  const explicitGroups: ExamSubjectGroup[] = exam.subjectGroups || [];

  const assignedIds = new Set<string>();
  const clusters: { name: string; subjectNames: string[]; students: Student[] }[] = [];

  explicitGroups.forEach((grp) => {
    const grpStudents = scopedStudents.filter((s) => grp.studentIds.includes(s.id));
    if (grpStudents.length === 0) return;
    grpStudents.forEach((s) => assignedIds.add(s.id));
    const validSubjects = grp.subjectNames.filter((sn) =>
      papers.some((p) => p.subjectName.toLowerCase() === sn.toLowerCase())
    );
    clusters.push({
      name: grp.name,
      subjectNames: validSubjects.length > 0 ? validSubjects : allPaperNames,
      students: grpStudents,
    });
  });

  // Any remaining students in scope: group by identical enrolled paper sets
  const remaining = scopedStudents.filter((s) => !assignedIds.has(s.id));
  if (remaining.length > 0) {
    const customBuckets = new Map<string, { name: string; subjectNames: string[]; students: Student[] }>();
    remaining.forEach((s) => {
      const enrolled = getStudentEnrolledPapers(exam, s).map((p) => p.subjectName);
      const isFullSet = enrolled.length === allPaperNames.length;
      const bucketKey = isFullSet ? '__ALL__' : `${s.subjectGroupName || ''}|${enrolled.join('|')}`;
      if (!customBuckets.has(bucketKey)) {
        const defaultName = isFullSet
          ? 'General (All Subjects)'
          : s.subjectGroupName || `Group ${customBuckets.size + clusters.length + 1}`;
        customBuckets.set(bucketKey, {
          name: defaultName,
          subjectNames: enrolled.length > 0 ? enrolled : allPaperNames,
          students: [],
        });
      }
      customBuckets.get(bucketKey)!.students.push(s);
    });
    customBuckets.forEach((val) => clusters.push(val));
  }

  return clusters;
}

export function exportExamGroupWiseWorkbook(
  exam: Examination,
  classObj: ClassGrade,
  sectionScope: string, // 'ALL' or 'B' or 'D'
  allStudents: Student[],
  existingMarks: StudentMarkRecord[],
  targetGroup?: ExamSubjectGroup
): { exportedGroups: string[] } {
  const papers = exam.subjects || [];
  const scopedStudents = allStudents.filter(
    (s) =>
      s.classId === classObj.id &&
      s.status === 'Active' &&
      (sectionScope === 'ALL' || s.sectionId === sectionScope)
  );

  const wb = XLSX.utils.book_new();
  const usedSheetNames = new Set<string>();
  const exportedGroups: string[] = [];

  const makeUniqueSheetName = (raw: string): string => {
    const clean = raw.replace(/[\\/?*[\]:]/g, '_').trim() || 'Group';
    let candidate = clean.slice(0, 31);
    let idx = 2;
    while (usedSheetNames.has(candidate.toLowerCase())) {
      const suffix = `_${idx}`;
      candidate = `${clean.slice(0, 31 - suffix.length)}${suffix}`;
      idx++;
    }
    usedSheetNames.add(candidate.toLowerCase());
    return candidate;
  };

  if (targetGroup) {
    const grpStudents = scopedStudents.filter((s) => targetGroup.studentIds.includes(s.id));
    const grpPapers = papers.filter((p) =>
      targetGroup.subjectNames.some((sn) => sn.toLowerCase() === p.subjectName.toLowerCase())
    );
    const secText = sectionScope === 'ALL' ? 'All Sections' : `Section ${sectionScope}`;
    const ws = buildSectionMarksSheet(
      exam,
      classObj,
      secText,
      grpStudents,
      existingMarks,
      grpPapers.length > 0 ? grpPapers : papers,
      targetGroup.name
    );
    const sheetName = makeUniqueSheetName(`${sectionScope !== 'ALL' ? `Sec_${sectionScope}_` : ''}${targetGroup.name}`);
    XLSX.utils.book_append_sheet(wb, ws, sheetName);
    exportedGroups.push(targetGroup.name);
  } else {
    const clusters = clusterExamStudentGroups(exam, scopedStudents);
    const groupsToExport =
      clusters.length > 0
        ? clusters
        : [
            {
              name: 'All Students',
              subjectNames: papers.map((p) => p.subjectName),
              students: scopedStudents,
            },
          ];

    groupsToExport.forEach((grp) => {
      const grpPapers = papers.filter((p) =>
        grp.subjectNames.some((sn) => sn.toLowerCase() === p.subjectName.toLowerCase())
      );
      const secText = sectionScope === 'ALL' ? 'All Sections' : `Section ${sectionScope}`;
      const ws = buildSectionMarksSheet(
        exam,
        classObj,
        secText,
        grp.students,
        existingMarks,
        grpPapers.length > 0 ? grpPapers : papers,
        grp.name
      );
      const sheetName = makeUniqueSheetName(`${sectionScope !== 'ALL' ? `Sec_${sectionScope}_` : ''}${grp.name}`);
      XLSX.utils.book_append_sheet(wb, ws, sheetName);
      exportedGroups.push(grp.name);
    });
  }

  const wsDetails = buildExamDetailsSheet(
    exam,
    classObj,
    `${sectionScope === 'ALL' ? 'All Sections' : `Section ${sectionScope}`} • Groups: ${exportedGroups.join(', ')}`
  );
  XLSX.utils.book_append_sheet(wb, wsDetails, 'Exam_Details');

  const safeExam = exam.name.replace(/[^a-zA-Z0-9]+/g, '_').replace(/^_|_$/g, '');
  const safeCls = classObj.name.replace(/[^a-zA-Z0-9]+/g, '_').replace(/^_|_$/g, '');
  const scopeTag = sectionScope === 'ALL' ? 'All_Secs' : `Sec_${sectionScope}`;
  const grpTag = targetGroup
    ? targetGroup.name.replace(/[^a-zA-Z0-9]+/g, '_').replace(/^_|_$/g, '')
    : 'Group_Wise';

  XLSX.writeFile(wb, `GIFS_${safeExam}_${safeCls}_${scopeTag}_${grpTag}_Template.xlsx`);
  return { exportedGroups };
}

function normalizeHeaderText(val: any): string {
  return String(val ?? '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ');
}

function normalizeSubjectHeader(val: any): string {
  return String(val ?? '')
    .replace(/\r?\n/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/\s*\(\s*(?:max|total|full)?\s*:?\s*\d+(?:\.\d+)?\s*\)\s*$/i, '')
    .replace(/\s*\(\s*max\s*:[^)]*\)\s*$/i, '')
    .replace(/\s*\/\s*\d+\s*$/i, '')
    .replace(/\s*\[[^\]]*\]\s*$/g, '')
    .replace(/\*+$/g, '')
    .trim()
    .toLowerCase();
}

function parseNumericMarksCell(raw: any): {
  value: number | null;
  status: 'Present' | 'Absent' | 'Leave' | 'Blank';
  rawText: string;
  invalid: boolean;
} {
  return classifyMarkInput(raw);
}

export function normalizeSectionCode(val: any): string {
  const raw = String(val ?? '').trim();
  if (!raw) return '';
  return raw
    .replace(/^section\s+/i, '')
    .replace(/^sec[\s._-]+/i, '')
    .trim()
    .toUpperCase();
}

function resolveSheetSectionCode(sheetName: string): string {
  const clean = sheetName.trim();
  const explicit = clean
    .toLowerCase()
    .match(/(?:^|[^a-z])(?:sec|section)[_ .-]?([a-z0-9]+)(?:[^a-z0-9]|$)/i);
  if (explicit) return explicit[1].trim().toUpperCase();
  const trailing = clean.match(/(?:^|[\s_-])([A-Za-z])(?:_marks|\s+marks)?$/i);
  if (trailing && /^(?:[a-z])$/i.test(trailing[1])) {
    return trailing[1].toUpperCase();
  }
  return '';
}

const CLASS_ALIAS_MAP: Record<string, string> = {
  '1': 'i', 'i': 'i', 'class 1': 'class i', 'class i': 'class i',
  '2': 'ii', 'ii': 'ii', 'class 2': 'class ii', 'class ii': 'class ii',
  '3': 'iii', 'iii': 'iii', 'class 3': 'class iii', 'class iii': 'class iii',
  '4': 'iv', 'iv': 'iv', 'class 4': 'class iv', 'class iv': 'class iv',
  '5': 'v', 'v': 'v', 'class 5': 'class v', 'class v': 'class v',
  '6': 'vi', 'vi': 'vi', 'class 6': 'class vi', 'class vi': 'class vi',
  '7': 'vii', 'vii': 'vii', 'class 7': 'class vii', 'class vii': 'class vii',
  '8': 'viii', 'viii': 'viii', 'class 8': 'class viii', 'class viii': 'class viii',
  '9': 'ix', 'ix': 'ix', 'class 9': 'class ix', 'class ix': 'class ix',
  '10': 'x', 'x': 'x', 'class 10': 'class x', 'class x': 'class x',
  '11': 'xi', 'xi': 'xi', 'class 11': 'class xi', 'class xi': 'class xi',
  '12': 'xii', 'xii': 'xii', 'class 12': 'class xii', 'class xii': 'class xii',
  'ecd 1': 'ecd i', 'ecd i': 'ecd i',
  'ecd 2': 'ecd ii', 'ecd ii': 'ecd ii',
  'ecd 3': 'ecd iii', 'ecd iii': 'ecd iii',
  'ecd 4': 'ecd iv', 'ecd iv': 'ecd iv',
  'ecd 5': 'ecd v', 'ecd v': 'ecd v',
  'ol1': 'o level 1', 'o-level 1': 'o level 1', 'o level 1': 'o level 1',
  'ol2': 'o level 2', 'o-level 2': 'o level 2', 'o level 2': 'o level 2',
};

function resolveClassFromText(raw: string, classes: ClassGrade[]): ClassGrade | undefined {
  const text = String(raw ?? '').replace(/\s+/g, ' ').trim().toLowerCase();
  if (!text) return undefined;
  const simplified = text
    .replace(/\s*\([^)]*\)/g, '')
    .replace(/\s*[-–—]\s*(?:sec(?:tion)?\s*)?[a-z]$/i, '')
    .trim();
  const mapped = CLASS_ALIAS_MAP[simplified] || CLASS_ALIAS_MAP[text] || simplified;
  return classes.find((c) => {
    const cName = c.name.replace(/\s+/g, ' ').trim().toLowerCase();
    const cSimple = cName.replace(/\s*\([^)]*\)/g, '').trim();
    const cMapped = CLASS_ALIAS_MAP[cSimple] || cSimple;
    return (
      c.id.toLowerCase() === text ||
      cName === text ||
      cSimple === simplified ||
      cSimple === mapped ||
      cMapped === mapped ||
      (simplified && cSimple === `class ${simplified}`)
    );
  });
}

function extractBannerHints(
  aoa: any[][],
  allClasses: ClassGrade[]
): { bannerClass?: ClassGrade; bannerSection?: string } {
  let bannerClass: ClassGrade | undefined;
  let bannerSection: string | undefined;

  for (let r = 0; r < Math.min(4, aoa.length); r++) {
    const line = (aoa[r] || []).map((c) => String(c ?? '')).join(' ');
    if (!line.trim()) continue;
    const clsMatch = line.match(/Class:\s*([^|]+)/i);
    if (clsMatch && !bannerClass) {
      bannerClass = resolveClassFromText(clsMatch[1], allClasses);
    }
    const scopeMatch = line.match(/Scope:\s*([^|]+)/i);
    if (scopeMatch && !bannerSection) {
      const rawScope = scopeMatch[1].trim();
      if (!/all\s+sections/i.test(rawScope)) {
        const norm = normalizeSectionCode(rawScope);
        if (norm && norm.length <= 4) {
          bannerSection = norm;
        }
      }
    }
  }
  return { bannerClass, bannerSection };
}

export interface ParseExamExcelOptions {
  allowedSections?: string[];
  allClasses?: ClassGrade[];
  targetExams?: Examination[];
  allStudentsFallback?: Student[];
  sourceFileName?: string;
}

export async function parseExamMarksExcelFile(
  file: File,
  exam: Examination,
  classId: string,
  sectionId: string,
  sectionStudents: Student[],
  canEditSubjectFn: (subjectName: string, classId: string, sectionId: string) => boolean,
  currentUser: User | null,
  options?: ParseExamExcelOptions
): Promise<ParsedExamWorkbookResult> {
  const buffer = await file.arrayBuffer();
  const workbook = XLSX.read(buffer, { type: 'array' });

  const candidateSheets = workbook.SheetNames.filter(
    (name) => !['exam_details', 'instructions', 'photo_guide'].includes(name.trim().toLowerCase())
  );

  if (candidateSheets.length === 0) {
    throw new Error(`The uploaded Excel file "${file.name}" has no readable worksheets.`);
  }

  const normalizedAllowed = (
    options?.allowedSections && options.allowedSections.length > 0
      ? options.allowedSections
      : [sectionId]
  )
    .map((s) => normalizeSectionCode(s))
    .filter(Boolean);

  const isAllSections =
    normalizeSectionCode(sectionId) === 'ALL' || normalizedAllowed.includes('ALL');
  const allowedSectionSet = new Set(normalizedAllowed.map((s) => s.toLowerCase()));

  const matchesAllowedSection = (name: string) => {
    if (isAllSections) return true;
    const sheetSec = resolveSheetSectionCode(name);
    if (sheetSec && allowedSectionSet.has(sheetSec.toLowerCase())) return true;
    const lower = name.toLowerCase();
    for (const secLower of allowedSectionSet) {
      if (
        lower.includes(`sec_${secLower}`) ||
        lower.includes(`section_${secLower}`) ||
        lower.includes(`sec ${secLower}`) ||
        lower.includes(`section ${secLower}`)
      ) {
        return true;
      }
    }
    return false;
  };

  const matchesUnselectedSection = (name: string) => {
    if (isAllSections) return false;
    const sheetSec = resolveSheetSectionCode(name);
    if (!sheetSec) return false;
    return !allowedSectionSet.has(sheetSec.toLowerCase());
  };

  // Pick all sheets matching selected section(s) OR group/untagged sheets without an unselected section tag
  const matchingSecSheets = isAllSections
    ? candidateSheets
    : candidateSheets.filter(matchesAllowedSection);
  const untaggedSheets = isAllSections
    ? []
    : candidateSheets.filter((s) => !matchesAllowedSection(s) && !matchesUnselectedSection(s));
  const combinedSecSheets =
    matchingSecSheets.length > 0
      ? Array.from(new Set([...matchingSecSheets, ...untaggedSheets]))
      : candidateSheets.filter((s) => !matchesUnselectedSection(s));
  const finalSheets = combinedSecSheets.length > 0 ? combinedSecSheets : candidateSheets;

  const allTargetExams =
    options?.targetExams && options.targetExams.length > 0 ? options.targetExams : [exam];
  const allClasses = options?.allClasses || [];
  const lookupStudentsPool =
    options?.allStudentsFallback && options.allStudentsFallback.length > 0
      ? options.allStudentsFallback
      : sectionStudents;

  // Collect all distinct subject names across targetExams while preserving primary order
  const paperMapByLower = new Map<string, { subjectName: string; totalMarks: number }>();
  const orderedAllSubjectNames: string[] = [];
  allTargetExams.forEach((ex) => {
    (ex.subjects || []).forEach((p) => {
      const key = p.subjectName.trim().toLowerCase();
      if (!paperMapByLower.has(key)) {
        paperMapByLower.set(key, { subjectName: p.subjectName, totalMarks: p.totalMarks });
        orderedAllSubjectNames.push(p.subjectName);
      }
    });
  });

  const matchedSubjectSet = new Set<string>();
  const lockedSubjectSet = new Set<string>();
  const parsedRows: ParsedExamStudentRow[] = [];
  const recordsToSave: Omit<StudentMarkRecord, 'id'>[] = [];
  const today = new Date().toISOString().split('T')[0];

  const resolveExamForStudent = (
    std: Student | null,
    fallbackClassId: string,
    fallbackSecId: string
  ): Examination => {
    const cid = std?.classId || fallbackClassId;
    const sid = normalizeSectionCode(std?.sectionId || fallbackSecId);
    return (
      allTargetExams.find(
        (ex) => ex.classId === cid && normalizeSectionCode(ex.sectionId) === sid
      ) ||
      allTargetExams.find((ex) => ex.classId === cid && ex.sectionId === 'ALL') ||
      allTargetExams.find((ex) => ex.classId === cid) ||
      exam
    );
  };

  for (const sheetName of finalSheets) {
    const sheet = workbook.Sheets[sheetName];
    const aoa = XLSX.utils.sheet_to_json<any[]>(sheet, { header: 1, defval: '' });

    let headerRowIdx = -1;
    for (let r = 0; r < Math.min(15, aoa.length); r++) {
      const row = aoa[r] || [];
      const normed = row.map(normalizeHeaderText);
      const hasStudentKey =
        normed.some((h) => h.includes('roll')) ||
        normed.some((h) => h.includes('admission') || h.includes('gr #') || h.includes('gr no')) ||
        normed.some((h) => h.includes('student name'));
      if (hasStudentKey) {
        headerRowIdx = r;
        break;
      }
    }

    if (headerRowIdx === -1) {
      if (finalSheets.length === 1 && !options?.sourceFileName) {
        throw new Error(
          `Could not find student header row (Roll No, Admission No, Student Name) in sheet "${sheetName}". Please use the downloaded Exam Marks Template.`
        );
      }
      continue;
    }

    const { bannerClass, bannerSection } = extractBannerHints(aoa, allClasses);
    const sheetSectionHint = resolveSheetSectionCode(sheetName) || bannerSection || '';
    const headerRow = aoa[headerRowIdx] || [];
    const normHeaders = headerRow.map(normalizeHeaderText);

    const rollColIdx = normHeaders.findIndex(
      (h) => h === 'roll no' || h === 'roll #' || h === 'roll number' || h === 'roll'
    );
    const admColIdx = normHeaders.findIndex(
      (h) => h.includes('admission') || h.includes('gr #') || h.includes('gr no') || h === 'gr'
    );
    const nameColIdx = normHeaders.findIndex(
      (h) => h === 'student name' || h === 'name' || h === 'student full name'
    );
    const classColIdx = normHeaders.findIndex(
      (h) => h === 'class' || h === 'class name' || h === 'grade'
    );
    const sectionColIdx = normHeaders.findIndex((h) => h === 'section' || h === 'sec');

    const subjectColMap = new Map<string, number>();
    const normalizedHeaderCells = headerRow.map((cell) => normalizeSubjectHeader(cell));
    orderedAllSubjectNames.forEach((subjName) => {
      const targetSubj = subjName.replace(/\s+/g, ' ').trim().toLowerCase();
      const colIdx = normalizedHeaderCells.findIndex((cellNorm) => cellNorm === targetSubj);
      if (colIdx !== -1) {
        subjectColMap.set(subjName, colIdx);
        matchedSubjectSet.add(subjName);
      }
    });

    if (subjectColMap.size === 0) {
      continue;
    }

    for (let r = headerRowIdx + 1; r < aoa.length; r++) {
      const row = aoa[r] || [];
      const excelRollNo = rollColIdx !== -1 ? String(row[rollColIdx] ?? '').trim() : '';
      const excelAdmissionNo = admColIdx !== -1 ? String(row[admColIdx] ?? '').trim() : '';
      const excelName = nameColIdx !== -1 ? String(row[nameColIdx] ?? '').replace(/\s+/g, ' ').trim() : '';
      const rawExcelClass = classColIdx !== -1 ? String(row[classColIdx] ?? '').trim() : '';
      const rawExcelSection = sectionColIdx !== -1 ? String(row[sectionColIdx] ?? '').trim() : '';

      if (!excelRollNo && !excelAdmissionNo && !excelName) continue;
      if (excelAdmissionNo === 'SAMPLE-NO-STUDENTS') continue;

      const resolvedRowClass =
        (rawExcelClass ? resolveClassFromText(rawExcelClass, allClasses) : undefined) || bannerClass;
      const resolvedRowSec =
        normalizeSectionCode(rawExcelSection) || sheetSectionHint || (isAllSections ? '' : normalizeSectionCode(sectionId));

      if (!isAllSections && resolvedRowSec && !allowedSectionSet.has(resolvedRowSec.toLowerCase())) {
        continue;
      }

      // Narrow pool by row class & normalized section when using Roll # or Name to avoid Roll #01 collision across sections
      const narrowedPool = lookupStudentsPool.filter((s) => {
        if (resolvedRowClass && s.classId !== resolvedRowClass.id) return false;
        if (resolvedRowSec && normalizeSectionCode(s.sectionId) !== resolvedRowSec) return false;
        return true;
      });
      const classOnlyPool = resolvedRowClass
        ? lookupStudentsPool.filter((s) => s.classId === resolvedRowClass.id)
        : lookupStudentsPool;
      const fallbackPool = narrowedPool.length > 0 ? narrowedPool : classOnlyPool;

      const errors: string[] = [];
      const warnings: string[] = [];

      const cleanAdm = excelAdmissionNo.trim().toLowerCase();
      const strippedAdm = cleanAdm.replace(/^0+/, '') || cleanAdm;
      const cleanRoll = excelRollNo.replace(/\.0+$/, '').replace(/^0+/, '') || excelRollNo;
      const cleanName = excelName.toLowerCase();

      const findByAdm = (pool: Student[]) =>
        cleanAdm
          ? pool.find((s) => {
              const sa = s.admissionNo.trim().toLowerCase();
              return sa === cleanAdm || (sa.replace(/^0+/, '') || sa) === strippedAdm;
            })
          : undefined;

      const matchedStudent =
        (narrowedPool.length > 0 ? findByAdm(narrowedPool) : undefined) ||
        findByAdm(sectionStudents) ||
        findByAdm(lookupStudentsPool) ||
        (excelRollNo
          ? fallbackPool.find((s) => {
              const sr = s.rollNo.trim().replace(/\.0+$/, '');
              return (
                sr.toLowerCase() === excelRollNo.toLowerCase() ||
                (sr.replace(/^0+/, '') || sr) === cleanRoll
              );
            })
          : undefined) ||
        (cleanName
          ? fallbackPool.find((s) => s.name.replace(/\s+/g, ' ').trim().toLowerCase() === cleanName)
          : undefined) ||
        null;

      if (!matchedStudent) {
        const scopeLabel = [rawExcelClass || resolvedRowClass?.name, resolvedRowSec ? `Sec ${resolvedRowSec}` : '']
          .filter(Boolean)
          .join(' ');
        errors.push(
          `Student "${excelName || excelRollNo || excelAdmissionNo}"${scopeLabel ? ` (${scopeLabel})` : ''} not found in student records`
        );
      }

      const studentClassId = matchedStudent?.classId || resolvedRowClass?.id || classId;
      const studentSectionId = normalizeSectionCode(matchedStudent?.sectionId) || resolvedRowSec || normalizeSectionCode(sectionId);
      const studentExam = resolveExamForStudent(matchedStudent, studentClassId, studentSectionId);
      const studentPapers = studentExam.subjects || [];
      const passingPct = studentExam.passingPercentage ?? 60;
      const studentExamGrandTotal =
        studentExam.totalExamMarks ??
        studentPapers.reduce((sum, p) => sum + (Number(p.totalMarks) || 0), 0);

      const cells: Record<string, ParsedExamSubjectCell> = {};
      let totalObtained = 0;
      let totalMaxEntered = 0;
      let enteredSubjectsCount = 0;

      studentPapers.forEach((paper) => {
        const colIdx =
          subjectColMap.get(paper.subjectName) ??
          Array.from(subjectColMap.entries()).find(
            ([k]) => k.toLowerCase() === paper.subjectName.toLowerCase()
          )?.[1];
        const allowed = canEditSubjectFn(paper.subjectName, studentClassId, studentSectionId);
        if (colIdx !== undefined && !allowed) {
          lockedSubjectSet.add(paper.subjectName);
        }
        if (colIdx === undefined) return;

        const enrolled = matchedStudent
          ? isStudentEnrolledInPaper(studentExam, matchedStudent, paper.subjectName)
          : true;

        const parsedVal = parseNumericMarksCell(row[colIdx]);
        let cellError: string | undefined;

        if (!enrolled && parsedVal.status === 'Blank' && !parsedVal.invalid) {
          cells[paper.subjectName] = {
            subjectName: paper.subjectName,
            totalMarks: paper.totalMarks,
            obtainedMarks: null,
            rawInput: 'N/A',
            percentage: null,
            grade: 'N/A',
            allowed,
            notEnrolled: true,
          };
          return;
        }

        if (parsedVal.invalid) {
          cellError = `${paper.subjectName}: "${parsedVal.rawText}" is not valid (use marks, AB/Absent, or L/Leave)`;
          errors.push(cellError);
        } else if (parsedVal.status === 'Present' && parsedVal.value !== null) {
          if (parsedVal.value < 0 || parsedVal.value > paper.totalMarks) {
            cellError = `${paper.subjectName}: ${parsedVal.value} exceeds Max Marks (${paper.totalMarks})`;
            errors.push(cellError);
          }
        }

        if (parsedVal.status === 'Leave' && !cellError) {
          cells[paper.subjectName] = {
            subjectName: paper.subjectName,
            totalMarks: paper.totalMarks,
            obtainedMarks: null,
            rawInput: parsedVal.rawText,
            percentage: null,
            grade: 'Leave',
            attendanceStatus: 'Leave',
            allowed,
            notEnrolled: !enrolled,
          };
          if (allowed) {
            enteredSubjectsCount++;
          } else {
            warnings.push(`${paper.subjectName} skipped (not assigned to your account)`);
          }
          return;
        }

        if (parsedVal.status === 'Absent' && !cellError) {
          cells[paper.subjectName] = {
            subjectName: paper.subjectName,
            totalMarks: paper.totalMarks,
            obtainedMarks: 0,
            rawInput: parsedVal.rawText,
            percentage: 0,
            grade: 'Absent',
            attendanceStatus: 'Absent',
            allowed,
            notEnrolled: !enrolled,
          };
          if (allowed) {
            totalObtained += 0;
            totalMaxEntered += paper.totalMarks;
            enteredSubjectsCount++;
          } else {
            warnings.push(`${paper.subjectName} skipped (not assigned to your account)`);
          }
          return;
        }

        const pct =
          parsedVal.value !== null && !cellError
            ? calculateExactPercentage(parsedVal.value, paper.totalMarks)
            : null;
        const gradeInfo = calculateExamGradeInfo(pct, passingPct);

        cells[paper.subjectName] = {
          subjectName: paper.subjectName,
          totalMarks: paper.totalMarks,
          obtainedMarks: cellError ? null : parsedVal.value,
          rawInput: parsedVal.rawText,
          percentage: pct,
          grade: gradeInfo.grade,
          attendanceStatus: parsedVal.status === 'Present' ? 'Present' : undefined,
          allowed,
          notEnrolled: !enrolled,
          error: cellError,
        };

        if (parsedVal.value !== null && !cellError) {
          if (allowed) {
            totalObtained += parsedVal.value;
            totalMaxEntered += paper.totalMarks;
            enteredSubjectsCount++;
          } else {
            warnings.push(`${paper.subjectName} skipped (not assigned to your account)`);
          }
        }
      });

      const overallPct =
        totalMaxEntered > 0 ? calculateExactPercentage(totalObtained, totalMaxEntered) : null;
      const overallInfo = calculateExamGradeInfo(overallPct, passingPct);
      const hasOnlyLeave =
        overallPct === null &&
        Object.values(cells).some((c) => c.attendanceStatus === 'Leave');
      const isValid = errors.length === 0 && Boolean(matchedStudent);

      // Save all valid subject cells whenever the student matched (even if 1 other cell had an error)
      if (matchedStudent) {
        studentPapers.forEach((paper) => {
          const cell = cells[paper.subjectName];
          if (!cell || !cell.allowed || cell.error) return;
          if (cell.attendanceStatus !== 'Leave' && cell.obtainedMarks === null) return;

          const isLeave = cell.attendanceStatus === 'Leave';
          const isAbsent = cell.attendanceStatus === 'Absent';
          const isLow = !isLeave && cell.percentage !== null && cell.percentage < passingPct;
          recordsToSave.push({
            examinationId: studentExam.id,
            examName: studentExam.name,
            examCategory: studentExam.category,
            studentId: matchedStudent.id,
            studentName: matchedStudent.name,
            rollNo: matchedStudent.rollNo,
            classId: matchedStudent.classId,
            sectionId: normalizeSectionCode(matchedStudent.sectionId) || studentSectionId,
            subjectName: paper.subjectName,
            totalMarks: paper.totalMarks,
            obtainedMarks: isLeave ? null : cell.obtainedMarks,
            percentage: isLeave ? null : cell.percentage,
            grade: isLeave ? 'Leave' : isAbsent ? 'Absent' : cell.grade,
            attendanceStatus: cell.attendanceStatus || 'Present',
            remarks: isLeave
              ? 'On Leave (Excluded from total & percentage).'
              : isAbsent
              ? 'Absent in paper (Counted as 0 in total & percentage).'
              : isLow
              ? `Obtained below ${passingPct}%. Needs academic support.`
              : 'Satisfactory result.',
            teacherId: currentUser?.id || 'staff',
            teacherName: currentUser?.name || 'Authorized Staff',
            date: today,
          });
        });
      }

      const studentEnrolledMax = matchedStudent
        ? getStudentEnrolledPapers(studentExam, matchedStudent).reduce((s, p) => {
            if (cells[p.subjectName]?.attendanceStatus === 'Leave') return s;
            return s + p.totalMarks;
          }, 0)
        : studentExamGrandTotal;

      parsedRows.push({
        rowNumber: r + 1,
        sourceFileName: options?.sourceFileName || file.name,
        sheetName,
        excelClass: matchedStudent?.className || rawExcelClass || resolvedRowClass?.name || '',
        excelSection: matchedStudent?.sectionId || resolvedRowSec || '',
        examName: studentExam.name,
        matchedStudent,
        excelRollNo,
        excelAdmissionNo,
        excelName,
        cells,
        totalObtained: Math.round(totalObtained * 100) / 100,
        totalMaxEntered,
        examGrandTotal: studentEnrolledMax,
        overallPct,
        overallGrade: hasOnlyLeave ? 'Leave' : overallInfo.grade,
        overallResult: overallInfo.result,
        enteredSubjectsCount,
        errors,
        warnings,
        isValid,
      });
    }
  }

  const matchedSubjectNames = orderedAllSubjectNames.filter((n) => matchedSubjectSet.has(n));
  const missingSubjectColumns = orderedAllSubjectNames.filter((n) => !matchedSubjectSet.has(n));
  const lockedSubjectColumns = Array.from(lockedSubjectSet);

  if (matchedSubjectNames.length === 0) {
    throw new Error(
      `None of the selected exam's subjects (${orderedAllSubjectNames.join(', ')}) were found in "${file.name}" (${finalSheets.join(', ')}).`
    );
  }

  if (parsedRows.length === 0) {
    throw new Error(`No student rows found in "${file.name}" (${finalSheets.join(', ')}).`);
  }

  return {
    sheetUsed: finalSheets.join(', '),
    filesProcessed: 1,
    matchedSubjectNames,
    missingSubjectColumns,
    lockedSubjectColumns,
    rows: parsedRows,
    recordsToSave,
    validStudentsCount: parsedRows.filter((r) => Boolean(r.matchedStudent) && r.enteredSubjectsCount > 0).length,
    errorRowsCount: parsedRows.filter((r) => r.errors.length > 0).length,
  };
}

export async function parseMultipleExamMarksFiles(
  files: File[],
  targetExams: Examination[],
  allClasses: ClassGrade[],
  scopedStudents: Student[],
  selectedSections: string[],
  canEditSubjectFn: (subjectName: string, classId: string, sectionId: string) => boolean,
  currentUser: User | null,
  allStudentsFallback?: Student[]
): Promise<ParsedExamWorkbookResult> {
  if (files.length === 0) {
    throw new Error('Please select at least one filled Excel (.xlsx) file.');
  }
  if (targetExams.length === 0) {
    throw new Error('No configured examination found for the selected classes and sections.');
  }

  const primaryExam = targetExams[0];
  const allSheetsUsed: string[] = [];
  const matchedSubjectSet = new Set<string>();
  const missingSubjectSet = new Set<string>();
  const lockedSubjectSet = new Set<string>();
  const combinedRows: ParsedExamStudentRow[] = [];
  const dedupedRecordsMap = new Map<string, Omit<StudentMarkRecord, 'id'>>();
  const fileErrors: string[] = [];

  for (const file of files) {
    try {
      const res = await parseExamMarksExcelFile(
        file,
        primaryExam,
        primaryExam.classId,
        selectedSections.length === 1 ? selectedSections[0] : 'ALL',
        scopedStudents,
        canEditSubjectFn,
        currentUser,
        {
          allowedSections: selectedSections.length > 0 ? selectedSections : ['ALL'],
          allClasses,
          targetExams,
          allStudentsFallback,
          sourceFileName: file.name,
        }
      );

      allSheetsUsed.push(files.length > 1 ? `${file.name} [${res.sheetUsed}]` : res.sheetUsed);
      res.matchedSubjectNames.forEach((s) => matchedSubjectSet.add(s));
      res.missingSubjectColumns.forEach((s) => missingSubjectSet.add(s));
      res.lockedSubjectColumns.forEach((s) => lockedSubjectSet.add(s));
      combinedRows.push(...res.rows);
      res.recordsToSave.forEach((rec) => {
        const key = `${rec.examinationId}::${rec.studentId}::${rec.subjectName.trim().toLowerCase()}`;
        dedupedRecordsMap.set(key, rec);
      });
    } catch (err: any) {
      fileErrors.push(`${file.name}: ${err?.message || 'Failed to parse file'}`);
    }
  }

  if (combinedRows.length === 0) {
    throw new Error(fileErrors[0] || 'No readable student marks found in the uploaded file(s).');
  }

  // Surface any error rows at the top of the preview so nothing is hidden at the bottom
  combinedRows.sort((a, b) => (b.errors.length > 0 ? 1 : 0) - (a.errors.length > 0 ? 1 : 0));

  const recordsToSave = Array.from(dedupedRecordsMap.values());
  const matchedSubjectNames = Array.from(matchedSubjectSet);
  const missingSubjectColumns = Array.from(missingSubjectSet).filter((s) => !matchedSubjectSet.has(s));

  const classSectionCounts = new Map<string, number>();
  combinedRows.forEach((r) => {
    if (r.matchedStudent && r.enteredSubjectsCount > 0) {
      const lbl = `${r.matchedStudent.className} - Sec ${normalizeSectionCode(r.matchedStudent.sectionId) || r.matchedStudent.sectionId}`;
      classSectionCounts.set(lbl, (classSectionCounts.get(lbl) || 0) + 1);
    }
  });
  const scopeSummary = Array.from(classSectionCounts.entries())
    .map(([lbl, cnt]) => `${lbl} (${cnt})`)
    .join(', ');

  return {
    sheetUsed: allSheetsUsed.join(' • '),
    filesProcessed: files.length,
    matchedSubjectNames,
    missingSubjectColumns,
    lockedSubjectColumns: Array.from(lockedSubjectSet),
    rows: combinedRows,
    recordsToSave,
    validStudentsCount: combinedRows.filter((r) => Boolean(r.matchedStudent) && r.enteredSubjectsCount > 0).length,
    errorRowsCount: combinedRows.filter((r) => r.errors.length > 0).length,
    scopeSummary: fileErrors.length > 0 ? `${scopeSummary} | Warnings: ${fileErrors.join('; ')}` : scopeSummary,
  };
}
