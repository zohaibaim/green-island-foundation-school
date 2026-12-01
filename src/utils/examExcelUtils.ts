import * as XLSX from 'xlsx';
import { ClassGrade, Examination, Student, StudentMarkRecord, User } from '../types';

export interface ParsedExamSubjectCell {
  subjectName: string;
  totalMarks: number;
  obtainedMarks: number | null;
  rawInput: string;
  percentage: number | null;
  grade: string;
  allowed: boolean;
  error?: string;
}

export interface ParsedExamStudentRow {
  rowNumber: number;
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
  matchedSubjectNames: string[];
  missingSubjectColumns: string[];
  lockedSubjectColumns: string[];
  rows: ParsedExamStudentRow[];
  recordsToSave: Omit<StudentMarkRecord, 'id'>[];
  validStudentsCount: number;
  errorRowsCount: number;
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
  sectionId: string,
  sectionStudents: Student[],
  existingMarks: StudentMarkRecord[]
): XLSX.WorkSheet {
  const papers = exam.subjects || [];
  const passingPct = exam.passingPercentage ?? 60;
  const grandTotal =
    exam.totalExamMarks ?? papers.reduce((sum, p) => sum + (Number(p.totalMarks) || 0), 0);

  const sortedStudents = sortStudentsByRoll(sectionStudents);

  const headers = [
    'Roll No',
    'Admission No (GR #)',
    'Student Name',
    "Father's Name",
    'Class',
    'Section',
    'Exam Name',
    ...papers.map((p) => `${p.subjectName} (Max: ${p.totalMarks})`),
    'Total Obtained',
    'Exam Total Marks',
    'Percentage (%)',
    'Grade',
    'Result',
  ];

  const aoa: any[][] = [
    ['GREEN ISLAND FOUNDATION SCHOOL — CLASS & SECTION EXAM MARKS TEMPLATE'],
    [
      `Exam: ${exam.name} | Term: ${exam.category} | Date: ${exam.date} | Class: ${classObj.name} | Section: Section ${sectionId} | Passing %: ${passingPct}% | Grand Total: ${grandTotal}`,
    ],
    [
      'Instructions: Enter obtained marks (numbers only, 0 to Max Marks) in each subject column. Total Obtained, Percentage (%), Grade & Result calculate automatically.',
    ],
    headers,
  ];

  const firstSubjColIdx = 7;
  const lastSubjColIdx = 7 + Math.max(0, papers.length - 1);
  const totalObtColIdx = 7 + papers.length;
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
            name: 'No active students in this section yet',
            fatherName: '-',
            className: classObj.name,
            sectionName: `Section ${sectionId}`,
          } as Student,
        ];

  rowsToPopulate.forEach((std, idx) => {
    const excelRow = 5 + idx; // 1-indexed Excel row number
    const isSample = std.id === '__sample__';

    let existingTotalObt = 0;
    let hasAnyExisting = false;

    const subjectCells = papers.map((paper) => {
      if (isSample) return '';
      const found = existingMarks.find(
        (m) =>
          m.examinationId === exam.id &&
          m.studentId === std.id &&
          m.subjectName.toLowerCase() === paper.subjectName.toLowerCase()
      );
      if (found && found.obtainedMarks !== null && !isNaN(Number(found.obtainedMarks))) {
        const val = Number(found.obtainedMarks);
        existingTotalObt += val;
        hasAnyExisting = true;
        return val;
      }
      return '';
    });

    const subjRange =
      papers.length > 0 ? `${firstSubjCol}${excelRow}:${lastSubjCol}${excelRow}` : '';
    const existingPct =
      hasAnyExisting && grandTotal > 0 ? Math.round((existingTotalObt / grandTotal) * 1000) / 10 : null;
    const existingGradeInfo = calculateExamGradeInfo(existingPct, passingPct);

    const totalObtCell =
      papers.length > 0
        ? {
            t: hasAnyExisting ? 'n' : 's',
            f: `IF(COUNT(${subjRange})>0,SUM(${subjRange}),"")`,
            v: hasAnyExisting ? existingTotalObt : '',
          }
        : 0;

    const pctCell = {
      t: hasAnyExisting && existingPct !== null ? 'n' : 's',
      f: `IF(${totalObtCol}${excelRow}="","",ROUND(${totalObtCol}${excelRow}/${examMaxCol}${excelRow}*100,1))`,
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

    aoa.push([
      std.rollNo,
      std.admissionNo,
      std.name,
      std.fatherName,
      classObj.name,
      `Section ${sectionId}`,
      exam.name,
      ...subjectCells,
      totalObtCell,
      grandTotal,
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
    { wch: 12 }, // Class
    { wch: 12 }, // Section
    { wch: 22 }, // Exam Name
    ...papers.map((p) => ({ wch: Math.max(16, p.subjectName.length + 12) })),
    { wch: 15 }, // Total Obtained
    { wch: 16 }, // Exam Total Marks
    { wch: 15 }, // Percentage
    { wch: 12 }, // Grade
    { wch: 11 }, // Result
  ];

  // Merge top info banners cleanly across table width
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
  const sectionStudents = allStudents.filter(
    (s) => s.classId === classObj.id && s.sectionId === sectionId && s.status === 'Active'
  );

  const wb = XLSX.utils.book_new();
  const sheetName = `Sec_${sectionId}_Marks`.slice(0, 31);
  const wsMain = buildSectionMarksSheet(exam, classObj, sectionId, sectionStudents, existingMarks);
  const wsDetails = buildExamDetailsSheet(exam, classObj, `Section ${sectionId}`);

  XLSX.utils.book_append_sheet(wb, wsMain, sheetName);
  XLSX.utils.book_append_sheet(wb, wsDetails, 'Exam_Details');

  const safeExam = exam.name.replace(/[^a-zA-Z0-9]+/g, '_').replace(/^_|_$/g, '');
  const safeCls = classObj.name.replace(/[^a-zA-Z0-9]+/g, '_').replace(/^_|_$/g, '');
  XLSX.writeFile(wb, `GIFS_${safeExam}_${safeCls}_Sec_${sectionId}_Marks_Template.xlsx`);
}

export function exportExamAllSectionsWorkbook(
  exam: Examination,
  classObj: ClassGrade,
  allStudents: Student[],
  existingMarks: StudentMarkRecord[]
): { exportedSections: string[] } {
  const sectionsToInclude =
    exam.sectionId && exam.sectionId !== 'ALL'
      ? [exam.sectionId]
      : classObj.sections.filter((sec) =>
          allStudents.some((s) => s.classId === classObj.id && s.sectionId === sec && s.status === 'Active')
        );

  const finalSections =
    sectionsToInclude.length > 0
      ? sectionsToInclude
      : exam.sectionId && exam.sectionId !== 'ALL'
      ? [exam.sectionId]
      : [classObj.sections[0] || 'A'];

  const wb = XLSX.utils.book_new();

  finalSections.forEach((sec) => {
    const secStudents = allStudents.filter(
      (s) => s.classId === classObj.id && s.sectionId === sec && s.status === 'Active'
    );
    const ws = buildSectionMarksSheet(exam, classObj, sec, secStudents, existingMarks);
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

function normalizeHeaderText(val: any): string {
  return String(val ?? '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ');
}

function normalizeSubjectHeader(val: any): string {
  return String(val ?? '')
    .trim()
    .replace(/\s*\(\s*max\s*:[^)]*\)\s*$/i, '')
    .replace(/\s*\/\s*\d+\s*$/i, '')
    .replace(/\s*\[[^\]]*\]\s*$/g, '')
    .trim()
    .toLowerCase();
}

function parseNumericMarksCell(raw: any): { value: number | null; rawText: string; invalid: boolean } {
  if (raw === undefined || raw === null) {
    return { value: null, rawText: '', invalid: false };
  }
  if (typeof raw === 'number') {
    if (isNaN(raw)) return { value: null, rawText: '', invalid: true };
    return { value: Math.round(raw * 100) / 100, rawText: String(raw), invalid: false };
  }
  const text = String(raw).trim();
  if (
    text === '' ||
    text === '-' ||
    text.toLowerCase() === 'n/a' ||
    text.toLowerCase() === 'ab' ||
    text.toLowerCase() === 'absent'
  ) {
    return { value: null, rawText: text, invalid: false };
  }
  // Support "42/50" or "42/50 (84%)" format gracefully
  const slashMatch = text.match(/^(-?\d+(?:\.\d+)?)\s*\//);
  const candidate = slashMatch ? slashMatch[1] : text;
  const num = Number(candidate);
  if (isNaN(num) || candidate === '') {
    return { value: null, rawText: text, invalid: true };
  }
  return { value: Math.round(num * 100) / 100, rawText: text, invalid: false };
}

export async function parseExamMarksExcelFile(
  file: File,
  exam: Examination,
  classId: string,
  sectionId: string,
  sectionStudents: Student[],
  canEditSubjectFn: (subjectName: string, classId: string, sectionId: string) => boolean,
  currentUser: User | null
): Promise<ParsedExamWorkbookResult> {
  const buffer = await file.arrayBuffer();
  const workbook = XLSX.read(buffer, { type: 'array' });

  const candidateSheets = workbook.SheetNames.filter(
    (name) => !['exam_details', 'instructions', 'photo_guide'].includes(name.trim().toLowerCase())
  );

  // Prefer a sheet whose name matches the selected Section (e.g. "Section_B_Marks" or "Sec_B_Marks")
  const secLower = sectionId.trim().toLowerCase();
  const preferredSheet =
    candidateSheets.find((name) => {
      const lower = name.toLowerCase();
      return (
        lower.includes(`sec_${secLower}`) ||
        lower.includes(`section_${secLower}`) ||
        lower.includes(`sec ${secLower}`) ||
        lower.includes(`section ${secLower}`)
      );
    }) ||
    candidateSheets[0] ||
    workbook.SheetNames[0];

  if (!preferredSheet) {
    throw new Error('The uploaded Excel file has no readable worksheets.');
  }

  const sheet = workbook.Sheets[preferredSheet];
  const aoa = XLSX.utils.sheet_to_json<any[]>(sheet, { header: 1, defval: '' });

  // Locate header row within first 15 rows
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
    throw new Error(
      `Could not find student header row (Roll No, Admission No, Student Name) in sheet "${preferredSheet}". Please use the downloaded Exam Marks Template.`
    );
  }

  const headerRow = aoa[headerRowIdx] || [];
  const normHeaders = headerRow.map(normalizeHeaderText);

  const rollColIdx = normHeaders.findIndex((h) => h === 'roll no' || h === 'roll #' || h === 'roll number' || h === 'roll');
  const admColIdx = normHeaders.findIndex(
    (h) => h.includes('admission') || h.includes('gr #') || h.includes('gr no') || h === 'gr'
  );
  const nameColIdx = normHeaders.findIndex((h) => h === 'student name' || h === 'name' || h === 'student full name');

  const papers = exam.subjects || [];
  const passingPct = exam.passingPercentage ?? 60;
  const grandTotal =
    exam.totalExamMarks ?? papers.reduce((sum, p) => sum + (Number(p.totalMarks) || 0), 0);

  // Map each exam subject to its column index in Excel
  const subjectColMap = new Map<string, number>();
  const matchedSubjectNames: string[] = [];
  const missingSubjectColumns: string[] = [];
  const lockedSubjectColumns: string[] = [];

  papers.forEach((paper) => {
    const targetSubj = paper.subjectName.trim().toLowerCase();
    const colIdx = headerRow.findIndex((cell) => normalizeSubjectHeader(cell) === targetSubj);
    if (colIdx !== -1) {
      subjectColMap.set(paper.subjectName, colIdx);
      matchedSubjectNames.push(paper.subjectName);
      if (!canEditSubjectFn(paper.subjectName, classId, sectionId)) {
        lockedSubjectColumns.push(paper.subjectName);
      }
    } else {
      missingSubjectColumns.push(paper.subjectName);
    }
  });

  if (matchedSubjectNames.length === 0) {
    throw new Error(
      `None of this exam's allowed subjects (${papers.map((p) => p.subjectName).join(', ')}) were found as columns in "${preferredSheet}".`
    );
  }

  const parsedRows: ParsedExamStudentRow[] = [];
  const recordsToSave: Omit<StudentMarkRecord, 'id'>[] = [];
  const today = new Date().toISOString().split('T')[0];

  for (let r = headerRowIdx + 1; r < aoa.length; r++) {
    const row = aoa[r] || [];
    const excelRollNo = rollColIdx !== -1 ? String(row[rollColIdx] ?? '').trim() : '';
    const excelAdmissionNo = admColIdx !== -1 ? String(row[admColIdx] ?? '').trim() : '';
    const excelName = nameColIdx !== -1 ? String(row[nameColIdx] ?? '').trim() : '';

    // Skip empty trailing rows or empty template placeholder row
    if (!excelRollNo && !excelAdmissionNo && !excelName) continue;
    if (excelAdmissionNo === 'SAMPLE-NO-STUDENTS') continue;

    const errors: string[] = [];
    const warnings: string[] = [];

    // Match student inside target class + section
    const cleanRoll = excelRollNo.replace(/^0+/, '') || excelRollNo;
    const matchedStudent =
      (excelAdmissionNo
        ? sectionStudents.find(
            (s) => s.admissionNo.trim().toLowerCase() === excelAdmissionNo.toLowerCase()
          )
        : undefined) ||
      (excelRollNo
        ? sectionStudents.find((s) => {
            const sr = s.rollNo.trim();
            return sr.toLowerCase() === excelRollNo.toLowerCase() || (sr.replace(/^0+/, '') || sr) === cleanRoll;
          })
        : undefined) ||
      (excelName
        ? sectionStudents.find((s) => s.name.trim().toLowerCase() === excelName.toLowerCase())
        : undefined) ||
      null;

    if (!matchedStudent) {
      errors.push(`Student "${excelName || excelRollNo || excelAdmissionNo}" not found in selected Class & Section`);
    }

    const cells: Record<string, ParsedExamSubjectCell> = {};
    let totalObtained = 0;
    let totalMaxEntered = 0;
    let enteredSubjectsCount = 0;

    papers.forEach((paper) => {
      const colIdx = subjectColMap.get(paper.subjectName);
      const allowed = canEditSubjectFn(paper.subjectName, classId, sectionId);
      if (colIdx === undefined) return;

      const parsedVal = parseNumericMarksCell(row[colIdx]);
      let cellError: string | undefined;

      if (parsedVal.invalid) {
        cellError = `${paper.subjectName}: "${parsedVal.rawText}" is not a valid number`;
        errors.push(cellError);
      } else if (parsedVal.value !== null) {
        if (parsedVal.value < 0 || parsedVal.value > paper.totalMarks) {
          cellError = `${paper.subjectName}: ${parsedVal.value} exceeds Max Marks (${paper.totalMarks})`;
          errors.push(cellError);
        }
      }

      const pct =
        parsedVal.value !== null && !cellError
          ? Math.round((parsedVal.value / paper.totalMarks) * 100)
          : null;
      const gradeInfo = calculateExamGradeInfo(pct, passingPct);

      cells[paper.subjectName] = {
        subjectName: paper.subjectName,
        totalMarks: paper.totalMarks,
        obtainedMarks: cellError ? null : parsedVal.value,
        rawInput: parsedVal.rawText,
        percentage: pct,
        grade: gradeInfo.grade,
        allowed,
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
      totalMaxEntered > 0 ? Math.round((totalObtained / totalMaxEntered) * 100) : null;
    const overallInfo = calculateExamGradeInfo(overallPct, passingPct);
    const isValid = errors.length === 0 && Boolean(matchedStudent);

    if (isValid && matchedStudent) {
      papers.forEach((paper) => {
        const cell = cells[paper.subjectName];
        if (!cell || !cell.allowed || cell.obtainedMarks === null) return;
        const isLow = cell.percentage !== null && cell.percentage < passingPct;
        recordsToSave.push({
          examinationId: exam.id,
          studentId: matchedStudent.id,
          studentName: matchedStudent.name,
          rollNo: matchedStudent.rollNo,
          classId,
          sectionId,
          subjectName: paper.subjectName,
          totalMarks: paper.totalMarks,
          obtainedMarks: cell.obtainedMarks,
          percentage: cell.percentage,
          grade: cell.grade,
          remarks: isLow
            ? `Obtained below ${passingPct}%. Needs academic support.`
            : 'Satisfactory result.',
          teacherId: currentUser?.id || 'staff',
          teacherName: currentUser?.name || 'Authorized Staff',
          date: today,
        });
      });
    }

    parsedRows.push({
      rowNumber: r + 1,
      matchedStudent,
      excelRollNo,
      excelAdmissionNo,
      excelName,
      cells,
      totalObtained: Math.round(totalObtained * 100) / 100,
      totalMaxEntered,
      examGrandTotal: grandTotal,
      overallPct,
      overallGrade: overallInfo.grade,
      overallResult: overallInfo.result,
      enteredSubjectsCount,
      errors,
      warnings,
      isValid,
    });
  }

  if (parsedRows.length === 0) {
    throw new Error(`No student rows found in sheet "${preferredSheet}".`);
  }

  return {
    sheetUsed: preferredSheet,
    matchedSubjectNames,
    missingSubjectColumns,
    lockedSubjectColumns,
    rows: parsedRows,
    recordsToSave,
    validStudentsCount: parsedRows.filter((r) => r.isValid && r.enteredSubjectsCount > 0).length,
    errorRowsCount: parsedRows.filter((r) => r.errors.length > 0).length,
  };
}
