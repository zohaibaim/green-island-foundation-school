import React, { useState, useMemo, useEffect } from 'react';
import { StorageService } from '../../db/storage';
import { useAuth } from '../../context/AuthContext';
import { useCloudSync } from '../../hooks/useCloudSync';
import { Examination, ExaminationCategory, ExamSubjectGroup, StudentMarkRecord, Student } from '../../types';
import { OFFICIAL_EXAM_TERMS } from '../../db/initialData';
import {
  GraduationCap,
  Save,
  CheckCircle2,
  AlertTriangle,
  Download,
  Table,
  Layers,
  Plus,
  Edit3,
  Trash2,
  Lock,
  Calendar,
  Award,
  Sparkles,
  CheckSquare,
  Square,
  Upload,
  FileSpreadsheet,
  X,
  Printer,
  Eye,
} from 'lucide-react';
import * as XLSX from 'xlsx';
import {
  exportExamSectionTemplateWorkbook,
  exportExamAllSectionsWorkbook,
  exportExamGroupWiseWorkbook,
  parseMultipleExamMarksFiles,
  ParsedExamWorkbookResult,
  isElectiveClassName,
  isElectivePriorityScope,
  isStudentEnrolledInPaper,
  getStudentEnrolledPapers,
  getStudentExamGroupLabel,
  calculateExactPercentage,
  getMarkExactPercentage,
  classifyMarkInput,
  isMarkAbsent,
  isMarkLeave,
  normalizeSectionCode,
} from '../../utils/examExcelUtils';
import { StudentSubjectGroupsPanel } from './StudentSubjectGroupsPanel';
import {
  computeConsolidatedClassResult,
  computeSubjectWiseResult,
  generateClassOrSectionResultPDF,
  generateSubjectWiseResultPDF,
  generateStudentResultCardPDF,
  ConsolidatedStudentResult,
} from '../../utils/examResultReportUtils';
import { AdminPasswordConfirmModal } from '../common/AdminPasswordConfirmModal';

type PaperConfig = {
  subjectName: string;
  enabled: boolean;
  totalMarks: number;
  passMarks: number;
};

export const ExaminationsManager: React.FC<{ onSelectStudent: (id: string) => void }> = ({
  onSelectStudent,
}) => {
  const { currentUser, currentRole, canCreateExams, canEnterMarksForSubject, canBulkUploadExamMarks, canAccessAdminSettings } = useAuth();
  const isAdmin = canAccessAdminSettings();
  const [cloudExamTick, setCloudExamTick] = useState(0);
  const classes = useMemo(() => StorageService.getClasses(), [cloudExamTick]);
  const subjects = useMemo(() => StorageService.getSubjects(), [cloudExamTick]);
  const settings = useMemo(() => StorageService.getSettings(), [cloudExamTick]);

  const [allStudents, setAllStudents] = useState<Student[]>(() => StorageService.getStudents());
  const [allExams, setAllExams] = useState<Examination[]>(() => StorageService.getExaminations());
  const [allMarks, setAllMarks] = useState<StudentMarkRecord[]>(() => StorageService.getMarks());
  const isDirtyRef = React.useRef(false);

  useEffect(() => {
    setAllStudents(StorageService.getStudents());
    setAllExams(StorageService.getExaminations());
    setAllMarks(StorageService.getMarks());
  }, []);

  useCloudSync(() => {
    setAllStudents(StorageService.getStudents());
    setAllExams(StorageService.getExaminations());
    setAllMarks(StorageService.getMarks());
    if (!isDirtyRef.current) {
      setCloudExamTick((t) => t + 1);
    }
  });

  const parseClassToken = (token: string): { classId: string; sectionId: string } | null => {
    const trimmed = token.trim();
    if (!trimmed) return null;
    const lastDash = trimmed.lastIndexOf('-');
    const clsPart = lastDash > -1 ? trimmed.slice(0, lastDash).trim() : trimmed;
    const secPart = lastDash > -1 ? trimmed.slice(lastDash + 1).trim().toUpperCase().replace(/^SECTION\s+/i, '') : 'A';
    const found = classes.find((c) => c.name.toLowerCase() === clsPart.toLowerCase() || c.id === clsPart);
    if (!found) return null;
    return {
      classId: found.id,
      sectionId: secPart === 'ALL' ? found.sections[0] || 'A' : secPart,
    };
  };

  // Teacher quick shortcuts (only their assigned class + section + subject combinations)
  const teacherShortcuts = useMemo(() => {
    if (!currentUser || (currentRole !== 'subject_teacher' && currentRole !== 'class_teacher')) return [];
    const list: { classId: string; className: string; sectionId: string; subjectName: string }[] = [];
    const seen = new Set<string>();

    (currentUser.assignedSubjects || []).forEach((as) => {
      if (as.classId && as.classId !== 'ALL') {
        const cls = classes.find((c) => c.id === as.classId);
        const sec = !as.sectionId || as.sectionId === 'ALL' ? cls?.sections[0] || 'A' : as.sectionId;
        const key = `${as.classId}|${sec}|${as.subjectName}`;
        if (cls && !seen.has(key)) {
          seen.add(key);
          list.push({ classId: cls.id, className: cls.name, sectionId: sec, subjectName: as.subjectName });
        }
      } else if (as.className) {
        const parsed = parseClassToken(as.className);
        if (parsed) {
          const cls = classes.find((c) => c.id === parsed.classId);
          const key = `${parsed.classId}|${parsed.sectionId}|${as.subjectName}`;
          if (cls && !seen.has(key)) {
            seen.add(key);
            list.push({ classId: cls.id, className: cls.name, sectionId: parsed.sectionId, subjectName: as.subjectName });
          }
        }
      }
    });

    if (list.length === 0 && (currentUser.selectedSubjectNames?.length || 0) > 0) {
      const clsTokens = currentUser.assignedClasses || [];
      clsTokens.forEach((tok) => {
        const parsed = parseClassToken(tok);
        if (!parsed) return;
        const cls = classes.find((c) => c.id === parsed.classId);
        if (!cls) return;
        (currentUser.selectedSubjectNames || []).forEach((subj) => {
          const key = `${cls.id}|${parsed.sectionId}|${subj}`;
          if (!seen.has(key)) {
            seen.add(key);
            list.push({ classId: cls.id, className: cls.name, sectionId: parsed.sectionId, subjectName: subj });
          }
        });
      });
    }

    return list;
  }, [currentUser, currentRole, classes]);

  const initialClassId = useMemo(() => {
    if (teacherShortcuts.length > 0) return teacherShortcuts[0].classId;
    const token = currentUser?.inChargeClass || currentUser?.assignedClasses?.[0];
    if (token) {
      const parsed = parseClassToken(token);
      if (parsed) return parsed.classId;
    }
    return classes[0]?.id || 'c9';
  }, [teacherShortcuts, currentUser, classes]);

  const initialSectionId = useMemo(() => {
    if (teacherShortcuts.length > 0) return teacherShortcuts[0].sectionId;
    const token = currentUser?.inChargeClass || currentUser?.assignedClasses?.[0];
    if (token) {
      const parsed = parseClassToken(token);
      if (parsed) return parsed.sectionId;
    }
    return classes[0]?.sections[0] || 'A';
  }, [teacherShortcuts, currentUser, classes]);

  const initialSubject = useMemo(() => {
    if (teacherShortcuts.length > 0) return teacherShortcuts[0].subjectName;
    if (currentUser?.assignedSubjects && currentUser.assignedSubjects.length > 0) {
      return currentUser.assignedSubjects[0].subjectName;
    }
    if (currentUser?.selectedSubjectNames && currentUser.selectedSubjectNames.length > 0) {
      return currentUser.selectedSubjectNames[0];
    }
    return subjects[0]?.name || 'Mathematics';
  }, [teacherShortcuts, currentUser, subjects]);

  const [activeView, setActiveView] = useState<
    'subject_entry' | 'consolidated_sheet' | 'result_preview' | 'create_exams'
  >('subject_entry');
  const [selectedClassId, setSelectedClassId] = useState<string>(initialClassId);
  const [selectedSectionId, setSelectedSectionId] = useState<string>(initialSectionId);
  const [resultSectionScope, setResultSectionScope] = useState<string>('ALL');
  const [resultSubjectFilter, setResultSubjectFilter] = useState<string>('ALL');
  const [resultSortMode, setResultSortMode] = useState<'roll' | 'rank'>('roll');
  const [previewStudentCard, setPreviewStudentCard] = useState<ConsolidatedStudentResult | null>(null);
  const [selectedExamId, setSelectedExamId] = useState<string>('');
  const [selectedSubject, setSelectedSubject] = useState<string>(initialSubject);
  const [saveSuccessMsg, setSaveSuccessMsg] = useState<string>('');
  const [actionErrorMsg, setActionErrorMsg] = useState<string>('');
  const [justCreatedExams, setJustCreatedExams] = useState<Examination[]>([]);
  const [templateSectionByExam, setTemplateSectionByExam] = useState<Record<string, string>>({});
  const [groupModalExamId, setGroupModalExamId] = useState<string | null>(null);
  const [groupModalSectionScope, setGroupModalSectionScope] = useState<string>('ALL');
  const [isImportModalOpen, setIsImportModalOpen] = useState<boolean>(false);
  const [importAllSections, setImportAllSections] = useState<boolean>(true);
  const [importFileName, setImportFileName] = useState<string>('');
  const [importParseError, setImportParseError] = useState<string>('');
  const [importResult, setImportResult] = useState<ParsedExamWorkbookResult | null>(null);
  const [isParsingImport, setIsParsingImport] = useState<boolean>(false);
  const [isCleanMarksModalOpen, setIsCleanMarksModalOpen] = useState<boolean>(false);
  const [cleanClassIds, setCleanClassIds] = useState<string[]>([]);
  const [cleanScopeMode, setCleanScopeMode] = useState<'selected_exam' | 'all_exams'>('all_exams');

  const selectedClass = classes.find((c) => c.id === selectedClassId) || classes[0];
  const availableSections = selectedClass?.sections || ['A', 'B', 'C', 'D'];

  const handleClassChange = (newClassId: string) => {
    setSelectedClassId(newClassId);
    const cls = classes.find((c) => c.id === newClassId);
    if (cls && cls.sections.length > 0 && !cls.sections.includes(selectedSectionId)) {
      setSelectedSectionId(cls.sections[0]);
    }
    setResultSubjectFilter('ALL');
  };

  // Examinations available for selected class & section
  const examsForSelectedClass = useMemo(() => {
    return allExams.filter((ex) => {
      if (ex.classId !== selectedClassId) return false;
      if (activeView === 'result_preview' && resultSectionScope === 'ALL') return true;
      const targetSec = activeView === 'result_preview' ? resultSectionScope : selectedSectionId;
      return ex.sectionId === 'ALL' || ex.sectionId === targetSec;
    });
  }, [allExams, selectedClassId, selectedSectionId, activeView, resultSectionScope]);

  // Keep selectedExamId valid when class or exams list changes
  useEffect(() => {
    if (examsForSelectedClass.length === 0) {
      setSelectedExamId('');
      return;
    }
    if (!examsForSelectedClass.some((ex) => ex.id === selectedExamId)) {
      setSelectedExamId(examsForSelectedClass[0].id);
    }
  }, [examsForSelectedClass, selectedExamId]);

  const currentExam = useMemo(() => {
    return examsForSelectedClass.find((ex) => ex.id === selectedExamId) || examsForSelectedClass[0] || null;
  }, [examsForSelectedClass, selectedExamId]);

  // Configured papers inside the selected exam
  const examSubjectsList = useMemo(() => {
    if (currentExam && currentExam.subjects && currentExam.subjects.length > 0) {
      return currentExam.subjects;
    }
    return subjects.map((s) => ({
      subjectName: s.name,
      totalMarks: 100,
      passMarks: 60,
      teacherName: 'Assigned Teacher',
    }));
  }, [currentExam, subjects]);

  // Keep selectedSubject aligned with currentExam papers
  useEffect(() => {
    if (examSubjectsList.length === 0) return;
    if (!examSubjectsList.some((p) => p.subjectName === selectedSubject)) {
      const assignedPaper = examSubjectsList.find((p) =>
        canEnterMarksForSubject(p.subjectName, selectedClassId, selectedSectionId)
      );
      setSelectedSubject(assignedPaper ? assignedPaper.subjectName : examSubjectsList[0].subjectName);
    }
  }, [examSubjectsList, selectedClassId, selectedSectionId]);

  const currentPaper = useMemo(() => {
    return examSubjectsList.find((p) => p.subjectName === selectedSubject) || examSubjectsList[0];
  }, [examSubjectsList, selectedSubject]);

  const paperTotalMarks = currentPaper?.totalMarks || 100;
  const passingPct = currentExam?.passingPercentage ?? settings.lowMarksThreshold ?? 60;
  const paperPassMarks = currentPaper?.passMarks ?? Math.round((paperTotalMarks * passingPct) / 100);

  // Strict Permission Check for current (Subject, Class, Section)
  const canEditSelectedMarks = Boolean(
    currentExam && canEnterMarksForSubject(selectedSubject, selectedClassId, selectedSectionId)
  );

  // Target students for selected class & section
  const targetStudents = useMemo(() => {
    return allStudents.filter(
      (s) => s.classId === selectedClassId && s.sectionId === selectedSectionId && s.status === 'Active'
    );
  }, [allStudents, selectedClassId, selectedSectionId]);

  const targetStudentsKey = useMemo(() => targetStudents.map((s) => s.id).join(','), [targetStudents]);

  // Marks map: studentId -> { obtained, remarks }
  const [marksMap, setMarksMap] = useState<Record<string, { obtained: string; remarks: string }>>({});

  useEffect(() => {
    if (!currentExam) {
      setMarksMap({});
      return;
    }
    const existingMarks = StorageService.getMarks();
    const newMap: Record<string, { obtained: string; remarks: string }> = {};

    targetStudents.forEach((std) => {
      const existing = existingMarks.find(
        (m) =>
          m.examinationId === currentExam.id &&
          m.studentId === std.id &&
          m.subjectName === selectedSubject
      );

      if (existing && isMarkLeave(existing)) {
        newMap[std.id] = {
          obtained: 'Leave',
          remarks: existing.remarks || '',
        };
      } else if (existing && isMarkAbsent(existing)) {
        newMap[std.id] = {
          obtained: 'AB',
          remarks: existing.remarks || '',
        };
      } else if (existing && existing.obtainedMarks !== null) {
        newMap[std.id] = {
          obtained: String(existing.obtainedMarks),
          remarks: existing.remarks || '',
        };
      } else {
        newMap[std.id] = {
          obtained: '',
          remarks: '',
        };
      }
    });

    setMarksMap(newMap);
    isDirtyRef.current = false;
  }, [currentExam?.id, selectedClassId, selectedSectionId, selectedSubject, targetStudentsKey, cloudExamTick]);

  const calculateGrade = (pct: number | null, customPassPct = passingPct): { grade: string; color: string; isLow: boolean } => {
    if (pct === null || isNaN(pct)) return { grade: 'N/A', color: 'bg-slate-100 text-slate-600', isLow: false };
    const isBelowPass = pct < customPassPct;
    if (pct >= 90) return { grade: 'A*', color: 'bg-emerald-100 text-emerald-800 font-bold', isLow: isBelowPass };
    if (pct >= 80) return { grade: 'A', color: 'bg-emerald-50 text-emerald-700 font-bold', isLow: isBelowPass };
    if (pct >= 70) return { grade: 'B', color: 'bg-blue-100 text-blue-800 font-bold', isLow: isBelowPass };
    if (pct >= 60) return { grade: 'C', color: 'bg-amber-100 text-amber-800 font-bold', isLow: isBelowPass };
    if (!isBelowPass) return { grade: 'Pass', color: 'bg-teal-100 text-teal-800 font-bold', isLow: false };
    return { grade: 'Fail / U', color: 'bg-rose-600 text-white font-extrabold', isLow: true };
  };

  // Handle saving marks
  const handleSaveMarks = () => {
    if (!currentExam || !canEditSelectedMarks) return;
    setActionErrorMsg('');
    const totalMax = Number(paperTotalMarks) || 100;
    const recordsToSave: Omit<StudentMarkRecord, 'id'>[] = [];

    for (const std of targetStudents) {
      if (!isStudentEnrolledInPaper(currentExam, std, selectedSubject)) {
        continue;
      }
      const entry = marksMap[std.id];
      const classified = classifyMarkInput(entry?.obtained);

      if (classified.invalid) {
        setActionErrorMsg(
          `Invalid entry for ${std.name} (Roll #${std.rollNo}): Enter marks between 0 and ${totalMax}, or type "AB" (Absent) / "Leave".`
        );
        return;
      }

      if (classified.status === 'Present' && classified.value !== null && (classified.value < 0 || classified.value > totalMax)) {
        setActionErrorMsg(
          `Invalid marks for ${std.name} (Roll #${std.rollNo}): Must be between 0 and ${totalMax}.`
        );
        return;
      }

      if (classified.status === 'Leave') {
        recordsToSave.push({
          examinationId: currentExam.id,
          studentId: std.id,
          studentName: std.name,
          rollNo: std.rollNo,
          classId: selectedClassId,
          sectionId: selectedSectionId,
          subjectName: selectedSubject,
          totalMarks: totalMax,
          obtainedMarks: null,
          percentage: null,
          grade: 'Leave',
          attendanceStatus: 'Leave',
          remarks: entry?.remarks || 'On Leave (Excluded from total & percentage).',
          teacherId: currentUser?.id || 'staff',
          teacherName: currentUser?.name || 'Authorized Staff',
          date: new Date().toISOString().split('T')[0],
        });
        continue;
      }

      if (classified.status === 'Absent') {
        recordsToSave.push({
          examinationId: currentExam.id,
          studentId: std.id,
          studentName: std.name,
          rollNo: std.rollNo,
          classId: selectedClassId,
          sectionId: selectedSectionId,
          subjectName: selectedSubject,
          totalMarks: totalMax,
          obtainedMarks: 0,
          percentage: 0,
          grade: 'Absent',
          attendanceStatus: 'Absent',
          remarks: entry?.remarks || 'Absent in paper (Counted as 0 in total).',
          teacherId: currentUser?.id || 'staff',
          teacherName: currentUser?.name || 'Authorized Staff',
          date: new Date().toISOString().split('T')[0],
        });
        continue;
      }

      const numVal = classified.status === 'Present' ? classified.value : null;
      const pct = numVal !== null ? calculateExactPercentage(numVal, totalMax) : null;
      const { grade, isLow } = calculateGrade(pct, passingPct);

      recordsToSave.push({
        examinationId: currentExam.id,
        studentId: std.id,
        studentName: std.name,
        rollNo: std.rollNo,
        classId: selectedClassId,
        sectionId: selectedSectionId,
        subjectName: selectedSubject,
        totalMarks: totalMax,
        obtainedMarks: numVal,
        percentage: pct,
        grade,
        attendanceStatus: numVal !== null ? 'Present' : undefined,
        remarks:
          entry?.remarks ||
          (numVal !== null
            ? isLow
              ? `Obtained below ${passingPct}%. Needs academic support.`
              : 'Satisfactory result.'
            : ''),
        teacherId: currentUser?.id || 'staff',
        teacherName: currentUser?.name || 'Authorized Staff',
        date: new Date().toISOString().split('T')[0],
      });
    }

    StorageService.saveBulkMarks(recordsToSave);
    isDirtyRef.current = false;
    setAllMarks(StorageService.getMarks());
    setSaveSuccessMsg(
      `✓ Marks for ${selectedSubject} (${currentExam.name} • ${selectedClass?.name} - Sec ${selectedSectionId}) saved successfully!`
    );
    setTimeout(() => setSaveSuccessMsg(''), 4500);
  };

  // Export Consolidated Mark Sheet to Excel (.xlsx)
  const handleExportConsolidatedExcel = () => {
    if (!currentExam) return;
    const exportRows = targetStudents.map((std) => {
      const row: Record<string, any> = {
        'Roll No': std.rollNo,
        'Admission No': std.admissionNo,
        'Student Name': std.name,
        'Father Name': std.fatherName,
        'Subject Group': getStudentExamGroupLabel(currentExam, std),
      };

      let studentTotalObtained = 0;
      let studentTotalMax = 0;
      let studentEnrolledMax = 0;
      let hasAnyLeave = false;

      examSubjectsList.forEach((paper) => {
        if (!isStudentEnrolledInPaper(currentExam, std, paper.subjectName)) {
          row[paper.subjectName] = 'N/A';
          return;
        }
        const mark = allMarks.find(
          (m) =>
            m.examinationId === currentExam.id &&
            m.studentId === std.id &&
            m.subjectName === paper.subjectName
        );
        if (isMarkLeave(mark)) {
          hasAnyLeave = true;
          row[paper.subjectName] = 'Leave (Excluded)';
          return;
        }
        studentEnrolledMax += paper.totalMarks;
        if (isMarkAbsent(mark)) {
          row[paper.subjectName] = `AB (0/${paper.totalMarks})`;
          studentTotalMax += paper.totalMarks;
        } else if (mark && mark.obtainedMarks !== null) {
          const markPct = getMarkExactPercentage(mark);
          row[paper.subjectName] = `${mark.obtainedMarks}/${paper.totalMarks} (${markPct !== null ? `${markPct}%` : '-'})`;
          studentTotalObtained += mark.obtainedMarks;
          studentTotalMax += paper.totalMarks;
        } else {
          row[paper.subjectName] = '-';
        }
      });

      const examMaxMarks =
        studentEnrolledMax > 0
          ? studentEnrolledMax
          : hasAnyLeave
          ? 0
          : currentExam.totalExamMarks || examSubjectsList.reduce((sum, p) => sum + p.totalMarks, 0);
      const overallPct = studentTotalMax > 0 ? calculateExactPercentage(studentTotalObtained, studentTotalMax) : null;
      row['Obtained Total'] = studentTotalMax > 0 ? studentTotalObtained : hasAnyLeave ? 'Leave' : 0;
      row['Exam Total Marks'] = examMaxMarks;
      row['Overall %'] = overallPct !== null ? `${overallPct}%` : hasAnyLeave ? 'Leave' : 'N/A';
      row['Result'] = overallPct !== null ? (overallPct >= passingPct ? 'PASS' : 'FAIL') : hasAnyLeave ? 'LEAVE' : 'N/A';
      row['Overall Grade'] = overallPct !== null ? calculateGrade(overallPct, passingPct).grade : hasAnyLeave ? 'Leave' : 'N/A';

      return row;
    });

    const worksheet = XLSX.utils.json_to_sheet(exportRows);
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, worksheet, currentExam.category.slice(0, 31));
    XLSX.writeFile(
      workbook,
      `Green_Island_${currentExam.name.replace(/\s+/g, '_')}_Class_${selectedClassId}_Sec_${selectedSectionId}.xlsx`
    );
  };

  // Download Class & Section-Wise Exam Marks Template (.xlsx)
  const handleDownloadExamTemplate = (
    examObj: Examination | null = currentExam,
    clsId: string = selectedClassId,
    secId: string = selectedSectionId
  ) => {
    if (!examObj) return;
    const clsObj = classes.find((c) => c.id === clsId) || selectedClass;
    if (!clsObj) return;

    if (secId === 'ALL') {
      const { exportedSections } = exportExamAllSectionsWorkbook(examObj, clsObj, allStudents, allMarks);
      setSaveSuccessMsg(
        `✓ Downloaded Excel Marks Template for ${clsObj.name} (${exportedSections.map((s) => `Sec ${s}`).join(', ')}) — fill subject marks & import back to save all marks automatically!`
      );
    } else {
      exportExamSectionTemplateWorkbook(examObj, clsObj, secId, allStudents, allMarks);
      setSaveSuccessMsg(
        `✓ Downloaded ${clsObj.name} - Section ${secId} Marks Template (.xlsx) for "${examObj.name}". Fill subject marks and use "Import Marks (.xlsx)" to upload all subjects at once!`
      );
    }
    setTimeout(() => setSaveSuccessMsg(''), 5500);
  };

  // Download Group-Wise Excel Marks Template (.xlsx) for mixed-elective classes (IX-B, IX-D, X-B, X-D, etc.)
  const handleDownloadGroupTemplate = (
    examObj: Examination | null = currentExam,
    clsId: string = selectedClassId,
    secScope: string = selectedSectionId,
    targetGroup?: ExamSubjectGroup
  ) => {
    if (!examObj) return;
    const clsObj = classes.find((c) => c.id === clsId) || selectedClass;
    if (!clsObj) return;

    const { exportedGroups } = exportExamGroupWiseWorkbook(
      examObj,
      clsObj,
      secScope || 'ALL',
      allStudents,
      allMarks,
      targetGroup
    );
    setSaveSuccessMsg(
      `✓ Downloaded Group-Wise Excel Template for ${clsObj.name} (${secScope === 'ALL' ? 'All Sections' : `Section ${secScope}`}) — ${exportedGroups.length} group sheet(s): ${exportedGroups.join(', ')}. Fill & bulk import back in one click!`
    );
    setTimeout(() => setSaveSuccessMsg(''), 6000);
  };

  const handlePersistStudentProfileGroups = (
    saveToProfiles: boolean,
    affectedStudentIds: string[],
    groupName: string,
    assignedSubjects: string[] | null
  ) => {
    if (!saveToProfiles || affectedStudentIds.length === 0) return;
    const affectedSet = new Set(affectedStudentIds);
    const currentStudents = StorageService.getStudents();
    const nowIso = new Date().toISOString();
    const updatedStudents = currentStudents.map((st) => {
      if (!affectedSet.has(st.id)) return st;
      return {
        ...st,
        subjectGroupName: assignedSubjects ? groupName : undefined,
        enrolledSubjects: assignedSubjects ? [...assignedSubjects] : undefined,
        updatedAt: nowIso,
      };
    });
    StorageService.saveStudents(updatedStudents);
    setAllStudents(updatedStudents);
  };

  const handleSaveExamMappingForExistingExam = (
    examId: string,
    nextMap: Record<string, string[]>,
    nextGroups: ExamSubjectGroup[],
    saveToProfiles: boolean,
    affectedStudentIds: string[],
    groupName: string,
    assignedSubjects: string[] | null
  ) => {
    const updated = StorageService.updateExamination(examId, {
      studentSubjectMap: nextMap,
      subjectGroups: nextGroups,
    });
    const refreshedExams = StorageService.getExaminations();
    setAllExams(refreshedExams);
    if (updated) {
      setJustCreatedExams((prev) => prev.map((ex) => (ex.id === examId ? updated : ex)));
    }
    handlePersistStudentProfileGroups(saveToProfiles, affectedStudentIds, groupName, assignedSubjects);
  };

  // Parse Uploaded Exam Marks Excel File(s) (Supports Single Section or Multiple Sections / Files)
  const handleExamExcelFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const fileList = e.target.files ? Array.from(e.target.files) : [];
    e.target.value = '';
    if (fileList.length === 0 || !currentExam) return;

    setImportFileName(fileList.map((f) => f.name).join(', '));
    setImportParseError('');
    setImportResult(null);
    setIsParsingImport(true);

    try {
      const targetSections = (importAllSections ? availableSections : [selectedSectionId]).map((s) =>
        normalizeSectionCode(s)
      );
      const matchingExams = importAllSections
        ? allExams.filter(
            (ex) =>
              (ex.classId === selectedClassId ||
                (ex.name.trim().toLowerCase() === currentExam.name.trim().toLowerCase() &&
                  ex.category === currentExam.category)) &&
              (ex.name.trim().toLowerCase() === currentExam.name.trim().toLowerCase() ||
                ex.category === currentExam.category)
          )
        : [currentExam];
      const finalTargetExams = matchingExams.length > 0 ? matchingExams : [currentExam];
      const scopedStudents = allStudents.filter(
        (s) =>
          s.classId === selectedClassId &&
          String(s.status || 'Active').toLowerCase() !== 'inactive' &&
          (importAllSections || normalizeSectionCode(s.sectionId) === normalizeSectionCode(selectedSectionId))
      );
      const activeFallbackStudents = allStudents.filter(
        (s) => String(s.status || 'Active').toLowerCase() !== 'inactive'
      );

      const parsed = await parseMultipleExamMarksFiles(
        fileList,
        finalTargetExams,
        classes,
        scopedStudents,
        targetSections,
        canEnterMarksForSubject,
        currentUser,
        activeFallbackStudents
      );
      setImportResult(parsed);
    } catch (err: any) {
      setImportParseError(err?.message || 'Failed to read uploaded Excel file(s).');
    } finally {
      setIsParsingImport(false);
    }
  };

  // Confirm & Save All Parsed Exam Marks (All Allowed Subjects for All Matched Students)
  const handleConfirmImportExamMarks = () => {
    if (!importResult || !currentExam || importResult.recordsToSave.length === 0) return;

    const existingKeys = new Set(
      allMarks.map(
        (m) => `${m.examinationId}::${m.studentId}::${String(m.subjectName || '').trim().toLowerCase()}`
      )
    );
    let replacedCount = 0;
    let addedCount = 0;
    importResult.recordsToSave.forEach((rec) => {
      const k = `${rec.examinationId}::${rec.studentId}::${String(rec.subjectName || '').trim().toLowerCase()}`;
      if (existingKeys.has(k)) replacedCount += 1;
      else addedCount += 1;
    });

    StorageService.saveBulkMarks(importResult.recordsToSave);
    isDirtyRef.current = false;
    setAllMarks(StorageService.getMarks());
    setCloudExamTick((t) => t + 1);
    setIsImportModalOpen(false);
    setImportResult(null);
    setImportFileName('');
    const scopeLabel = importResult.scopeSummary || `${selectedClass?.name} - Section ${selectedSectionId}`;
    const breakdownText =
      replacedCount > 0 && addedCount > 0
        ? `${addedCount} new & ${replacedCount} replaced`
        : replacedCount > 0
        ? `${replacedCount} existing marks replaced with updated values`
        : `${addedCount} new`;
    setSaveSuccessMsg(
      `✓ Bulk imported ${importResult.recordsToSave.length} subject mark entries (${breakdownText}) for ${importResult.validStudentsCount} students (${scopeLabel} • ${currentExam.name})!`
    );
    setTimeout(() => setSaveSuccessMsg(''), 6000);
  };

  // =========================================================================
  // PRE-EXAM SETUP & CONFIGURATION STATE (Admin & Principal Only)
  // =========================================================================
  const [editingExamId, setEditingExamId] = useState<string | null>(null);
  const [examFormCategory, setExamFormCategory] = useState<ExaminationCategory>('1st Monthly Test');
  const [examFormName, setExamFormName] = useState<string>('1st Monthly Test');
  const [examFormDate, setExamFormDate] = useState<string>(() => new Date().toISOString().split('T')[0]);
  const [examFormYear, setExamFormYear] = useState<string>(settings.academicYear || '2026-2027');
  const [examFormPassingPct, setExamFormPassingPct] = useState<number>(60);
  const [examFormClassIds, setExamFormClassIds] = useState<string[]>([]);
  const [examFormSectionScope, setExamFormSectionScope] = useState<string>('');
  const [examPapers, setExamPapers] = useState<PaperConfig[]>(() =>
    subjects.map((s) => ({
      subjectName: s.name,
      enabled: false,
      totalMarks: 25,
      passMarks: 15,
    }))
  );
  const [examFilterClassId, setExamFilterClassId] = useState<string>('ALL');
  const [draftStudentSubjectMap, setDraftStudentSubjectMap] = useState<Record<string, string[]>>({});
  const [draftSubjectGroups, setDraftSubjectGroups] = useState<ExamSubjectGroup[]>([]);
  const [showCreateGroupsPanel, setShowCreateGroupsPanel] = useState<boolean>(false);
  const [duplicateExamConflict, setDuplicateExamConflict] = useState<{
    conflicts: { classId: string; className: string; existingExam: Examination }[];
    cleanClassIds: string[];
    examTitle: string;
    category: ExaminationCategory;
    sectionScope: string;
    configuredSubjects: { subjectName: string; totalMarks: number; passMarks: number; teacherName: string }[];
  } | null>(null);

  const hasElectiveClassSelected = useMemo(() => {
    return examFormClassIds.some((cid) => {
      const cls = classes.find((c) => c.id === cid);
      return cls ? isElectiveClassName(cls.name) : false;
    });
  }, [examFormClassIds, classes]);

  const draftAvailablePapers = useMemo(() => {
    const enabled = examPapers.filter((p) => p.enabled);
    return enabled.map((p) => ({ subjectName: p.subjectName, totalMarks: p.totalMarks }));
  }, [examPapers]);

  const computedTotalExamMarks = useMemo(() => {
    return examPapers
      .filter((p) => p.enabled)
      .reduce((sum, p) => sum + (Number(p.totalMarks) || 0), 0);
  }, [examPapers]);

  const handleSelectTermPreset = (category: ExaminationCategory) => {
    const preset = OFFICIAL_EXAM_TERMS.find((t) => t.category === category);
    const defaultMax = preset?.defaultTotalMarks || 100;
    setExamFormCategory(category);
    if (!editingExamId) {
      setExamFormName(category);
    }
    setExamPapers((prev) =>
      prev.map((p) => ({
        ...p,
        totalMarks: defaultMax,
        passMarks: Math.round((defaultMax * examFormPassingPct) / 100),
      }))
    );
  };

  const handlePassingPctChange = (pct: number) => {
    const safePct = Math.max(1, Math.min(100, pct || 1));
    setExamFormPassingPct(safePct);
    setExamPapers((prev) =>
      prev.map((p) => ({
        ...p,
        passMarks: Math.round((p.totalMarks * safePct) / 100),
      }))
    );
  };

  const applyMarksToAllEnabledPapers = (marks: number) => {
    setExamPapers((prev) =>
      prev.map((p) => ({
        ...p,
        totalMarks: marks,
        passMarks: Math.round((marks * examFormPassingPct) / 100),
      }))
    );
  };

  const findOverlappingExam = (
    examList: Examination[],
    clsId: string,
    title: string,
    category: ExaminationCategory,
    sectionScope: string
  ): Examination | undefined => {
    const targetName = (title.trim() || category).toLowerCase();
    const targetSec = sectionScope ? normalizeSectionCode(sectionScope) || 'ALL' : 'ALL';
    return examList.find((ex) => {
      if (ex.classId !== clsId) return false;
      const nameMatches =
        ex.category === category && ex.name.trim().toLowerCase() === targetName;
      if (!nameMatches) return false;
      const exSec = normalizeSectionCode(ex.sectionId || 'ALL') || 'ALL';
      return exSec === 'ALL' || targetSec === 'ALL' || exSec === targetSec;
    });
  };

  const resetExamBuilder = () => {
    setEditingExamId(null);
    setExamFormCategory('1st Monthly Test');
    setExamFormName('1st Monthly Test');
    setExamFormDate(new Date().toISOString().split('T')[0]);
    setExamFormYear(settings.academicYear || '2026-2027');
    setExamFormPassingPct(60);
    setExamFormClassIds([]);
    setExamFormSectionScope('');
    setExamPapers(
      subjects.map((s) => ({
        subjectName: s.name,
        enabled: false,
        totalMarks: 25,
        passMarks: 15,
      }))
    );
    setDraftStudentSubjectMap({});
    setDraftSubjectGroups([]);
    setShowCreateGroupsPanel(false);
    setDuplicateExamConflict(null);
  };

  const handleEditExistingExam = (ex: Examination) => {
    setEditingExamId(ex.id);
    setExamFormCategory(ex.category);
    setExamFormName(ex.name);
    setExamFormDate(ex.date);
    setExamFormYear(ex.academicYear);
    const pct = ex.passingPercentage ?? 60;
    setExamFormPassingPct(pct);
    setExamFormClassIds([ex.classId]);
    setExamFormSectionScope(ex.sectionId || 'ALL');
    setDraftStudentSubjectMap(ex.studentSubjectMap || {});
    setDraftSubjectGroups(ex.subjectGroups || []);
    const clsObj = classes.find((c) => c.id === ex.classId);
    setShowCreateGroupsPanel(
      (ex.subjectGroups?.length || 0) > 0 ||
        Object.keys(ex.studentSubjectMap || {}).length > 0 ||
        Boolean(clsObj && isElectiveClassName(clsObj.name))
    );

    const mapBySubj = new Map(ex.subjects.map((s) => [s.subjectName.toLowerCase(), s]));
    const updatedPapers: PaperConfig[] = subjects.map((s) => {
      const found = mapBySubj.get(s.name.toLowerCase());
      return {
        subjectName: s.name,
        enabled: Boolean(found),
        totalMarks: found ? found.totalMarks : 100,
        passMarks: found ? found.passMarks : Math.round((100 * pct) / 100),
      };
    });

    // Preserve any custom subject name inside the exam not in default subjects list
    ex.subjects.forEach((es) => {
      if (!subjects.some((s) => s.name.toLowerCase() === es.subjectName.toLowerCase())) {
        updatedPapers.push({
          subjectName: es.subjectName,
          enabled: true,
          totalMarks: es.totalMarks,
          passMarks: es.passMarks,
        });
      }
    });

    setExamPapers(updatedPapers);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const buildClassScopedMapping = (
    clsId: string,
    papersToUse: { subjectName: string }[]
  ): {
    classStudentSubjectMap: Record<string, string[]> | undefined;
    classSubjectGroups: ExamSubjectGroup[] | undefined;
  } => {
    const clsStudentIds = new Set(allStudents.filter((s) => s.classId === clsId).map((s) => s.id));
    const allowedPaperNames = new Set(papersToUse.map((p) => p.subjectName.toLowerCase()));

    const filteredMap: Record<string, string[]> = {};
    Object.entries(draftStudentSubjectMap).forEach(([sid, subjs]) => {
      if (!clsStudentIds.has(sid)) return;
      const valid = subjs.filter((sn) => allowedPaperNames.has(sn.toLowerCase()));
      if (valid.length > 0) filteredMap[sid] = valid;
    });

    const filteredGroups: ExamSubjectGroup[] = draftSubjectGroups
      .map((g) => ({
        ...g,
        studentIds: g.studentIds.filter((sid) => clsStudentIds.has(sid)),
        subjectNames: g.subjectNames.filter((sn) => allowedPaperNames.has(sn.toLowerCase())),
      }))
      .filter((g) => g.studentIds.length > 0 && g.subjectNames.length > 0);

    return {
      classStudentSubjectMap: Object.keys(filteredMap).length > 0 ? filteredMap : undefined,
      classSubjectGroups: filteredGroups.length > 0 ? filteredGroups : undefined,
    };
  };

  const executeCreateExamsForClassIds = (
    targetClassIds: string[],
    configuredSubjects: { subjectName: string; totalMarks: number; passMarks: number; teacherName: string }[],
    sectionScope: string,
    skippedCount = 0
  ) => {
    const affectedExams: Examination[] = [];
    const examTitle = examFormName.trim() || examFormCategory;

    targetClassIds.forEach((clsId) => {
      const clsSubjectIds = new Set(
        subjects.filter((s) => s.classIds.length === 0 || s.classIds.includes(clsId)).map((s) => s.name)
      );
      const classSpecificPapers = configuredSubjects.filter(
        (p) => clsSubjectIds.size === 0 || clsSubjectIds.has(p.subjectName)
      );
      const papersToUse = classSpecificPapers.length > 0 ? classSpecificPapers : configuredSubjects;
      const clsTotalMarks = papersToUse.reduce((s, p) => s + p.totalMarks, 0);

      const { classStudentSubjectMap, classSubjectGroups } = buildClassScopedMapping(clsId, papersToUse);

      const createdEx = StorageService.addExamination({
        academicYear: examFormYear,
        classId: clsId,
        sectionId: sectionScope || 'ALL',
        name: examTitle,
        category: examFormCategory,
        date: examFormDate,
        passingPercentage: examFormPassingPct,
        totalExamMarks: clsTotalMarks,
        createdBy: currentUser?.name || 'Admin / Principal',
        subjects: papersToUse,
        studentSubjectMap: classStudentSubjectMap,
        subjectGroups: classSubjectGroups,
      });
      affectedExams.push(createdEx);
    });

    setJustCreatedExams(affectedExams);
    setSaveSuccessMsg(
      `✓ Examination "${examTitle}" created for ${affectedExams.length} class(es)${
        skippedCount > 0 ? ` (${skippedCount} already-created class(es) safely skipped & untouched)` : ''
      }! Class, Section & Group-Wise Excel Templates are ready below.`
    );
    setAllExams(StorageService.getExaminations());
    resetExamBuilder();
    setTimeout(() => setSaveSuccessMsg(''), 6000);
  };

  const handleSaveExamConfiguration = (e: React.FormEvent) => {
    e.preventDefault();
    setActionErrorMsg('');
    const enabledPapers = examPapers.filter((p) => p.enabled && p.totalMarks > 0);
    if (enabledPapers.length === 0) {
      setActionErrorMsg('Please select at least one subject paper with valid Max Marks.');
      return;
    }
    if (examFormClassIds.length === 0) {
      setActionErrorMsg('Please select at least one target Class.');
      return;
    }
    if (!examFormSectionScope) {
      setActionErrorMsg('Please select a Section Scope (All Sections or a specific Section).');
      return;
    }

    const totalExamMarks = enabledPapers.reduce((sum, p) => sum + Number(p.totalMarks), 0);
    const configuredSubjects = enabledPapers.map((p) => ({
      subjectName: p.subjectName,
      totalMarks: Number(p.totalMarks),
      passMarks: Number(p.passMarks),
      teacherName: 'Assigned Subject Teacher',
    }));

    if (editingExamId) {
      const { classStudentSubjectMap, classSubjectGroups } = buildClassScopedMapping(
        examFormClassIds[0],
        configuredSubjects
      );
      const updatedExam = StorageService.updateExamination(editingExamId, {
        academicYear: examFormYear,
        classId: examFormClassIds[0],
        sectionId: examFormSectionScope,
        name: examFormName.trim() || examFormCategory,
        category: examFormCategory,
        date: examFormDate,
        passingPercentage: examFormPassingPct,
        totalExamMarks,
        subjects: configuredSubjects,
        studentSubjectMap: classStudentSubjectMap,
        subjectGroups: classSubjectGroups,
      });
      if (updatedExam) {
        setJustCreatedExams([updatedExam]);
      }
      setSaveSuccessMsg(`✓ Examination "${examFormName}" updated successfully! Class & Group Excel templates are ready below.`);
      setAllExams(StorageService.getExaminations());
      resetExamBuilder();
      setTimeout(() => setSaveSuccessMsg(''), 6000);
      return;
    }

    const currentList = StorageService.getExaminations();
    const examTitle = examFormName.trim() || examFormCategory;
    const conflicts: { classId: string; className: string; existingExam: Examination }[] = [];
    const cleanClassIds: string[] = [];

    examFormClassIds.forEach((clsId) => {
      const existingSame = findOverlappingExam(
        currentList,
        clsId,
        examTitle,
        examFormCategory,
        examFormSectionScope
      );
      if (existingSame) {
        const clsObj = classes.find((c) => c.id === clsId);
        conflicts.push({
          classId: clsId,
          className: clsObj?.name || clsId,
          existingExam: existingSame,
        });
      } else {
        cleanClassIds.push(clsId);
      }
    });

    if (conflicts.length > 0) {
      setDuplicateExamConflict({
        conflicts,
        cleanClassIds,
        examTitle,
        category: examFormCategory,
        sectionScope: examFormSectionScope,
        configuredSubjects,
      });
      return;
    }

    executeCreateExamsForClassIds(cleanClassIds, configuredSubjects, examFormSectionScope);
  };

  const [pendingDeleteExam, setPendingDeleteExam] = useState<Examination | null>(null);

  const handleDeleteExam = (ex: Examination) => {
    if (!isAdmin) return;
    setPendingDeleteExam(ex);
  };

  const handleConfirmDeleteExam = () => {
    if (!pendingDeleteExam || !isAdmin) return;
    StorageService.deleteExamination(pendingDeleteExam.id);
    setAllExams(StorageService.getExaminations());
    setAllMarks(StorageService.getMarks());
    setPendingDeleteExam(null);
    setSaveSuccessMsg('✓ Examination configuration removed. Previously entered student marks remain safely preserved.');
    setTimeout(() => setSaveSuccessMsg(''), 5000);
  };

  const filteredConfiguredExams = useMemo(() => {
    if (examFilterClassId === 'ALL') return allExams;
    return allExams.filter((ex) => ex.classId === examFilterClassId);
  }, [allExams, examFilterClassId]);

  const enrolledTargetStudentsCount = useMemo(() => {
    if (!currentExam) return targetStudents.length;
    return targetStudents.filter((std) => isStudentEnrolledInPaper(currentExam, std, selectedSubject)).length;
  }, [currentExam, targetStudents, selectedSubject]);

  const recordedCount = useMemo(() => {
    return targetStudents.filter((std) => {
      if (currentExam && !isStudentEnrolledInPaper(currentExam, std, selectedSubject)) return false;
      const val = marksMap[std.id]?.obtained?.trim();
      return val !== undefined && val !== '';
    }).length;
  }, [currentExam, targetStudents, selectedSubject, marksMap]);

  // Result Preview & Official Report Computations (Class-Wise, Section-Wise, Subject-Wise)
  const resultPreviewStudents = useMemo(() => {
    return allStudents.filter((s) => {
      if (s.classId !== selectedClassId || s.status !== 'Active') return false;
      if (resultSectionScope !== 'ALL' && s.sectionId !== resultSectionScope) return false;
      return true;
    });
  }, [allStudents, selectedClassId, resultSectionScope]);

  const effectiveResultSubject = useMemo(() => {
    if (resultSubjectFilter === 'ALL') return 'ALL';
    return examSubjectsList.some((p) => p.subjectName === resultSubjectFilter)
      ? resultSubjectFilter
      : 'ALL';
  }, [resultSubjectFilter, examSubjectsList]);

  const siblingResultExams = useMemo(() => {
    if (!currentExam || resultSectionScope !== 'ALL') return undefined;
    return examsForSelectedClass.filter(
      (ex) =>
        ex.name.trim().toLowerCase() === currentExam.name.trim().toLowerCase() &&
        ex.category === currentExam.category
    );
  }, [currentExam, resultSectionScope, examsForSelectedClass]);

  const consolidatedResult = useMemo(() => {
    if (!currentExam) return null;
    const computed = computeConsolidatedClassResult(
      currentExam,
      resultPreviewStudents,
      allMarks,
      siblingResultExams
    );
    const sortedRows =
      resultSortMode === 'rank'
        ? [...computed.rows].sort((a, b) => {
            if (a.rank !== null && b.rank !== null) return a.rank - b.rank;
            if (a.rank !== null) return -1;
            if (b.rank !== null) return 1;
            return a.student.rollNo.localeCompare(b.student.rollNo);
          })
        : computed.rows;
    return { rows: sortedRows, stats: computed.stats };
  }, [currentExam, resultPreviewStudents, allMarks, resultSortMode, siblingResultExams]);

  const subjectWiseResult = useMemo(() => {
    if (!currentExam || effectiveResultSubject === 'ALL') return null;
    const paper = examSubjectsList.find((p) => p.subjectName === effectiveResultSubject);
    return computeSubjectWiseResult(
      currentExam,
      effectiveResultSubject,
      paper?.totalMarks || 100,
      resultPreviewStudents,
      allMarks,
      siblingResultExams
    );
  }, [currentExam, effectiveResultSubject, examSubjectsList, resultPreviewStudents, allMarks, siblingResultExams]);

  const examMarksCountByClass = useMemo(() => {
    const map = new Map<string, number>();
    allMarks.forEach((m) => {
      map.set(m.classId, (map.get(m.classId) || 0) + 1);
    });
    return map;
  }, [allMarks]);

  const cleanExamTargetIds = useMemo(() => {
    if (cleanScopeMode !== 'selected_exam' || !currentExam) return undefined;
    const ids = allExams
      .filter(
        (ex) =>
          cleanClassIds.includes(ex.classId) &&
          ex.name.trim().toLowerCase() === currentExam.name.trim().toLowerCase() &&
          ex.category === currentExam.category
      )
      .map((ex) => ex.id);
    return ids.length > 0 ? ids : [currentExam.id];
  }, [cleanScopeMode, currentExam, allExams, cleanClassIds]);

  const cleanMarksCountPreview = useMemo(() => {
    if (cleanClassIds.length === 0) return 0;
    const clsSet = new Set(cleanClassIds);
    const exSet = cleanExamTargetIds ? new Set(cleanExamTargetIds) : null;
    return allMarks.filter((m) => {
      if (!clsSet.has(m.classId)) return false;
      if (exSet && !exSet.has(m.examinationId)) return false;
      return true;
    }).length;
  }, [allMarks, cleanClassIds, cleanExamTargetIds]);

  const handleConfirmCleanClassMarks = () => {
    if (!isAdmin || cleanClassIds.length === 0 || cleanMarksCountPreview === 0) return;
    const removed = StorageService.clearMarksForClasses(cleanClassIds, cleanExamTargetIds);
    const updatedMarks = StorageService.getMarks();
    setAllMarks(updatedMarks);
    setCloudExamTick((t) => t + 1);
    setIsCleanMarksModalOpen(false);
    const cleanedNames = classes
      .filter((c) => cleanClassIds.includes(c.id))
      .map((c) => c.name)
      .join(', ');
    setSaveSuccessMsg(
      `✓ Cleaned ${removed} uploaded mark entries for ${cleanedNames}${
        cleanScopeMode === 'selected_exam' && currentExam
          ? ` (${currentExam.name})`
          : ' (All Examinations)'
      }. You can now re-upload Excel marks freshly.`
    );
    setTimeout(() => setSaveSuccessMsg(''), 6000);
  };

  const handleDownloadResultPDF = () => {
    if (!currentExam || !selectedClass) return;
    const secLabel = resultSectionScope === 'ALL' ? 'All Sections' : `Section ${resultSectionScope}`;
    if (effectiveResultSubject === 'ALL' && consolidatedResult) {
      generateClassOrSectionResultPDF(
        currentExam,
        selectedClass.name,
        secLabel,
        resultSectionScope === 'ALL',
        consolidatedResult.rows,
        consolidatedResult.stats,
        settings
      );
    } else if (effectiveResultSubject !== 'ALL' && subjectWiseResult) {
      const paper = examSubjectsList.find((p) => p.subjectName === effectiveResultSubject);
      generateSubjectWiseResultPDF(
        currentExam,
        selectedClass.name,
        secLabel,
        effectiveResultSubject,
        paper?.totalMarks || 100,
        subjectWiseResult.rows,
        subjectWiseResult.stats,
        settings
      );
    }
  };

  return (
    <div className="space-y-6">
      {/* Header & Top Navigation Tabs */}
      <div className="bg-white rounded-2xl border border-slate-200/80 shadow-xs p-5 no-print">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="flex items-center space-x-3">
            <span className="p-2.5 bg-emerald-100 text-emerald-800 rounded-xl">
              <GraduationCap className="w-6 h-6" />
            </span>
            <div>
              <h2 className="text-lg font-bold text-slate-900">
                School Examination & Marks Management
              </h2>
              <p className="text-xs text-slate-500">
                Principal/Admin configures Term, Total Marks & Passing % • Teachers enter marks strictly for their assigned classes & subjects
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setActiveView('subject_entry')}
              className={`px-3.5 py-2 rounded-xl text-xs font-bold transition-all flex items-center gap-1.5 ${
                activeView === 'subject_entry'
                  ? 'bg-emerald-700 text-white shadow-xs'
                  : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
              }`}
            >
              <Table className="w-3.5 h-3.5" />
              <span>Marks Entry</span>
            </button>

            <button
              type="button"
              onClick={() => setActiveView('consolidated_sheet')}
              className={`px-3.5 py-2 rounded-xl text-xs font-bold transition-all flex items-center gap-1.5 ${
                activeView === 'consolidated_sheet'
                  ? 'bg-emerald-700 text-white shadow-xs'
                  : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
              }`}
            >
              <Layers className="w-3.5 h-3.5" />
              <span>Consolidated Sheet</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setResultSectionScope('ALL');
                setActiveView('result_preview');
              }}
              className={`px-3.5 py-2 rounded-xl text-xs font-bold transition-all flex items-center gap-1.5 ${
                activeView === 'result_preview'
                  ? 'bg-emerald-700 text-white shadow-xs'
                  : 'bg-emerald-50 text-emerald-900 border border-emerald-200 hover:bg-emerald-100'
              }`}
            >
              <Printer className="w-3.5 h-3.5" />
              <span>Result Preview & Print</span>
            </button>

            {canCreateExams() && (
              <button
                type="button"
                onClick={() => setActiveView('create_exams')}
                className={`px-3.5 py-2 rounded-xl text-xs font-bold transition-all flex items-center gap-1.5 ${
                  activeView === 'create_exams'
                    ? 'bg-amber-600 text-white shadow-xs'
                    : 'bg-amber-50 text-amber-900 border border-amber-200 hover:bg-amber-100'
                }`}
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Create & Configure Exams</span>
              </button>
            )}

            {activeView !== 'create_exams' && activeView !== 'result_preview' && currentExam && (
              <>
                {canCreateExams() && (
                  <button
                    type="button"
                    onClick={() => {
                      setGroupModalSectionScope(selectedSectionId);
                      setGroupModalExamId(currentExam.id);
                    }}
                    className={`px-3.5 py-2 font-bold rounded-xl text-xs shadow-xs flex items-center gap-1.5 transition-colors border ${
                      isElectivePriorityScope(selectedClass?.name || '', selectedSectionId) ||
                      (currentExam.subjectGroups?.length || 0) > 0
                        ? 'bg-indigo-50 hover:bg-indigo-100 text-indigo-900 border-indigo-300'
                        : 'bg-white hover:bg-slate-50 text-slate-700 border-slate-300'
                    }`}
                  >
                    <Layers className="w-4 h-4 text-indigo-700" />
                    <span>
                      Subject Groups
                      {(currentExam.subjectGroups?.length || 0) > 0 ? ` (${currentExam.subjectGroups!.length})` : ''}
                    </span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => handleDownloadExamTemplate(currentExam, selectedClassId, selectedSectionId)}
                  className="px-3.5 py-2 bg-emerald-50 hover:bg-emerald-100 text-emerald-900 border border-emerald-300 font-bold rounded-xl text-xs shadow-xs flex items-center gap-1.5 transition-colors"
                >
                  <FileSpreadsheet className="w-4 h-4 text-emerald-700" />
                  <span>Marks Template (.xlsx)</span>
                </button>

                {(isElectivePriorityScope(selectedClass?.name || '', selectedSectionId) ||
                  (currentExam.subjectGroups?.length || 0) > 0) && (
                  <button
                    type="button"
                    onClick={() => handleDownloadGroupTemplate(currentExam, selectedClassId, selectedSectionId)}
                    className="px-3.5 py-2 bg-indigo-50 hover:bg-indigo-100 text-indigo-900 border border-indigo-300 font-bold rounded-xl text-xs shadow-xs flex items-center gap-1.5 transition-colors"
                  >
                    <Download className="w-4 h-4 text-indigo-700" />
                    <span>Group Templates (.xlsx)</span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => {
                    setImportParseError('');
                    setImportResult(null);
                    setImportFileName('');
                    setIsImportModalOpen(true);
                  }}
                  disabled={targetStudents.length === 0}
                  className="px-3.5 py-2 bg-indigo-600 hover:bg-indigo-700 disabled:bg-slate-300 disabled:cursor-not-allowed text-white font-bold rounded-xl text-xs shadow-xs flex items-center gap-1.5 transition-colors"
                >
                  <Upload className="w-4 h-4" />
                  <span>Bulk Import Marks (.xlsx)</span>
                </button>
                {isAdmin && (
                  <button
                    type="button"
                    onClick={() => {
                      setCleanClassIds([selectedClassId]);
                      setCleanScopeMode(currentExam ? 'selected_exam' : 'all_exams');
                      setIsCleanMarksModalOpen(true);
                    }}
                    className="px-3.5 py-2 bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-300 font-bold rounded-xl text-xs shadow-xs flex items-center gap-1.5 transition-colors"
                    title="Clean uploaded marks for one or multiple classes (Admin Only)"
                  >
                    <Trash2 className="w-4 h-4" />
                    <span>Clean Class Marks</span>
                  </button>
                )}
              </>
            )}

            {activeView === 'subject_entry' && (
              <button
                type="button"
                onClick={handleSaveMarks}
                disabled={!canEditSelectedMarks || targetStudents.length === 0}
                className="px-4 py-2 bg-emerald-700 hover:bg-emerald-800 disabled:bg-slate-300 disabled:cursor-not-allowed text-white font-bold rounded-xl text-xs shadow-xs flex items-center gap-1.5 transition-colors"
              >
                <Save className="w-4 h-4" />
                <span>Save Marks</span>
              </button>
            )}

            {activeView === 'consolidated_sheet' && (
              <button
                type="button"
                onClick={handleExportConsolidatedExcel}
                disabled={!currentExam || targetStudents.length === 0}
                className="px-4 py-2 bg-emerald-700 hover:bg-emerald-800 disabled:bg-slate-300 text-white font-bold rounded-xl text-xs shadow-xs flex items-center gap-1.5 transition-colors"
              >
                <Download className="w-4 h-4" />
                <span>Export Result Sheet (.xlsx)</span>
              </button>
            )}

            {activeView === 'result_preview' && currentExam && (
              <>
                <button
                  type="button"
                  onClick={() => window.print()}
                  disabled={resultPreviewStudents.length === 0}
                  className="px-3.5 py-2 bg-slate-800 hover:bg-slate-900 disabled:bg-slate-300 text-white font-bold rounded-xl text-xs shadow-xs flex items-center gap-1.5 transition-colors"
                >
                  <Printer className="w-4 h-4" />
                  <span>Print Report</span>
                </button>
                <button
                  type="button"
                  onClick={handleDownloadResultPDF}
                  disabled={resultPreviewStudents.length === 0}
                  className="px-4 py-2 bg-emerald-700 hover:bg-emerald-800 disabled:bg-slate-300 text-white font-bold rounded-xl text-xs shadow-xs flex items-center gap-1.5 transition-colors"
                >
                  <Download className="w-4 h-4" />
                  <span>Download Official PDF</span>
                </button>
              </>
            )}
          </div>
        </div>

        {/* Teacher Quick-Jump Bar */}
        {activeView !== 'create_exams' && teacherShortcuts.length > 0 && (
          <div className="mt-4 pt-3 border-t border-slate-100 flex flex-wrap items-center gap-2 text-xs">
            <span className="font-bold text-slate-500 uppercase text-[11px] flex items-center gap-1">
              <Sparkles className="w-3.5 h-3.5 text-emerald-600" />
              Your Teaching Assignments:
            </span>
            {teacherShortcuts.map((sc) => {
              const active =
                sc.classId === selectedClassId &&
                sc.sectionId === selectedSectionId &&
                sc.subjectName === selectedSubject;
              return (
                <button
                  key={`${sc.classId}-${sc.sectionId}-${sc.subjectName}`}
                  type="button"
                  onClick={() => {
                    setSelectedClassId(sc.classId);
                    setSelectedSectionId(sc.sectionId);
                    setSelectedSubject(sc.subjectName);
                  }}
                  className={`px-2.5 py-1 rounded-lg font-bold transition-all border ${
                    active
                      ? 'bg-emerald-700 text-white border-emerald-700 shadow-xs'
                      : 'bg-emerald-50 text-emerald-800 border-emerald-200 hover:bg-emerald-100'
                  }`}
                >
                  {sc.className}-{sc.sectionId} • {sc.subjectName}
                </button>
              );
            })}
          </div>
        )}

        {/* Filter Bar for Marks Entry & Consolidated Views */}
        {activeView !== 'create_exams' && (
          <div className="mt-4 pt-4 border-t border-slate-100 flex flex-wrap items-end gap-3 text-xs">
            <div>
              <label className="block text-slate-500 mb-1 font-semibold">Class</label>
              <select
                value={selectedClassId}
                onChange={(e) => handleClassChange(e.target.value)}
                className="p-2 rounded-xl border border-slate-300 bg-slate-50 font-semibold text-slate-800 min-w-[140px]"
              >
                {classes.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-slate-500 mb-1 font-semibold">Section</label>
              {activeView === 'result_preview' ? (
                <select
                  value={resultSectionScope}
                  onChange={(e) => setResultSectionScope(e.target.value)}
                  className="p-2 rounded-xl border border-slate-300 bg-slate-50 font-semibold text-slate-800"
                >
                  <option value="ALL">All Sections (Class-Wise)</option>
                  {availableSections.map((sec) => (
                    <option key={sec} value={sec}>
                      Section {sec}
                    </option>
                  ))}
                </select>
              ) : (
                <select
                  value={selectedSectionId}
                  onChange={(e) => setSelectedSectionId(e.target.value)}
                  className="p-2 rounded-xl border border-slate-300 bg-slate-50 font-semibold text-slate-800"
                >
                  {availableSections.map((sec) => (
                    <option key={sec} value={sec}>
                      Section {sec}
                    </option>
                  ))}
                </select>
              )}
            </div>

            <div className="min-w-[220px]">
              <label className="block text-slate-500 mb-1 font-semibold">
                Scheduled Examination ({examsForSelectedClass.length})
              </label>
              <select
                value={currentExam?.id || ''}
                onChange={(e) => setSelectedExamId(e.target.value)}
                className="w-full p-2 rounded-xl border border-slate-300 bg-slate-50 font-bold text-slate-900"
              >
                {examsForSelectedClass.length === 0 ? (
                  <option value="">No Exam Created Yet</option>
                ) : (
                  examsForSelectedClass.map((ex) => (
                    <option key={ex.id} value={ex.id}>
                      {ex.name} ({ex.category}) — Total: {ex.totalExamMarks || ex.subjects.reduce((s, p) => s + p.totalMarks, 0)}
                    </option>
                  ))
                )}
              </select>
            </div>

            {activeView === 'subject_entry' && currentExam && (
              <div className="min-w-[220px]">
                <label className="block text-slate-500 mb-1 font-semibold">Subject Paper</label>
                <select
                  value={selectedSubject}
                  onChange={(e) => setSelectedSubject(e.target.value)}
                  className="w-full p-2 rounded-xl border border-slate-300 bg-slate-50 font-semibold text-emerald-800"
                >
                  {examSubjectsList.map((paper) => {
                    const allowed = canEnterMarksForSubject(
                      paper.subjectName,
                      selectedClassId,
                      selectedSectionId
                    );
                    return (
                      <option key={paper.subjectName} value={paper.subjectName}>
                        {paper.subjectName} (Max: {paper.totalMarks})
                        {currentRole === 'subject_teacher' || currentRole === 'class_teacher'
                          ? allowed
                            ? ' ✓ Assigned'
                            : ' 🔒 Locked'
                          : ''}
                      </option>
                    );
                  })}
                </select>
              </div>
            )}

            {activeView === 'result_preview' && currentExam && (
              <>
                <div className="min-w-[210px]">
                  <label className="block text-slate-500 mb-1 font-semibold">Subject Result Scope</label>
                  <select
                    value={effectiveResultSubject}
                    onChange={(e) => setResultSubjectFilter(e.target.value)}
                    className="w-full p-2 rounded-xl border border-slate-300 bg-slate-50 font-semibold text-emerald-800"
                  >
                    <option value="ALL">All Subjects (Full Class/Section Result)</option>
                    {examSubjectsList.map((paper) => (
                      <option key={paper.subjectName} value={paper.subjectName}>
                        Subject Only: {paper.subjectName} (/{paper.totalMarks})
                      </option>
                    ))}
                  </select>
                </div>

                {effectiveResultSubject === 'ALL' && (
                  <div>
                    <label className="block text-slate-500 mb-1 font-semibold">Order By</label>
                    <select
                      value={resultSortMode}
                      onChange={(e) => setResultSortMode(e.target.value as 'roll' | 'rank')}
                      className="p-2 rounded-xl border border-slate-300 bg-slate-50 font-semibold text-slate-800"
                    >
                      <option value="roll">Roll Number</option>
                      <option value="rank">Merit / Position (#1 First)</option>
                    </select>
                  </div>
                )}
              </>
            )}

            <div className="sm:ml-auto flex items-center gap-3 text-slate-500">
              <span>
                Students:{' '}
                <strong className="text-slate-800">
                  {activeView === 'result_preview' ? resultPreviewStudents.length : targetStudents.length}
                </strong>
              </span>
              {activeView === 'subject_entry' && currentExam && (
                <span>
                  Entered: <strong className="text-emerald-700">{recordedCount}/{enrolledTargetStudentsCount}</strong>
                </span>
              )}
            </div>
          </div>
        )}

        {/* Exam Specification Summary Bar */}
        {activeView !== 'create_exams' && currentExam && (
          <div className="mt-3 p-3 bg-slate-50 border border-slate-200 rounded-xl flex flex-wrap items-center justify-between gap-3 text-xs">
            <div className="flex flex-wrap items-center gap-3">
              <span className="px-2.5 py-1 rounded-lg bg-emerald-100 text-emerald-900 font-bold">
                Term: {currentExam.category}
              </span>
              <span className="text-slate-600 flex items-center gap-1 font-medium">
                <Calendar className="w-3.5 h-3.5 text-slate-400" />
                Date: {currentExam.date}
              </span>
              <span className="text-slate-700 font-semibold">
                Paper Max Marks: <strong className="font-mono text-slate-900">{paperTotalMarks}</strong>
              </span>
              <span className="text-slate-700 font-semibold">
                Pass Marks: <strong className="font-mono text-emerald-700">{paperPassMarks}</strong> ({passingPct}%)
              </span>
            </div>
            <div className="font-bold text-slate-800 flex items-center gap-1.5">
              <Award className="w-4 h-4 text-amber-600" />
              <span>
                Exam Grand Total: {currentExam.totalExamMarks || examSubjectsList.reduce((s, p) => s + p.totalMarks, 0)} Marks ({examSubjectsList.length} Papers)
              </span>
            </div>
          </div>
        )}

        {/* Access Restriction Banner for Marks Entry */}
        {activeView === 'subject_entry' && currentExam && !canEditSelectedMarks && (
          <div className="mt-3 p-3 bg-amber-50 border border-amber-300 text-amber-950 rounded-xl text-xs font-semibold flex items-center gap-2">
            <Lock className="w-4 h-4 text-amber-700 shrink-0" />
            <span>
              <strong>Access Restricted (View Only):</strong> Only the assigned teacher for <strong>{selectedSubject}</strong> in <strong>{selectedClass?.name} - Section {selectedSectionId}</strong> (or Principal / Admin) is permitted to enter or modify marks here.
            </span>
          </div>
        )}

        {actionErrorMsg && (
          <div className="mt-3 p-3 bg-rose-50 border border-rose-200 text-rose-900 rounded-xl text-xs font-semibold flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
            <span>{actionErrorMsg}</span>
          </div>
        )}

        {saveSuccessMsg && (
          <div className="mt-3 p-3 bg-emerald-50 border border-emerald-200 text-emerald-900 rounded-xl text-xs font-semibold flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
              <span>{saveSuccessMsg}</span>
            </div>
            {currentExam && activeView !== 'result_preview' && (
              <button
                type="button"
                onClick={() => {
                  setResultSectionScope(selectedSectionId);
                  setActiveView('result_preview');
                }}
                className="px-3 py-1 bg-emerald-700 hover:bg-emerald-800 text-white rounded-lg text-[11px] font-bold flex items-center gap-1 shrink-0"
              >
                <Eye className="w-3.5 h-3.5" />
                <span>Preview & Print Result →</span>
              </button>
            )}
          </div>
        )}
      </div>

      {/* Empty Exam State */}
      {activeView !== 'create_exams' && !currentExam && (
        <div className="bg-white rounded-2xl border border-slate-200 p-10 text-center space-y-3">
          <GraduationCap className="w-10 h-10 text-slate-300 mx-auto" />
          <h3 className="text-base font-bold text-slate-800">
            No Examination Configured for {selectedClass?.name} - Section {selectedSectionId}
          </h3>
          <p className="text-xs text-slate-500 max-w-md mx-auto">
            Before marks can be entered, the School Principal or Administrator must create the examination term, subject papers, total marks, and passing percentage.
          </p>
          {canCreateExams() && (
            <button
              type="button"
              onClick={() => {
                setExamFormClassIds([selectedClassId]);
                setActiveView('create_exams');
              }}
              className="px-4 py-2 bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-bold rounded-xl inline-flex items-center gap-1.5"
            >
              <Plus className="w-4 h-4" />
              <span>Create Exam for {selectedClass?.name}</span>
            </button>
          )}
        </div>
      )}

      {/* VIEW 1: SUBJECT MARKS ENTRY TABLE */}
      {activeView === 'subject_entry' && currentExam && (
        <div className="bg-white rounded-2xl border border-slate-200/80 shadow-xs overflow-hidden">
          <div className="p-4 bg-slate-50 border-b border-slate-200 flex items-center justify-between text-xs font-semibold text-slate-700">
            <span>
              {currentExam.name} • <strong>{selectedSubject}</strong> • {selectedClass?.name} - Section {selectedSectionId}
            </span>
            <span className="text-slate-500 hidden sm:inline">
              Max Marks: {paperTotalMarks} • Passing Threshold: {passingPct}% ({paperPassMarks} Marks)
            </span>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50/50 text-slate-500 border-b border-slate-200 uppercase font-semibold text-[11px]">
                <tr>
                  <th className="py-2.5 px-3 w-16">Roll #</th>
                  <th className="py-2.5 px-3">Student Name</th>
                  <th className="py-2.5 px-3">Father Name</th>
                  <th className="py-2.5 px-3 text-center w-24">Max Marks</th>
                  <th className="py-2.5 px-3 text-center w-32">Obtained Marks</th>
                  <th className="py-2.5 px-3 text-center w-20">Percentage</th>
                  <th className="py-2.5 px-3 text-center w-24">Grade / Status</th>
                  <th className="py-2.5 px-3">Teacher Remarks</th>
                  {currentRole !== 'subject_teacher' && (
                    <th className="py-2.5 px-3 text-right">Portfolio</th>
                  )}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {targetStudents.length === 0 ? (
                  <tr>
                    <td colSpan={currentRole !== 'subject_teacher' ? 9 : 8} className="py-8 text-center text-slate-400">
                      No active students found in {selectedClass?.name} - Section {selectedSectionId}.
                    </td>
                  </tr>
                ) : (
                  targetStudents.map((std) => {
                    const enrolledInPaper = isStudentEnrolledInPaper(currentExam, std, selectedSubject);
                    const groupLabel = getStudentExamGroupLabel(currentExam, std);
                    const entry = marksMap[std.id] || { obtained: '', remarks: '' };
                    const classified = classifyMarkInput(entry.obtained);
                    const maxVal = Number(paperTotalMarks) || 100;
                    const isLeave = enrolledInPaper && classified.status === 'Leave';
                    const isAbsent = enrolledInPaper && classified.status === 'Absent';
                    const isOutOfRange =
                      enrolledInPaper &&
                      classified.status === 'Present' &&
                      classified.value !== null &&
                      (classified.value < 0 || classified.value > maxVal);
                    const pct =
                      !enrolledInPaper || isLeave
                        ? null
                        : isAbsent
                        ? 0
                        : classified.status === 'Present' && classified.value !== null && !isOutOfRange
                        ? calculateExactPercentage(classified.value, maxVal)
                        : null;
                    const gradeInfo = isLeave
                      ? { grade: 'Leave', color: 'bg-amber-100 text-amber-800 font-bold', isLow: false }
                      : isAbsent
                      ? { grade: 'Absent', color: 'bg-rose-600 text-white font-extrabold', isLow: true }
                      : calculateGrade(pct, passingPct);
                    const { grade, color, isLow } = gradeInfo;

                    return (
                      <tr
                        key={std.id}
                        className={`transition-colors ${enrolledInPaper ? 'hover:bg-slate-50' : 'bg-slate-50/70 opacity-75'}`}
                      >
                        <td className="py-3 px-3 font-mono font-bold text-slate-700">{std.rollNo}</td>
                        <td className="py-3 px-3">
                          <div className="font-bold text-slate-900">{std.name}</div>
                          <div className="text-[11px] text-slate-400 flex flex-wrap items-center gap-1.5">
                            <span>{std.admissionNo}</span>
                            {groupLabel !== 'All Subjects' && (
                              <span className="px-1.5 py-0.2 rounded bg-indigo-50 text-indigo-700 font-semibold text-[10px]">
                                {groupLabel}
                              </span>
                            )}
                          </div>
                        </td>
                        <td className="py-3 px-3 text-slate-600">{std.fatherName}</td>

                        {/* Max Marks */}
                        <td className="py-3 px-3 text-center font-mono font-semibold text-slate-500">
                          {enrolledInPaper ? (isLeave ? <span className="text-amber-700 line-through">{maxVal}</span> : maxVal) : '-'}
                        </td>

                        {/* Obtained Marks Input (Marks / AB / Leave) */}
                        <td className="py-3 px-3 text-center">
                          {!enrolledInPaper ? (
                            <span className="inline-block px-2 py-1 rounded-lg bg-slate-100 border border-slate-200 text-slate-500 font-bold text-[10px]">
                              N/A — Other Group
                            </span>
                          ) : (
                            <div className="inline-flex flex-col items-center gap-1">
                              <input
                                type="text"
                                inputMode="decimal"
                                disabled={!canEditSelectedMarks}
                                placeholder="Marks / AB / L"
                                value={entry.obtained}
                                onChange={(e) => {
                                  const val = e.target.value;
                                  isDirtyRef.current = true;
                                  setMarksMap((prev) => ({
                                    ...prev,
                                    [std.id]: { ...(prev[std.id] || { obtained: '', remarks: '' }), obtained: val },
                                  }));
                                }}
                                className={`p-1.5 px-2.5 border rounded-lg text-xs font-mono font-bold text-center w-28 disabled:bg-slate-100 disabled:text-slate-500 disabled:cursor-not-allowed ${
                                  classified.invalid || isOutOfRange
                                    ? 'border-rose-600 bg-rose-100 text-rose-900 ring-1 ring-rose-500'
                                    : isLeave
                                    ? 'border-amber-400 bg-amber-50 text-amber-900 ring-1 ring-amber-300'
                                    : isLow
                                    ? 'border-rose-400 bg-rose-50 text-rose-900 ring-1 ring-rose-300'
                                    : 'border-slate-300 bg-white text-slate-900 focus:border-emerald-500'
                                }`}
                              />
                              {canEditSelectedMarks && (
                                <div className="flex items-center gap-1">
                                  <button
                                    type="button"
                                    onClick={() => {
                                      isDirtyRef.current = true;
                                      setMarksMap((prev) => ({
                                        ...prev,
                                        [std.id]: { ...(prev[std.id] || { obtained: '', remarks: '' }), obtained: isAbsent ? '' : 'AB' },
                                      }));
                                    }}
                                    className={`px-1.5 py-0.5 rounded text-[9px] font-bold border transition-colors ${
                                      isAbsent
                                        ? 'bg-rose-600 text-white border-rose-700'
                                        : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-rose-50 hover:text-rose-700'
                                    }`}
                                    title="Mark Absent (counts 0 in total marks)"
                                  >
                                    AB
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      isDirtyRef.current = true;
                                      setMarksMap((prev) => ({
                                        ...prev,
                                        [std.id]: { ...(prev[std.id] || { obtained: '', remarks: '' }), obtained: isLeave ? '' : 'Leave' },
                                      }));
                                    }}
                                    className={`px-1.5 py-0.5 rounded text-[9px] font-bold border transition-colors ${
                                      isLeave
                                        ? 'bg-amber-500 text-white border-amber-600'
                                        : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-amber-50 hover:text-amber-700'
                                    }`}
                                    title="Mark Leave (excludes obtained & subject total)"
                                  >
                                    Leave
                                  </button>
                                </div>
                              )}
                            </div>
                          )}
                        </td>

                        {/* Percentage */}
                        <td className="py-3 px-3 text-center font-mono font-bold">
                          {!enrolledInPaper ? (
                            <span className="text-slate-400 text-[11px]">N/A</span>
                          ) : isLeave ? (
                            <span className="text-amber-700 text-[11px] font-semibold">Excluded</span>
                          ) : pct !== null ? (
                            <span className={pct < passingPct ? 'text-rose-600' : 'text-emerald-700'}>
                              {pct}%
                            </span>
                          ) : (
                            <span className="text-slate-300">-</span>
                          )}
                        </td>

                        {/* Grade Badge */}
                        <td className="py-3 px-3 text-center">
                          {!enrolledInPaper ? (
                            <span className="px-2 py-0.5 rounded text-[10px] bg-slate-100 text-slate-400 font-bold">
                              N/A
                            </span>
                          ) : (
                            <div className="flex flex-col items-center gap-1">
                              <span className={`px-2.5 py-0.5 rounded text-xs ${color}`}>
                                {grade}
                              </span>
                              {isAbsent ? (
                                <span className="text-[10px] text-rose-700 font-extrabold">
                                  Counted 0/{maxVal}
                                </span>
                              ) : isLeave ? (
                                <span className="text-[10px] text-amber-700 font-semibold">
                                  Not Counted
                                </span>
                              ) : isLow && (
                                <span className="text-[10px] text-rose-700 font-extrabold flex items-center gap-0.5">
                                  <AlertTriangle className="w-3 h-3 text-rose-600" /> &lt;{passingPct}%
                                </span>
                              )}
                            </div>
                          )}
                        </td>

                        {/* Teacher Remarks */}
                        <td className="py-3 px-3">
                          {!enrolledInPaper ? (
                            <span className="text-[11px] text-slate-400 italic">Not enrolled in {selectedSubject}</span>
                          ) : (
                            <input
                              type="text"
                              disabled={!canEditSelectedMarks}
                              placeholder={isLow ? 'Remedial note...' : 'Optional remark...'}
                              value={entry.remarks}
                              onChange={(e) => {
                                const val = e.target.value;
                                isDirtyRef.current = true;
                                setMarksMap((prev) => ({
                                  ...prev,
                                  [std.id]: { ...(prev[std.id] || { obtained: '', remarks: '' }), remarks: val },
                                }));
                              }}
                              className="w-full min-w-[140px] p-1.5 px-2 rounded border border-slate-200 text-xs bg-slate-50 focus:bg-white disabled:opacity-60"
                            />
                          )}
                        </td>

                        {currentRole !== 'subject_teacher' && (
                          <td className="py-3 px-3 text-right">
                            <button
                              type="button"
                              onClick={() => onSelectStudent(std.id)}
                              className="text-emerald-700 font-bold hover:underline"
                            >
                              View →
                            </button>
                          </td>
                        )}
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* VIEW 2: CONSOLIDATED CLASS MARK SHEET */}
      {activeView === 'consolidated_sheet' && currentExam && (
        <div className="bg-white rounded-2xl border border-slate-200/80 shadow-xs overflow-hidden">
          <div className="p-4 bg-slate-50 border-b border-slate-200 flex items-center justify-between text-xs font-semibold text-slate-700">
            <span>
              Consolidated Sheet • {currentExam.name} ({currentExam.category}) • {selectedClass?.name} - Section {selectedSectionId}
            </span>
            <span className="text-slate-500">
              Passing Standard: {passingPct}% • Total Students: {targetStudents.length}
            </span>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50/50 text-slate-500 border-b border-slate-200 uppercase font-semibold text-[10px]">
                <tr>
                  <th className="py-2.5 px-3 w-14">Roll #</th>
                  <th className="py-2.5 px-3">Student Name</th>
                  {examSubjectsList.map((paper) => (
                    <th key={paper.subjectName} className="py-2.5 px-2 text-center truncate max-w-[110px]" title={`${paper.subjectName} (Max: ${paper.totalMarks})`}>
                      <div>{paper.subjectName.split(' ')[0]}</div>
                      <div className="text-[9px] text-slate-400 font-mono">/{paper.totalMarks}</div>
                    </th>
                  ))}
                  <th className="py-2.5 px-3 text-center font-bold">Total Obt</th>
                  <th className="py-2.5 px-3 text-center font-bold">Overall %</th>
                  <th className="py-2.5 px-3 text-center font-bold">Result / Grade</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {targetStudents.length === 0 ? (
                  <tr>
                    <td colSpan={examSubjectsList.length + 5} className="py-8 text-center text-slate-400">
                      No active students found in this class and section.
                    </td>
                  </tr>
                ) : (
                  targetStudents.map((std) => {
                    let totalObtained = 0;
                    let totalMax = 0;
                    let hasAnyLeave = false;

                    return (
                      <tr key={std.id} className="hover:bg-slate-50 transition-colors">
                        <td className="py-3 px-3 font-mono font-bold text-slate-700">{std.rollNo}</td>
                        <td className="py-3 px-3 font-bold text-slate-900">{std.name}</td>

                        {examSubjectsList.map((paper) => {
                          if (!isStudentEnrolledInPaper(currentExam, std, paper.subjectName)) {
                            return (
                              <td key={paper.subjectName} className="py-3 px-2 text-center font-mono text-[10px]">
                                <span className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-400 font-semibold">
                                  N/A
                                </span>
                              </td>
                            );
                          }
                          const mark = allMarks.find(
                            (m) =>
                              m.examinationId === currentExam.id &&
                              m.studentId === std.id &&
                              m.subjectName === paper.subjectName
                          );

                          if (isMarkLeave(mark)) {
                            hasAnyLeave = true;
                            return (
                              <td
                                key={paper.subjectName}
                                title={`${paper.subjectName}: On Leave (Excluded from obtained & total marks)`}
                                className="py-3 px-2 text-center font-mono"
                              >
                                <span className="px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 text-[10px] font-bold">
                                  Leave
                                </span>
                              </td>
                            );
                          }

                          if (isMarkAbsent(mark)) {
                            totalMax += paper.totalMarks;
                            return (
                              <td
                                key={paper.subjectName}
                                title={`${paper.subjectName}: Absent (0/${paper.totalMarks})`}
                                className="py-3 px-2 text-center font-mono bg-rose-100/90 ring-1 ring-inset ring-rose-300"
                              >
                                <span className="px-1.5 py-0.5 rounded bg-rose-200 text-rose-950 text-[11px] font-extrabold">
                                  AB (0)/{paper.totalMarks}
                                </span>
                              </td>
                            );
                          }

                          if (mark && mark.obtainedMarks !== null) {
                            totalObtained += mark.obtainedMarks;
                            totalMax += paper.totalMarks;
                            const highlightThresh = Math.max(passingPct, settings.lowMarksThreshold ?? 60);
                            const exactPct = getMarkExactPercentage(mark);
                            const isLow = exactPct !== null && exactPct < highlightThresh;

                            return (
                              <td
                                key={paper.subjectName}
                                className={`py-3 px-2 text-center font-mono ${
                                  isLow ? 'bg-rose-100/90 ring-1 ring-inset ring-rose-300' : ''
                                }`}
                              >
                                <span
                                  className={`px-1.5 py-0.5 rounded text-[11px] font-bold ${
                                    isLow ? 'bg-rose-200 text-rose-950 font-extrabold' : 'bg-slate-100 text-slate-700'
                                  }`}
                                >
                                  {mark.obtainedMarks}/{paper.totalMarks}
                                </span>
                              </td>
                            );
                          }

                          return (
                            <td key={paper.subjectName} className="py-3 px-2 text-center text-slate-300 font-mono text-[11px]">
                              -
                            </td>
                          );
                        })}

                        <td className="py-3 px-3 text-center font-mono font-bold text-slate-900">
                          {totalMax > 0 ? `${totalObtained} / ${totalMax}` : hasAnyLeave ? 'Leave' : '-'}
                        </td>

                        {(() => {
                          const stdOverallPct =
                            totalMax > 0 ? calculateExactPercentage(totalObtained, totalMax) : null;
                          return (
                            <>
                              <td className="py-3 px-3 text-center font-mono font-bold">
                                {stdOverallPct !== null ? (
                                  <span
                                    className={
                                      stdOverallPct < passingPct
                                        ? 'text-rose-600 font-extrabold'
                                        : 'text-emerald-700'
                                    }
                                  >
                                    {stdOverallPct}%
                                  </span>
                                ) : hasAnyLeave ? (
                                  <span className="text-amber-700 text-[11px]">Leave</span>
                                ) : (
                                  '-'
                                )}
                              </td>

                              <td className="py-3 px-3 text-center">
                                {stdOverallPct !== null ? (
                                  <span
                                    className={`px-2 py-0.5 rounded text-xs ${
                                      calculateGrade(stdOverallPct, passingPct).color
                                    }`}
                                  >
                                    {calculateGrade(stdOverallPct, passingPct).grade}
                                  </span>
                                ) : hasAnyLeave ? (
                                  <span className="px-2 py-0.5 rounded text-xs bg-amber-100 text-amber-800 font-bold">
                                    Leave
                                  </span>
                                ) : (
                                  '-'
                                )}
                              </td>
                            </>
                          );
                        })()}
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* VIEW 2B: CLASS-WISE / SECTION-WISE / SUBJECT-WISE RESULT PREVIEW & PRINTABLE REPORT */}
      {activeView === 'result_preview' && currentExam && (
        <div className="space-y-4">
          {(() => {
            const activeStats =
              effectiveResultSubject === 'ALL'
                ? consolidatedResult?.stats
                : subjectWiseResult?.stats;
            const secLabel =
              resultSectionScope === 'ALL' ? 'All Sections (Class-Wise)' : `Section ${resultSectionScope}`;

            return (
              <>
                {/* Live Result Summary KPI Strip */}
                {activeStats && (
                  <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3 no-print">
                    <div className="bg-white rounded-xl border border-slate-200 p-3.5 shadow-xs">
                      <div className="text-[11px] font-semibold text-slate-500">Total Students</div>
                      <div className="text-xl font-extrabold text-slate-900 mt-0.5">
                        {activeStats.totalStudents}
                      </div>
                    </div>
                    <div className="bg-white rounded-xl border border-slate-200 p-3.5 shadow-xs">
                      <div className="text-[11px] font-semibold text-slate-500">Marks Entered</div>
                      <div className="text-xl font-extrabold text-indigo-700 mt-0.5">
                        {activeStats.appearedCount}
                      </div>
                    </div>
                    <div className="bg-emerald-50 rounded-xl border border-emerald-200 p-3.5 shadow-xs">
                      <div className="text-[11px] font-semibold text-emerald-800">Passed</div>
                      <div className="text-xl font-extrabold text-emerald-800 mt-0.5">
                        {activeStats.passedCount}
                      </div>
                    </div>
                    <div className="bg-rose-50 rounded-xl border border-rose-200 p-3.5 shadow-xs">
                      <div className="text-[11px] font-semibold text-rose-800">Failed (&lt;{passingPct}%)</div>
                      <div className="text-xl font-extrabold text-rose-800 mt-0.5">
                        {activeStats.failedCount}
                      </div>
                    </div>
                    <div className="bg-white rounded-xl border border-slate-200 p-3.5 shadow-xs">
                      <div className="text-[11px] font-semibold text-slate-500">Pass Rate / Avg</div>
                      <div className="text-lg font-extrabold text-slate-900 mt-0.5">
                        {activeStats.passRatePct !== null ? `${activeStats.passRatePct}%` : '-'}
                        <span className="text-xs font-semibold text-slate-400 ml-1">
                          / Avg {activeStats.averagePct !== null ? `${activeStats.averagePct}%` : '-'}
                        </span>
                      </div>
                    </div>
                    <div className="bg-amber-50 rounded-xl border border-amber-200 p-3.5 shadow-xs">
                      <div className="text-[11px] font-semibold text-amber-800">Top / Highest</div>
                      <div className="text-xs font-bold text-amber-950 mt-1 truncate" title={activeStats.highestScoreLabel}>
                        {activeStats.highestScoreLabel}
                      </div>
                    </div>
                  </div>
                )}

                {/* Official Printable Result Sheet Document */}
                <div className="bg-white rounded-2xl border border-slate-200/80 shadow-xs p-5 sm:p-7 space-y-5">
                  {/* School Gazette Header */}
                  <div className="border-b-2 border-emerald-900 pb-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                    <div className="flex items-center gap-3.5">
                      <img
                        src="/gifs_logo.png"
                        alt="Green Island Foundation School"
                        className="h-14 w-auto object-contain shrink-0"
                      />
                      <div>
                        <h3 className="text-base sm:text-lg font-extrabold text-slate-900 uppercase tracking-wide">
                          {settings.schoolName || 'Green Island Foundation School'}
                        </h3>
                        <p className="text-[11px] text-emerald-800 font-bold">
                          {settings.schoolSubtitle || '(A Project of GIT)'} • {settings.schoolAddress}
                        </p>
                        <p className="text-xs font-bold text-slate-700 mt-0.5">
                          {effectiveResultSubject === 'ALL'
                            ? `Official Examination Result Gazette — ${currentExam.name}`
                            : `Subject-Wise Result Report (${effectiveResultSubject}) — ${currentExam.name}`}
                        </p>
                      </div>
                    </div>

                    <div className="text-xs text-slate-600 sm:text-right space-y-0.5">
                      <div>
                        Class & Scope: <strong className="text-slate-900">{selectedClass?.name} • {secLabel}</strong>
                      </div>
                      <div>
                        Term: <strong className="text-slate-900">{currentExam.category}</strong> • Date:{' '}
                        <strong className="font-mono text-slate-900">{currentExam.date}</strong>
                      </div>
                      <div className="flex flex-wrap sm:justify-end items-center gap-2">
                        <span>
                          Passing Criteria: <strong className="text-emerald-800">{passingPct}%</strong>
                        </span>
                        <span className="px-2 py-0.5 rounded bg-rose-100 border border-rose-300 text-rose-950 font-bold text-[10px]">
                          Highlighted = Below {Math.max(passingPct, settings.lowMarksThreshold ?? 60)}%
                        </span>
                      </div>
                    </div>
                  </div>

                  {/* Consolidated Class/Section Result Table (All Subjects) */}
                  {effectiveResultSubject === 'ALL' && consolidatedResult && (
                    <div className="overflow-x-auto">
                      <table className="w-full text-left text-xs border-collapse">
                        <thead className="bg-emerald-900 text-white uppercase font-bold text-[10px]">
                          <tr>
                            <th className="py-2.5 px-2 text-center">Rank</th>
                            <th className="py-2.5 px-2 text-center">Roll #</th>
                            <th className="py-2.5 px-2.5">Student Name</th>
                            {resultSectionScope === 'ALL' && (
                              <th className="py-2.5 px-2 text-center">Sec</th>
                            )}
                            {examSubjectsList.map((paper) => (
                              <th
                                key={paper.subjectName}
                                className="py-2.5 px-2 text-center"
                                title={`${paper.subjectName} (Max: ${paper.totalMarks})`}
                              >
                                <div>{paper.subjectName.split(' ')[0]}</div>
                                <div className="text-[9px] text-emerald-200 font-mono">/{paper.totalMarks}</div>
                              </th>
                            ))}
                            <th className="py-2.5 px-2.5 text-center">Total</th>
                            <th className="py-2.5 px-2 text-center">%</th>
                            <th className="py-2.5 px-2 text-center">Grade</th>
                            <th className="py-2.5 px-2.5 text-center">Result</th>
                            <th className="py-2.5 px-2 text-right no-print">Card</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-200">
                          {consolidatedResult.rows.length === 0 ? (
                            <tr>
                              <td
                                colSpan={examSubjectsList.length + (resultSectionScope === 'ALL' ? 9 : 8)}
                                className="py-8 text-center text-slate-400"
                              >
                                No active students found in {selectedClass?.name} ({secLabel}).
                              </td>
                            </tr>
                          ) : (
                            consolidatedResult.rows.map((row) => (
                              <tr
                                key={row.student.id}
                                className="hover:bg-slate-50 transition-colors cursor-pointer"
                                onClick={() => setPreviewStudentCard(row)}
                              >
                                <td className="py-2.5 px-2 text-center font-mono font-bold text-slate-700">
                                  {row.rank ? (
                                    <span
                                      className={`px-1.5 py-0.5 rounded text-[10px] ${
                                        row.rank <= 3
                                          ? 'bg-amber-100 text-amber-900 font-extrabold'
                                          : 'text-slate-600'
                                      }`}
                                    >
                                      #{row.rank}
                                    </span>
                                  ) : (
                                    '-'
                                  )}
                                </td>
                                <td className="py-2.5 px-2 text-center font-mono font-bold text-slate-700">
                                  {row.student.rollNo}
                                </td>
                                <td className="py-2.5 px-2.5">
                                  <div className="font-bold text-slate-900">{row.student.name}</div>
                                  <div className="text-[10px] text-slate-400">{row.student.admissionNo}</div>
                                </td>
                                {resultSectionScope === 'ALL' && (
                                  <td className="py-2.5 px-2 text-center font-semibold text-slate-700">
                                    {row.student.sectionId}
                                  </td>
                                )}
                                {examSubjectsList.map((paper) => {
                                  const m = row.subjectMarks[paper.subjectName];
                                  if (m?.notEnrolled) {
                                    return (
                                      <td key={paper.subjectName} className="py-2.5 px-2 text-center">
                                        <span className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-400 font-semibold text-[10px]">
                                          N/A
                                        </span>
                                      </td>
                                    );
                                  }
                                  if (m?.attendanceStatus === 'Leave') {
                                    return (
                                      <td
                                        key={paper.subjectName}
                                        title={`${paper.subjectName}: On Leave (Excluded from total & percentage)`}
                                        className="py-2.5 px-2 text-center font-mono"
                                      >
                                        <span className="px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 text-[10px] font-bold">
                                          Leave
                                        </span>
                                      </td>
                                    );
                                  }
                                  if (m?.attendanceStatus === 'Absent') {
                                    return (
                                      <td
                                        key={paper.subjectName}
                                        title={`${paper.subjectName}: Absent (0/${m.totalMarks} counted in total)`}
                                        className="py-2.5 px-2 text-center font-mono bg-rose-100/90 ring-1 ring-inset ring-rose-300"
                                      >
                                        <span className="px-1.5 py-0.5 rounded bg-rose-200 text-rose-950 text-[11px] font-extrabold">
                                          AB (0)*
                                        </span>
                                      </td>
                                    );
                                  }
                                  if (m && m.obtainedMarks !== null) {
                                    const highlightThresh = Math.max(passingPct, settings.lowMarksThreshold ?? 60);
                                    const isBelow = m.isLow || (m.percentage !== null && m.percentage < highlightThresh);
                                    return (
                                      <td
                                        key={paper.subjectName}
                                        title={isBelow ? `${paper.subjectName}: ${m.percentage}% (Below ${highlightThresh}%)` : undefined}
                                        className={`py-2.5 px-2 text-center font-mono ${
                                          isBelow ? 'bg-rose-100/90 ring-1 ring-inset ring-rose-300' : ''
                                        }`}
                                      >
                                        <span
                                          className={`px-1.5 py-0.5 rounded text-[11px] font-bold ${
                                            isBelow
                                              ? 'bg-rose-200 text-rose-950 font-extrabold'
                                              : 'bg-slate-100 text-slate-800'
                                          }`}
                                        >
                                          {isBelow ? `${m.obtainedMarks}*` : m.obtainedMarks}
                                        </span>
                                      </td>
                                    );
                                  }
                                  return (
                                    <td key={paper.subjectName} className="py-2.5 px-2 text-center text-slate-300">
                                      -
                                    </td>
                                  );
                                })}
                                <td className="py-2.5 px-2.5 text-center font-mono font-bold text-slate-900">
                                  {row.totalMaxEntered > 0
                                    ? `${row.totalObtained}/${row.totalMaxEntered}`
                                    : row.result === 'LEAVE'
                                    ? 'Leave'
                                    : '-'}
                                </td>
                                <td className="py-2.5 px-2 text-center font-mono font-bold">
                                  {row.percentage !== null ? (
                                    <span className={row.percentage < passingPct ? 'text-rose-600' : 'text-emerald-700'}>
                                      {row.percentage}%
                                    </span>
                                  ) : row.result === 'LEAVE' ? (
                                    <span className="text-amber-700 text-[11px]">Leave</span>
                                  ) : (
                                    '-'
                                  )}
                                </td>
                                <td className="py-2.5 px-2 text-center">
                                  <span
                                    className={`px-2 py-0.5 rounded text-[11px] ${
                                      row.result === 'LEAVE'
                                        ? 'bg-amber-100 text-amber-800 font-bold'
                                        : calculateGrade(row.percentage, passingPct).color
                                    }`}
                                  >
                                    {row.grade}
                                  </span>
                                </td>
                                <td className="py-2.5 px-2.5 text-center">
                                  <span
                                    className={`px-2 py-0.5 rounded text-[10px] font-extrabold ${
                                      row.result === 'PASS'
                                        ? 'bg-emerald-100 text-emerald-800'
                                        : row.result === 'FAIL'
                                        ? 'bg-rose-100 text-rose-800'
                                        : row.result === 'LEAVE'
                                        ? 'bg-amber-100 text-amber-800'
                                        : 'bg-slate-100 text-slate-500'
                                    }`}
                                  >
                                    {row.result}
                                  </span>
                                </td>
                                <td
                                  className="py-2.5 px-2 text-right no-print"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setPreviewStudentCard(row);
                                  }}
                                >
                                  <button
                                    type="button"
                                    className="px-2 py-1 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 rounded font-bold text-[10px]"
                                  >
                                    Card
                                  </button>
                                </td>
                              </tr>
                            ))
                          )}
                        </tbody>
                      </table>
                    </div>
                  )}

                  {/* Subject-Wise Result Preview Table */}
                  {effectiveResultSubject !== 'ALL' && subjectWiseResult && (
                    <div className="overflow-x-auto">
                      <table className="w-full text-left text-xs border-collapse">
                        <thead className="bg-emerald-900 text-white uppercase font-bold text-[10px]">
                          <tr>
                            <th className="py-2.5 px-3 text-center">Roll #</th>
                            <th className="py-2.5 px-3">Admission No</th>
                            <th className="py-2.5 px-3">Student Name</th>
                            <th className="py-2.5 px-2.5 text-center">Section</th>
                            <th className="py-2.5 px-3">Father Name</th>
                            <th className="py-2.5 px-3 text-center">Obtained</th>
                            <th className="py-2.5 px-3 text-center">Max Marks</th>
                            <th className="py-2.5 px-3 text-center">Percentage</th>
                            <th className="py-2.5 px-3 text-center">Grade</th>
                            <th className="py-2.5 px-3 text-center">Status</th>
                            <th className="py-2.5 px-3">Remarks</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-200">
                          {subjectWiseResult.rows.length === 0 ? (
                            <tr>
                              <td colSpan={11} className="py-8 text-center text-slate-400">
                                No active students found in {selectedClass?.name} ({secLabel}).
                              </td>
                            </tr>
                          ) : (
                            subjectWiseResult.rows.map((r) => {
                              const isLeave = r.attendanceStatus === 'Leave' || r.result === 'LEAVE';
                              const isAbsent = r.attendanceStatus === 'Absent';
                              const highlightThresh = Math.max(passingPct, settings.lowMarksThreshold ?? 60);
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
                                      : 'hover:bg-slate-50'
                                  }
                                >
                                  <td className="py-2.5 px-3 text-center font-mono font-bold text-slate-700">
                                    {r.student.rollNo}
                                  </td>
                                  <td className="py-2.5 px-3 font-mono text-slate-600">{r.student.admissionNo}</td>
                                  <td className="py-2.5 px-3 font-bold text-slate-900">{r.student.name}</td>
                                  <td className="py-2.5 px-2.5 text-center font-semibold text-slate-700">
                                    Sec {r.student.sectionId}
                                  </td>
                                  <td className="py-2.5 px-3 text-slate-600">{r.student.fatherName}</td>
                                  <td className="py-2.5 px-3 text-center font-mono font-bold text-slate-900">
                                    {isLeave ? (
                                      <span className="px-2 py-0.5 rounded bg-amber-100 text-amber-800 text-[10px]">
                                        Leave
                                      </span>
                                    ) : isAbsent ? (
                                      <span className="text-rose-800 font-extrabold">AB (0)</span>
                                    ) : r.obtainedMarks !== null ? (
                                      r.obtainedMarks
                                    ) : (
                                      '-'
                                    )}
                                  </td>
                                  <td className="py-2.5 px-3 text-center font-mono text-slate-500">
                                    {isLeave ? <span className="line-through text-slate-400">{r.maxMarks}</span> : r.maxMarks}
                                  </td>
                                  <td className="py-2.5 px-3 text-center font-mono font-bold">
                                    {isLeave ? (
                                      <span className="text-amber-700 text-[11px]">Excluded</span>
                                    ) : r.percentage !== null ? (
                                      <span
                                        className={
                                          isBelow
                                            ? 'px-1.5 py-0.5 rounded bg-rose-200 text-rose-950 font-extrabold'
                                            : 'text-emerald-700'
                                        }
                                      >
                                        {r.percentage}%
                                      </span>
                                    ) : (
                                      '-'
                                    )}
                                  </td>
                                  <td className="py-2.5 px-3 text-center">
                                    <span
                                      className={`px-2 py-0.5 rounded text-[11px] ${
                                        isLeave
                                          ? 'bg-amber-100 text-amber-800 font-bold'
                                          : isAbsent
                                          ? 'bg-rose-600 text-white font-extrabold'
                                          : calculateGrade(r.percentage, passingPct).color
                                      }`}
                                    >
                                      {r.grade}
                                    </span>
                                  </td>
                                  <td className="py-2.5 px-3 text-center">
                                    <span
                                      className={`px-2 py-0.5 rounded text-[10px] font-extrabold ${
                                        isLeave
                                          ? 'bg-amber-100 text-amber-800'
                                          : r.result === 'PASS'
                                          ? isBelow
                                            ? 'bg-amber-200 text-amber-950'
                                            : 'bg-emerald-100 text-emerald-800'
                                          : r.result === 'FAIL'
                                          ? 'bg-rose-700 text-white'
                                          : 'bg-slate-100 text-slate-500'
                                      }`}
                                    >
                                      {isAbsent ? 'ABSENT' : r.result}
                                    </span>
                                  </td>
                                  <td className="py-2.5 px-3 text-slate-600 text-[11px]">{r.remarks || '-'}</td>
                                </tr>
                              );
                            })
                          )}
                        </tbody>
                      </table>
                    </div>
                  )}

                  {/* Printable Signature Footer */}
                  <div className="pt-8 border-t border-slate-200 flex items-center justify-between text-xs text-slate-600">
                    <div>
                      <div className="border-t border-slate-400 w-44 pt-1 font-semibold">
                        Class Teacher / Exam Controller
                      </div>
                    </div>
                    <div className="text-right">
                      <div className="border-t border-slate-400 w-44 pt-1 font-semibold">
                        Principal / Head of School
                      </div>
                    </div>
                  </div>
                </div>
              </>
            );
          })()}
        </div>
      )}

      {/* VIEW 3: PRE-EXAM CREATION & CONFIGURATION (ADMIN & PRINCIPAL ONLY) */}
      {activeView === 'create_exams' && canCreateExams() && (
        <div className="space-y-6">
          <form
            onSubmit={handleSaveExamConfiguration}
            className="bg-white rounded-2xl border border-slate-200/80 shadow-xs p-5 space-y-5"
          >
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-100 pb-4">
              <div>
                <h3 className="text-base font-bold text-slate-900">
                  {editingExamId ? 'Edit Configured Examination' : 'Create Examination Schedule & Subject Marks'}
                </h3>
                <p className="text-xs text-slate-500">
                  Define the exam term, total marks per subject, passing percentage, and target classes before marks entry begins.
                </p>
              </div>
              <div className="flex items-center gap-2">
                <span className="px-3 py-1.5 bg-emerald-50 text-emerald-800 border border-emerald-200 rounded-xl text-xs font-extrabold">
                  Grand Total: {computedTotalExamMarks} Marks
                </span>
                {editingExamId && (
                  <button
                    type="button"
                    onClick={resetExamBuilder}
                    className="px-3 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl text-xs font-bold"
                  >
                    Cancel Edit
                  </button>
                )}
              </div>
            </div>

            {/* Step 1: Exam Term & Basic Metadata */}
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4 text-xs">
              <div>
                <label className="block font-bold text-slate-600 mb-1">Exam Term *</label>
                <select
                  value={examFormCategory}
                  onChange={(e) => handleSelectTermPreset(e.target.value as ExaminationCategory)}
                  className="w-full p-2.5 rounded-xl border border-slate-300 bg-slate-50 font-bold text-slate-900"
                >
                  {OFFICIAL_EXAM_TERMS.map((t) => (
                    <option key={t.id} value={t.category}>
                      {t.name}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block font-bold text-slate-600 mb-1">Examination Title *</label>
                <input
                  type="text"
                  required
                  value={examFormName}
                  onChange={(e) => setExamFormName(e.target.value)}
                  placeholder="e.g. 1st Monthly Test 2026"
                  className="w-full p-2.5 rounded-xl border border-slate-300 bg-slate-50 font-semibold text-slate-900"
                />
              </div>

              <div>
                <label className="block font-bold text-slate-600 mb-1">Exam Date *</label>
                <input
                  type="date"
                  required
                  value={examFormDate}
                  onChange={(e) => setExamFormDate(e.target.value)}
                  className="w-full p-2.5 rounded-xl border border-slate-300 bg-slate-50 font-semibold text-slate-900"
                />
              </div>

              <div>
                <label className="block font-bold text-slate-600 mb-1">Passing Percentage (%) *</label>
                <div className="flex items-center gap-1.5">
                  <input
                    type="number"
                    min={1}
                    max={100}
                    required
                    value={examFormPassingPct}
                    onChange={(e) => handlePassingPctChange(Number(e.target.value))}
                    className="w-20 p-2.5 rounded-xl border border-slate-300 bg-slate-50 font-mono font-bold text-slate-900 text-center"
                  />
                  {[40, 50, 60].map((presetPct) => (
                    <button
                      key={presetPct}
                      type="button"
                      onClick={() => handlePassingPctChange(presetPct)}
                      className={`px-2 py-2 rounded-lg font-bold border text-[11px] ${
                        examFormPassingPct === presetPct
                          ? 'bg-emerald-700 text-white border-emerald-700'
                          : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                      }`}
                    >
                      {presetPct}%
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {/* Step 2: Target Classes */}
            <div className="p-4 bg-slate-50 rounded-xl border border-slate-200 space-y-3 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label className="font-bold text-slate-700 uppercase tracking-wide text-[11px]">
                  Select Target Classes ({examFormClassIds.length} Selected)
                </label>
                {!editingExamId && (
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setExamFormClassIds(classes.map((c) => c.id))}
                      className="px-2.5 py-1 bg-emerald-100 hover:bg-emerald-200 text-emerald-900 rounded-lg font-bold"
                    >
                      Select All Classes
                    </button>
                    <button
                      type="button"
                      onClick={() => setExamFormClassIds([])}
                      className="px-2.5 py-1 bg-white hover:bg-slate-100 text-slate-600 border border-slate-200 rounded-lg font-bold"
                    >
                      Clear
                    </button>
                  </div>
                )}
              </div>

              <div className="flex flex-wrap gap-2">
                {classes.map((cls) => {
                  const selected = examFormClassIds.includes(cls.id);
                  const alreadyCreated =
                    !editingExamId &&
                    findOverlappingExam(
                      allExams,
                      cls.id,
                      examFormName,
                      examFormCategory,
                      examFormSectionScope || 'ALL'
                    );
                  return (
                    <button
                      key={cls.id}
                      type="button"
                      disabled={Boolean(editingExamId)}
                      title={
                        alreadyCreated
                          ? `Already created for ${cls.name} (${alreadyCreated.totalExamMarks} Marks). Delete existing exam first to recreate.`
                          : undefined
                      }
                      onClick={() =>
                        setExamFormClassIds((prev) =>
                          prev.includes(cls.id) ? prev.filter((id) => id !== cls.id) : [...prev, cls.id]
                        )
                      }
                      className={`px-3 py-1.5 rounded-lg border font-bold flex items-center gap-1.5 transition-all disabled:opacity-75 ${
                        selected
                          ? alreadyCreated
                            ? 'bg-amber-600 text-white border-amber-700 shadow-xs'
                            : 'bg-emerald-700 text-white border-emerald-700 shadow-xs'
                          : alreadyCreated
                          ? 'bg-amber-50 text-amber-900 border-amber-300 hover:bg-amber-100'
                          : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-100'
                      }`}
                    >
                      {selected ? <CheckSquare className="w-3.5 h-3.5" /> : <Square className="w-3.5 h-3.5 text-slate-400" />}
                      <span>{cls.name}</span>
                      {alreadyCreated && (
                        <span
                          className={`px-1.5 py-0.5 rounded text-[10px] font-extrabold ${
                            selected ? 'bg-amber-800 text-amber-100' : 'bg-amber-200/80 text-amber-900'
                          }`}
                        >
                          Created
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>

              <div className="flex flex-wrap items-center gap-3 pt-1">
                <label className="font-semibold text-slate-600">Section Scope *:</label>
                <select
                  value={examFormSectionScope}
                  onChange={(e) => setExamFormSectionScope(e.target.value)}
                  className={`p-1.5 px-3 rounded-lg border font-semibold ${
                    !examFormSectionScope
                      ? 'border-amber-400 bg-amber-50/70 text-amber-900'
                      : 'border-slate-300 bg-white text-slate-800'
                  }`}
                >
                  <option value="">-- Select Section Scope --</option>
                  <option value="ALL">All Sections (Recommended)</option>
                  <option value="A">Section A Only</option>
                  <option value="B">Section B Only</option>
                  <option value="C">Section C Only</option>
                  <option value="D">Section D Only</option>
                </select>
                <label className="font-semibold text-slate-600 ml-2">Academic Year:</label>
                <input
                  type="text"
                  value={examFormYear}
                  onChange={(e) => setExamFormYear(e.target.value)}
                  className="p-1.5 px-3 rounded-lg border border-slate-300 bg-white font-semibold text-slate-800 w-28"
                />
              </div>
            </div>

            {/* Step 3: Subject Papers & Marks Table */}
            <div className="space-y-2 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <label className="font-bold text-slate-700 uppercase tracking-wide text-[11px]">
                    Configure Subject Papers, Max Marks & Passing Marks
                  </label>
                  <span className="px-2 py-0.5 rounded-lg bg-indigo-50 text-indigo-800 border border-indigo-200 font-bold text-[11px]">
                    {examPapers.filter((p) => p.enabled).length} / {examPapers.length} Selected
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() =>
                      setExamPapers((prev) => prev.map((p) => ({ ...p, enabled: true })))
                    }
                    className="px-2.5 py-1 rounded-lg bg-emerald-100 hover:bg-emerald-200 text-emerald-900 font-bold border border-emerald-300"
                  >
                    Select All Subjects
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      setExamPapers((prev) => prev.map((p) => ({ ...p, enabled: false })))
                    }
                    className="px-2.5 py-1 rounded-lg bg-white hover:bg-slate-100 text-slate-700 font-bold border border-slate-300"
                  >
                    Select None
                  </button>
                  <span className="text-slate-400 mx-0.5">|</span>
                  <span className="text-slate-500 font-semibold">Quick Set All Papers:</span>
                  {[25, 50, 75, 100].map((m) => (
                    <button
                      key={m}
                      type="button"
                      onClick={() => applyMarksToAllEnabledPapers(m)}
                      className="px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-emerald-100 text-slate-800 hover:text-emerald-900 font-bold border border-slate-200"
                    >
                      {m} Marks
                    </button>
                  ))}
                </div>
              </div>

              <div className="overflow-x-auto border border-slate-200 rounded-xl">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 text-slate-500 uppercase font-semibold text-[11px] border-b border-slate-200">
                    <tr>
                      <th className="py-2.5 px-3 w-20 text-center">
                        <label className="inline-flex items-center gap-1 cursor-pointer select-none">
                          <input
                            type="checkbox"
                            checked={examPapers.length > 0 && examPapers.every((p) => p.enabled)}
                            onChange={(e) => {
                              const checked = e.target.checked;
                              setExamPapers((prev) => prev.map((p) => ({ ...p, enabled: checked })));
                            }}
                            className="w-3.5 h-3.5 rounded text-emerald-700"
                          />
                          <span>Include</span>
                        </label>
                      </th>
                      <th className="py-2.5 px-3">Subject Name</th>
                      <th className="py-2.5 px-3 text-center w-36">Paper Max Marks</th>
                      <th className="py-2.5 px-3 text-center w-36">Pass Marks ({examFormPassingPct}%)</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {examPapers.map((paper, idx) => (
                      <tr key={paper.subjectName} className={paper.enabled ? 'bg-white' : 'bg-slate-50 opacity-60'}>
                        <td className="py-2.5 px-3 text-center">
                          <input
                            type="checkbox"
                            checked={paper.enabled}
                            onChange={(e) => {
                              const checked = e.target.checked;
                              setExamPapers((prev) =>
                                prev.map((item, i) => (i === idx ? { ...item, enabled: checked } : item))
                              );
                            }}
                            className="w-4 h-4 rounded text-emerald-700"
                          />
                        </td>
                        <td className="py-2.5 px-3 font-bold text-slate-800">{paper.subjectName}</td>
                        <td className="py-2.5 px-3 text-center">
                          <input
                            type="number"
                            disabled={!paper.enabled}
                            min={1}
                            max={500}
                            value={paper.totalMarks}
                            onChange={(e) => {
                              const val = Math.max(1, Number(e.target.value) || 1);
                              setExamPapers((prev) =>
                                prev.map((item, i) =>
                                  i === idx
                                    ? {
                                        ...item,
                                        totalMarks: val,
                                        passMarks: Math.round((val * examFormPassingPct) / 100),
                                      }
                                    : item
                                )
                              );
                            }}
                            className="w-24 p-1.5 rounded-lg border border-slate-300 text-center font-mono font-bold text-slate-900 bg-white"
                          />
                        </td>
                        <td className="py-2.5 px-3 text-center">
                          <input
                            type="number"
                            disabled={!paper.enabled}
                            min={1}
                            max={paper.totalMarks}
                            value={paper.passMarks}
                            onChange={(e) => {
                              const val = Math.max(0, Number(e.target.value) || 0);
                              setExamPapers((prev) =>
                                prev.map((item, i) => (i === idx ? { ...item, passMarks: val } : item))
                              );
                            }}
                            className="w-24 p-1.5 rounded-lg border border-slate-300 text-center font-mono font-bold text-emerald-800 bg-emerald-50/40"
                          />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            {/* Step 4: Multi-Student & Group-Wise Subject Assignment (Class IX-B, IX-D, X-B, X-D & Mixed Electives) */}
            <div className="space-y-3 pt-2">
              <div className="flex flex-wrap items-center justify-between gap-2 p-3.5 rounded-xl bg-indigo-50/80 border border-indigo-200 text-xs">
                <div className="flex items-start gap-2.5">
                  <span className="p-2 bg-indigo-700 text-white rounded-xl shrink-0">
                    <Layers className="w-4 h-4" />
                  </span>
                  <div>
                    <div className="font-bold text-indigo-950">
                      Student-Wise & Group-Wise Elective Subjects (Class IX-B, IX-D, X-B, X-D)
                    </div>
                    <div className="text-[11px] text-indigo-800">
                      Assign different subjects to multiple students in one click before creating the exam (or configure right after creating).
                      {draftSubjectGroups.length > 0 && (
                        <strong className="ml-1 text-emerald-800">
                          • {draftSubjectGroups.length} Group(s) Configured ({Object.keys(draftStudentSubjectMap).length} Students)
                        </strong>
                      )}
                    </div>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setShowCreateGroupsPanel((v) => !v)}
                  className="px-3.5 py-2 rounded-xl bg-indigo-700 hover:bg-indigo-800 text-white font-bold text-xs shrink-0"
                >
                  {showCreateGroupsPanel || hasElectiveClassSelected
                    ? showCreateGroupsPanel
                      ? 'Hide Group Builder'
                      : 'Open Group Builder'
                    : 'Configure Student Subject Groups'}
                </button>
              </div>

              {(showCreateGroupsPanel || hasElectiveClassSelected) && draftAvailablePapers.length > 0 && (
                <StudentSubjectGroupsPanel
                  classes={classes}
                  students={allStudents}
                  availableSubjects={draftAvailablePapers}
                  allowedClassIds={examFormClassIds}
                  initialClassId={
                    examFormClassIds.find((cid) => {
                      const cls = classes.find((c) => c.id === cid);
                      return cls ? isElectiveClassName(cls.name) : false;
                    }) ||
                    examFormClassIds[0] ||
                    selectedClassId
                  }
                  initialSectionId={
                    examFormSectionScope !== 'ALL' ? examFormSectionScope : 'B'
                  }
                  studentSubjectMap={draftStudentSubjectMap}
                  subjectGroups={draftSubjectGroups}
                  examTitle={examFormName || examFormCategory}
                  onSaveMapping={(
                    nextMap,
                    nextGroups,
                    saveToProfiles,
                    affectedStudentIds,
                    assignedGroupName,
                    assignedSubjects
                  ) => {
                    setDraftStudentSubjectMap(nextMap);
                    setDraftSubjectGroups(nextGroups);
                    handlePersistStudentProfileGroups(
                      saveToProfiles,
                      affectedStudentIds,
                      assignedGroupName,
                      assignedSubjects
                    );
                  }}
                />
              )}
            </div>

            <div className="flex items-center justify-end gap-3 pt-2">
              <button
                type="submit"
                className="px-6 py-2.5 bg-emerald-700 hover:bg-emerald-800 text-white font-bold rounded-xl shadow-xs text-xs flex items-center gap-2 transition-colors"
              >
                <Save className="w-4 h-4" />
                <span>{editingExamId ? 'Update Examination' : 'Create & Publish Examination Schedule'}</span>
              </button>
            </div>
          </form>

          {/* Post-Creation Class & Section Excel Templates Quick Export */}
          {justCreatedExams.length > 0 && (
            <div className="bg-emerald-50 border border-emerald-300 rounded-2xl p-5 space-y-3 shadow-xs">
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-center gap-2.5">
                  <span className="p-2 bg-emerald-600 text-white rounded-xl">
                    <FileSpreadsheet className="w-5 h-5" />
                  </span>
                  <div>
                    <h4 className="text-sm font-bold text-emerald-950">
                      Class, Section & Group-Wise Excel Marks Templates Ready ({justCreatedExams.length} Class{justCreatedExams.length > 1 ? 'es' : ''})
                    </h4>
                    <p className="text-xs text-emerald-800">
                      Export Section Templates or click <strong>Assign Groups</strong> & <strong>Group .xlsx</strong> for mixed-elective sections (Class IX-B, IX-D, X-B, X-D) to generate separate sheets per student group.
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setJustCreatedExams([])}
                  className="p-1 text-emerald-700 hover:bg-emerald-100 rounded-lg"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2.5">
                {justCreatedExams.map((ex) => {
                  const clsObj = classes.find((c) => c.id === ex.classId);
                  if (!clsObj) return null;
                  const availableSecList =
                    ex.sectionId === 'ALL' ? clsObj.sections : [ex.sectionId];
                  const activeSec =
                    templateSectionByExam[ex.id] ||
                    (ex.sectionId === 'ALL' ? availableSecList[0] || 'A' : ex.sectionId);
                  const isElective = isElectiveClassName(clsObj.name);
                  return (
                    <div
                      key={ex.id}
                      className="bg-white border border-emerald-200 rounded-xl p-3 flex flex-col justify-between gap-2 text-xs"
                    >
                      <div>
                        <div className="font-bold text-slate-900 flex items-center justify-between gap-1">
                          <span>{clsObj.name} — {ex.name}</span>
                          {(ex.subjectGroups?.length || 0) > 0 && (
                            <span className="px-1.5 py-0.5 rounded bg-indigo-100 text-indigo-800 text-[10px] font-bold">
                              {ex.subjectGroups!.length} Groups
                            </span>
                          )}
                        </div>
                        <div className="text-[11px] text-slate-500">
                          {ex.subjects.length} Subjects • Grand Total: {ex.totalExamMarks}
                        </div>
                      </div>
                      <div className="flex items-center gap-1.5">
                        <select
                          value={activeSec}
                          onChange={(e) =>
                            setTemplateSectionByExam((prev) => ({
                              ...prev,
                              [ex.id]: e.target.value,
                            }))
                          }
                          className="p-1.5 rounded-lg border border-slate-300 bg-slate-50 font-semibold text-slate-800 text-[11px]"
                        >
                          {availableSecList.map((sec) => (
                            <option key={sec} value={sec}>
                              Section {sec}
                            </option>
                          ))}
                          {ex.sectionId === 'ALL' && availableSecList.length > 1 && (
                            <option value="ALL">All Sections (Multi-Sheet)</option>
                          )}
                        </select>
                        <button
                          type="button"
                          onClick={() => handleDownloadExamTemplate(ex, clsObj.id, activeSec)}
                          className="flex-1 px-2.5 py-1.5 bg-emerald-700 hover:bg-emerald-800 text-white font-bold rounded-lg text-[11px] flex items-center justify-center gap-1"
                        >
                          <Download className="w-3.5 h-3.5" />
                          <span>Template</span>
                        </button>
                      </div>
                      {(isElective || (ex.subjectGroups?.length || 0) > 0) && (
                        <div className="flex items-center gap-1.5 pt-1 border-t border-slate-100">
                          <button
                            type="button"
                            onClick={() => {
                              setGroupModalSectionScope(activeSec === 'ALL' ? (availableSecList.includes('B') ? 'B' : 'ALL') : activeSec);
                              setGroupModalExamId(ex.id);
                            }}
                            className="flex-1 px-2 py-1.5 bg-indigo-50 hover:bg-indigo-100 text-indigo-900 border border-indigo-200 font-bold rounded-lg text-[11px] flex items-center justify-center gap-1"
                          >
                            <Layers className="w-3 h-3" />
                            <span>Assign Groups</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDownloadGroupTemplate(ex, clsObj.id, activeSec)}
                            className="flex-1 px-2 py-1.5 bg-indigo-700 hover:bg-indigo-800 text-white font-bold rounded-lg text-[11px] flex items-center justify-center gap-1"
                          >
                            <FileSpreadsheet className="w-3 h-3" />
                            <span>Group .xlsx</span>
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* Existing Configured Examinations List */}
          <div className="bg-white rounded-2xl border border-slate-200/80 shadow-xs overflow-hidden">
            <div className="p-4 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3 text-xs">
              <span className="font-bold text-slate-800">
                Configured School Examinations ({filteredConfiguredExams.length})
              </span>
              <select
                value={examFilterClassId}
                onChange={(e) => setExamFilterClassId(e.target.value)}
                className="p-1.5 px-3 rounded-lg border border-slate-300 bg-white font-semibold text-slate-800"
              >
                <option value="ALL">All Classes</option>
                {classes.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50/60 text-slate-500 uppercase font-semibold text-[11px] border-b border-slate-200">
                  <tr>
                    <th className="py-2.5 px-3">Exam Name & Term</th>
                    <th className="py-2.5 px-3">Class / Section</th>
                    <th className="py-2.5 px-3">Date</th>
                    <th className="py-2.5 px-3 text-center">Subjects</th>
                    <th className="py-2.5 px-3 text-center">Total Exam Marks</th>
                    <th className="py-2.5 px-3 text-center">Pass %</th>
                    <th className="py-2.5 px-3">Excel Template</th>
                    <th className="py-2.5 px-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredConfiguredExams.length === 0 ? (
                    <tr>
                      <td colSpan={8} className="py-8 text-center text-slate-400">
                        No examinations created yet. Use the form above to schedule examinations.
                      </td>
                    </tr>
                  ) : (
                    filteredConfiguredExams.map((ex) => {
                      const cls = classes.find((c) => c.id === ex.classId);
                      const grandTotal =
                        ex.totalExamMarks ?? ex.subjects.reduce((s, p) => s + (Number(p.totalMarks) || 0), 0);
                      const secChoices =
                        ex.sectionId === 'ALL' ? cls?.sections || ['A'] : [ex.sectionId];
                      const chosenSec =
                        templateSectionByExam[ex.id] ||
                        (ex.sectionId === 'ALL' ? secChoices[0] || 'A' : ex.sectionId);

                      return (
                        <tr key={ex.id} className="hover:bg-slate-50">
                          <td className="py-3 px-3">
                            <div className="font-bold text-slate-900">{ex.name}</div>
                            <div className="text-[11px] text-emerald-700 font-semibold">{ex.category}</div>
                          </td>
                          <td className="py-3 px-3 font-semibold text-slate-700">
                            {cls?.name || ex.classId} ({ex.sectionId === 'ALL' ? 'All Sections' : `Sec ${ex.sectionId}`})
                          </td>
                          <td className="py-3 px-3 font-mono text-slate-600">{ex.date}</td>
                          <td className="py-3 px-3 text-center font-mono font-bold text-slate-700">
                            {ex.subjects.length}
                          </td>
                          <td className="py-3 px-3 text-center font-mono font-bold text-slate-900">
                            {grandTotal}
                          </td>
                          <td className="py-3 px-3 text-center font-mono font-bold text-emerald-700">
                            {ex.passingPercentage ?? 60}%
                          </td>
                          <td className="py-3 px-3">
                            <div className="flex flex-wrap items-center gap-1">
                              <select
                                value={chosenSec}
                                onChange={(e) =>
                                  setTemplateSectionByExam((prev) => ({
                                    ...prev,
                                    [ex.id]: e.target.value,
                                  }))
                                }
                                className="p-1 rounded border border-slate-300 bg-white text-[11px] font-semibold text-slate-700"
                              >
                                {secChoices.map((sec) => (
                                  <option key={sec} value={sec}>
                                    Sec {sec}
                                  </option>
                                ))}
                                {ex.sectionId === 'ALL' && secChoices.length > 1 && (
                                  <option value="ALL">All Secs</option>
                                )}
                              </select>
                              <button
                                type="button"
                                onClick={() => handleDownloadExamTemplate(ex, ex.classId, chosenSec)}
                                title="Download Excel Marks Template"
                                className="px-2 py-1 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-200 rounded-lg font-bold text-[11px] inline-flex items-center gap-1 whitespace-nowrap"
                              >
                                <Download className="w-3 h-3" />
                                <span>Template</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setGroupModalSectionScope(chosenSec);
                                  setGroupModalExamId(ex.id);
                                }}
                                title="Assign Student-Wise / Group-Wise Subjects"
                                className="px-2 py-1 bg-indigo-50 hover:bg-indigo-100 text-indigo-800 border border-indigo-200 rounded-lg font-bold text-[11px] inline-flex items-center gap-1 whitespace-nowrap"
                              >
                                <Layers className="w-3 h-3" />
                                <span>Groups{(ex.subjectGroups?.length || 0) > 0 ? ` (${ex.subjectGroups!.length})` : ''}</span>
                              </button>
                              {(isElectiveClassName(cls?.name || '') || (ex.subjectGroups?.length || 0) > 0) && (
                                <button
                                  type="button"
                                  onClick={() => handleDownloadGroupTemplate(ex, ex.classId, chosenSec)}
                                  title="Download Group-Wise Excel Template"
                                  className="px-2 py-1 bg-indigo-700 hover:bg-indigo-800 text-white rounded-lg font-bold text-[11px] inline-flex items-center gap-1 whitespace-nowrap"
                                >
                                  <FileSpreadsheet className="w-3 h-3" />
                                  <span>Group .xlsx</span>
                                </button>
                              )}
                            </div>
                          </td>
                          <td className="py-3 px-3 text-right space-x-2 whitespace-nowrap">
                            <button
                              type="button"
                              onClick={() => {
                                setSelectedClassId(ex.classId);
                                if (ex.sectionId !== 'ALL') setSelectedSectionId(ex.sectionId);
                                setSelectedExamId(ex.id);
                                setActiveView('subject_entry');
                              }}
                              className="px-2.5 py-1 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 rounded-lg font-bold"
                            >
                              Marks
                            </button>
                            <button
                              type="button"
                              onClick={() => handleEditExistingExam(ex)}
                              className="p-1.5 text-slate-600 hover:text-emerald-700 hover:bg-slate-100 rounded-lg"
                              title="Edit Exam"
                            >
                              <Edit3 className="w-3.5 h-3.5 inline" />
                            </button>
                            {isAdmin && (
                              <button
                                type="button"
                                onClick={() => handleDeleteExam(ex)}
                                className="p-1.5 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg"
                                title="Delete Exam (Admin Only)"
                              >
                                <Trash2 className="w-3.5 h-3.5 inline" />
                              </button>
                            )}
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* Bulk Excel Marks Import Modal */}
      {isImportModalOpen && currentExam && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-xs p-4">
          <div className="bg-white rounded-2xl shadow-2xl max-w-5xl w-full max-h-[90vh] flex flex-col overflow-hidden">
            <div className="p-5 border-b border-slate-200 flex items-center justify-between gap-3 bg-slate-50">
              <div className="flex items-center gap-3">
                <span className="p-2 bg-indigo-100 text-indigo-700 rounded-xl">
                  <FileSpreadsheet className="w-5 h-5" />
                </span>
                <div>
                  <h3 className="text-base font-bold text-slate-900">
                    Bulk Import Exam Marks from Excel (.xlsx)
                  </h3>
                  <p className="text-xs text-slate-500">
                    {currentExam.name} • {selectedClass?.name} - Section {selectedSectionId} • {examSubjectsList.length} Allowed Subjects
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIsImportModalOpen(false)}
                className="p-1.5 text-slate-400 hover:text-slate-700 rounded-lg hover:bg-slate-200"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-5 overflow-y-auto space-y-4 text-xs flex-1">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-4 rounded-xl bg-emerald-50 border border-emerald-200">
                <div>
                  <div className="font-bold text-emerald-950">
                    Step 1: Need the template for {selectedClass?.name} - Section {selectedSectionId}?
                  </div>
                  <div className="text-[11px] text-emerald-800 mt-0.5">
                    Includes all active students, Roll #, Admission #, Father Name, allowed subjects, and auto-calculated Total, Percentage & Grade. Supports both <strong>Section</strong> & <strong>Group-Wise (.xlsx)</strong> multi-sheet templates.
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => handleDownloadExamTemplate(currentExam, selectedClassId, selectedSectionId)}
                    className="px-3.5 py-2 bg-white hover:bg-emerald-100 text-emerald-800 border border-emerald-300 font-bold rounded-xl flex items-center gap-1.5 shadow-xs"
                  >
                    <Download className="w-4 h-4" />
                    <span>Section Template</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDownloadGroupTemplate(currentExam, selectedClassId, selectedSectionId)}
                    className="px-3.5 py-2 bg-indigo-700 hover:bg-indigo-800 text-white font-bold rounded-xl flex items-center gap-1.5 shadow-xs"
                  >
                    <FileSpreadsheet className="w-4 h-4" />
                    <span>Group-Wise Template</span>
                  </button>
                </div>
              </div>

              <div className="p-5 rounded-xl border-2 border-dashed border-indigo-200 bg-indigo-50/40 text-center space-y-3">
                <div className="font-bold text-slate-800 text-sm">
                  Step 2: Upload Filled Exam Marks Excel File(s) (.xlsx)
                </div>
                <div className="flex flex-wrap items-center justify-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setImportAllSections(true);
                      setImportResult(null);
                      setImportParseError('');
                    }}
                    className={`px-3 py-1 rounded-lg text-[11px] font-bold border transition-colors ${
                      importAllSections
                        ? 'bg-indigo-600 text-white border-indigo-600'
                        : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-100'
                    }`}
                  >
                    All Sections ({availableSections.join(', ')})
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setImportAllSections(false);
                      setImportResult(null);
                      setImportParseError('');
                    }}
                    className={`px-3 py-1 rounded-lg text-[11px] font-bold border transition-colors ${
                      !importAllSections
                        ? 'bg-indigo-600 text-white border-indigo-600'
                        : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-100'
                    }`}
                  >
                    Only Section {selectedSectionId}
                  </button>
                </div>
                <p className="text-[11px] text-slate-500 max-w-lg mx-auto">
                  {importAllSections
                    ? `Select one All-Sections workbook OR multiple section Excel files (.xlsx) together for ${selectedClass?.name}.`
                    : `All filled subject marks for ${selectedClass?.name} - Section ${selectedSectionId} will be validated and imported together.`}
                </p>
                <div className="pt-1">
                  <label className="inline-flex items-center gap-2 px-5 py-2.5 bg-indigo-600 hover:bg-indigo-700 text-white font-bold rounded-xl cursor-pointer shadow-xs transition-colors">
                    <Upload className="w-4 h-4" />
                    <span>
                      {isParsingImport
                        ? 'Reading Excel File(s)...'
                        : importFileName
                        ? `Replace File(s) (${importFileName})`
                        : 'Select Filled Excel File(s) (.xlsx)'}
                    </span>
                    <input
                      type="file"
                      multiple
                      accept=".xlsx,.xls,.csv"
                      disabled={isParsingImport}
                      onChange={handleExamExcelFileUpload}
                      className="hidden"
                    />
                  </label>
                </div>
              </div>

              {importParseError && (
                <div className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-900 font-semibold flex items-center gap-2">
                  <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
                  <span>{importParseError}</span>
                </div>
              )}

              {importResult && (
                <div className="space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2 p-3 rounded-xl bg-slate-50 border border-slate-200">
                    <div className="flex flex-wrap items-center gap-3">
                      <span className="font-bold text-slate-800">
                        Sheet(s): <span className="text-indigo-700">{importResult.sheetUsed}</span>
                      </span>
                      <span className="px-2 py-0.5 rounded bg-emerald-100 text-emerald-800 font-bold">
                        {importResult.validStudentsCount} Students Ready
                      </span>
                      <span className="px-2 py-0.5 rounded bg-indigo-100 text-indigo-800 font-bold">
                        {importResult.recordsToSave.length} Subject Mark Entries
                      </span>
                      {importResult.errorRowsCount > 0 && (
                        <span className="px-2 py-0.5 rounded bg-rose-100 text-rose-800 font-bold">
                          {importResult.errorRowsCount} Row(s) Have Errors (Skipped)
                        </span>
                      )}
                    </div>
                    {importResult.lockedSubjectColumns.length > 0 && (
                      <span className="text-[11px] text-amber-800 font-semibold">
                        Locked subjects skipped: {importResult.lockedSubjectColumns.join(', ')}
                      </span>
                    )}
                  </div>

                  <div className="border border-slate-200 rounded-xl overflow-x-auto max-h-72">
                    <table className="w-full text-left text-[11px]">
                      <thead className="bg-slate-100 text-slate-600 uppercase font-bold sticky top-0">
                        <tr>
                          <th className="py-2 px-2.5">Sec</th>
                          <th className="py-2 px-2.5">Roll #</th>
                          <th className="py-2 px-2.5">Student Name</th>
                          {importResult.matchedSubjectNames.map((subj) => (
                            <th key={subj} className="py-2 px-2 text-center">
                              {subj.split(' ')[0]}
                            </th>
                          ))}
                          <th className="py-2 px-2 text-center">Total</th>
                          <th className="py-2 px-2 text-center">%</th>
                          <th className="py-2 px-2 text-center">Grade</th>
                          <th className="py-2 px-2.5">Status</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {importResult.rows.map((row, idx) => (
                          <tr
                            key={`${row.sourceFileName || ''}-${row.sheetName || ''}-${row.rowNumber}-${idx}`}
                            className={row.errors.length > 0 ? 'bg-rose-50/70' : 'hover:bg-slate-50'}
                          >
                            <td className="py-2 px-2.5 font-semibold text-indigo-700 whitespace-nowrap">
                              {row.matchedStudent?.sectionId || row.excelSection || '-'}
                            </td>
                            <td className="py-2 px-2.5 font-mono font-bold text-slate-700">
                              {row.matchedStudent?.rollNo || row.excelRollNo}
                            </td>
                            <td className="py-2 px-2.5 font-bold text-slate-900">
                              {row.matchedStudent?.name || row.excelName}
                            </td>
                            {importResult.matchedSubjectNames.map((subj) => {
                              const cell = row.cells[subj];
                              return (
                                <td key={subj} className="py-2 px-2 text-center font-mono">
                                  {cell?.error ? (
                                    <span className="text-rose-700 font-bold" title={cell.error}>
                                      Err
                                    </span>
                                  ) : cell?.notEnrolled && cell?.obtainedMarks === null ? (
                                    <span className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-400 text-[10px]">
                                      N/A
                                    </span>
                                  ) : cell?.obtainedMarks !== null && cell?.obtainedMarks !== undefined ? (
                                    <span className="font-bold text-slate-800">
                                      {cell.obtainedMarks}/{cell.totalMarks}
                                    </span>
                                  ) : (
                                    <span className="text-slate-300">-</span>
                                  )}
                                </td>
                              );
                            })}
                            <td className="py-2 px-2 text-center font-mono font-bold text-slate-900">
                              {row.totalMaxEntered > 0 ? `${row.totalObtained}/${row.totalMaxEntered}` : '-'}
                            </td>
                            <td className="py-2 px-2 text-center font-mono font-bold">
                              {row.overallPct !== null ? `${row.overallPct}%` : '-'}
                            </td>
                            <td className="py-2 px-2 text-center font-bold">{row.overallGrade}</td>
                            <td className="py-2 px-2.5">
                              {row.errors.length > 0 ? (
                                <span className="text-rose-700 font-bold">{row.errors[0]}</span>
                              ) : row.enteredSubjectsCount === 0 ? (
                                <span className="text-slate-400">Blank</span>
                              ) : (
                                <span className="text-emerald-700 font-bold">Ready ✓</span>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </div>

            <div className="p-4 border-t border-slate-200 bg-slate-50 flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setIsImportModalOpen(false)}
                className="px-4 py-2 bg-white border border-slate-300 text-slate-700 font-semibold rounded-xl text-xs"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={!importResult || importResult.recordsToSave.length === 0}
                onClick={handleConfirmImportExamMarks}
                className="px-5 py-2 bg-emerald-700 hover:bg-emerald-800 disabled:bg-slate-300 disabled:cursor-not-allowed text-white font-bold rounded-xl text-xs shadow-xs flex items-center gap-1.5"
              >
                <Save className="w-4 h-4" />
                <span>
                  Confirm & Save All Marks ({importResult?.recordsToSave.length || 0})
                </span>
              </button>
            </div>
          </div>
        </div>
      )}
      {/* Individual Student Result Card Preview & Print Modal */}
      {previewStudentCard && currentExam && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-xs p-4">
          <div className="bg-white rounded-2xl shadow-2xl max-w-2xl w-full max-h-[90vh] flex flex-col overflow-hidden">
            <div className="p-4 border-b border-slate-200 flex items-center justify-between bg-slate-50 no-print">
              <div className="flex items-center gap-2">
                <Award className="w-5 h-5 text-emerald-700" />
                <h3 className="text-sm font-bold text-slate-900">
                  Student Result Card — {previewStudentCard.student.name}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setPreviewStudentCard(null)}
                className="p-1 text-slate-400 hover:text-slate-700 rounded-lg"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-6 overflow-y-auto space-y-4 text-xs flex-1">
              <div className="flex items-start justify-between gap-4 border-b-2 border-emerald-800 pb-4">
                <div>
                  <div className="text-base font-extrabold text-slate-900 uppercase">
                    {settings.schoolName || 'Green Island Foundation School'}
                  </div>
                  <div className="text-[11px] text-emerald-800 font-bold">
                    {currentExam.name} ({currentExam.category}) • Date: {currentExam.date}
                  </div>
                  <div className="mt-2 space-y-0.5 text-slate-700">
                    <div>
                      Student Name: <strong className="text-slate-900">{previewStudentCard.student.name}</strong>
                    </div>
                    <div>
                      Roll #: <strong>{previewStudentCard.student.rollNo}</strong> • Admission #: <strong>{previewStudentCard.student.admissionNo}</strong>
                    </div>
                    <div>
                      Class: <strong>{previewStudentCard.student.className} - {previewStudentCard.student.sectionName}</strong> • Father: <strong>{previewStudentCard.student.fatherName}</strong>
                    </div>
                  </div>
                </div>
                {previewStudentCard.student.photoUrl ? (
                  <img
                    src={previewStudentCard.student.photoUrl}
                    alt={previewStudentCard.student.name}
                    className="w-16 h-20 rounded-xl object-cover border border-slate-300 shrink-0"
                  />
                ) : (
                  <div className="w-16 h-20 rounded-xl bg-emerald-700 text-white flex items-center justify-center font-bold text-xl shrink-0">
                    {previewStudentCard.student.name.charAt(0)}
                  </div>
                )}
              </div>

              <table className="w-full text-left border border-slate-200 rounded-lg overflow-hidden">
                <thead className="bg-emerald-900 text-white text-[10px] uppercase">
                  <tr>
                    <th className="py-2 px-3">Subject</th>
                    <th className="py-2 px-2 text-center">Max</th>
                    <th className="py-2 px-2 text-center">Pass</th>
                    <th className="py-2 px-2 text-center">Obtained</th>
                    <th className="py-2 px-2 text-center">%</th>
                    <th className="py-2 px-2 text-center">Grade</th>
                    <th className="py-2 px-3 text-center">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {getStudentEnrolledPapers(currentExam, previewStudentCard.student).map((p) => {
                    const m = previewStudentCard.subjectMarks[p.subjectName];
                    const isLeave = m?.attendanceStatus === 'Leave';
                    const isAbsent = m?.attendanceStatus === 'Absent';
                    const has = m && m.obtainedMarks !== null;
                    const highlightThresh = Math.max(passingPct, settings.lowMarksThreshold ?? 60);
                    const isBelow = !isLeave && has && (m.isLow || (m.percentage !== null && m.percentage < highlightThresh));
                    return (
                      <tr
                        key={p.subjectName}
                        className={
                          isLeave
                            ? 'bg-amber-50/70 text-amber-950'
                            : isBelow
                            ? 'bg-rose-100/90 text-rose-950 font-semibold'
                            : ''
                        }
                      >
                        <td className="py-2 px-3 font-bold">
                          {p.subjectName}
                          {isLeave ? (
                            <span className="ml-1.5 px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 text-[9px] font-bold">
                              Leave (Excluded)
                            </span>
                          ) : isBelow && (
                            <span className="ml-1.5 px-1.5 py-0.5 rounded bg-rose-200 text-rose-900 text-[9px] font-extrabold">
                              {isAbsent ? 'ABSENT' : `<${highlightThresh}%`}
                            </span>
                          )}
                        </td>
                        <td className="py-2 px-2 text-center font-mono text-slate-600">
                          {isLeave ? <span className="line-through text-slate-400">{p.totalMarks}</span> : p.totalMarks}
                        </td>
                        <td className="py-2 px-2 text-center font-mono text-slate-600">{p.passMarks}</td>
                        <td className="py-2 px-2 text-center font-mono font-bold">
                          {isLeave ? 'Leave' : isAbsent ? 'AB (0)' : has ? m.obtainedMarks : '-'}
                        </td>
                        <td className="py-2 px-2 text-center font-mono font-bold">
                          {isLeave ? 'Excluded' : has && m.percentage !== null ? `${m.percentage}%` : '-'}
                        </td>
                        <td className="py-2 px-2 text-center font-bold">
                          {isLeave ? 'Leave' : has ? m.grade : 'N/A'}
                        </td>
                        <td className="py-2 px-3 text-center">
                          <span
                            className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                              isLeave
                                ? 'bg-amber-100 text-amber-800'
                                : !has
                                ? 'bg-slate-100 text-slate-500'
                                : isAbsent
                                ? 'bg-rose-700 text-white'
                                : m.isLow
                                ? 'bg-rose-700 text-white'
                                : isBelow
                                ? 'bg-amber-200 text-amber-950'
                                : 'bg-emerald-100 text-emerald-800'
                            }`}
                          >
                            {isLeave
                              ? 'LEAVE'
                              : !has
                              ? 'PENDING'
                              : isAbsent
                              ? 'ABSENT (0)'
                              : m.isLow
                              ? 'FAIL'
                              : isBelow
                              ? `BELOW ${highlightThresh}%`
                              : 'PASS'}
                          </span>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>

              <div className="p-3.5 rounded-xl bg-slate-100 border border-slate-200 flex flex-wrap items-center justify-between gap-2 font-bold text-slate-900">
                <span>
                  Grand Total:{' '}
                  {previewStudentCard.totalMaxEntered > 0
                    ? `${previewStudentCard.totalObtained} / ${previewStudentCard.totalMaxEntered}`
                    : previewStudentCard.result === 'LEAVE'
                    ? 'Leave (Excluded)'
                    : `${previewStudentCard.totalObtained} / ${previewStudentCard.examGrandTotal}`}
                </span>
                <span>
                  Overall %: {previewStudentCard.percentage !== null ? `${previewStudentCard.percentage}%` : previewStudentCard.result === 'LEAVE' ? 'Leave' : 'N/A'}
                </span>
                <span>Grade: {previewStudentCard.grade}</span>
                <span>
                  Rank: {previewStudentCard.rank ? `#${previewStudentCard.rank} of ${consolidatedResult?.stats.appearedCount || 0}` : 'N/A'}
                </span>
                <span
                  className={`px-2.5 py-0.5 rounded text-xs ${
                    previewStudentCard.result === 'PASS'
                      ? 'bg-emerald-700 text-white'
                      : previewStudentCard.result === 'FAIL'
                      ? 'bg-rose-700 text-white'
                      : previewStudentCard.result === 'LEAVE'
                      ? 'bg-amber-100 text-amber-800'
                      : 'bg-slate-300 text-slate-700'
                  }`}
                >
                  {previewStudentCard.result}
                </span>
              </div>
            </div>

            <div className="p-4 border-t border-slate-200 bg-slate-50 flex items-center justify-end gap-2 no-print">
              <button
                type="button"
                onClick={() => setPreviewStudentCard(null)}
                className="px-4 py-2 bg-white border border-slate-300 text-slate-700 font-semibold rounded-xl text-xs"
              >
                Close
              </button>
              <button
                type="button"
                onClick={() =>
                  generateStudentResultCardPDF(
                    currentExam,
                    previewStudentCard,
                    consolidatedResult?.stats.appearedCount || 0,
                    settings
                  )
                }
                className="px-4 py-2 bg-emerald-700 hover:bg-emerald-800 text-white font-bold rounded-xl text-xs flex items-center gap-1.5 shadow-xs"
              >
                <Download className="w-4 h-4" />
                <span>Download Marksheet PDF</span>
              </button>
            </div>
          </div>
        </div>
      )}
      {/* Student-Wise & Group-Wise Subject Assignment Modal (For Existing or Newly Created Exams) */}
      {groupModalExamId && (() => {
        const modalExam = allExams.find((ex) => ex.id === groupModalExamId);
        if (!modalExam) return null;
        return (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-xs p-3 sm:p-5">
            <div className="max-w-5xl w-full max-h-[92vh] overflow-y-auto rounded-2xl shadow-2xl">
              <StudentSubjectGroupsPanel
                classes={classes}
                students={allStudents}
                availableSubjects={modalExam.subjects.map((s) => ({
                  subjectName: s.subjectName,
                  totalMarks: s.totalMarks,
                }))}
                allowedClassIds={[modalExam.classId]}
                initialClassId={modalExam.classId}
                initialSectionId={
                  modalExam.sectionId !== 'ALL' ? modalExam.sectionId : groupModalSectionScope || 'ALL'
                }
                studentSubjectMap={modalExam.studentSubjectMap || {}}
                subjectGroups={modalExam.subjectGroups || []}
                examTitle={modalExam.name}
                onSaveMapping={(
                  nextMap,
                  nextGroups,
                  saveToProfiles,
                  affectedIds,
                  grpName,
                  assignedSubjs
                ) =>
                  handleSaveExamMappingForExistingExam(
                    modalExam.id,
                    nextMap,
                    nextGroups,
                    saveToProfiles,
                    affectedIds,
                    grpName,
                    assignedSubjs
                  )
                }
                onExportGroupTemplate={(grp, clsId, secScope) =>
                  handleDownloadGroupTemplate(modalExam, clsId, secScope, grp)
                }
                onExportSectionSmartTemplate={(clsId, secScope) =>
                  handleDownloadExamTemplate(modalExam, clsId, secScope)
                }
                onClose={() => setGroupModalExamId(null)}
              />
            </div>
          </div>
        );
      })()}

      <AdminPasswordConfirmModal
        isOpen={isAdmin && Boolean(pendingDeleteExam)}
        title={`Delete Examination: ${pendingDeleteExam?.name || ''}?`}
        description={`You are about to remove "${pendingDeleteExam?.name || ''}" (${pendingDeleteExam?.category || ''}) from configured examinations.`}
        subNote="Student marks already entered for this exam will NOT be deleted and will stay safely preserved in student profiles."
        confirmYesLabel="Yes, Delete Exam"
        onConfirm={handleConfirmDeleteExam}
        onCancel={() => setPendingDeleteExam(null)}
      />

      {/* Multi-Class Clean Uploaded Marks Modal (Admin Only) */}
      {isAdmin && isCleanMarksModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-xs p-4">
          <div className="bg-white rounded-2xl shadow-2xl max-w-xl w-full overflow-hidden border border-slate-200">
            <div className="p-5 border-b border-slate-200 flex items-center justify-between bg-rose-50/70">
              <div className="flex items-center gap-3">
                <span className="p-2 bg-rose-100 text-rose-700 rounded-xl">
                  <Trash2 className="w-5 h-5" />
                </span>
                <div>
                  <h3 className="text-base font-bold text-slate-900">
                    Clean Uploaded Exam Marks (Single or Multiple Classes)
                  </h3>
                  <p className="text-xs text-slate-600">
                    Clear uploaded marks for one or multiple classes so you can re-upload clean Excel sheets.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIsCleanMarksModalOpen(false)}
                className="p-1.5 text-slate-400 hover:text-slate-700 rounded-lg hover:bg-rose-100"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-5 space-y-4 text-xs">
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <label className="font-bold text-slate-700">
                    Select Class(es) to Clean ({cleanClassIds.length} selected)
                  </label>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setCleanClassIds(classes.map((c) => c.id))}
                      className="px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 font-semibold text-[11px]"
                    >
                      Select All
                    </button>
                    <button
                      type="button"
                      onClick={() => setCleanClassIds([])}
                      className="px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-600 font-semibold text-[11px]"
                    >
                      Clear Selection
                    </button>
                  </div>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 max-h-52 overflow-y-auto p-1">
                  {classes.map((c) => {
                    const checked = cleanClassIds.includes(c.id);
                    const count = examMarksCountByClass.get(c.id) || 0;
                    return (
                      <button
                        key={c.id}
                        type="button"
                        onClick={() =>
                          setCleanClassIds((prev) =>
                            prev.includes(c.id) ? prev.filter((id) => id !== c.id) : [...prev, c.id]
                          )
                        }
                        className={`p-2 rounded-xl border text-left transition-colors flex items-center justify-between gap-1.5 ${
                          checked
                            ? 'bg-rose-600 border-rose-600 text-white shadow-xs'
                            : 'bg-slate-50 border-slate-200 text-slate-700 hover:bg-slate-100'
                        }`}
                      >
                        <span className="font-bold truncate">
                          {checked ? '✓ ' : '+ '}
                          {c.name}
                        </span>
                        <span
                          className={`px-1.5 py-0.5 rounded text-[10px] font-mono font-bold ${
                            checked ? 'bg-rose-800 text-white' : 'bg-slate-200 text-slate-700'
                          }`}
                        >
                          {count}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {currentExam && (
                <div className="space-y-2 pt-2 border-t border-slate-100">
                  <label className="block font-bold text-slate-700">Which marks should be cleaned?</label>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => setCleanScopeMode('selected_exam')}
                      className={`p-2.5 rounded-xl border text-left font-semibold transition-colors ${
                        cleanScopeMode === 'selected_exam'
                          ? 'bg-indigo-50 border-indigo-500 text-indigo-900'
                          : 'bg-slate-50 border-slate-200 text-slate-700 hover:bg-slate-100'
                      }`}
                    >
                      <div className="font-bold">Only {currentExam.name}</div>
                      <div className="text-[11px] opacity-80">Keep other exam terms untouched</div>
                    </button>
                    <button
                      type="button"
                      onClick={() => setCleanScopeMode('all_exams')}
                      className={`p-2.5 rounded-xl border text-left font-semibold transition-colors ${
                        cleanScopeMode === 'all_exams'
                          ? 'bg-rose-50 border-rose-500 text-rose-900'
                          : 'bg-slate-50 border-slate-200 text-slate-700 hover:bg-slate-100'
                      }`}
                    >
                      <div className="font-bold">All Uploaded Marks of Class(es)</div>
                      <div className="text-[11px] opacity-80">Clear all exam marks for selected classes</div>
                    </button>
                  </div>
                </div>
              )}

              <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 flex items-start gap-2.5">
                <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
                <div>
                  <div className="font-bold">
                    {cleanMarksCountPreview} subject mark entries will be permanently removed
                  </div>
                  <div className="text-[11px] mt-0.5">
                    This cleans both local browser storage and cloud records for the selected class(es). Students and exam templates remain intact.
                  </div>
                </div>
              </div>
            </div>

            <div className="p-4 border-t border-slate-200 bg-slate-50 flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setIsCleanMarksModalOpen(false)}
                className="px-4 py-2 rounded-xl bg-white border border-slate-300 text-slate-700 font-semibold text-xs hover:bg-slate-100"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={cleanClassIds.length === 0 || cleanMarksCountPreview === 0}
                onClick={handleConfirmCleanClassMarks}
                className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 disabled:bg-slate-300 disabled:cursor-not-allowed text-white font-bold text-xs flex items-center gap-1.5 shadow-xs"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Confirm Clean Marks ({cleanMarksCountPreview})</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Duplicate Exam Protection Modal (Prevents overwriting / re-adding marks to existing exams) */}
      {duplicateExamConflict && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-xs p-4">
          <div className="bg-white rounded-2xl shadow-2xl max-w-xl w-full overflow-hidden border border-amber-300">
            <div className="p-5 border-b border-amber-200 flex items-center justify-between bg-amber-50">
              <div className="flex items-center gap-3">
                <span className="p-2 bg-amber-100 text-amber-800 rounded-xl">
                  <Lock className="w-5 h-5" />
                </span>
                <div>
                  <h3 className="text-base font-bold text-slate-900">
                    Exam Already Created for Selected Class(es)
                  </h3>
                  <p className="text-xs text-amber-900">
                    &ldquo;{duplicateExamConflict.examTitle}&rdquo; ({duplicateExamConflict.category}) already exists
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setDuplicateExamConflict(null)}
                className="p-1.5 text-slate-400 hover:text-slate-700 rounded-lg hover:bg-amber-100"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-5 space-y-4 text-xs">
              <div className="p-3.5 rounded-xl bg-amber-50/70 border border-amber-200 text-amber-950 leading-relaxed">
                You have already created <strong>{duplicateExamConflict.examTitle}</strong> for the class(es) below.
                To prevent accidental duplicate creation or altering existing total marks / uploaded student marks,
                you cannot recreate the same exam for these classes until you delete the existing exam first.
              </div>

              <div className="space-y-2 max-h-48 overflow-y-auto">
                {duplicateExamConflict.conflicts.map(({ classId, className, existingExam }) => (
                  <div
                    key={classId}
                    className="p-3 rounded-xl bg-slate-50 border border-slate-200 flex items-center justify-between gap-3"
                  >
                    <div>
                      <div className="font-bold text-slate-900">{className}</div>
                      <div className="text-[11px] text-slate-600">
                        Existing: <strong>{existingExam.name}</strong> •{' '}
                        {existingExam.sectionId === 'ALL' ? 'All Sections' : `Section ${existingExam.sectionId}`}
                      </div>
                    </div>
                    <div className="text-right shrink-0">
                      <div className="font-mono font-bold text-emerald-800">
                        {existingExam.totalExamMarks} Total Marks
                      </div>
                      <div className="text-[10px] text-slate-500">
                        {existingExam.subjects.length} Subject(s)
                      </div>
                    </div>
                  </div>
                ))}
              </div>

              {duplicateExamConflict.cleanClassIds.length > 0 && (
                <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-900">
                  <strong>{duplicateExamConflict.cleanClassIds.length} other selected class(es)</strong> do not have this
                  exam yet:{' '}
                  <strong>
                    {duplicateExamConflict.cleanClassIds
                      .map((id) => classes.find((c) => c.id === id)?.name || id)
                      .join(', ')}
                  </strong>
                  . You can skip the already-created class(es) and create only for those new class(es).
                </div>
              )}
            </div>

            <div className="p-4 border-t border-slate-200 bg-slate-50 flex flex-wrap items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setDuplicateExamConflict(null)}
                className="px-4 py-2 rounded-xl bg-white border border-slate-300 text-slate-700 font-semibold text-xs hover:bg-slate-100"
              >
                {duplicateExamConflict.cleanClassIds.length > 0 ? 'Cancel & Review' : 'OK, Keep Existing Exam Safe'}
              </button>
              {duplicateExamConflict.cleanClassIds.length > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    const pending = duplicateExamConflict;
                    setDuplicateExamConflict(null);
                    executeCreateExamsForClassIds(
                      pending.cleanClassIds,
                      pending.configuredSubjects,
                      pending.sectionScope,
                      pending.conflicts.length
                    );
                  }}
                  className="px-4 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white font-bold text-xs flex items-center gap-1.5 shadow-xs"
                >
                  <CheckCircle2 className="w-4 h-4" />
                  <span>
                    Skip Already-Created &amp; Create for {duplicateExamConflict.cleanClassIds.length} New Class(es)
                  </span>
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
