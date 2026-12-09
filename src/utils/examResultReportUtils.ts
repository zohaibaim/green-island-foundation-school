import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import { Examination, SystemSettings, Student, StudentMarkRecord } from '../types';
import {
  calculateExamGradeInfo,
  getStudentEnrolledPapers,
  isStudentEnrolledInPaper,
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
    }
  >;
  totalObtained: number;
  totalMaxEntered: number;
  examGrandTotal: number;
  percentage: number | null;
  grade: string;
  result: 'PASS' | 'FAIL' | 'PENDING';
  hasAnyMark: boolean;
}

export interface SubjectWiseStudentResult {
  student: Student;
  obtainedMarks: number | null;
  maxMarks: number;
  percentage: number | null;
  grade: string;
  isLow: boolean;
  result: 'PASS' | 'FAIL' | 'PENDING';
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
  allMarks: StudentMarkRecord[]
): { rows: ConsolidatedStudentResult[]; stats: ResultSummaryStats } {
  const papers = exam.subjects || [];
  const passingPct = exam.passingPercentage ?? 60;
  const examGrandTotal =
    exam.totalExamMarks ?? papers.reduce((s, p) => s + (Number(p.totalMarks) || 0), 0);

  const sorted = sortStudentsByRollNo(students);

  const rawRows: ConsolidatedStudentResult[] = sorted.map((std) => {
    const subjectMarks: ConsolidatedStudentResult['subjectMarks'] = {};
    let totalObtained = 0;
    let totalMaxEntered = 0;
    let studentGrandTotal = 0;
    let hasAnyMark = false;

    papers.forEach((paper) => {
      const enrolled = isStudentEnrolledInPaper(exam, std, paper.subjectName);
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

      const mark = allMarks.find(
        (m) =>
          m.examinationId === exam.id &&
          m.studentId === std.id &&
          m.subjectName.toLowerCase() === paper.subjectName.toLowerCase()
      );
      if (mark && mark.obtainedMarks !== null && !isNaN(Number(mark.obtainedMarks))) {
        const obt = Number(mark.obtainedMarks);
        const pct = Math.round((obt / paper.totalMarks) * 100);
        const info = calculateExamGradeInfo(pct, passingPct);
        subjectMarks[paper.subjectName] = {
          obtainedMarks: obt,
          totalMarks: paper.totalMarks,
          percentage: pct,
          grade: info.grade,
          isLow: info.isLow,
          notEnrolled: false,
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
      hasAnyMark && totalMaxEntered > 0 ? Math.round((totalObtained / totalMaxEntered) * 100) : null;
    const info = calculateExamGradeInfo(percentage, passingPct);

    return {
      student: std,
      rank: null,
      subjectMarks,
      totalObtained: Math.round(totalObtained * 100) / 100,
      totalMaxEntered,
      examGrandTotal: studentGrandTotal || examGrandTotal,
      percentage,
      grade: info.grade,
      result: info.result,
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
      ? Math.round(appeared.reduce((sum, r) => sum + (r.percentage ?? 0), 0) / appeared.length)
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
      passRatePct: appeared.length > 0 ? Math.round((passed.length / appeared.length) * 100) : null,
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
  allMarks: StudentMarkRecord[]
): { rows: SubjectWiseStudentResult[]; stats: ResultSummaryStats } {
  const passingPct = exam.passingPercentage ?? 60;
  const enrolledStudents = students.filter((std) =>
    isStudentEnrolledInPaper(exam, std, subjectName)
  );
  const sorted = sortStudentsByRollNo(enrolledStudents);

  const rows: SubjectWiseStudentResult[] = sorted.map((std) => {
    const mark = allMarks.find(
      (m) =>
        m.examinationId === exam.id &&
        m.studentId === std.id &&
        m.subjectName.toLowerCase() === subjectName.toLowerCase()
    );

    if (mark && mark.obtainedMarks !== null && !isNaN(Number(mark.obtainedMarks))) {
      const obt = Number(mark.obtainedMarks);
      const total = Number(mark.totalMarks) || maxMarks || 100;
      const pct = Math.round((obt / total) * 100);
      const info = calculateExamGradeInfo(pct, passingPct);
      return {
        student: std,
        obtainedMarks: obt,
        maxMarks: total,
        percentage: pct,
        grade: info.grade,
        isLow: info.isLow,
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
      ? Math.round(appeared.reduce((sum, r) => sum + (r.percentage ?? 0), 0) / appeared.length)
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
      passRatePct: appeared.length > 0 ? Math.round((passed.length / appeared.length) * 100) : null,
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
  const useLandscape = papers.length > 4 || includeSectionCol;
  const doc = new jsPDF({ orientation: useLandscape ? 'landscape' : 'portrait' });

  drawSchoolPdfBanner(
    doc,
    `EXAMINATION RESULT GAZETTE — ${exam.name.toUpperCase()} (${exam.category})`,
    `Class: ${className} | Scope: ${sectionLabel} | Date: ${exam.date} | Passing Threshold: ${exam.passingPercentage ?? 60}% | Total: ${stats.totalStudents} | Appeared: ${stats.appearedCount} | Passed: ${stats.passedCount} | Failed: ${stats.failedCount} | Pass Rate: ${stats.passRatePct !== null ? `${stats.passRatePct}%` : 'N/A'} | Avg: ${stats.averagePct !== null ? `${stats.averagePct}%` : 'N/A'}`,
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

  const bodyRows = results.map((r) => [
    r.rank ? `#${r.rank}` : '-',
    r.student.rollNo,
    r.student.name,
    ...(includeSectionCol ? [r.student.sectionId] : []),
    ...papers.map((p) => {
      const m = r.subjectMarks[p.subjectName];
      if (m?.notEnrolled) return 'N/A';
      return m && m.obtainedMarks !== null ? `${m.obtainedMarks}` : '-';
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

  drawSchoolPdfBanner(
    doc,
    `SUBJECT-WISE RESULT REPORT — ${subjectName.toUpperCase()}`,
    `Exam: ${exam.name} (${exam.category}) | Class: ${className} (${sectionLabel}) | Max Marks: ${maxMarks} | Passing: ${exam.passingPercentage ?? 60}% | Passed: ${stats.passedCount}/${stats.appearedCount} (${stats.passRatePct ?? 0}%) | Avg: ${stats.averagePct ?? 0}%`,
    settings
  );

  const head = [['Roll #', 'Adm No', 'Student Name', 'Sec', 'Father Name', 'Obtained', 'Max', '%', 'Grade', 'Status']];
  const body = results.map((r) => [
    r.student.rollNo,
    r.student.admissionNo,
    r.student.name,
    r.student.sectionId,
    r.student.fatherName,
    r.obtainedMarks !== null ? String(r.obtainedMarks) : '-',
    String(r.maxMarks),
    r.percentage !== null ? `${r.percentage}%` : '-',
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
  });

  drawSignatureFooter(doc);

  const safeSubj = subjectName.replace(/[^a-zA-Z0-9]+/g, '_');
  const safeCls = className.replace(/[^a-zA-Z0-9]+/g, '_');
  const safeSec = sectionLabel.replace(/[^a-zA-Z0-9]+/g, '_');
  doc.save(`GIFS_Subject_Result_${safeSubj}_${safeCls}_${safeSec}.pdf`);
}

export function generateStudentResultCardPDF(
  exam: Examination,
  row: ConsolidatedStudentResult,
  totalAppearedInScope: number,
  settings?: SystemSettings
): void {
  const doc = new jsPDF({ orientation: 'portrait' });
  const pageWidth = doc.internal.pageSize.getWidth();
  const std = row.student;
  const papers = getStudentEnrolledPapers(exam, std);
  const passingPct = exam.passingPercentage ?? 60;

  drawSchoolPdfBanner(
    doc,
    `OFFICIAL STUDENT MARKSHEET — ${exam.name.toUpperCase()}`,
    `Term: ${exam.category} | Exam Date: ${exam.date} | Passing Criteria: ${passingPct}%`,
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

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.setTextColor(15, 23, 42);
  doc.text(`Student Name: ${std.name}`, 14, 48);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.text(`Roll No: ${std.rollNo}   |   Admission No: ${std.admissionNo}`, 14, 53.5);
  doc.text(`Class & Section: ${std.className} - ${std.sectionName}   |   Father's Name: ${std.fatherName}`, 14, 59);

  const head = [['#', 'Subject', 'Max Marks', 'Pass Marks', 'Obtained', 'Percentage', 'Grade', 'Status']];
  const body = papers.map((p, idx) => {
    const m = row.subjectMarks[p.subjectName];
    const hasMark = m && m.obtainedMarks !== null;
    return [
      idx + 1,
      p.subjectName,
      p.totalMarks,
      p.passMarks,
      hasMark ? String(m.obtainedMarks) : '-',
      hasMark && m.percentage !== null ? `${m.percentage}%` : '-',
      hasMark ? m.grade : 'N/A',
      hasMark ? (m.isLow ? 'FAIL' : 'PASS') : 'PENDING',
    ];
  });

  autoTable(doc, {
    startY: 65,
    head,
    body,
    theme: 'grid',
    headStyles: {
      fillColor: [6, 95, 70],
      textColor: 255,
      fontStyle: 'bold',
      fontSize: 8.5,
    },
    styles: {
      fontSize: 8.5,
      cellPadding: 3,
    },
    alternateRowStyles: {
      fillColor: [248, 250, 252],
    },
  });

  const finalY = (doc as any).lastAutoTable?.finalY || 150;
  doc.setFillColor(241, 245, 249);
  doc.roundedRect(14, finalY + 6, pageWidth - 28, 18, 2, 2, 'F');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  doc.setTextColor(15, 23, 42);
  doc.text(
    `Grand Total: ${row.totalObtained} / ${row.totalMaxEntered || row.examGrandTotal}   |   Overall %: ${row.percentage !== null ? `${row.percentage}%` : 'N/A'}   |   Grade: ${row.grade}   |   Result: ${row.result}   |   Position: ${row.rank ? `#${row.rank} of ${totalAppearedInScope}` : 'N/A'}`,
    pageWidth / 2,
    finalY + 17,
    { align: 'center' }
  );

  (doc as any).lastAutoTable = { finalY: finalY + 28 };
  drawSignatureFooter(doc);

  doc.save(`GIFS_Marksheet_${std.name.replace(/[^a-zA-Z0-9]+/g, '_')}_${exam.name.replace(/[^a-zA-Z0-9]+/g, '_')}.pdf`);
}
