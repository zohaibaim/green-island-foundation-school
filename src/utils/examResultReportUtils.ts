import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import { Examination, SystemSettings, Student, StudentMarkRecord } from '../types';
import {
  calculateExactPercentage,
  calculateExamGradeInfo,
  getStudentEnrolledPapers,
  isMarkAbsent,
  isMarkLeave,
  isStudentEnrolledInPaper,
  normalizeSectionCode,
  truncateTo2Decimals,
} from './examExcelUtils';

export interface ConsolidatedStudentResult {
  student: Student;
  rank: number | null;
  subjectMarks: Record<
    string,
    {
      obtainedMarks: number | null;
      totalMarks: number;
      percentage: number | null;
      grade: string;
      isLow: boolean;
      notEnrolled?: boolean;
      attendanceStatus?: 'Present' | 'Absent' | 'Leave';
    }
  >;
  totalObtained: number;
  totalMaxEntered: number;
  examGrandTotal: number;
  percentage: number | null;
  grade: string;
  result: 'PASS' | 'FAIL' | 'PENDING' | 'LEAVE';
  hasAnyMark: boolean;
}

export interface SubjectWiseStudentResult {
  student: Student;
  obtainedMarks: number | null;
  maxMarks: number;
  percentage: number | null;
  grade: string;
  isLow: boolean;
  attendanceStatus?: 'Present' | 'Absent' | 'Leave';
  result: 'PASS' | 'FAIL' | 'PENDING' | 'LEAVE';
  remarks: string;
  teacherName: string;
}

export interface ResultSummaryStats {
  totalStudents: number;
  appearedCount: number;
  passedCount: number;
  failedCount: number;
  pendingCount: number;
  passRatePct: number | null;
  averagePct: number | null;
  highestScoreLabel: string;
}

export function sortStudentsByRollNo(students: Student[]): Student[] {
  return [...students].sort((a, b) => {
    if (a.sectionId !== b.sectionId) {
      return a.sectionId.localeCompare(b.sectionId);
    }
    const na = parseInt(a.rollNo, 10);
    const nb = parseInt(b.rollNo, 10);
    if (!isNaN(na) && !isNaN(nb) && na !== nb) return na - nb;
    return a.rollNo.localeCompare(b.rollNo);
  });
}

export function computeConsolidatedClassResult(
  exam: Examination,
  students: Student[],
  allMarks: StudentMarkRecord[],
  siblingExams?: Examination[]
): { rows: ConsolidatedStudentResult[]; stats: ResultSummaryStats } {
  const relatedExams = [exam, ...(siblingExams || [])];
  const allowedExamIds = new Set(relatedExams.map((e) => e.id));
  const examBySection = new Map<string, Examination>();
  relatedExams.forEach((e) => {
    examBySection.set(normalizeSectionCode(e.sectionId || 'ALL'), e);
  });

  const papers = exam.subjects || [];
  const passingPct = exam.passingPercentage ?? 60;
  const examGrandTotal =
    exam.totalExamMarks ?? papers.reduce((s, p) => s + (Number(p.totalMarks) || 0), 0);

  const sorted = sortStudentsByRollNo(students);
  const examMarksMap = new Map<string, StudentMarkRecord>();
  allMarks.forEach((m) => {
    if (allowedExamIds.has(m.examinationId)) {
      const key = `${m.studentId}|${m.subjectName.trim().toLowerCase()}`;
      const existing = examMarksMap.get(key);
      if (!existing || m.examinationId === exam.id) {
        examMarksMap.set(key, m);
      }
    }
  });

  const rawRows: ConsolidatedStudentResult[] = sorted.map((std) => {
    const stdExam =
      examBySection.get(normalizeSectionCode(std.sectionId)) || examBySection.get('ALL') || exam;
    const subjectMarks: ConsolidatedStudentResult['subjectMarks'] = {};
    let totalObtained = 0;
    let totalMaxEntered = 0;
    let studentGrandTotal = 0;
    let hasAnyMark = false;

    papers.forEach((paper) => {
      const enrolled = isStudentEnrolledInPaper(stdExam, std, paper.subjectName);
      if (!enrolled) {
        subjectMarks[paper.subjectName] = {
          obtainedMarks: null,
          totalMarks: paper.totalMarks,
          percentage: null,
          grade: 'N/A',
          isLow: false,
          notEnrolled: true,
        };
        return;
      }

      studentGrandTotal += Number(paper.totalMarks) || 0;

      const mark = examMarksMap.get(`${std.id}|${paper.subjectName.trim().toLowerCase()}`);
      if (mark && isMarkLeave(mark)) {
        // Leave: exclude BOTH obtainedMarks and totalMarks from overall total & percentage
        studentGrandTotal -= Number(paper.totalMarks) || 0;
        subjectMarks[paper.subjectName] = {
          obtainedMarks: null,
          totalMarks: paper.totalMarks,
          percentage: null,
          grade: 'Leave',
          isLow: false,
          notEnrolled: false,
          attendanceStatus: 'Leave',
        };
      } else if (mark && isMarkAbsent(mark)) {
        // Absent: count as 0 obtained AND include paper totalMarks in percentage denominator
        subjectMarks[paper.subjectName] = {
          obtainedMarks: 0,
          totalMarks: paper.totalMarks,
          percentage: 0,
          grade: 'Absent',
          isLow: true,
          notEnrolled: false,
          attendanceStatus: 'Absent',
        };
        totalObtained += 0;
        totalMaxEntered += paper.totalMarks;
        hasAnyMark = true;
      } else if (mark && mark.obtainedMarks !== null && !isNaN(Number(mark.obtainedMarks))) {
        const obt = Number(mark.obtainedMarks);
        const pct = calculateExactPercentage(obt, paper.totalMarks);
        const info = calculateExamGradeInfo(pct, passingPct);
        subjectMarks[paper.subjectName] = {
          obtainedMarks: obt,
          totalMarks: paper.totalMarks,
          percentage: pct,
          grade: info.grade,
          isLow: info.isLow,
          notEnrolled: false,
          attendanceStatus: 'Present',
        };
        totalObtained += obt;
        totalMaxEntered += paper.totalMarks;
        hasAnyMark = true;
      } else {
        subjectMarks[paper.subjectName] = {
          obtainedMarks: null,
          totalMarks: paper.totalMarks,
          percentage: null,
          grade: 'N/A',
          isLow: false,
          notEnrolled: false,
        };
      }
    });

    const percentage =
      hasAnyMark && totalMaxEntered > 0 ? calculateExactPercentage(totalObtained, totalMaxEntered) : null;
    const info = calculateExamGradeInfo(percentage, passingPct);
    const onlyLeaveRecorded =
      !hasAnyMark && Object.values(subjectMarks).some((sm) => sm.attendanceStatus === 'Leave');

    return {
      student: std,
      rank: null,
      subjectMarks,
      totalObtained: Math.round(totalObtained * 100) / 100,
      totalMaxEntered,
      examGrandTotal: Math.max(0, studentGrandTotal) || (onlyLeaveRecorded ? 0 : examGrandTotal),
      percentage,
      grade: onlyLeaveRecorded ? 'Leave' : info.grade,
      result: onlyLeaveRecorded ? 'LEAVE' : info.result,
      hasAnyMark,
    };
  });

  // Compute rank among appeared students (by percentage desc, then totalObtained desc)
  const rankedAppeared = rawRows
    .filter((r) => r.hasAnyMark && r.percentage !== null)
    .sort((a, b) => {
      if ((b.percentage ?? 0) !== (a.percentage ?? 0)) {
        return (b.percentage ?? 0) - (a.percentage ?? 0);
      }
      return b.totalObtained - a.totalObtained;
    });

  let currentRank = 0;
  let lastScoreKey = '';
  rankedAppeared.forEach((r, idx) => {
    const scoreKey = `${r.percentage}|${r.totalObtained}`;
    if (scoreKey !== lastScoreKey) {
      currentRank = idx + 1;
      lastScoreKey = scoreKey;
    }
    r.rank = currentRank;
  });

  const appeared = rawRows.filter((r) => r.hasAnyMark && r.percentage !== null);
  const passed = appeared.filter((r) => r.result === 'PASS');
  const failed = appeared.filter((r) => r.result === 'FAIL');
  const pending = rawRows.filter((r) => !r.hasAnyMark);

  const avgPct =
    appeared.length > 0
      ? truncateTo2Decimals(appeared.reduce((sum, r) => sum + (r.percentage ?? 0), 0) / appeared.length)
      : null;

  const topRow = rankedAppeared[0];
  const highestScoreLabel = topRow
    ? `${topRow.percentage}% (${topRow.student.name})`
    : 'N/A';

  return {
    rows: rawRows,
    stats: {
      totalStudents: rawRows.length,
      appearedCount: appeared.length,
      passedCount: passed.length,
      failedCount: failed.length,
      pendingCount: pending.length,
      passRatePct: appeared.length > 0 ? calculateExactPercentage(passed.length, appeared.length) : null,
      averagePct: avgPct,
      highestScoreLabel,
    },
  };
}

export function computeSubjectWiseResult(
  exam: Examination,
  subjectName: string,
  maxMarks: number,
  students: Student[],
  allMarks: StudentMarkRecord[],
  siblingExams?: Examination[]
): { rows: SubjectWiseStudentResult[]; stats: ResultSummaryStats } {
  const relatedExams = [exam, ...(siblingExams || [])];
  const allowedExamIds = new Set(relatedExams.map((e) => e.id));
  const examBySection = new Map<string, Examination>();
  relatedExams.forEach((e) => {
    examBySection.set(normalizeSectionCode(e.sectionId || 'ALL'), e);
  });

  const passingPct = exam.passingPercentage ?? 60;
  const enrolledStudents = students.filter((std) => {
    const stdExam =
      examBySection.get(normalizeSectionCode(std.sectionId)) || examBySection.get('ALL') || exam;
    return isStudentEnrolledInPaper(stdExam, std, subjectName);
  });
  const sorted = sortStudentsByRollNo(enrolledStudents);
  const subjectKey = subjectName.trim().toLowerCase();
  const markByStudentId = new Map<string, StudentMarkRecord>();
  allMarks.forEach((m) => {
    if (allowedExamIds.has(m.examinationId) && m.subjectName.trim().toLowerCase() === subjectKey) {
      const existing = markByStudentId.get(m.studentId);
      if (!existing || m.examinationId === exam.id) {
        markByStudentId.set(m.studentId, m);
      }
    }
  });

  const rows: SubjectWiseStudentResult[] = sorted.map((std) => {
    const mark = markByStudentId.get(std.id);

    if (mark && isMarkLeave(mark)) {
      const total = Number(mark.totalMarks) || maxMarks || 100;
      return {
        student: std,
        obtainedMarks: null,
        maxMarks: total,
        percentage: null,
        grade: 'Leave',
        isLow: false,
        attendanceStatus: 'Leave',
        result: 'LEAVE',
        remarks: mark.remarks || 'On Leave',
        teacherName: mark.teacherName || '-',
      };
    }

    if (mark && isMarkAbsent(mark)) {
      const total = Number(mark.totalMarks) || maxMarks || 100;
      return {
        student: std,
        obtainedMarks: 0,
        maxMarks: total,
        percentage: 0,
        grade: 'Absent',
        isLow: true,
        attendanceStatus: 'Absent',
        result: 'FAIL',
        remarks: mark.remarks || 'Absent in examination',
        teacherName: mark.teacherName || '-',
      };
    }

    if (mark && mark.obtainedMarks !== null && !isNaN(Number(mark.obtainedMarks))) {
      const obt = Number(mark.obtainedMarks);
      const total = Number(mark.totalMarks) || maxMarks || 100;
      const pct = calculateExactPercentage(obt, total);
      const info = calculateExamGradeInfo(pct, passingPct);
      return {
        student: std,
        obtainedMarks: obt,
        maxMarks: total,
        percentage: pct,
        grade: info.grade,
        isLow: info.isLow,
        attendanceStatus: 'Present',
        result: info.result,
        remarks: mark.remarks || '',
        teacherName: mark.teacherName || '-',
      };
    }

    return {
      student: std,
      obtainedMarks: null,
      maxMarks: maxMarks || 100,
      percentage: null,
      grade: 'N/A',
      isLow: false,
      result: 'PENDING',
      remarks: '',
      teacherName: '-',
    };
  });

  const appeared = rows.filter((r) => r.obtainedMarks !== null && r.percentage !== null);
  const passed = appeared.filter((r) => r.result === 'PASS');
  const failed = appeared.filter((r) => r.result === 'FAIL');
  const pending = rows.filter((r) => r.obtainedMarks === null);

  const avgPct =
    appeared.length > 0
      ? truncateTo2Decimals(appeared.reduce((sum, r) => sum + (r.percentage ?? 0), 0) / appeared.length)
      : null;

  const top = [...appeared].sort((a, b) => (b.obtainedMarks ?? 0) - (a.obtainedMarks ?? 0))[0];
  const highestScoreLabel = top
    ? `${top.obtainedMarks}/${top.maxMarks} (${top.student.name})`
    : 'N/A';

  return {
    rows,
    stats: {
      totalStudents: rows.length,
      appearedCount: appeared.length,
      passedCount: passed.length,
      failedCount: failed.length,
      pendingCount: pending.length,
      passRatePct: appeared.length > 0 ? calculateExactPercentage(passed.length, appeared.length) : null,
      averagePct: avgPct,
      highestScoreLabel,
    },
  };
}

function drawSchoolPdfBanner(doc: jsPDF, title: string, subtitle: string, settings?: SystemSettings) {
  const pageWidth = doc.internal.pageSize.getWidth();
  doc.setFillColor(6, 95, 70);
  doc.rect(0, 0, pageWidth, 26, 'F');

  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(13);
  doc.text((settings?.schoolName || 'GREEN ISLAND FOUNDATION SCHOOL').toUpperCase(), pageWidth / 2, 10, {
    align: 'center',
  });

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.text(
    `${settings?.schoolSubtitle || '(A Project of GIT)'} • ${settings?.schoolAddress || '144-D Hali Road, P.E.C.H.S, Block 2, Karachi'}`,
    pageWidth / 2,
    16,
    { align: 'center' }
  );
  doc.text(`Issued: ${new Date().toLocaleDateString()} • Academic Year: ${settings?.academicYear || '2026-2027'}`, pageWidth / 2, 21.5, {
    align: 'center',
  });

  doc.setTextColor(15, 23, 42);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11.5);
  doc.text(title, 14, 34);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(71, 85, 105);
  doc.text(subtitle, 14, 39.5);
}

function drawSignatureFooter(doc: jsPDF) {
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const finalY = (doc as any).lastAutoTable?.finalY || 140;
  const sigY = finalY + 22 < pageHeight - 12 ? finalY + 22 : pageHeight - 18;

  doc.setFontSize(8);
  doc.setTextColor(71, 85, 105);
  doc.text('___________________________', 18, sigY);
  doc.text('Class Teacher / Controller of Exams', 18, sigY + 4.5);

  doc.text('___________________________', pageWidth - 72, sigY);
  doc.text('Principal / Head of School', pageWidth - 72, sigY + 4.5);
}

export function generateClassOrSectionResultPDF(
  exam: Examination,
  className: string,
  sectionLabel: string,
  includeSectionCol: boolean,
  results: ConsolidatedStudentResult[],
  stats: ResultSummaryStats,
  settings?: SystemSettings
): void {
  const papers = exam.subjects || [];
  const passingPct = exam.passingPercentage ?? 60;
  const highlightThresh = Math.max(passingPct, settings?.lowMarksThreshold ?? 60);
  const useLandscape = papers.length > 4 || includeSectionCol;
  const doc = new jsPDF({ orientation: useLandscape ? 'landscape' : 'portrait' });

  drawSchoolPdfBanner(
    doc,
    `EXAMINATION RESULT GAZETTE — ${exam.name.toUpperCase()} (${exam.category})`,
    `Class: ${className} | Scope: ${sectionLabel} | Date: ${exam.date} | Pass: ${passingPct}% | Shaded Cells = Below ${highlightThresh}% | Passed: ${stats.passedCount}/${stats.appearedCount} (${stats.passRatePct !== null ? `${stats.passRatePct}%` : 'N/A'}) | Avg: ${stats.averagePct !== null ? `${stats.averagePct}%` : 'N/A'}`,
    settings
  );

  const headRow = [
    'Rank',
    'Roll #',
    'Student Name',
    ...(includeSectionCol ? ['Sec'] : []),
    ...papers.map((p) => `${p.subjectName.split(' ')[0]}\n(/${p.totalMarks})`),
    'Total',
    '%',
    'Grade',
    'Result',
  ];

  const subjectColStart = includeSectionCol ? 4 : 3;
  const subjectColEnd = subjectColStart + papers.length - 1;
  const pctColIdx = subjectColEnd + 2;
  const resultColIdx = subjectColEnd + 4;

  const bodyRows = results.map((r) => [
    r.rank ? `#${r.rank}` : '-',
    r.student.rollNo,
    r.student.name,
    ...(includeSectionCol ? [r.student.sectionId] : []),
    ...papers.map((p) => {
      const m = r.subjectMarks[p.subjectName];
      if (m?.notEnrolled) return 'N/A';
      if (m?.attendanceStatus === 'Leave') return 'Leave';
      if (m?.attendanceStatus === 'Absent') return 'AB (0)*';
      if (m && m.obtainedMarks !== null) {
        const isBelow = m.isLow || (m.percentage !== null && m.percentage < highlightThresh);
        return isBelow ? `${m.obtainedMarks}*` : `${m.obtainedMarks}`;
      }
      return '-';
    }),
    r.hasAnyMark ? `${r.totalObtained}/${r.totalMaxEntered}` : '-',
    r.percentage !== null ? `${r.percentage}%` : '-',
    r.grade,
    r.result,
  ]);

  autoTable(doc, {
    startY: 44,
    head: [headRow],
    body: bodyRows,
    theme: 'grid',
    headStyles: {
      fillColor: [6, 95, 70],
      textColor: 255,
      fontStyle: 'bold',
      fontSize: 7.5,
      halign: 'center',
    },
    styles: {
      fontSize: 7.5,
      cellPadding: 2.2,
    },
    columnStyles: {
      0: { halign: 'center', cellWidth: 12 },
      1: { halign: 'center', cellWidth: 14 },
      2: { fontStyle: 'bold' },
    },
    alternateRowStyles: {
      fillColor: [248, 250, 252],
    },
    didParseCell: (data) => {
      if (data.section !== 'body') return;
      const rowResult = results[data.row.index];
      if (!rowResult) return;

      if (data.column.index >= subjectColStart && data.column.index <= subjectColEnd) {
        data.cell.styles.halign = 'center';
        const paper = papers[data.column.index - subjectColStart];
        const m = paper ? rowResult.subjectMarks[paper.subjectName] : undefined;
        if (m?.notEnrolled) {
          data.cell.styles.fillColor = [241, 245, 249];
          data.cell.styles.textColor = [148, 163, 184];
        } else if (m?.attendanceStatus === 'Leave') {
          data.cell.styles.fillColor = [254, 243, 199];
          data.cell.styles.textColor = [146, 64, 14];
          data.cell.styles.fontStyle = 'bold';
        } else if (
          m &&
          (m.attendanceStatus === 'Absent' ||
            (m.obtainedMarks !== null && (m.isLow || (m.percentage !== null && m.percentage < highlightThresh))))
        ) {
          data.cell.styles.fillColor = [254, 215, 215];
          data.cell.styles.textColor = [153, 27, 27];
          data.cell.styles.fontStyle = 'bold';
        }
      } else if (data.column.index === pctColIdx && rowResult.percentage !== null && rowResult.percentage < highlightThresh) {
        data.cell.styles.halign = 'center';
        data.cell.styles.fillColor = [254, 215, 215];
        data.cell.styles.textColor = [153, 27, 27];
        data.cell.styles.fontStyle = 'bold';
      } else if (data.column.index === resultColIdx && rowResult.result === 'FAIL') {
        data.cell.styles.halign = 'center';
        data.cell.styles.fillColor = [254, 215, 215];
        data.cell.styles.textColor = [153, 27, 27];
        data.cell.styles.fontStyle = 'bold';
      }
    },
  });

  drawSignatureFooter(doc);

  const safeExam = exam.name.replace(/[^a-zA-Z0-9]+/g, '_');
  const safeCls = className.replace(/[^a-zA-Z0-9]+/g, '_');
  const safeSec = sectionLabel.replace(/[^a-zA-Z0-9]+/g, '_');
  doc.save(`GIFS_Result_${safeExam}_${safeCls}_${safeSec}.pdf`);
}

export function generateSubjectWiseResultPDF(
  exam: Examination,
  className: string,
  sectionLabel: string,
  subjectName: string,
  maxMarks: number,
  results: SubjectWiseStudentResult[],
  stats: ResultSummaryStats,
  settings?: SystemSettings
): void {
  const doc = new jsPDF({ orientation: 'portrait' });
  const passingPct = exam.passingPercentage ?? 60;
  const highlightThresh = Math.max(passingPct, settings?.lowMarksThreshold ?? 60);

  drawSchoolPdfBanner(
    doc,
    `SUBJECT-WISE RESULT REPORT — ${subjectName.toUpperCase()}`,
    `Exam: ${exam.name} (${exam.category}) | Class: ${className} (${sectionLabel}) | Max: ${maxMarks} | Pass: ${passingPct}% | Highlighted = Below ${highlightThresh}% | Passed: ${stats.passedCount}/${stats.appearedCount} (${stats.passRatePct ?? 0}%)`,
    settings
  );

  const head = [['Roll #', 'Adm No', 'Student Name', 'Sec', 'Father Name', 'Obtained', 'Max', '%', 'Grade', 'Status']];
  const body = results.map((r) => [
    r.student.rollNo,
    r.student.admissionNo,
    r.student.name,
    r.student.sectionId,
    r.student.fatherName,
    r.attendanceStatus === 'Leave'
      ? 'Leave'
      : r.attendanceStatus === 'Absent'
      ? 'AB (0)'
      : r.obtainedMarks !== null
      ? String(r.obtainedMarks)
      : '-',
    String(r.maxMarks),
    r.attendanceStatus === 'Leave' ? 'Excluded' : r.percentage !== null ? `${r.percentage}%` : '-',
    r.grade,
    r.result,
  ]);

  autoTable(doc, {
    startY: 44,
    head,
    body,
    theme: 'grid',
    headStyles: {
      fillColor: [6, 95, 70],
      textColor: 255,
      fontStyle: 'bold',
      fontSize: 8,
    },
    styles: {
      fontSize: 8,
      cellPadding: 2.5,
    },
    alternateRowStyles: {
      fillColor: [248, 250, 252],
    },
    didParseCell: (data) => {
      if (data.section !== 'body') return;
      const rowRes = results[data.row.index];
      if (!rowRes) return;
      const isBelow =
        rowRes.obtainedMarks !== null &&
        (rowRes.isLow || (rowRes.percentage !== null && rowRes.percentage < highlightThresh));
      if (isBelow) {
        data.cell.styles.fillColor = [254, 215, 215];
        data.cell.styles.textColor = [153, 27, 27];
        if (data.column.index >= 5) {
          data.cell.styles.fontStyle = 'bold';
        }
      }
    },
  });

  drawSignatureFooter(doc);

  const safeSubj = subjectName.replace(/[^a-zA-Z0-9]+/g, '_');
  const safeCls = className.replace(/[^a-zA-Z0-9]+/g, '_');
  const safeSec = sectionLabel.replace(/[^a-zA-Z0-9]+/g, '_');
  doc.save(`GIFS_Subject_Result_${safeSubj}_${safeCls}_${safeSec}.pdf`);
}

function renderStudentResultCardOnPage(
  doc: jsPDF,
  exam: Examination,
  row: ConsolidatedStudentResult,
  totalAppearedInScope: number,
  settings?: SystemSettings,
  cardIndexLabel?: string
): void {
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const std = row.student;
  const papers = getStudentEnrolledPapers(exam, std);
  const passingPct = exam.passingPercentage ?? 60;
  const highlightThresh = Math.max(passingPct, settings?.lowMarksThreshold ?? 60);

  drawSchoolPdfBanner(
    doc,
    `OFFICIAL STUDENT MARKSHEET / REPORT CARD — ${exam.name.toUpperCase()}`,
    `Term: ${exam.category} | Exam Date: ${exam.date} | Pass: ${passingPct}% | Highlighted Subjects = Below ${highlightThresh}%`,
    settings
  );

  if (std.photoUrl && std.photoUrl.startsWith('data:image/')) {
    try {
      const fmt = std.photoUrl.startsWith('data:image/png') ? 'PNG' : 'JPEG';
      doc.addImage(std.photoUrl, fmt, pageWidth - 36, 30, 22, 27.5);
    } catch {
      // ignore invalid image
    }
  }

  // Student Details Box
  doc.setDrawColor(203, 213, 225);
  doc.setFillColor(248, 250, 252);
  doc.roundedRect(14, 43, std.photoUrl?.startsWith('data:image/') ? pageWidth - 54 : pageWidth - 28, 20, 2, 2, 'FD');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.setTextColor(15, 23, 42);
  doc.text(`Student Name: ${std.name}`, 17, 49);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(51, 65, 85);
  doc.text(`Roll No: ${std.rollNo}   |   Admission No: ${std.admissionNo}`, 17, 54.5);
  doc.text(`Class & Section: ${std.className} - ${std.sectionName}   |   Father's Name: ${std.fatherName}`, 17, 60);

  const head = [['#', 'Subject', 'Max Marks', 'Pass Marks', 'Obtained', 'Percentage', 'Grade', 'Status']];
  const body = papers.map((p, idx) => {
    const m = row.subjectMarks[p.subjectName];
    const isLeave = m?.attendanceStatus === 'Leave';
    const isAbsent = m?.attendanceStatus === 'Absent';
    const hasMark = !isLeave && m && m.obtainedMarks !== null;
    const isBelow = hasMark && (m.isLow || (m.percentage !== null && m.percentage < highlightThresh));
    return [
      idx + 1,
      isLeave
        ? `${p.subjectName} (Leave)`
        : isAbsent
        ? `${p.subjectName} (Absent)`
        : isBelow
        ? `${p.subjectName} (<${highlightThresh}%)`
        : p.subjectName,
      isLeave ? `${p.totalMarks} (Excl)` : p.totalMarks,
      isLeave ? '-' : p.passMarks,
      isLeave ? 'Leave' : isAbsent ? 'AB (0)' : hasMark ? String(m.obtainedMarks) : '-',
      isLeave ? 'Excluded' : hasMark && m.percentage !== null ? `${m.percentage}%` : '-',
      isLeave ? 'Leave' : hasMark ? m.grade : 'N/A',
      isLeave
        ? 'LEAVE'
        : isAbsent
        ? 'ABSENT'
        : hasMark
        ? m.isLow
          ? 'FAIL'
          : isBelow
          ? `BELOW ${highlightThresh}%`
          : 'PASS'
        : 'PENDING',
    ];
  });

  autoTable(doc, {
    startY: 67,
    head,
    body: body.length > 0 ? body : [['-', 'No subjects configured for this class', '-', '-', '-', '-', '-', '-']],
    theme: 'grid',
    headStyles: {
      fillColor: [6, 95, 70],
      textColor: 255,
      fontStyle: 'bold',
      fontSize: 8.5,
      halign: 'center',
    },
    styles: {
      fontSize: 8.5,
      cellPadding: 2.8,
    },
    columnStyles: {
      0: { halign: 'center', cellWidth: 10 },
      2: { halign: 'center' },
      3: { halign: 'center' },
      4: { halign: 'center', fontStyle: 'bold' },
      5: { halign: 'center', fontStyle: 'bold' },
      6: { halign: 'center', fontStyle: 'bold' },
      7: { halign: 'center', fontStyle: 'bold' },
    },
    alternateRowStyles: {
      fillColor: [248, 250, 252],
    },
    didParseCell: (data) => {
      if (data.section !== 'body') return;
      const p = papers[data.row.index];
      if (!p) return;
      const m = row.subjectMarks[p.subjectName];
      if (m?.attendanceStatus === 'Leave') {
        data.cell.styles.fillColor = [254, 243, 199];
        data.cell.styles.textColor = [146, 64, 14];
        return;
      }
      const hasMark = m && m.obtainedMarks !== null;
      const isBelow = hasMark && (m.isLow || (m.percentage !== null && m.percentage < highlightThresh));
      if (isBelow) {
        data.cell.styles.fillColor = [254, 215, 215];
        data.cell.styles.textColor = [153, 27, 27];
        data.cell.styles.fontStyle = 'bold';
      }
    },
  });

  const finalY = (doc as any).lastAutoTable?.finalY || 150;
  doc.setDrawColor(203, 213, 225);
  doc.setFillColor(241, 245, 249);
  doc.roundedRect(14, finalY + 6, pageWidth - 28, 18, 2, 2, 'FD');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  doc.setTextColor(15, 23, 42);
  const grandTotalText =
    row.totalMaxEntered > 0
      ? `${row.totalObtained} / ${row.totalMaxEntered}`
      : row.result === 'LEAVE'
      ? 'Leave'
      : 'Pending';
  doc.text(
    `Grand Total: ${grandTotalText}   |   Overall %: ${row.percentage !== null ? `${row.percentage}%` : row.result === 'LEAVE' ? 'Leave' : 'N/A'}   |   Grade: ${row.grade}   |   Result: ${row.result}   |   Position: ${row.rank ? `#${row.rank} of ${totalAppearedInScope}` : 'N/A'}`,
    pageWidth / 2,
    finalY + 17,
    { align: 'center' }
  );

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.5);
  doc.setTextColor(100, 116, 139);
  doc.text(
    'Grading Key: A* (90%+)  |  A (80-89%)  |  B (70-79%)  |  C (60-69%)  |  U (<60% - Needs Improvement)',
    pageWidth / 2,
    finalY + 30,
    { align: 'center' }
  );

  const sigY = Math.min(Math.max(finalY + 48, 235), pageHeight - 22);
  doc.setFontSize(8.5);
  doc.setTextColor(71, 85, 105);
  doc.text('___________________________', 18, sigY);
  doc.text('Class Teacher Signature', 18, sigY + 5);

  doc.text('___________________________', pageWidth / 2 - 22, sigY);
  doc.text('Parent / Guardian Signature', pageWidth / 2 - 22, sigY + 5);

  doc.text('___________________________', pageWidth - 68, sigY);
  doc.text('Principal / Head of School', pageWidth - 68, sigY + 5);

  if (cardIndexLabel) {
    doc.setFontSize(7.5);
    doc.setTextColor(148, 163, 184);
    doc.text(cardIndexLabel, pageWidth / 2, pageHeight - 7, { align: 'center' });
  }
}

export function generateStudentResultCardPDF(
  exam: Examination,
  row: ConsolidatedStudentResult,
  totalAppearedInScope: number,
  settings?: SystemSettings
): void {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  renderStudentResultCardOnPage(doc, exam, row, totalAppearedInScope, settings);
  doc.save(`GIFS_Marksheet_${row.student.name.replace(/[^a-zA-Z0-9]+/g, '_')}_${exam.name.replace(/[^a-zA-Z0-9]+/g, '_')}.pdf`);
}

export function generateBatchStudentResultCardsPDF(
  exam: Examination,
  className: string,
  sectionLabel: string,
  rows: ConsolidatedStudentResult[],
  totalAppearedInScope: number,
  settings?: SystemSettings
): void {
  if (!rows || rows.length === 0) return;
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  rows.forEach((row, idx) => {
    if (idx > 0) {
      doc.addPage('a4', 'portrait');
    }
    renderStudentResultCardOnPage(
      doc,
      exam,
      row,
      totalAppearedInScope,
      settings,
      `Student Marksheet ${idx + 1} of ${rows.length} — ${className} (${sectionLabel})`
    );
  });

  const safeExam = exam.name.replace(/[^a-zA-Z0-9]+/g, '_');
  const safeCls = className.replace(/[^a-zA-Z0-9]+/g, '_');
  const safeSec = sectionLabel.replace(/[^a-zA-Z0-9]+/g, '_');
  doc.save(`GIFS_Individual_Report_Cards_${safeExam}_${safeCls}_${safeSec}.pdf`);
}
