import React, { useState, useMemo } from 'react';
import { StorageService } from '../../db/storage';
import { useCloudSync } from '../../hooks/useCloudSync';
import {
  FileText,
  Download,
  Printer,
  FileSpreadsheet,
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

  // Active Report Selection (23 types from Section 23)
  const [selectedReportId, setSelectedReportId] = useState<number>(8);
  const [selectedClassId, setSelectedClassId] = useState<string>(classes[0]?.id || 'c9');
  const [selectedSectionId, setSelectedSectionId] = useState<string>('ALL');
  const [selectedExamId, setSelectedExamId] = useState<string>('');
  const [selectedSubjectFilter, setSelectedSubjectFilter] = useState<string>('ALL');
  const [selectedStudentId, setSelectedStudentId] = useState<string>(students[0]?.id || '');

  const REPORT_TYPES = [
    { id: 1, name: 'Complete Individual Student Portfolio', category: 'Individual' },
    { id: 2, name: 'Monthly Academic Report', category: 'Academic' },
    { id: 3, name: 'Weekly Test Report', category: 'Academic' },
    { id: 4, name: 'First Term Examination Report', category: 'Academic' },
    { id: 5, name: 'Mid-Term Examination Report', category: 'Academic' },
    { id: 6, name: 'Final-Term Examination Report', category: 'Academic' },
    { id: 7, name: 'Annual Academic Report', category: 'Academic' },
    { id: 8, name: 'Subject-Wise Result Report', category: 'Academic' },
    { id: 9, name: 'Students Below 60% Low Marks Report', category: 'Alerts' },
    { id: 10, name: 'Daily Attendance Report', category: 'Attendance' },
    { id: 11, name: 'Monthly Attendance Report', category: 'Attendance' },
    { id: 12, name: 'Annual Attendance Report', category: 'Attendance' },
    { id: 13, name: 'Consecutive Absence (≥2 Days) Report', category: 'Alerts' },
    { id: 14, name: 'Repeated Notebook Missing Report', category: 'Alerts' },
    { id: 15, name: 'Repeated Textbook Missing Report', category: 'Alerts' },
    { id: 16, name: 'Repeated Complaint (3x Discipline) Report', category: 'Alerts' },
    { id: 17, name: 'Parent Meeting & Follow-Up Report', category: 'Communication' },
    { id: 18, name: 'Class-Wise Student Performance Report', category: 'Analytics' },
    { id: 19, name: 'Subject-Wise Performance Report', category: 'Analytics' },
    { id: 20, name: 'Students Requiring Attention Report', category: 'Alerts' },
    { id: 21, name: 'Hygiene and Uniform Inspection Report', category: 'Daily Monitoring' },
    { id: 22, name: 'Teacher Observation & Feedback Report', category: 'Daily Monitoring' },
    { id: 23, name: 'Daily Activity & Co-Curricular Report', category: 'Daily Monitoring' },
  ];

  const selectedReport = REPORT_TYPES.find((r) => r.id === selectedReportId) || REPORT_TYPES[0];
  const targetStudent = students.find((s) => s.id === selectedStudentId) || students[0];
  const selClass = classes.find((c) => c.id === selectedClassId) || classes[0];
  const availableSections = selClass?.sections || ['A', 'B', 'C', 'D'];
  const isExamResultReport = [2, 3, 4, 5, 6, 7, 8, 18, 19].includes(selectedReportId);

  const classExams = useMemo(() => {
    return exams.filter((ex) => {
      if (ex.classId !== selectedClassId) return false;
      if (selectedSectionId === 'ALL') return true;
      return ex.sectionId === 'ALL' || ex.sectionId === selectedSectionId;
    });
  }, [exams, selectedClassId, selectedSectionId]);

  const activeExam = classExams.find((ex) => ex.id === selectedExamId) || classExams[0] || null;

  const filteredScopeStudents = useMemo(() => {
    return students.filter((s) => {
      if (s.classId !== selectedClassId || s.status !== 'Active') return false;
      if (selectedSectionId !== 'ALL' && s.sectionId !== selectedSectionId) return false;
      return true;
    });
  }, [students, selectedClassId, selectedSectionId]);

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
      : selectedSubjectFilter !== 'ALL' && examPapers.some((p) => p.subjectName === selectedSubjectFilter)
      ? selectedSubjectFilter
      : 'ALL';

  const consolidatedPreview = useMemo(() => {
    if (!activeExam) return null;
    return computeConsolidatedClassResult(activeExam, filteredScopeStudents, marks);
  }, [activeExam, filteredScopeStudents, marks]);

  const subjectPreview = useMemo(() => {
    if (!activeExam || effectiveSubject === 'ALL') return null;
    const paper = examPapers.find((p) => p.subjectName === effectiveSubject);
    return computeSubjectWiseResult(
      activeExam,
      effectiveSubject,
      paper?.totalMarks || 100,
      filteredScopeStudents,
      marks
    );
  }, [activeExam, effectiveSubject, examPapers, filteredScopeStudents, marks]);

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

    const doc = new jsPDF();
    const pageWidth = doc.internal.pageSize.getWidth();

    // 1. School Header Banner
    doc.setFillColor(6, 95, 70); // Emerald 800
    doc.rect(0, 0, pageWidth, 28, 'F');

    doc.setTextColor(255, 255, 255);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(13);
    doc.text('GREEN ISLAND FOUNDATION SCHOOL', pageWidth / 2, 11, { align: 'center' });

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.5);
    doc.text('(A Project of GIT)', pageWidth / 2, 16, { align: 'center' });
    doc.text('144-D Hali Road, P.E.C.H.S, Block 2, Karachi • info@greenisland.edu.pk', pageWidth / 2, 21, {
      align: 'center',
    });

    // 2. Report Subheading
    doc.setTextColor(30, 41, 59);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(12);
    doc.text(selectedReport.name.toUpperCase(), 14, 38);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9);
    doc.setTextColor(100, 116, 139);
    doc.text(`Academic Year: ${settings.academicYear} | Issued Date: ${new Date().toLocaleDateString()}`, 14, 43);

    let tableHead: string[][] = [];
    let tableBody: (string | number)[][] = [];

    if (selectedReportId === 1 && targetStudent) {
      // Individual Student Portfolio
      if (targetStudent.photoUrl && targetStudent.photoUrl.startsWith('data:image/')) {
        try {
          const fmt = targetStudent.photoUrl.startsWith('data:image/png') ? 'PNG' : 'JPEG';
          doc.addImage(targetStudent.photoUrl, fmt, pageWidth - 36, 32, 22, 27.5);
        } catch {
          // ignore if image format unsupported by jsPDF
        }
      }
      doc.setFont('helvetica', 'bold');
      doc.setTextColor(15, 23, 42);
      doc.text(`Student: ${targetStudent.name} (Roll #${targetStudent.rollNo} • Adm: ${targetStudent.admissionNo})`, 14, 50);
      doc.setFont('helvetica', 'normal');
      doc.text(`Class: ${targetStudent.className} - ${targetStudent.sectionName} | Parent: ${targetStudent.fatherName} (${targetStudent.parentContact})`, 14, 55);

      const stdMarks = marks.filter((m) => m.studentId === targetStudent.id);
      tableHead = [['Subject', 'Total Marks', 'Obtained', 'Percentage', 'Grade', 'Teacher']];
      tableBody = stdMarks.map((m) => [
        m.subjectName,
        m.totalMarks,
        m.obtainedMarks ?? 'N/A',
        `${m.percentage}%`,
        m.grade,
        m.teacherName,
      ]);
    } else if (selectedReportId === 9) {
      // Students Below 60%
      const lowMarksList = marks.filter((m) => m.percentage !== null && m.percentage < 60);
      tableHead = [['Student Name', 'Roll #', 'Subject', 'Obtained / Total', 'Percentage', 'Teacher']];
      tableBody = lowMarksList.map((m) => [
        m.studentName,
        m.rollNo,
        m.subjectName,
        `${m.obtainedMarks} / ${m.totalMarks}`,
        `${m.percentage}%`,
        m.teacherName,
      ]);
    } else if (selectedReportId === 13) {
      // Consecutive Absence
      const attList = StorageService.getStudentsRequiringParentContact().filter((i) =>
        i.alerts.some((a) => a.category === 'Consecutive Absence')
      );
      tableHead = [['Student Name', 'Roll #', 'Class', 'Parent Contact', 'Alert Reason']];
      tableBody = attList.map((i) => [
        i.student.name,
        i.student.rollNo,
        `${i.student.className}-${i.student.sectionName}`,
        i.student.parentContact,
        i.alerts.find((a) => a.category === 'Consecutive Absence')?.description || '',
      ]);
    } else {
      // Generic Class / Section Summary
      const classStudents = students.filter(
        (s) => s.classId === selectedClassId && s.sectionId === selectedSectionId
      );
      tableHead = [['Roll #', 'Student Name', 'Father Name', 'Admission No', 'Parent Contact', 'Status']];
      tableBody = classStudents.map((s) => [
        s.rollNo,
        s.name,
        s.fatherName,
        s.admissionNo,
        s.parentContact,
        s.status,
      ]);
    }

    autoTable(doc, {
      startY: selectedReportId === 1 ? 62 : 48,
      head: tableHead,
      body: tableBody,
      theme: 'grid',
      headStyles: {
        fillColor: [6, 95, 70],
        textColor: 255,
        fontStyle: 'bold',
        fontSize: 9,
      },
      styles: {
        fontSize: 8,
        cellPadding: 3,
      },
      alternateRowStyles: {
        fillColor: [248, 250, 252],
      },
    });

    // Signatures footer
    const finalY = (doc as any).lastAutoTable?.finalY || 150;
    if (finalY + 30 < doc.internal.pageSize.getHeight()) {
      doc.setFontSize(8);
      doc.setTextColor(71, 85, 105);
      doc.text('_________________________', 20, finalY + 25);
      doc.text('Class Teacher Signature', 20, finalY + 30);

      doc.text('_________________________', pageWidth - 70, finalY + 25);
      doc.text('Principal / Head of School', pageWidth - 70, finalY + 30);
    }

    doc.save(`GIFS_${selectedReport.name.replace(/\s+/g, '_')}_${new Date().toISOString().split('T')[0]}.pdf`);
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

    const classStudents = students.filter(
      (s) => s.classId === selectedClassId && (selectedSectionId === 'ALL' || s.sectionId === selectedSectionId)
    );
    const data = classStudents.map((s) => ({
      'Roll No': s.rollNo,
      'Student Name': s.name,
      'Father Name': s.fatherName,
      'Admission No': s.admissionNo,
      'Class': s.className,
      'Section': s.sectionName,
      'Parent Contact': s.parentContact,
      'Status': s.status,
    }));

    const worksheet = XLSX.utils.json_to_sheet(data);
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, worksheet, 'Report');
    XLSX.writeFile(workbook, `GIFS_${selectedReport.name.replace(/\s+/g, '_')}.xlsx`);
  };

  return (
    <div className="space-y-6">
      {/* Header */}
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
                Preview Class-Wise, Section-Wise & Subject-Wise Exam Results, Print directly, or Export Official PDF & Excel
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
            <button
              onClick={() => window.print()}
              className="flex-1 sm:flex-none px-3.5 py-2 bg-slate-800 hover:bg-slate-900 text-white rounded-xl text-xs font-bold shadow-xs flex items-center justify-center gap-1.5 transition-colors"
            >
              <Printer className="w-4 h-4" />
              <span>Print Report</span>
            </button>
            <button
              onClick={handleExportExcel}
              className="flex-1 sm:flex-none px-3.5 py-2 bg-white border border-slate-200 hover:border-emerald-500 text-slate-700 hover:text-emerald-700 rounded-xl text-xs font-semibold shadow-xs flex items-center justify-center gap-1.5 transition-colors"
            >
              <FileSpreadsheet className="w-4 h-4 text-emerald-600" />
              <span>Export Excel</span>
            </button>
            <button
              onClick={handleGeneratePDF}
              className="flex-1 sm:flex-none px-4 py-2 bg-emerald-700 hover:bg-emerald-800 text-white font-bold rounded-xl text-xs shadow-xs flex items-center justify-center gap-1.5 transition-colors"
            >
              <Download className="w-4 h-4" />
              <span>Download Official PDF</span>
            </button>
          </div>
        </div>

        {/* Filters */}
        <div className="mt-4 pt-4 border-t border-slate-100 grid grid-cols-1 sm:grid-cols-4 gap-3 text-xs">
          <div>
            <label className="block text-slate-500 mb-1 font-semibold">Select Report Type (23 Available)</label>
            <select
              value={selectedReportId}
              onChange={(e) => setSelectedReportId(Number(e.target.value))}
              className="w-full p-2 rounded-xl border border-slate-300 bg-slate-50 font-bold text-slate-900"
            >
              {REPORT_TYPES.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.id}. {r.name}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-slate-500 mb-1 font-semibold">Filter Class</label>
            <select
              value={selectedClassId}
              onChange={(e) => setSelectedClassId(e.target.value)}
              className="w-full p-2 rounded-xl border border-slate-300 bg-slate-50 font-medium"
            >
              {classes.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-slate-500 mb-1 font-semibold">Filter Section</label>
            <select
              value={selectedSectionId}
              onChange={(e) => setSelectedSectionId(e.target.value)}
              className="w-full p-2 rounded-xl border border-slate-300 bg-slate-50 font-medium"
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
            <>
              <div>
                <label className="block text-slate-500 mb-1 font-semibold">Select Examination</label>
                <select
                  value={activeExam?.id || ''}
                  onChange={(e) => setSelectedExamId(e.target.value)}
                  className="w-full p-2 rounded-xl border border-slate-300 bg-slate-50 font-bold text-slate-900"
                >
                  {classExams.length === 0 ? (
                    <option value="">No Exam Configured</option>
                  ) : (
                    classExams.map((ex) => (
                      <option key={ex.id} value={ex.id}>
                        {ex.name} ({ex.category})
                      </option>
                    ))
                  )}
                </select>
              </div>

              <div>
                <label className="block text-slate-500 mb-1 font-semibold">Subject Scope</label>
                <select
                  value={effectiveSubject}
                  onChange={(e) => setSelectedSubjectFilter(e.target.value)}
                  className="w-full p-2 rounded-xl border border-slate-300 bg-slate-50 font-semibold text-emerald-800"
                >
                  {selectedReportId !== 8 && selectedReportId !== 19 && (
                    <option value="ALL">All Subjects (Consolidated)</option>
                  )}
                  {examPapers.map((p) => (
                    <option key={p.subjectName} value={p.subjectName}>
                      {p.subjectName} (/{p.totalMarks})
                    </option>
                  ))}
                </select>
              </div>
            </>
          )}

          {selectedReportId === 1 && (
            <div>
              <label className="block text-slate-500 mb-1 font-semibold">Select Individual Student</label>
              <select
                value={selectedStudentId}
                onChange={(e) => setSelectedStudentId(e.target.value)}
                className="w-full p-2 rounded-xl border border-slate-300 bg-slate-50 font-medium"
              >
                {students.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name} (Roll #{s.rollNo})
                  </option>
                ))}
              </select>
            </div>
          )}
        </div>
      </div>

      {/* Report Preview Document */}
      <div className="bg-white rounded-2xl border border-slate-200/80 shadow-xs p-6 sm:p-8 max-w-6xl mx-auto space-y-6">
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
            Green Island Foundation School
          </h1>
          <p className="text-xs text-emerald-800 font-bold">
            (A Project of GIT)
          </p>
          <p className="text-[11px] text-slate-500 font-medium">
            144-D Hali Road, P.E.C.H.S, Block 2, Karachi • Phone: 021-3498-5521 • info@greenisland.edu.pk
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
              Class: <strong>{selClass?.name} - {selectedSectionId === 'ALL' ? 'All Sections' : `Section ${selectedSectionId}`}</strong> • Academic Year: <strong>{settings.academicYear}</strong>
            </p>
          </div>
          <div className="text-right text-slate-500">
            <span>Date Generated: <strong>{new Date().toLocaleDateString()}</strong></span>
          </div>
        </div>

        {/* Live Exam Result Table Preview */}
        {isExamResultReport && activeExam ? (
          effectiveSubject !== 'ALL' && subjectPreview ? (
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
                    {subjectPreview.rows.map((r) => (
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
                    ))}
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
                    {consolidatedPreview.rows.map((r) => (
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
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          ) : null
        ) : (
          <div className="p-4 bg-slate-50 rounded-xl border border-slate-200 text-xs text-slate-600 flex items-center justify-between no-print">
            <span>
              Previewing live database records. Click <strong>Download Official PDF</strong> or <strong>Print Report</strong> above for formal print output.
            </span>
            <button
              onClick={handleGeneratePDF}
              className="text-emerald-700 font-bold hover:underline shrink-0 ml-4"
            >
              Export PDF →
            </button>
          </div>
        )}

        {/* Signatures Footer */}
        <div className="pt-8 border-t border-slate-200 flex items-center justify-between text-xs text-slate-600">
          <div className="border-t border-slate-400 w-44 pt-1 font-semibold">Class Teacher Signature</div>
          <div className="border-t border-slate-400 w-44 pt-1 font-semibold text-right">Principal / Head of School</div>
        </div>
      </div>
    </div>
  );
};
