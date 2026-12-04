import React, { useState, useMemo, useRef } from 'react';
import { StorageService } from '../../db/storage';
import { useCloudSync } from '../../hooks/useCloudSync';
import {
  FileText,
  Download,
  Printer,
  FileSpreadsheet,
  Sparkles,
  CheckCircle2,
  User,
} from 'lucide-react';
import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import * as XLSX from 'xlsx';
import {
  computeConsolidatedClassResult,
  computeSubjectWiseResult,
  generateClassOrSectionResultPDF,
  generateSubjectWiseResultPDF,
} from '../../utils/examResultReportUtils';
import { buildNonExamReportData } from '../../utils/schoolReportsBuilder';

const REPORT_TYPES = [
  { id: 2, name: 'Monthly Academic Report', category: 'Academic & Exam Results' },
  { id: 3, name: 'Weekly Test Report', category: 'Academic & Exam Results' },
  { id: 4, name: 'First Term Examination Report', category: 'Academic & Exam Results' },
  { id: 5, name: 'Mid-Term Examination Report', category: 'Academic & Exam Results' },
  { id: 6, name: 'Final-Term Examination Report', category: 'Academic & Exam Results' },
  { id: 7, name: 'Annual Academic Report', category: 'Academic & Exam Results' },
  { id: 8, name: 'Subject-Wise Result Report', category: 'Academic & Exam Results' },
  { id: 18, name: 'Class-Wise Student Performance Report', category: 'Academic & Exam Results' },
  { id: 19, name: 'Subject-Wise Performance Report', category: 'Academic & Exam Results' },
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
  { id: 17, name: 'Parent Meeting & Follow-Up Report', category: 'Communication & Individual' },
  { id: 1, name: 'Complete Individual Student Portfolio', category: 'Communication & Individual' },
];

const REPORT_CATEGORIES = [
  'Academic & Exam Results',
  'Attendance Reports',
  'Alerts & Discipline',
  'Daily Monitoring',
  'Communication & Individual',
];

export const ReportsCenter: React.FC<{ onSelectStudent: (id: string) => void }> = ({
  onSelectStudent,
}) => {
  void onSelectStudent;
  const [, setSyncTick] = useState(0);
  useCloudSync(() => setSyncTick((t) => t + 1));

  const settings = StorageService.getSettings();
  const classes = StorageService.getClasses();
  const subjects = StorageService.getSubjects();
  const students = StorageService.getStudents();
  const exams = StorageService.getExaminations();
  const marks = StorageService.getMarks();

  const reportSheetRef = useRef<HTMLDivElement>(null);

  const [selectedReportId, setSelectedReportId] = useState<number>(18);
  const [selectedClassId, setSelectedClassId] = useState<string>(classes[0]?.id || 'ALL');
  const [selectedSectionId, setSelectedSectionId] = useState<string>('ALL');
  const [selectedExamId, setSelectedExamId] = useState<string>('');
  const [selectedSubjectFilter, setSelectedSubjectFilter] = useState<string>('ALL');
  const [selectedStudentId, setSelectedStudentId] = useState<string>(students[0]?.id || '');
  const [dateFilter, setDateFilter] = useState<string>('');
  const [monthFilter, setMonthFilter] = useState<string>(() => new Date().toISOString().slice(0, 7));
  const [generatedNotice, setGeneratedNotice] = useState<string>('');

  const selectedReport = REPORT_TYPES.find((r) => r.id === selectedReportId) || REPORT_TYPES[0];
  const isExamResultReport = [2, 3, 4, 5, 6, 7, 8, 18, 19].includes(selectedReportId);
  const needsDateFilter = [10, 21, 22, 23].includes(selectedReportId);
  const needsMonthFilter = selectedReportId === 11;
  const supportsSubjectFilter = isExamResultReport || [9, 16, 23].includes(selectedReportId);

  // For exam result reports, if 'ALL' class is selected, automatically resolve to first class that has exams (or first class)
  const effectiveClassIdForExam = useMemo(() => {
    if (selectedClassId !== 'ALL') return selectedClassId;
    if (exams.length > 0) return exams[0].classId;
    return classes[0]?.id || '';
  }, [selectedClassId, exams, classes]);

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

  const targetStudent =
    scopedStudents.find((s) => s.id === selectedStudentId) ||
    students.find((s) => s.id === selectedStudentId) ||
    scopedStudents[0] ||
    students[0];

  const classExams = useMemo(() => {
    return exams.filter((ex) => {
      if (effectiveClassIdForExam && ex.classId !== effectiveClassIdForExam) return false;
      if (selectedSectionId === 'ALL') return true;
      return ex.sectionId === 'ALL' || ex.sectionId === selectedSectionId;
    });
  }, [exams, effectiveClassIdForExam, selectedSectionId]);

  // Match exam category smartly when user picks report 2..7 if user hasn't manually overridden or current exam doesn't fit
  const categoryMatchedExam = useMemo(() => {
    if (selectedReportId === 2) return classExams.find((ex) => /monthly/i.test(ex.category));
    if (selectedReportId === 3) return classExams.find((ex) => /weekly|quiz/i.test(ex.category));
    if (selectedReportId === 4) return classExams.find((ex) => /first term/i.test(ex.category));
    if (selectedReportId === 5) return classExams.find((ex) => /mid-term/i.test(ex.category));
    if (selectedReportId === 6) return classExams.find((ex) => /final/i.test(ex.category));
    if (selectedReportId === 7) return classExams.find((ex) => /annual/i.test(ex.category));
    return undefined;
  }, [selectedReportId, classExams]);

  const activeExam =
    classExams.find((ex) => ex.id === selectedExamId) || categoryMatchedExam || classExams[0] || null;

  const examPapers = activeExam?.subjects || subjects.map((s) => ({
    subjectName: s.name,
    totalMarks: 100,
    passMarks: 60,
    teacherName: 'Teacher',
  }));

  const effectiveSubject =
    selectedReportId === 8 || selectedReportId === 19
      ? selectedSubjectFilter !== 'ALL' && examPapers.some((p) => p.subjectName === selectedSubjectFilter)
        ? selectedSubjectFilter
        : examPapers[0]?.subjectName || 'ALL'
      : selectedSubjectFilter !== 'ALL' &&
        (isExamResultReport
          ? examPapers.some((p) => p.subjectName === selectedSubjectFilter)
          : subjects.some((s) => s.name === selectedSubjectFilter))
      ? selectedSubjectFilter
      : 'ALL';

  const consolidatedPreview = useMemo(() => {
    if (!activeExam) return null;
    const activeScoped = scopedStudents.filter((s) => s.status === 'Active');
    return computeConsolidatedClassResult(activeExam, activeScoped, marks);
  }, [activeExam, scopedStudents, marks]);

  const subjectPreview = useMemo(() => {
    if (!activeExam || effectiveSubject === 'ALL') return null;
    const paper = examPapers.find((p) => p.subjectName === effectiveSubject);
    const activeScoped = scopedStudents.filter((s) => s.status === 'Active');
    return computeSubjectWiseResult(
      activeExam,
      effectiveSubject,
      paper?.totalMarks || 100,
      activeScoped,
      marks
    );
  }, [activeExam, effectiveSubject, examPapers, scopedStudents, marks]);

  const genericReportData = useMemo(() => {
    if (isExamResultReport) return null;
    return buildNonExamReportData({
      reportId: selectedReportId,
      classId: selectedClassId,
      sectionId: selectedSectionId,
      studentId: targetStudent?.id || '',
      dateFilter,
      monthFilter,
      subjectFilter: selectedSubjectFilter,
    });
  }, [
    isExamResultReport,
    selectedReportId,
    selectedClassId,
    selectedSectionId,
    targetStudent?.id,
    dateFilter,
    monthFilter,
    selectedSubjectFilter,
    students,
    marks,
    exams,
  ]);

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

  // PDF Generator using jsPDF and autoTable
  const handleGeneratePDF = () => {
    if (isExamResultReport && activeExam && selClass) {
      const secLabel = selectedSectionId === 'ALL' ? 'All Sections' : `Section ${selectedSectionId}`;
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
    }`;
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9);
    doc.setTextColor(100, 116, 139);
    doc.text(`Scope: ${scopeText} | Academic Year: ${settings.academicYear} | Issued: ${new Date().toLocaleDateString()}`, 14, 43);

    if (selectedReportId === 1 && targetStudent) {
      if (targetStudent.photoUrl && targetStudent.photoUrl.startsWith('data:image/')) {
        try {
          const fmt = targetStudent.photoUrl.startsWith('data:image/png') ? 'PNG' : 'JPEG';
          doc.addImage(targetStudent.photoUrl, fmt, pageWidth - 36, 32, 22, 27.5);
        } catch {
          // ignore if unsupported format
        }
      }
      doc.setFont('helvetica', 'bold');
      doc.setTextColor(15, 23, 42);
      doc.text(
        `Student: ${targetStudent.name} (Roll #${targetStudent.rollNo} • Adm: ${targetStudent.admissionNo})`,
        14,
        50
      );
      doc.setFont('helvetica', 'normal');
      doc.text(
        `Class: ${targetStudent.className} - ${targetStudent.sectionName} | Father: ${targetStudent.fatherName} (${targetStudent.parentContact})`,
        14,
        55
      );
    }

    const tableHead = genericReportData ? [genericReportData.columns] : [];
    const tableBody = genericReportData ? genericReportData.rows : [];

    autoTable(doc, {
      startY: selectedReportId === 1 ? 62 : 48,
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
              Obtained: r.obtainedMarks ?? '-',
              'Max Marks': r.maxMarks,
              'Percentage (%)': r.percentage !== null ? `${r.percentage}%` : '-',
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
                row[p.subjectName] = m && m.obtainedMarks !== null ? m.obtainedMarks : '-';
              });
              row['Total Obtained'] = r.totalObtained;
              row['Total Max'] = r.totalMaxEntered;
              row['Overall %'] = r.percentage !== null ? `${r.percentage}%` : '-';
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
  }`;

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
                Official School Reports & Result Printing Center
              </h2>
              <p className="text-xs text-slate-500">
                Choose any of the 23 Reports below, set Class/Section/Date filters, click <strong>Generate Report</strong>, then Print or Export PDF/Excel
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
              <span>Download PDF</span>
            </button>
          </div>
        </div>

        {/* Dynamic Report Selection & Filters */}
        <div className="mt-4 pt-4 border-t border-slate-100 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
          <div className="sm:col-span-2 lg:col-span-1">
            <label className="block text-slate-600 mb-1 font-bold">
              1. Select Report Type (23 Types)
            </label>
            <select
              value={selectedReportId}
              onChange={(e) => {
                setSelectedReportId(Number(e.target.value));
                setGeneratedNotice('');
              }}
              className="w-full p-2.5 rounded-xl border-2 border-indigo-200 bg-indigo-50/40 font-bold text-slate-900 focus:border-indigo-500 outline-none"
            >
              {REPORT_CATEGORIES.map((cat) => (
                <optgroup key={cat} label={cat}>
                  {REPORT_TYPES.filter((r) => r.category === cat).map((r) => (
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
                setSelectedClassId(e.target.value);
                setSelectedSectionId('ALL');
                setSelectedExamId('');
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
              onChange={(e) => setSelectedSectionId(e.target.value)}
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
                {selectedReportId !== 8 && selectedReportId !== 19 && (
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

          {selectedReportId === 1 && (
            <div>
              <label className="block text-slate-500 mb-1 font-semibold">4. Select Student</label>
              <select
                value={targetStudent?.id || ''}
                onChange={(e) => setSelectedStudentId(e.target.value)}
                className="w-full p-2.5 rounded-xl border border-slate-300 bg-slate-50 font-medium"
              >
                {scopedStudents.length === 0 ? (
                  <option value="">No Students in Scope</option>
                ) : (
                  scopedStudents.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name} (Roll #{s.rollNo})
                    </option>
                  ))
                )}
              </select>
            </div>
          )}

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
        className="bg-white rounded-2xl border border-slate-200/80 shadow-xs p-6 sm:p-8 max-w-6xl mx-auto space-y-6"
      >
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

        {/* Individual Student Bio Header for Report #1 */}
        {selectedReportId === 1 && targetStudent && (
          <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 flex items-center gap-4 text-xs">
            <div className="w-16 h-20 rounded-lg bg-emerald-800 text-white flex items-center justify-center font-bold text-xl overflow-hidden shrink-0">
              {targetStudent.photoUrl ? (
                <img src={targetStudent.photoUrl} alt={targetStudent.name} className="w-full h-full object-cover" />
              ) : (
                <User className="w-7 h-7" />
              )}
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-x-6 gap-y-1 flex-1">
              <div>
                <span className="text-slate-500">Student Name:</span>{' '}
                <strong className="text-slate-900">{targetStudent.name}</strong>
              </div>
              <div>
                <span className="text-slate-500">Roll / Adm No:</span>{' '}
                <strong className="font-mono">{targetStudent.rollNo} / {targetStudent.admissionNo}</strong>
              </div>
              <div>
                <span className="text-slate-500">Class & Section:</span>{' '}
                <strong>{targetStudent.className} - {targetStudent.sectionName}</strong>
              </div>
              <div>
                <span className="text-slate-500">Father's Name:</span>{' '}
                <strong>{targetStudent.fatherName}</strong>
              </div>
              <div>
                <span className="text-slate-500">Contact:</span>{' '}
                <strong className="font-mono">{targetStudent.parentContact}</strong>
              </div>
              <div>
                <span className="text-slate-500">Status:</span>{' '}
                <strong className="text-emerald-700">{targetStudent.status}</strong>
              </div>
            </div>
          </div>
        )}

        {/* Exam Result Reports Preview (2-8, 18, 19) */}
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
          ) : effectiveSubject !== 'ALL' && subjectPreview ? (
            <div className="space-y-3">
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
                <div className="p-2.5 rounded-lg bg-slate-50 border border-slate-200">
                  Average: <strong>{subjectPreview.stats.averagePct ?? 0}%</strong>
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
                      subjectPreview.rows.map((r) => (
                        <tr key={r.student.id}>
                          <td className="py-2 px-2.5 text-center font-mono font-bold">{r.student.rollNo}</td>
                          <td className="py-2 px-2.5 font-bold text-slate-900">{r.student.name}</td>
                          <td className="py-2 px-2 text-center">{r.student.sectionId}</td>
                          <td className="py-2 px-2.5 text-center font-mono font-bold">{r.obtainedMarks ?? '-'}</td>
                          <td className="py-2 px-2.5 text-center font-mono">{r.maxMarks}</td>
                          <td className="py-2 px-2.5 text-center font-mono font-bold">{r.percentage !== null ? `${r.percentage}%` : '-'}</td>
                          <td className="py-2 px-2.5 text-center font-bold">{r.grade}</td>
                          <td className="py-2 px-2.5 text-center font-bold">{r.result}</td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          ) : consolidatedPreview ? (
            <div className="space-y-3">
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
                <div className="p-2.5 rounded-lg bg-slate-50 border border-slate-200">
                  Pass Rate: <strong>{consolidatedPreview.stats.passRatePct ?? 0}%</strong>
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
                      consolidatedPreview.rows.map((r) => (
                        <tr key={r.student.id}>
                          <td className="py-2 px-2 text-center font-mono font-bold">{r.rank ? `#${r.rank}` : '-'}</td>
                          <td className="py-2 px-2 text-center font-mono font-bold">{r.student.rollNo}</td>
                          <td className="py-2 px-2.5 font-bold text-slate-900">{r.student.name}</td>
                          <td className="py-2 px-2 text-center">{r.student.sectionId}</td>
                          {examPapers.map((p) => {
                            const m = r.subjectMarks[p.subjectName];
                            return (
                              <td key={p.subjectName} className="py-2 px-1.5 text-center font-mono">
                                {m && m.obtainedMarks !== null ? m.obtainedMarks : '-'}
                              </td>
                            );
                          })}
                          <td className="py-2 px-2 text-center font-mono font-bold">
                            {r.hasAnyMark ? `${r.totalObtained}/${r.totalMaxEntered}` : '-'}
                          </td>
                          <td className="py-2 px-2 text-center font-mono font-bold">
                            {r.percentage !== null ? `${r.percentage}%` : '-'}
                          </td>
                          <td className="py-2 px-2 text-center font-bold">{r.grade}</td>
                          <td className="py-2 px-2 text-center font-bold">{r.result}</td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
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
                    {genericReportData.rows.map((row, idx) => (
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
              </div>
            )}
          </div>
        ) : null}

        {/* Signatures Footer */}
        <div className="pt-8 border-t border-slate-200 flex items-center justify-between text-xs text-slate-600">
          <div className="border-t border-slate-400 w-44 pt-1 font-semibold">Class Teacher Signature</div>
          <div className="border-t border-slate-400 w-44 pt-1 font-semibold text-right">Principal / Head of School</div>
        </div>
      </div>
    </div>
  );
};
