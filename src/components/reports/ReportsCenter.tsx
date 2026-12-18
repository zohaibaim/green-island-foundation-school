import React, { useState, useMemo, useRef, useEffect } from 'react';
import { StorageService } from '../../db/storage';
import { useAuth } from '../../context/AuthContext';
import { useCloudSync } from '../../hooks/useCloudSync';
import {
  FileText,
  Download,
  Printer,
  FileSpreadsheet,
  Sparkles,
  CheckCircle2,
  User,
  Search,
  X,
} from 'lucide-react';
import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import * as XLSX from 'xlsx';
import {
  computeConsolidatedClassResult,
  computeSubjectWiseResult,
  generateClassOrSectionResultPDF,
  generateSubjectWiseResultPDF,
  generateStudentResultCardPDF,
  generateBatchStudentResultCardsPDF,
} from '../../utils/examResultReportUtils';
import { getStudentEnrolledPapers } from '../../utils/examExcelUtils';
import { buildNonExamReportData } from '../../utils/schoolReportsBuilder';

const REPORT_TYPES = [
  { id: 1, name: 'Complete Student Profiles Report (Overall / Class / Individual)', category: 'Student Profiles & Communication' },
  { id: 17, name: 'Parent Meeting & Follow-Up Report', category: 'Student Profiles & Communication' },
  { id: 2, name: 'Monthly Academic Report', category: 'Academic & Exam Results' },
  { id: 3, name: 'Weekly Test Report', category: 'Academic & Exam Results' },
  { id: 4, name: 'First Term Examination Report', category: 'Academic & Exam Results' },
  { id: 5, name: 'Mid-Term Examination Report', category: 'Academic & Exam Results' },
  { id: 6, name: 'Final-Term Examination Report', category: 'Academic & Exam Results' },
  { id: 7, name: 'Annual Academic Report', category: 'Academic & Exam Results' },
  { id: 8, name: 'Subject-Wise Result Report', category: 'Academic & Exam Results' },
  { id: 18, name: 'Class-Wise Student Performance Report', category: 'Academic & Exam Results' },
  { id: 19, name: 'Subject-Wise Performance Report', category: 'Academic & Exam Results' },
  { id: 24, name: 'Individual Student Report Cards / Marksheets (A4 Batch & Single PDF)', category: 'Academic & Exam Results' },
  { id: 9, name: 'Students Below 60% Low Marks Report', category: 'Academic & Exam Results' },
  { id: 10, name: 'Daily Attendance Report', category: 'Attendance Reports' },
  { id: 11, name: 'Monthly Attendance Report', category: 'Attendance Reports' },
  { id: 12, name: 'Annual Attendance Report', category: 'Attendance Reports' },
  { id: 13, name: 'Consecutive Absence (≥2 Days) Report', category: 'Alerts & Discipline' },
  { id: 14, name: 'Repeated Notebook Missing Report', category: 'Alerts & Discipline' },
  { id: 15, name: 'Repeated Textbook Missing Report', category: 'Alerts & Discipline' },
  { id: 16, name: 'Repeated Complaint (3x Discipline) Report', category: 'Alerts & Discipline' },
  { id: 20, name: 'Students Requiring Attention Report', category: 'Alerts & Discipline' },
  { id: 21, name: 'Hygiene and Uniform Inspection Report', category: 'Daily Monitoring' },
  { id: 22, name: 'Teacher Observation & Feedback Report', category: 'Daily Monitoring' },
  { id: 23, name: 'Daily Activity & Co-Curricular Report', category: 'Daily Monitoring' },
];

const REPORT_CATEGORIES = [
  'Student Profiles & Communication',
  'Academic & Exam Results',
  'Attendance Reports',
  'Alerts & Discipline',
  'Daily Monitoring',
];

const COORDINATOR_ALLOWED_REPORT_IDS = [2, 3, 4, 5, 6, 7, 8, 9, 18, 19, 24];

export const ReportsCenter: React.FC<{ onSelectStudent: (id: string) => void }> = ({
  onSelectStudent,
}) => {
  void onSelectStudent;
  const { currentRole } = useAuth();
  const isSubjectCoordinator = currentRole === 'subject_coordinator';

  const [syncTick, setSyncTick] = useState(0);
  useCloudSync(() => setSyncTick((t) => t + 1));

  const settings = useMemo(() => StorageService.getSettings(), [syncTick]);
  const classes = useMemo(() => StorageService.getClasses(), [syncTick]);
  const subjects = useMemo(() => StorageService.getSubjects(), [syncTick]);
  const students = useMemo(() => StorageService.getStudents(), [syncTick]);
  const exams = useMemo(() => StorageService.getExaminations(), [syncTick]);
  const marks = useMemo(() => StorageService.getMarks(), [syncTick]);

  const reportSheetRef = useRef<HTMLDivElement>(null);

  const visibleReports = useMemo(() => {
    if (isSubjectCoordinator) {
      return REPORT_TYPES.filter((r) => COORDINATOR_ALLOWED_REPORT_IDS.includes(r.id));
    }
    return REPORT_TYPES;
  }, [isSubjectCoordinator]);

  const visibleCategories = useMemo(
    () => REPORT_CATEGORIES.filter((cat) => visibleReports.some((r) => r.category === cat)),
    [visibleReports]
  );

  const [selectedReportId, setSelectedReportId] = useState<number>(() =>
    currentRole === 'subject_coordinator' ? 2 : 1
  );
  const [selectedClassId, setSelectedClassId] = useState<string>('ALL');
  const [selectedSectionId, setSelectedSectionId] = useState<string>('ALL');
  const [selectedExamId, setSelectedExamId] = useState<string>('');
  const [selectedSubjectFilter, setSelectedSubjectFilter] = useState<string>('ALL');
  const [studentSearchText, setStudentSearchText] = useState<string>('');
  const [selectedStudentId, setSelectedStudentId] = useState<string>('');
  const [showStudentDropdown, setShowStudentDropdown] = useState<boolean>(false);
  const [dateFilter, setDateFilter] = useState<string>('');
  const [monthFilter, setMonthFilter] = useState<string>(() => new Date().toISOString().slice(0, 7));
  const [generatedNotice, setGeneratedNotice] = useState<string>('');
  const [showAllRows, setShowAllRows] = useState<boolean>(false);
  const PREVIEW_ROW_LIMIT = 150;

  const effectiveReportId = visibleReports.some((r) => r.id === selectedReportId)
    ? selectedReportId
    : visibleReports[0]?.id ?? 2;

  const selectedReport = visibleReports.find((r) => r.id === effectiveReportId) || visibleReports[0];
  const isBatchMarksheetMode = effectiveReportId === 24;
  const isExamResultReport = [2, 3, 4, 5, 6, 7, 8, 18, 19, 24].includes(effectiveReportId);
  const needsDateFilter = [10, 21, 22, 23].includes(effectiveReportId);
  const needsMonthFilter = effectiveReportId === 11;
  const supportsSubjectFilter = (isExamResultReport && !isBatchMarksheetMode) || [9, 16, 23].includes(effectiveReportId);

  const directLookupStudent = useMemo(() => {
    if (selectedStudentId) return students.find((s) => s.id === selectedStudentId) || null;
    const q = studentSearchText.trim().toLowerCase();
    if (!q) return null;
    return students.find((s) => s.admissionNo.trim().toLowerCase() === q) || null;
  }, [selectedStudentId, studentSearchText, students]);

  // For exam result reports, if 'ALL' class is selected, resolve to matched student's class or first class with exams
  const effectiveClassIdForExam = useMemo(() => {
    if (selectedClassId !== 'ALL') return selectedClassId;
    if (directLookupStudent) return directLookupStudent.classId;
    if (exams.length > 0) return exams[0].classId;
    return classes[0]?.id || '';
  }, [selectedClassId, directLookupStudent, exams, classes]);

  const selClass =
    (isExamResultReport
      ? classes.find((c) => c.id === effectiveClassIdForExam)
      : selectedClassId === 'ALL'
      ? null
      : classes.find((c) => c.id === selectedClassId)) || null;

  const availableSections = selClass?.sections || ['A', 'B', 'C', 'D'];

  const scopedStudents = useMemo(() => {
    const clsId = isExamResultReport ? effectiveClassIdForExam : selectedClassId;
    return students.filter((s) => {
      if (clsId !== 'ALL' && s.classId !== clsId) return false;
      if (selectedSectionId !== 'ALL' && s.sectionId !== selectedSectionId) return false;
      return true;
    });
  }, [students, isExamResultReport, effectiveClassIdForExam, selectedClassId, selectedSectionId]);

  // Blank by default: ONLY resolves a specific student when selected OR exact Admission No / unique scoped Roll No is entered
  const matchedStudent = useMemo(() => {
    if (selectedStudentId) {
      return students.find((s) => s.id === selectedStudentId) || null;
    }
    const q = studentSearchText.trim().toLowerCase();
    if (!q) return null;

    // Exact Admission No match across school
    const exactAdm = students.find((s) => s.admissionNo.trim().toLowerCase() === q);
    if (exactAdm) return exactAdm;

    // Exact Roll No match when a single section or single match in current scope
    const rollMatches = scopedStudents.filter((s) => s.rollNo.trim().toLowerCase() === q);
    if (rollMatches.length === 1) return rollMatches[0];

    return null;
  }, [selectedStudentId, studentSearchText, students, scopedStudents]);

  const studentSuggestions = useMemo(() => {
    const q = studentSearchText.trim().toLowerCase();
    if (!q) return scopedStudents.slice(0, 12);
    const inScope = scopedStudents.filter(
      (s) =>
        s.admissionNo.toLowerCase().includes(q) ||
        s.rollNo.toLowerCase().includes(q) ||
        s.name.toLowerCase().includes(q) ||
        s.fatherName.toLowerCase().includes(q)
    );
    if (inScope.length > 0) return inScope.slice(0, 12);
    // Fallback to all students if user typed an admission number or name from another class
    return students
      .filter(
        (s) =>
          s.admissionNo.toLowerCase().includes(q) ||
          s.rollNo.toLowerCase().includes(q) ||
          s.name.toLowerCase().includes(q)
      )
      .slice(0, 12);
  }, [studentSearchText, scopedStudents, students]);

  const classExams = useMemo(() => {
    return exams.filter((ex) => {
      if (effectiveClassIdForExam && ex.classId !== effectiveClassIdForExam) return false;
      if (selectedSectionId === 'ALL') return true;
      return ex.sectionId === 'ALL' || ex.sectionId === selectedSectionId;
    });
  }, [exams, effectiveClassIdForExam, selectedSectionId]);

  // Match exam category smartly when user picks report 2..7 if user hasn't manually overridden or current exam doesn't fit
  const categoryMatchedExam = useMemo(() => {
    if (effectiveReportId === 2) return classExams.find((ex) => /monthly/i.test(ex.category));
    if (effectiveReportId === 3) return classExams.find((ex) => /weekly|quiz/i.test(ex.category));
    if (effectiveReportId === 4) return classExams.find((ex) => /first term/i.test(ex.category));
    if (effectiveReportId === 5) return classExams.find((ex) => /mid-term/i.test(ex.category));
    if (effectiveReportId === 6) return classExams.find((ex) => /final/i.test(ex.category));
    if (effectiveReportId === 7) return classExams.find((ex) => /annual/i.test(ex.category));
    return undefined;
  }, [effectiveReportId, classExams]);

  const activeExam =
    classExams.find((ex) => ex.id === selectedExamId) || categoryMatchedExam || classExams[0] || null;

  const examPapers = activeExam?.subjects || subjects.map((s) => ({
    subjectName: s.name,
    totalMarks: 100,
    passMarks: 60,
    teacherName: 'Teacher',
  }));

  const effectiveSubject =
    isBatchMarksheetMode
      ? 'ALL'
      : effectiveReportId === 8 || effectiveReportId === 19
      ? selectedSubjectFilter !== 'ALL' && examPapers.some((p) => p.subjectName === selectedSubjectFilter)
        ? selectedSubjectFilter
        : examPapers[0]?.subjectName || 'ALL'
      : selectedSubjectFilter !== 'ALL' &&
        (isExamResultReport
          ? examPapers.some((p) => p.subjectName === selectedSubjectFilter)
          : subjects.some((s) => s.name === selectedSubjectFilter))
      ? selectedSubjectFilter
      : 'ALL';

  const siblingExams = useMemo(() => {
    if (!activeExam || selectedSectionId !== 'ALL') return undefined;
    return classExams.filter(
      (ex) =>
        ex.name.trim().toLowerCase() === activeExam.name.trim().toLowerCase() &&
        ex.category === activeExam.category
    );
  }, [activeExam, classExams, selectedSectionId]);

  const consolidatedPreview = useMemo(() => {
    if (!activeExam) return null;
    const activeScoped = matchedStudent
      ? [matchedStudent]
      : scopedStudents.filter((s) => String(s.status || 'Active').toLowerCase() !== 'inactive');
    return computeConsolidatedClassResult(activeExam, activeScoped, marks, siblingExams);
  }, [activeExam, scopedStudents, matchedStudent, marks, siblingExams]);

  const subjectPreview = useMemo(() => {
    if (!activeExam || effectiveSubject === 'ALL') return null;
    const paper = examPapers.find((p) => p.subjectName === effectiveSubject);
    const activeScoped = matchedStudent
      ? [matchedStudent]
      : scopedStudents.filter((s) => String(s.status || 'Active').toLowerCase() !== 'inactive');
    return computeSubjectWiseResult(
      activeExam,
      effectiveSubject,
      paper?.totalMarks || 100,
      activeScoped,
      marks,
      siblingExams
    );
  }, [activeExam, effectiveSubject, examPapers, scopedStudents, matchedStudent, marks, siblingExams]);

  const genericReportData = useMemo(() => {
    if (isExamResultReport) return null;
    return buildNonExamReportData({
      reportId: effectiveReportId,
      classId: selectedClassId,
      sectionId: selectedSectionId,
      studentId: matchedStudent?.id || '',
      dateFilter,
      monthFilter,
      subjectFilter: selectedSubjectFilter,
    });
  }, [
    isExamResultReport,
    effectiveReportId,
    selectedClassId,
    selectedSectionId,
    matchedStudent?.id,
    dateFilter,
    monthFilter,
    selectedSubjectFilter,
    students,
    marks,
    exams,
  ]);

  useEffect(() => {
    setShowAllRows(false);
  }, [effectiveReportId, selectedClassId, selectedSectionId, activeExam?.id, effectiveSubject, matchedStudent?.id]);

  const handleGenerateReportClick = () => {
    const count = isExamResultReport
      ? effectiveSubject !== 'ALL'
        ? subjectPreview?.rows.length || 0
        : consolidatedPreview?.rows.length || 0
      : genericReportData?.rows.length || 0;

    setGeneratedNotice(
      `✓ ${selectedReport.name} generated (${count} record${count === 1 ? '' : 's'}) — ready to Print, Download PDF, or Export Excel.`
    );
    reportSheetRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    setTimeout(() => setGeneratedNotice(''), 5000);
  };

  const handleExportBatchMarksheetsPDF = () => {
    if (!activeExam || !selClass || !consolidatedPreview || consolidatedPreview.rows.length === 0) return;
    if (matchedStudent && consolidatedPreview.rows.length === 1) {
      generateStudentResultCardPDF(
        activeExam,
        consolidatedPreview.rows[0],
        consolidatedPreview.stats.appearedCount || consolidatedPreview.rows.length,
        settings
      );
      return;
    }
    const secLabel =
      selectedSectionId === 'ALL' ? 'All Sections' : `Section ${selectedSectionId}`;
    generateBatchStudentResultCardsPDF(
      activeExam,
      selClass.name,
      secLabel,
      consolidatedPreview.rows,
      consolidatedPreview.stats.appearedCount || consolidatedPreview.rows.length,
      settings
    );
  };

  // PDF Generator using jsPDF and autoTable
  const handleGeneratePDF = () => {
    if (isBatchMarksheetMode) {
      handleExportBatchMarksheetsPDF();
      return;
    }

    if (isExamResultReport && activeExam && selClass) {
      const secLabel = matchedStudent
        ? `${matchedStudent.name} (Adm: ${matchedStudent.admissionNo})`
        : selectedSectionId === 'ALL'
        ? 'All Sections'
        : `Section ${selectedSectionId}`;
      if (effectiveSubject !== 'ALL' && subjectPreview) {
        const paper = examPapers.find((p) => p.subjectName === effectiveSubject);
        generateSubjectWiseResultPDF(
          activeExam,
          selClass.name,
          secLabel,
          effectiveSubject,
          paper?.totalMarks || 100,
          subjectPreview.rows,
          subjectPreview.stats,
          settings
        );
        return;
      }
      if (consolidatedPreview) {
        generateClassOrSectionResultPDF(
          activeExam,
          selClass.name,
          secLabel,
          selectedSectionId === 'ALL',
          consolidatedPreview.rows,
          consolidatedPreview.stats,
          settings
        );
        return;
      }
    }

    const doc = new jsPDF({
      orientation: genericReportData && genericReportData.columns.length > 6 ? 'landscape' : 'portrait',
    });
    const pageWidth = doc.internal.pageSize.getWidth();

    // 1. School Header Banner
    doc.setFillColor(6, 95, 70);
    doc.rect(0, 0, pageWidth, 28, 'F');

    doc.setTextColor(255, 255, 255);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(13);
    doc.text((settings.schoolName || 'GREEN ISLAND FOUNDATION SCHOOL').toUpperCase(), pageWidth / 2, 11, {
      align: 'center',
    });

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.5);
    doc.text(settings.schoolSubtitle || '(A Project of GIT)', pageWidth / 2, 16, { align: 'center' });
    doc.text(`${settings.schoolAddress} • ${settings.schoolEmail}`, pageWidth / 2, 21, { align: 'center' });

    // 2. Report Subheading
    doc.setTextColor(30, 41, 59);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(12);
    doc.text(selectedReport.name.toUpperCase(), 14, 38);

    const scopeText = `${selClass ? selClass.name : 'All Classes'} • ${
      selectedSectionId === 'ALL' ? 'All Sections' : `Section ${selectedSectionId}`
    }${matchedStudent ? ` • Student: ${matchedStudent.name} (${matchedStudent.admissionNo})` : ' • Overall'}`;
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9);
    doc.setTextColor(100, 116, 139);
    doc.text(`Scope: ${scopeText} | Academic Year: ${settings.academicYear} | Issued: ${new Date().toLocaleDateString()}`, 14, 43);

    const hasIndividualHeader = effectiveReportId === 1 && Boolean(matchedStudent);

    if (hasIndividualHeader && matchedStudent) {
      if (matchedStudent.photoUrl && matchedStudent.photoUrl.startsWith('data:image/')) {
        try {
          const fmt = matchedStudent.photoUrl.startsWith('data:image/png') ? 'PNG' : 'JPEG';
          doc.addImage(matchedStudent.photoUrl, fmt, pageWidth - 36, 32, 22, 27.5);
        } catch {
          // ignore if unsupported format
        }
      }
      doc.setFont('helvetica', 'bold');
      doc.setTextColor(15, 23, 42);
      doc.text(
        `Student: ${matchedStudent.name} (Roll #${matchedStudent.rollNo} • Adm: ${matchedStudent.admissionNo})`,
        14,
        50
      );
      doc.setFont('helvetica', 'normal');
      doc.text(
        `Class: ${matchedStudent.className} - ${matchedStudent.sectionName} | Father: ${matchedStudent.fatherName} (${matchedStudent.parentContact})`,
        14,
        55
      );
    }

    const tableHead = genericReportData ? [genericReportData.columns] : [];
    const tableBody = genericReportData ? genericReportData.rows : [];

    autoTable(doc, {
      startY: hasIndividualHeader ? 62 : 48,
      head: tableHead,
      body: tableBody.length > 0 ? tableBody : [['No records found for selected filters.']],
      theme: 'grid',
      headStyles: {
        fillColor: [6, 95, 70],
        textColor: 255,
        fontStyle: 'bold',
        fontSize: 8.5,
      },
      styles: {
        fontSize: 8,
        cellPadding: 2.5,
      },
      alternateRowStyles: {
        fillColor: [248, 250, 252],
      },
    });

    const finalY = (doc as any).lastAutoTable?.finalY || 150;
    if (finalY + 30 < doc.internal.pageSize.getHeight()) {
      doc.setFontSize(8);
      doc.setTextColor(71, 85, 105);
      doc.text('_________________________', 20, finalY + 25);
      doc.text('Class Teacher Signature', 20, finalY + 30);

      doc.text('_________________________', pageWidth - 70, finalY + 25);
      doc.text('Principal / Head of School', pageWidth - 70, finalY + 30);
    }

    doc.save(`GIFS_${selectedReport.name.replace(/[^a-zA-Z0-9]+/g, '_')}_${new Date().toISOString().split('T')[0]}.pdf`);
  };

  // Excel Export
  const handleExportExcel = () => {
    if (isExamResultReport && activeExam && consolidatedPreview) {
      const data =
        effectiveSubject !== 'ALL' && subjectPreview
          ? subjectPreview.rows.map((r) => ({
              'Roll No': r.student.rollNo,
              'Admission No': r.student.admissionNo,
              'Student Name': r.student.name,
              Section: r.student.sectionId,
              Subject: effectiveSubject,
              Obtained:
                r.attendanceStatus === 'Leave'
                  ? 'Leave (Excluded)'
                  : r.attendanceStatus === 'Absent'
                  ? 'AB (0)'
                  : r.obtainedMarks ?? '-',
              'Max Marks': r.attendanceStatus === 'Leave' ? 0 : r.maxMarks,
              'Percentage (%)':
                r.attendanceStatus === 'Leave'
                  ? 'Leave'
                  : r.percentage !== null
                  ? `${r.percentage}%`
                  : '-',
              Grade: r.grade,
              Result: r.result,
            }))
          : consolidatedPreview.rows.map((r) => {
              const row: Record<string, any> = {
                Rank: r.rank || '-',
                'Roll No': r.student.rollNo,
                'Admission No': r.student.admissionNo,
                'Student Name': r.student.name,
                Section: r.student.sectionId,
              };
              examPapers.forEach((p) => {
                const m = r.subjectMarks[p.subjectName];
                if (m?.notEnrolled) {
                  row[p.subjectName] = 'N/A';
                } else if (m?.attendanceStatus === 'Leave') {
                  row[p.subjectName] = 'Leave';
                } else if (m?.attendanceStatus === 'Absent') {
                  row[p.subjectName] = 'AB (0)';
                } else {
                  row[p.subjectName] = m && m.obtainedMarks !== null ? m.obtainedMarks : '-';
                }
              });
              row['Total Obtained'] = r.totalMaxEntered > 0 ? r.totalObtained : r.result === 'LEAVE' ? 'Leave' : 0;
              row['Total Max'] = r.totalMaxEntered;
              row['Overall %'] = r.percentage !== null ? `${r.percentage}%` : r.result === 'LEAVE' ? 'Leave' : '-';
              row['Grade'] = r.grade;
              row['Result'] = r.result;
              return row;
            });

      const worksheet = XLSX.utils.json_to_sheet(data);
      const workbook = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(workbook, worksheet, 'Exam_Result');
      XLSX.writeFile(workbook, `GIFS_${activeExam.name.replace(/\s+/g, '_')}_${selClass?.name}_Result.xlsx`);
      return;
    }

    // For Overall / Class-Wise / Section-Wise Student Profiles Report (#1 without single student), export complete profile columns
    if (effectiveReportId === 1 && !matchedStudent) {
      const allAttendance = StorageService.getAttendance();
      const alertsMap = StorageService.computeAllStudentAlerts();
      const attByStudent = new Map<string, { total: number; present: number }>();
      allAttendance.forEach((a) => {
        const cur = attByStudent.get(a.studentId) || { total: 0, present: 0 };
        cur.total++;
        if (a.status === 'Present' || a.status === 'Late') cur.present++;
        attByStudent.set(a.studentId, cur);
      });

      const sortedProfiles = [...scopedStudents].sort(
        (a, b) =>
          a.className.localeCompare(b.className, undefined, { numeric: true }) ||
          a.sectionId.localeCompare(b.sectionId) ||
          a.rollNo.localeCompare(b.rollNo, undefined, { numeric: true })
      );
      const profileRows = sortedProfiles.map((s) => {
        const sAtt = attByStudent.get(s.id);
        const attPct = sAtt && sAtt.total > 0 ? `${Math.round((sAtt.present / sAtt.total) * 100)}%` : 'No Logs';
        const sAlerts = alertsMap.get(s.id) || [];
        return {
          'Roll No': s.rollNo,
          'Admission No': s.admissionNo,
          'Student Name': s.name,
          "Father's Name": s.fatherName,
          "Mother's Name": s.motherName || '',
          Guardian: s.guardianName || '',
          Class: s.className,
          Section: s.sectionId,
          Gender: s.gender,
          DOB: s.dob || '',
          'Admission Date': s.admissionDate || '',
          'Academic Year': s.academicYear,
          'Parent Contact': s.parentContact,
          'Alternative Contact': s.alternativeContact || '',
          'Emergency Contact': s.emergencyContact || '',
          Address: s.address || '',
          'Previous School': s.previousSchool || '',
          'Medical Info': s.medicalInfo || '',
          'Special Needs': s.specialEducationalNeeds || '',
          Remarks: s.remarks || '',
          'Attendance %': attPct,
          'Active Alerts': sAlerts.length,
          Status: s.status,
        };
      });
      const worksheet = XLSX.utils.json_to_sheet(
        profileRows.length > 0 ? profileRows : [{ Notice: 'No student profiles in selected scope.' }]
      );
      const workbook = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(workbook, worksheet, 'Student_Profiles');
      const scopeTag = `${selClass ? selClass.name.replace(/\s+/g, '_') : 'Overall_School'}_${
        selectedSectionId === 'ALL' ? 'All_Sections' : `Sec_${selectedSectionId}`
      }`;
      XLSX.writeFile(workbook, `GIFS_Student_Profiles_${scopeTag}.xlsx`);
      return;
    }

    if (genericReportData) {
      const data = genericReportData.rows.map((row) => {
        const obj: Record<string, string | number> = {};
        genericReportData.columns.forEach((col, idx) => {
          obj[col] = row[idx] ?? '';
        });
        return obj;
      });
      const worksheet = XLSX.utils.json_to_sheet(
        data.length > 0 ? data : [{ Notice: genericReportData.emptyMessage }]
      );
      const workbook = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(workbook, worksheet, 'Report');
      XLSX.writeFile(workbook, `GIFS_${selectedReport.name.replace(/[^a-zA-Z0-9]+/g, '_')}.xlsx`);
    }
  };

  const scopeLabel = `${selClass ? selClass.name : 'All Classes (School-Wide)'} • ${
    selectedSectionId === 'ALL' ? 'All Sections' : `Section ${selectedSectionId}`
  }${matchedStudent ? ` • Student: ${matchedStudent.name} (${matchedStudent.admissionNo})` : ' • Overall'}`;

  return (
    <div className="space-y-6">
      {/* Header & Report Builder Controls */}
      <div className="bg-white rounded-2xl border border-slate-200/80 shadow-xs p-5 no-print">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="flex items-center space-x-3">
            <span className="p-2.5 bg-indigo-100 text-indigo-800 rounded-xl">
              <FileText className="w-6 h-6" />
            </span>
            <div>
              <h2 className="text-lg font-bold text-slate-900">
                {isSubjectCoordinator
                  ? 'Class-Wise & Subject-Wise Academic Reports (Read-Only)'
                  : 'Official School Reports & Result Printing Center'}
              </h2>
              <p className="text-xs text-slate-500">
                {isSubjectCoordinator
                  ? `View-only access to Class-Wise & Subject-Wise Result Reports (${visibleReports.length} Reports) — click Generate Report, Print, or Export PDF/Excel`
                  : `Choose any of the ${visibleReports.length} Reports below, set Class/Section/Date filters, click Generate Report, then Print or Export PDF/Excel`}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
            <button
              type="button"
              onClick={handleGenerateReportClick}
              className="flex-1 sm:flex-none px-4 py-2 bg-indigo-700 hover:bg-indigo-800 text-white rounded-xl text-xs font-bold shadow-xs flex items-center justify-center gap-1.5 transition-colors"
            >
              <Sparkles className="w-4 h-4" />
              <span>Generate Report</span>
            </button>
            <button
              type="button"
              onClick={() => window.print()}
              className="flex-1 sm:flex-none px-3.5 py-2 bg-slate-800 hover:bg-slate-900 text-white rounded-xl text-xs font-bold shadow-xs flex items-center justify-center gap-1.5 transition-colors"
            >
              <Printer className="w-4 h-4" />
              <span>Print</span>
            </button>
            <button
              type="button"
              onClick={handleExportExcel}
              className="flex-1 sm:flex-none px-3.5 py-2 bg-white border border-slate-200 hover:border-emerald-500 text-slate-700 hover:text-emerald-700 rounded-xl text-xs font-semibold shadow-xs flex items-center justify-center gap-1.5 transition-colors"
            >
              <FileSpreadsheet className="w-4 h-4 text-emerald-600" />
              <span>Export Excel</span>
            </button>
            <button
              type="button"
              onClick={handleGeneratePDF}
              className="flex-1 sm:flex-none px-4 py-2 bg-emerald-700 hover:bg-emerald-800 text-white font-bold rounded-xl text-xs shadow-xs flex items-center justify-center gap-1.5 transition-colors"
            >
              <Download className="w-4 h-4" />
              <span>
                {isBatchMarksheetMode
                  ? `Download A4 Cards PDF (${consolidatedPreview?.rows.length || 0})`
                  : 'Download PDF'}
              </span>
            </button>
            {isExamResultReport &&
              !isBatchMarksheetMode &&
              activeExam &&
              consolidatedPreview &&
              consolidatedPreview.rows.length > 0 && (
                <button
                  type="button"
                  onClick={handleExportBatchMarksheetsPDF}
                  className="flex-1 sm:flex-none px-3.5 py-2 bg-amber-600 hover:bg-amber-700 text-white font-bold rounded-xl text-xs shadow-xs flex items-center justify-center gap-1.5 transition-colors"
                  title="Export separate A4 Report Card / Marksheet for each student in one combined PDF"
                >
                  <FileText className="w-4 h-4" />
                  <span>Individual A4 Cards ({consolidatedPreview.rows.length})</span>
                </button>
              )}
          </div>
        </div>

        {/* Dynamic Report Selection & Filters */}
        <div className="mt-4 pt-4 border-t border-slate-100 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
          <div className="sm:col-span-2 lg:col-span-1">
            <label className="block text-slate-600 mb-1 font-bold">
              1. Select Report Type ({visibleReports.length} Types)
            </label>
            <select
              value={effectiveReportId}
              onChange={(e) => {
                setSelectedReportId(Number(e.target.value));
                setGeneratedNotice('');
              }}
              className="w-full p-2.5 rounded-xl border-2 border-indigo-200 bg-indigo-50/40 font-bold text-slate-900 focus:border-indigo-500 outline-none"
            >
              {visibleCategories.map((cat) => (
                <optgroup key={cat} label={cat}>
                  {visibleReports
                    .filter((r) => r.category === cat)
                    .map((r) => (
                      <option key={r.id} value={r.id}>
                        {r.id}. {r.name}
                      </option>
                    ))}
                </optgroup>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-slate-500 mb-1 font-semibold">2. Filter Class</label>
            <select
              value={isExamResultReport ? effectiveClassIdForExam : selectedClassId}
              onChange={(e) => {
                const nextClassId = e.target.value;
                setSelectedClassId(nextClassId);
                setSelectedSectionId('ALL');
                setSelectedExamId('');
                if (nextClassId !== 'ALL' && matchedStudent && matchedStudent.classId !== nextClassId) {
                  setSelectedStudentId('');
                  setStudentSearchText('');
                }
              }}
              className="w-full p-2.5 rounded-xl border border-slate-300 bg-slate-50 font-medium"
            >
              {!isExamResultReport && <option value="ALL">All Classes (School-Wide)</option>}
              {classes.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-slate-500 mb-1 font-semibold">3. Filter Section</label>
            <select
              value={selectedSectionId}
              onChange={(e) => {
                const nextSec = e.target.value;
                setSelectedSectionId(nextSec);
                if (nextSec !== 'ALL' && matchedStudent && matchedStudent.sectionId !== nextSec) {
                  setSelectedStudentId('');
                  setStudentSearchText('');
                }
              }}
              className="w-full p-2.5 rounded-xl border border-slate-300 bg-slate-50 font-medium"
            >
              <option value="ALL">All Sections (Class-Wise)</option>
              {availableSections.map((sec) => (
                <option key={sec} value={sec}>
                  Section {sec}
                </option>
              ))}
            </select>
          </div>

          {isExamResultReport && (
            <div>
              <label className="block text-slate-500 mb-1 font-semibold">4. Select Examination</label>
              <select
                value={activeExam?.id || ''}
                onChange={(e) => setSelectedExamId(e.target.value)}
                className="w-full p-2.5 rounded-xl border border-slate-300 bg-slate-50 font-bold text-slate-900"
              >
                {classExams.length === 0 ? (
                  <option value="">No Exam Configured for {selClass?.name}</option>
                ) : (
                  classExams.map((ex) => (
                    <option key={ex.id} value={ex.id}>
                      {ex.name} ({ex.category})
                    </option>
                  ))
                )}
              </select>
            </div>
          )}

          {supportsSubjectFilter && (
            <div>
              <label className="block text-slate-500 mb-1 font-semibold">
                {isExamResultReport ? '5. Subject Scope' : '4. Filter Subject (Optional)'}
              </label>
              <select
                value={effectiveSubject}
                onChange={(e) => setSelectedSubjectFilter(e.target.value)}
                className="w-full p-2.5 rounded-xl border border-slate-300 bg-slate-50 font-semibold text-emerald-800"
              >
                {effectiveReportId !== 8 && effectiveReportId !== 19 && (
                  <option value="ALL">All Subjects (Consolidated)</option>
                )}
                {(isExamResultReport
                  ? examPapers.map((p) => ({ name: p.subjectName, label: `${p.subjectName} (/${p.totalMarks})` }))
                  : subjects.map((s) => ({ name: s.name, label: s.name }))
                ).map((item) => (
                  <option key={item.name} value={item.name}>
                    {item.label}
                  </option>
                ))}
              </select>
            </div>
          )}

          <div className="relative sm:col-span-2 lg:col-span-1">
            <label className="block text-slate-600 mb-1 font-semibold">
              Specific Student (Optional — Blank = Overall)
            </label>
            <div className="relative flex items-center">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 pointer-events-none" />
              <input
                type="text"
                value={studentSearchText}
                onFocus={() => setShowStudentDropdown(true)}
                onBlur={() => setTimeout(() => setShowStudentDropdown(false), 180)}
                onChange={(e) => {
                  setStudentSearchText(e.target.value);
                  setSelectedStudentId('');
                  setShowStudentDropdown(true);
                }}
                placeholder="Type Admission No, Roll #, or Name..."
                className={`w-full pl-8 pr-8 py-2.5 rounded-xl border text-xs outline-none transition-colors ${
                  matchedStudent
                    ? 'border-emerald-500 bg-emerald-50/60 font-bold text-emerald-950'
                    : 'border-slate-300 bg-slate-50 font-medium text-slate-900 focus:border-indigo-500'
                }`}
              />
              {(studentSearchText || selectedStudentId) && (
                <button
                  type="button"
                  title="Clear student filter (Show Overall)"
                  onClick={() => {
                    setStudentSearchText('');
                    setSelectedStudentId('');
                    setShowStudentDropdown(false);
                  }}
                  className="absolute right-2 p-1 rounded-md text-slate-400 hover:text-rose-600 hover:bg-rose-50"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            {showStudentDropdown && (
              <div className="absolute z-30 left-0 right-0 mt-1 max-h-56 overflow-y-auto bg-white border border-slate-200 rounded-xl shadow-lg divide-y divide-slate-100">
                <button
                  type="button"
                  onMouseDown={(e) => {
                    e.preventDefault();
                    setStudentSearchText('');
                    setSelectedStudentId('');
                    setShowStudentDropdown(false);
                  }}
                  className="w-full text-left px-3 py-2 text-xs font-bold text-indigo-700 hover:bg-indigo-50 flex items-center justify-between"
                >
                  <span>All Students (Overall / Class-Wise)</span>
                  <span className="text-[10px] text-slate-400">Clear Filter</span>
                </button>
                {studentSuggestions.length === 0 ? (
                  <div className="px-3 py-2.5 text-[11px] text-slate-400">
                    No matching student found. Clear field for Overall report.
                  </div>
                ) : (
                  studentSuggestions.map((s) => (
                    <button
                      key={s.id}
                      type="button"
                      onMouseDown={(e) => {
                        e.preventDefault();
                        setSelectedStudentId(s.id);
                        setStudentSearchText(`${s.name} (Adm: ${s.admissionNo} • Roll #${s.rollNo})`);
                        if (selectedClassId !== 'ALL' && selectedClassId !== s.classId) {
                          setSelectedClassId(s.classId);
                          setSelectedSectionId(s.sectionId);
                        } else if (selectedSectionId !== 'ALL' && selectedSectionId !== s.sectionId) {
                          setSelectedSectionId(s.sectionId);
                        }
                        setShowStudentDropdown(false);
                      }}
                      className="w-full text-left px-3 py-2 text-xs hover:bg-emerald-50 flex items-center justify-between gap-2"
                    >
                      <div className="min-w-0">
                        <div className="font-bold text-slate-900 truncate">{s.name}</div>
                        <div className="text-[10px] text-slate-500">
                          Adm: <span className="font-mono font-semibold">{s.admissionNo}</span> • Roll #{s.rollNo} • {s.className}-{s.sectionId}
                        </div>
                      </div>
                      <span className="text-[10px] font-semibold text-emerald-700 shrink-0">Select</span>
                    </button>
                  ))
                )}
              </div>
            )}

            {matchedStudent ? (
              <p className="mt-1 text-[10px] font-semibold text-emerald-700">
                Individual mode: {matchedStudent.name} ({matchedStudent.className}-{matchedStudent.sectionId})
              </p>
            ) : studentSearchText.trim() ? (
              <p className="mt-1 text-[10px] text-amber-700 font-medium">
                Select a student from list or enter exact Admission No (showing Overall).
              </p>
            ) : null}
          </div>

          {needsDateFilter && (
            <div>
              <label className="block text-slate-500 mb-1 font-semibold">
                4. Filter Date (Leave blank = All)
              </label>
              <div className="flex items-center gap-1.5">
                <input
                  type="date"
                  value={dateFilter}
                  onChange={(e) => setDateFilter(e.target.value)}
                  className="w-full p-2 rounded-xl border border-slate-300 bg-slate-50 font-mono text-xs"
                />
                {dateFilter && (
                  <button
                    type="button"
                    onClick={() => setDateFilter('')}
                    className="px-2 py-2 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-600 font-bold text-[11px]"
                  >
                    All
                  </button>
                )}
              </div>
            </div>
          )}

          {needsMonthFilter && (
            <div>
              <label className="block text-slate-500 mb-1 font-semibold">4. Select Month</label>
              <input
                type="month"
                value={monthFilter}
                onChange={(e) => setMonthFilter(e.target.value)}
                className="w-full p-2 rounded-xl border border-slate-300 bg-slate-50 font-mono text-xs"
              />
            </div>
          )}
        </div>

        {generatedNotice && (
          <div className="mt-3 p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-900 text-xs font-semibold flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" />
            <span>{generatedNotice}</span>
          </div>
        )}
      </div>

      {/* Report Preview Document */}
      <div
        ref={reportSheetRef}
        className={
          isBatchMarksheetMode
            ? 'max-w-5xl mx-auto space-y-6'
            : 'bg-white rounded-2xl border border-slate-200/80 shadow-xs p-6 sm:p-8 max-w-6xl mx-auto space-y-6'
        }
      >
        {!isBatchMarksheetMode && (
          <>
            {/* Printable Official Header */}
            <div className="border-b-2 border-emerald-900 pb-4 text-center space-y-1">
              <div className="flex justify-center mb-2">
                <img
                  src="/gifs_logo.png"
                  alt="Green Island Foundation School"
                  className="h-16 w-auto object-contain mx-auto"
                />
              </div>
              <h1 className="text-xl font-extrabold tracking-wide text-slate-900">
                {settings.schoolName || 'Green Island Foundation School'}
              </h1>
              <p className="text-xs text-emerald-800 font-bold">
                {settings.schoolSubtitle || '(A Project of GIT)'}
              </p>
              <p className="text-[11px] text-slate-500 font-medium">
                {settings.schoolAddress} • Phone: {settings.schoolPhone} • {settings.schoolEmail}
              </p>
            </div>

            {/* Report Title */}
            <div className="flex flex-wrap items-center justify-between text-xs gap-2">
              <div>
                <h3 className="text-sm font-bold text-slate-900 uppercase">
                  {selectedReport.name}
                  {isExamResultReport && activeExam ? ` — ${activeExam.name}` : ''}
                  {isExamResultReport && effectiveSubject !== 'ALL' ? ` (${effectiveSubject})` : ''}
                </h3>
                <p className="text-slate-500">
                  Scope: <strong>{scopeLabel}</strong> • Academic Year: <strong>{settings.academicYear}</strong>
                </p>
              </div>
              <div className="text-right text-slate-500">
                <span>Date Generated: <strong>{new Date().toLocaleDateString()}</strong></span>
              </div>
            </div>

            {/* Individual Student Bio Header — ONLY shown when a specific student is matched/selected */}
            {matchedStudent && (
              <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 flex items-center gap-4 text-xs">
                <div className="w-16 h-20 rounded-lg bg-emerald-800 text-white flex items-center justify-center font-bold text-xl overflow-hidden shrink-0">
                  {matchedStudent.photoUrl ? (
                    <img src={matchedStudent.photoUrl} alt={matchedStudent.name} className="w-full h-full object-cover" />
                  ) : (
                    <User className="w-7 h-7" />
                  )}
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-x-6 gap-y-1 flex-1">
                  <div>
                    <span className="text-slate-500">Student Name:</span>{' '}
                    <strong className="text-slate-900">{matchedStudent.name}</strong>
                  </div>
                  <div>
                    <span className="text-slate-500">Roll / Adm No:</span>{' '}
                    <strong className="font-mono">{matchedStudent.rollNo} / {matchedStudent.admissionNo}</strong>
                  </div>
                  <div>
                    <span className="text-slate-500">Class & Section:</span>{' '}
                    <strong>{matchedStudent.className} - {matchedStudent.sectionName}</strong>
                  </div>
                  <div>
                    <span className="text-slate-500">Father's Name:</span>{' '}
                    <strong>{matchedStudent.fatherName}</strong>
                  </div>
                  <div>
                    <span className="text-slate-500">Contact:</span>{' '}
                    <strong className="font-mono">{matchedStudent.parentContact}</strong>
                  </div>
                  <div>
                    <span className="text-slate-500">Status:</span>{' '}
                    <strong className="text-emerald-700">{matchedStudent.status}</strong>
                  </div>
                </div>
              </div>
            )}
          </>
        )}

        {/* Exam Result Reports Preview (2-8, 18, 19, 24) */}
        {isExamResultReport ? (
          !activeExam ? (
            <div className="p-8 bg-amber-50/70 rounded-xl border border-amber-200 text-center space-y-2">
              <p className="text-sm font-bold text-amber-950">
                No Examination Configured for {selClass?.name || 'Selected Class'}
              </p>
              <p className="text-xs text-amber-800">
                Create or select an examination under <strong>Examinations & Marks</strong> first, or choose a non-exam report (such as Attendance, Alerts, Hygiene, or Parent Meetings) from the Report Type dropdown above.
              </p>
            </div>
          ) : isBatchMarksheetMode && consolidatedPreview ? (
            <div className="space-y-5">
              {(() => {
                const highlightThresh = Math.max(activeExam.passingPercentage ?? 60, settings.lowMarksThreshold || 60);
                const cardsLimit = 25;
                const totalCards = consolidatedPreview.rows.length;
                const cardsToDisplay = showAllRows
                  ? consolidatedPreview.rows
                  : consolidatedPreview.rows.slice(0, cardsLimit);

                return (
                  <>
                    <div className="bg-white rounded-2xl border border-emerald-200 shadow-xs p-4 flex flex-wrap items-center justify-between gap-3 text-xs no-print">
                      <div>
                        <div className="font-bold text-emerald-950 text-sm">
                          Individual A4 Report Cards — {activeExam.name} ({scopeLabel})
                        </div>
                        <p className="text-slate-600 mt-0.5">
                          <strong>{totalCards}</strong> separate A4 student marksheet{totalCards === 1 ? '' : 's'} ready (1 student card per A4 page in PDF & Print; scores below {highlightThresh}% highlighted).
                        </p>
                      </div>
                      <button
                        type="button"
                        disabled={totalCards === 0}
                        onClick={handleExportBatchMarksheetsPDF}
                        className="px-4 py-2 bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 text-white font-bold rounded-xl shadow-xs flex items-center gap-1.5"
                      >
                        <Download className="w-4 h-4" />
                        <span>Download All {totalCards} A4 Report Cards (PDF)</span>
                      </button>
                    </div>

                    {totalCards === 0 ? (
                      <div className="p-8 bg-white rounded-2xl border border-slate-200 text-center text-xs text-slate-500">
                        No active students found in {scopeLabel}.
                      </div>
                    ) : (
                      <div className="space-y-6">
                        {cardsToDisplay.map((r, cardIdx) => {
                          const std = r.student;
                          const studentPapers = getStudentEnrolledPapers(activeExam, std);
                          const overallBelow = r.percentage !== null && r.percentage < highlightThresh;
                          return (
                            <div
                              key={std.id}
                              className="bg-white rounded-2xl border-2 border-slate-300 shadow-xs p-6 sm:p-8 space-y-5 break-after-page"
                            >
                              {/* Individual Card School Banner */}
                              <div className="border-b-2 border-emerald-900 pb-3 flex items-center justify-between gap-4">
                                <div className="flex items-center gap-3">
                                  <img
                                    src="/gifs_logo.png"
                                    alt="Green Island Foundation School"
                                    className="h-12 w-auto object-contain shrink-0"
                                  />
                                  <div>
                                    <h3 className="text-base font-extrabold text-slate-900 tracking-wide">
                                      {settings.schoolName || 'Green Island Foundation School'}
                                    </h3>
                                    <p className="text-[11px] font-bold text-emerald-800">
                                      {settings.schoolSubtitle || '(A Project of GIT)'} • {settings.schoolAddress}
                                    </p>
                                  </div>
                                </div>
                                <div className="text-right text-xs">
                                  <div className="px-2.5 py-1 rounded-lg bg-emerald-900 text-white font-bold uppercase text-[10px]">
                                    Official Report Card
                                  </div>
                                  <div className="text-[11px] text-slate-500 mt-1">
                                    {activeExam.name} ({activeExam.category})
                                  </div>
                                </div>
                              </div>

                              {/* Student Particulars */}
                              <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 flex items-center gap-4 text-xs">
                                <div className="w-14 h-16 rounded-lg bg-emerald-800 text-white flex items-center justify-center font-bold overflow-hidden shrink-0">
                                  {std.photoUrl ? (
                                    <img src={std.photoUrl} alt={std.name} className="w-full h-full object-cover" />
                                  ) : (
                                    <User className="w-6 h-6" />
                                  )}
                                </div>
                                <div className="grid grid-cols-2 sm:grid-cols-3 gap-x-4 gap-y-1 flex-1">
                                  <div>
                                    <span className="text-slate-500">Student:</span>{' '}
                                    <strong className="text-slate-900">{std.name}</strong>
                                  </div>
                                  <div>
                                    <span className="text-slate-500">Roll #:</span>{' '}
                                    <strong className="font-mono">{std.rollNo}</strong>
                                  </div>
                                  <div>
                                    <span className="text-slate-500">Adm #:</span>{' '}
                                    <strong className="font-mono">{std.admissionNo}</strong>
                                  </div>
                                  <div>
                                    <span className="text-slate-500">Class / Sec:</span>{' '}
                                    <strong>{std.className} - Sec {std.sectionId}</strong>
                                  </div>
                                  <div>
                                    <span className="text-slate-500">Father's Name:</span>{' '}
                                    <strong>{std.fatherName}</strong>
                                  </div>
                                  <div>
                                    <span className="text-slate-500">Exam Date:</span>{' '}
                                    <strong className="font-mono">{activeExam.date}</strong>
                                  </div>
                                </div>
                              </div>

                              {/* Subject Marks Table */}
                              <div className="overflow-x-auto">
                                <table className="w-full text-left text-xs border-collapse border border-slate-200">
                                  <thead className="bg-emerald-900 text-white uppercase font-bold text-[10px]">
                                    <tr>
                                      <th className="py-2 px-2.5 text-center border border-emerald-800">#</th>
                                      <th className="py-2 px-3 border border-emerald-800">Subject</th>
                                      <th className="py-2 px-2.5 text-center border border-emerald-800">Max Marks</th>
                                      <th className="py-2 px-2.5 text-center border border-emerald-800">Pass Marks</th>
                                      <th className="py-2 px-2.5 text-center border border-emerald-800">Obtained</th>
                                      <th className="py-2 px-2.5 text-center border border-emerald-800">Percentage</th>
                                      <th className="py-2 px-2.5 text-center border border-emerald-800">Grade</th>
                                      <th className="py-2 px-2.5 text-center border border-emerald-800">Status</th>
                                    </tr>
                                  </thead>
                                  <tbody className="divide-y divide-slate-200">
                                    {studentPapers.map((p, pIdx) => {
                                      const m = r.subjectMarks[p.subjectName];
                                      const isLeave = m?.attendanceStatus === 'Leave';
                                      const isAbsent = m?.attendanceStatus === 'Absent';
                                      const hasMark = !isLeave && m && m.obtainedMarks !== null;
                                      const isBelow =
                                        hasMark && (m.isLow || (m.percentage !== null && m.percentage < highlightThresh));
                                      return (
                                        <tr
                                          key={p.subjectName}
                                          className={
                                            isLeave
                                              ? 'bg-amber-50/70 text-amber-950'
                                              : isBelow
                                              ? 'bg-rose-100/80 text-rose-950 font-semibold'
                                              : ''
                                          }
                                        >
                                          <td className="py-2 px-2.5 text-center border border-slate-200">{pIdx + 1}</td>
                                          <td className="py-2 px-3 font-semibold border border-slate-200">{p.subjectName}</td>
                                          <td className="py-2 px-2.5 text-center font-mono border border-slate-200">
                                            {isLeave ? <span className="line-through text-slate-400">{p.totalMarks}</span> : p.totalMarks}
                                          </td>
                                          <td className="py-2 px-2.5 text-center font-mono border border-slate-200">
                                            {isLeave ? '-' : p.passMarks}
                                          </td>
                                          <td className="py-2 px-2.5 text-center font-mono font-bold border border-slate-200">
                                            {isLeave ? 'Leave' : isAbsent ? 'AB (0)' : hasMark ? m.obtainedMarks : '-'}
                                          </td>
                                          <td className="py-2 px-2.5 text-center font-mono font-bold border border-slate-200">
                                            {isLeave ? 'Excluded' : hasMark && m.percentage !== null ? `${m.percentage}%` : '-'}
                                          </td>
                                          <td className="py-2 px-2.5 text-center font-bold border border-slate-200">
                                            {isLeave ? 'Leave' : hasMark ? m.grade : 'N/A'}
                                          </td>
                                          <td className="py-2 px-2.5 text-center font-bold text-[10px] border border-slate-200">
                                            {isLeave
                                              ? 'LEAVE'
                                              : isAbsent
                                              ? 'ABSENT'
                                              : hasMark
                                              ? m.isLow
                                                ? 'FAIL'
                                                : isBelow
                                                ? `BELOW ${highlightThresh}%`
                                                : 'PASS'
                                              : 'PENDING'}
                                          </td>
                                        </tr>
                                      );
                                    })}
                                  </tbody>
                                </table>
                              </div>

                              {/* Overall Result Summary Strip */}
                              <div
                                className={`p-3.5 rounded-xl border flex flex-wrap items-center justify-between gap-3 text-xs ${
                                  overallBelow
                                    ? 'bg-rose-50 border-rose-200 text-rose-950'
                                    : 'bg-emerald-50/70 border-emerald-200 text-emerald-950'
                                }`}
                              >
                                <div>
                                  Grand Total:{' '}
                                  <strong className="font-mono">
                                    {r.totalMaxEntered > 0
                                      ? `${r.totalObtained} / ${r.totalMaxEntered}`
                                      : r.result === 'LEAVE'
                                      ? 'Leave'
                                      : 'Pending'}
                                  </strong>
                                </div>
                                <div>
                                  Overall %:{' '}
                                  <strong className="font-mono">
                                    {r.percentage !== null ? `${r.percentage}%` : r.result === 'LEAVE' ? 'Leave' : 'N/A'}
                                  </strong>
                                </div>
                                <div>
                                  Grade: <strong>{r.grade}</strong>
                                </div>
                                <div>
                                  Position:{' '}
                                  <strong>
                                    {r.rank ? `#${r.rank} of ${consolidatedPreview.stats.appearedCount}` : 'N/A'}
                                  </strong>
                                </div>
                                <div>
                                  Result:{' '}
                                  <span
                                    className={`px-2 py-0.5 rounded font-bold text-[11px] ${
                                      r.result === 'PASS'
                                        ? 'bg-emerald-700 text-white'
                                        : r.result === 'FAIL'
                                        ? 'bg-rose-700 text-white'
                                        : 'bg-amber-200 text-amber-900'
                                    }`}
                                  >
                                    {r.result}
                                  </span>
                                </div>
                              </div>

                              {/* Signatures Footer for this Student Card */}
                              <div className="pt-5 flex items-center justify-between text-[11px] text-slate-600">
                                <div className="border-t border-slate-400 w-36 pt-1 font-semibold">Class Teacher</div>
                                <div className="border-t border-slate-400 w-36 pt-1 font-semibold text-center">Parent / Guardian</div>
                                <div className="border-t border-slate-400 w-36 pt-1 font-semibold text-right">Principal ({cardIdx + 1}/{totalCards})</div>
                              </div>
                            </div>
                          );
                        })}

                        {totalCards > cardsLimit && (
                          <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 rounded-xl bg-white border border-slate-200 text-xs no-print">
                            <span className="text-slate-600">
                              {showAllRows
                                ? `Showing all ${totalCards} A4 report cards.`
                                : `Showing first ${cardsLimit} of ${totalCards} A4 report cards for fast preview (Download PDF exports all ${totalCards} student cards).`}
                            </span>
                            <button
                              type="button"
                              onClick={() => setShowAllRows((prev) => !prev)}
                              className="px-3 py-1 rounded-lg bg-indigo-50 hover:bg-indigo-100 text-indigo-700 font-bold transition-colors"
                            >
                              {showAllRows ? `Collapse to First ${cardsLimit}` : `Show All ${totalCards} Cards`}
                            </button>
                          </div>
                        )}
                      </div>
                    )}
                  </>
                );
              })()}
            </div>
          ) : effectiveSubject !== 'ALL' && subjectPreview ? (
            <div className="space-y-3">
              {(() => {
                const highlightThresh = Math.max(activeExam.passingPercentage ?? 60, settings.lowMarksThreshold || 60);
                return (
                  <>
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
                      <div className="p-2.5 rounded-lg bg-slate-50 border border-slate-200">
                        Appeared: <strong>{subjectPreview.stats.appearedCount}/{subjectPreview.stats.totalStudents}</strong>
                      </div>
                      <div className="p-2.5 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-900">
                        Passed: <strong>{subjectPreview.stats.passedCount}</strong>
                      </div>
                      <div className="p-2.5 rounded-lg bg-rose-50 border border-rose-200 text-rose-900">
                        Failed: <strong>{subjectPreview.stats.failedCount}</strong>
                      </div>
                      <div className="p-2.5 rounded-lg bg-rose-100/80 border border-rose-300 text-rose-950 font-semibold flex items-center gap-1.5">
                        <span className="w-3 h-3 rounded-xs bg-rose-200 border border-rose-400 inline-block shrink-0" />
                        <span>Highlighted = Below {highlightThresh}%</span>
                      </div>
                    </div>
                    <div className="overflow-x-auto">
                      <table className="w-full text-left text-xs border-collapse">
                        <thead className="bg-emerald-900 text-white uppercase font-bold text-[10px]">
                          <tr>
                            <th className="py-2 px-2.5 text-center">Roll #</th>
                            <th className="py-2 px-2.5">Student Name</th>
                            <th className="py-2 px-2 text-center">Sec</th>
                            <th className="py-2 px-2.5 text-center">Obtained</th>
                            <th className="py-2 px-2.5 text-center">Max</th>
                            <th className="py-2 px-2.5 text-center">%</th>
                            <th className="py-2 px-2.5 text-center">Grade</th>
                            <th className="py-2 px-2.5 text-center">Result</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-200">
                          {subjectPreview.rows.length === 0 ? (
                            <tr>
                              <td colSpan={8} className="py-6 text-center text-slate-400">
                                No active students found in {scopeLabel}.
                              </td>
                            </tr>
                          ) : (
                            (showAllRows ? subjectPreview.rows : subjectPreview.rows.slice(0, PREVIEW_ROW_LIMIT)).map((r) => {
                              const isLeave = r.attendanceStatus === 'Leave' || r.result === 'LEAVE';
                              const isAbsent = r.attendanceStatus === 'Absent';
                              const isBelow =
                                !isLeave &&
                                r.obtainedMarks !== null &&
                                (r.isLow || (r.percentage !== null && r.percentage < highlightThresh));
                              return (
                                <tr
                                  key={r.student.id}
                                  className={
                                    isLeave
                                      ? 'bg-amber-50/70 text-amber-950'
                                      : isBelow
                                      ? 'bg-rose-100/85 text-rose-950'
                                      : ''
                                  }
                                >
                                  <td className="py-2 px-2.5 text-center font-mono font-bold">{r.student.rollNo}</td>
                                  <td className="py-2 px-2.5 font-bold">{r.student.name}</td>
                                  <td className="py-2 px-2 text-center">{r.student.sectionId}</td>
                                  <td className="py-2 px-2.5 text-center font-mono font-bold">
                                    {isLeave ? (
                                      <span className="px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 text-[10px]">
                                        Leave
                                      </span>
                                    ) : isAbsent ? (
                                      <span className="text-rose-800 font-extrabold">AB (0)</span>
                                    ) : (
                                      r.obtainedMarks ?? '-'
                                    )}
                                  </td>
                                  <td className="py-2 px-2.5 text-center font-mono">
                                    {isLeave ? <span className="line-through text-slate-400">{r.maxMarks}</span> : r.maxMarks}
                                  </td>
                                  <td className="py-2 px-2.5 text-center font-mono font-bold">
                                    {isLeave ? (
                                      <span className="text-amber-700 text-[11px]">Excluded</span>
                                    ) : r.percentage !== null ? (
                                      <span className={isBelow ? 'px-1.5 py-0.5 rounded bg-rose-200 text-rose-950 font-extrabold' : ''}>
                                        {r.percentage}%
                                      </span>
                                    ) : (
                                      '-'
                                    )}
                                  </td>
                                  <td className="py-2 px-2.5 text-center font-bold">{r.grade}</td>
                                  <td className="py-2 px-2.5 text-center font-bold">
                                    <span
                                      className={`px-2 py-0.5 rounded text-[10px] ${
                                        isLeave
                                          ? 'bg-amber-100 text-amber-800'
                                          : r.result === 'FAIL'
                                          ? 'bg-rose-700 text-white'
                                          : isBelow
                                          ? 'bg-amber-200 text-amber-950'
                                          : r.result === 'PASS'
                                          ? 'bg-emerald-100 text-emerald-800'
                                          : 'text-slate-400'
                                      }`}
                                    >
                                      {isAbsent ? 'ABSENT' : r.result}
                                    </span>
                                  </td>
                                </tr>
                              );
                            })
                          )}
                        </tbody>
                      </table>
                    </div>
                    {subjectPreview.rows.length > PREVIEW_ROW_LIMIT && (
                      <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs no-print">
                        <span className="text-slate-600">
                          {showAllRows
                            ? `Showing all ${subjectPreview.rows.length} rows.`
                            : `Showing first ${PREVIEW_ROW_LIMIT} of ${subjectPreview.rows.length} rows for fast preview (PDF & Excel include all ${subjectPreview.rows.length} rows).`}
                        </span>
                        <button
                          type="button"
                          onClick={() => setShowAllRows((prev) => !prev)}
                          className="px-3 py-1 rounded-lg bg-indigo-50 hover:bg-indigo-100 text-indigo-700 font-bold transition-colors"
                        >
                          {showAllRows ? `Collapse to First ${PREVIEW_ROW_LIMIT}` : `Show All ${subjectPreview.rows.length} Rows`}
                        </button>
                      </div>
                    )}
                  </>
                );
              })()}
            </div>
          ) : consolidatedPreview ? (
            <div className="space-y-3">
              {(() => {
                const highlightThresh = Math.max(activeExam.passingPercentage ?? 60, settings.lowMarksThreshold || 60);
                return (
                  <>
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
                      <div className="p-2.5 rounded-lg bg-slate-50 border border-slate-200">
                        Appeared: <strong>{consolidatedPreview.stats.appearedCount}/{consolidatedPreview.stats.totalStudents}</strong>
                      </div>
                      <div className="p-2.5 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-900">
                        Passed: <strong>{consolidatedPreview.stats.passedCount}</strong>
                      </div>
                      <div className="p-2.5 rounded-lg bg-rose-50 border border-rose-200 text-rose-900">
                        Failed: <strong>{consolidatedPreview.stats.failedCount}</strong>
                      </div>
                      <div className="p-2.5 rounded-lg bg-rose-100/80 border border-rose-300 text-rose-950 font-semibold flex items-center gap-1.5">
                        <span className="w-3 h-3 rounded-xs bg-rose-200 border border-rose-400 inline-block shrink-0" />
                        <span>Highlighted = Below {highlightThresh}%</span>
                      </div>
                    </div>
                    <div className="overflow-x-auto">
                      <table className="w-full text-left text-xs border-collapse">
                        <thead className="bg-emerald-900 text-white uppercase font-bold text-[10px]">
                          <tr>
                            <th className="py-2 px-2 text-center">Rank</th>
                            <th className="py-2 px-2 text-center">Roll #</th>
                            <th className="py-2 px-2.5">Student Name</th>
                            <th className="py-2 px-2 text-center">Sec</th>
                            {examPapers.map((p) => (
                              <th key={p.subjectName} className="py-2 px-1.5 text-center">
                                {p.subjectName.split(' ')[0]} (/{p.totalMarks})
                              </th>
                            ))}
                            <th className="py-2 px-2 text-center">Total</th>
                            <th className="py-2 px-2 text-center">%</th>
                            <th className="py-2 px-2 text-center">Grade</th>
                            <th className="py-2 px-2 text-center">Result</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-200">
                          {consolidatedPreview.rows.length === 0 ? (
                            <tr>
                              <td colSpan={examPapers.length + 8} className="py-6 text-center text-slate-400">
                                No active students found in {scopeLabel}.
                              </td>
                            </tr>
                          ) : (
                            (showAllRows ? consolidatedPreview.rows : consolidatedPreview.rows.slice(0, PREVIEW_ROW_LIMIT)).map((r) => {
                              const overallBelow = r.percentage !== null && r.percentage < highlightThresh;
                              return (
                                <tr key={r.student.id}>
                                  <td className="py-2 px-2 text-center font-mono font-bold">{r.rank ? `#${r.rank}` : '-'}</td>
                                  <td className="py-2 px-2 text-center font-mono font-bold">{r.student.rollNo}</td>
                                  <td className="py-2 px-2.5 font-bold text-slate-900">{r.student.name}</td>
                                  <td className="py-2 px-2 text-center">{r.student.sectionId}</td>
                                  {examPapers.map((p) => {
                                    const m = r.subjectMarks[p.subjectName];
                                    if (m?.notEnrolled) {
                                      return (
                                        <td key={p.subjectName} className="py-2 px-1.5 text-center bg-slate-100 text-slate-400 text-[10px]">
                                          N/A
                                        </td>
                                      );
                                    }
                                    if (m?.attendanceStatus === 'Leave') {
                                      return (
                                        <td
                                          key={p.subjectName}
                                          title={`${p.subjectName}: On Leave (Excluded from total & percentage)`}
                                          className="py-2 px-1.5 text-center bg-amber-50 text-amber-800 font-bold text-[10px]"
                                        >
                                          Leave
                                        </td>
                                      );
                                    }
                                    if (m?.attendanceStatus === 'Absent') {
                                      return (
                                        <td
                                          key={p.subjectName}
                                          title={`${p.subjectName}: Absent (0/${m.totalMarks} counted in total)`}
                                          className="py-2 px-1.5 text-center font-mono bg-rose-100 text-rose-950 font-extrabold ring-1 ring-inset ring-rose-300"
                                        >
                                          AB (0)*
                                        </td>
                                      );
                                    }
                                    const hasMark = m && m.obtainedMarks !== null;
                                    const isBelow =
                                      hasMark && (m.isLow || (m.percentage !== null && m.percentage < highlightThresh));
                                    return (
                                      <td
                                        key={p.subjectName}
                                        title={isBelow ? `${p.subjectName}: ${m.percentage}% (Below ${highlightThresh}%)` : undefined}
                                        className={`py-2 px-1.5 text-center font-mono ${
                                          isBelow
                                            ? 'bg-rose-100 text-rose-950 font-extrabold ring-1 ring-inset ring-rose-300'
                                            : ''
                                        }`}
                                      >
                                        {hasMark ? (isBelow ? `${m.obtainedMarks}*` : m.obtainedMarks) : '-'}
                                      </td>
                                    );
                                  })}
                                  <td className="py-2 px-2 text-center font-mono font-bold">
                                    {r.totalMaxEntered > 0
                                      ? `${r.totalObtained}/${r.totalMaxEntered}`
                                      : r.result === 'LEAVE'
                                      ? 'Leave'
                                      : '-'}
                                  </td>
                                  <td
                                    className={`py-2 px-2 text-center font-mono font-bold ${
                                      overallBelow ? 'bg-rose-100 text-rose-950 font-extrabold' : ''
                                    }`}
                                  >
                                    {r.percentage !== null ? `${r.percentage}%` : r.result === 'LEAVE' ? 'Leave' : '-'}
                                  </td>
                                  <td className="py-2 px-2 text-center font-bold">{r.grade}</td>
                                  <td className="py-2 px-2 text-center font-bold">
                                    <span
                                      className={`px-1.5 py-0.5 rounded text-[10px] ${
                                        r.result === 'FAIL'
                                          ? 'bg-rose-700 text-white'
                                          : r.result === 'PASS'
                                          ? 'bg-emerald-100 text-emerald-800'
                                          : r.result === 'LEAVE'
                                          ? 'bg-amber-100 text-amber-800'
                                          : 'text-slate-400'
                                      }`}
                                    >
                                      {r.result}
                                    </span>
                                  </td>
                                </tr>
                              );
                            })
                          )}
                        </tbody>
                      </table>
                    </div>
                    {consolidatedPreview.rows.length > PREVIEW_ROW_LIMIT && (
                      <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs no-print">
                        <span className="text-slate-600">
                          {showAllRows
                            ? `Showing all ${consolidatedPreview.rows.length} rows.`
                            : `Showing first ${PREVIEW_ROW_LIMIT} of ${consolidatedPreview.rows.length} rows for fast preview (PDF & Excel include all ${consolidatedPreview.rows.length} rows).`}
                        </span>
                        <button
                          type="button"
                          onClick={() => setShowAllRows((prev) => !prev)}
                          className="px-3 py-1 rounded-lg bg-indigo-50 hover:bg-indigo-100 text-indigo-700 font-bold transition-colors"
                        >
                          {showAllRows ? `Collapse to First ${PREVIEW_ROW_LIMIT}` : `Show All ${consolidatedPreview.rows.length} Rows`}
                        </button>
                      </div>
                    )}
                  </>
                );
              })()}
            </div>
          ) : null
        ) : genericReportData ? (
          /* Live Preview for All Other School Reports (1, 9..17, 20..23) */
          <div className="space-y-3">
            {genericReportData.summaryCards.length > 0 && (
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
                {genericReportData.summaryCards.map((card) => (
                  <div
                    key={card.label}
                    className={`p-2.5 rounded-lg border ${
                      card.tone === 'emerald'
                        ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                        : card.tone === 'rose'
                        ? 'bg-rose-50 border-rose-200 text-rose-900'
                        : card.tone === 'amber'
                        ? 'bg-amber-50 border-amber-200 text-amber-900'
                        : 'bg-slate-50 border-slate-200 text-slate-800'
                    }`}
                  >
                    <div className="text-[10px] opacity-80 font-semibold">{card.label}</div>
                    <div className="font-extrabold text-sm mt-0.5 truncate">{card.value}</div>
                  </div>
                ))}
              </div>
            )}

            {genericReportData.rows.length === 0 ? (
              <div className="p-6 text-center text-slate-500 bg-slate-50 rounded-xl border border-slate-200 text-xs">
                {genericReportData.emptyMessage}
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs border-collapse">
                  <thead className="bg-emerald-900 text-white uppercase font-bold text-[10px]">
                    <tr>
                      {genericReportData.columns.map((col) => (
                        <th key={col} className="py-2.5 px-2.5">
                          {col}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200">
                    {(showAllRows ? genericReportData.rows : genericReportData.rows.slice(0, PREVIEW_ROW_LIMIT)).map((row, idx) => (
                      <tr key={idx} className="hover:bg-slate-50">
                        {row.map((cell, cIdx) => (
                          <td
                            key={cIdx}
                            className={`py-2 px-2.5 ${cIdx <= 1 ? 'font-semibold text-slate-900' : 'text-slate-700'}`}
                          >
                            {cell}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
                {genericReportData.rows.length > PREVIEW_ROW_LIMIT && (
                  <div className="mt-3 flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs no-print">
                    <span className="text-slate-600">
                      {showAllRows
                        ? `Showing all ${genericReportData.rows.length} rows.`
                        : `Showing first ${PREVIEW_ROW_LIMIT} of ${genericReportData.rows.length} rows for fast preview (PDF & Excel include all ${genericReportData.rows.length} rows).`}
                    </span>
                    <button
                      type="button"
                      onClick={() => setShowAllRows((prev) => !prev)}
                      className="px-3 py-1 rounded-lg bg-indigo-50 hover:bg-indigo-100 text-indigo-700 font-bold transition-colors"
                    >
                      {showAllRows ? `Collapse to First ${PREVIEW_ROW_LIMIT}` : `Show All ${genericReportData.rows.length} Rows`}
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>
        ) : null}

        {/* Signatures Footer (Single Table Reports) */}
        {!isBatchMarksheetMode && (
          <div className="pt-8 border-t border-slate-200 flex items-center justify-between text-xs text-slate-600">
            <div className="border-t border-slate-400 w-44 pt-1 font-semibold">Class Teacher Signature</div>
            <div className="border-t border-slate-400 w-44 pt-1 font-semibold text-right">Principal / Head of School</div>
          </div>
        )}
      </div>
    </div>
  );
};
