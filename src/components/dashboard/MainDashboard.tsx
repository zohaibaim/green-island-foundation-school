import React, { useMemo, useState } from 'react';
import { StorageService } from '../../db/storage';
import { useAuth } from '../../context/AuthContext';
import { useCloudSyncTick } from '../../hooks/useCloudSync';
import {
  Users,
  CalendarCheck,
  GraduationCap,
  AlertTriangle,
  BookOpen,
  ShieldAlert,
  Clock,
  PhoneCall,
  CheckCircle2,
  XCircle,
  TrendingDown,
  ChevronRight,
  ChevronDown,
  ChevronUp,
  Filter,
  Sparkles,
  Lock,
  LogIn,
} from 'lucide-react';
import { Student } from '../../types';
import { getMarkExactPercentage, isMarkAbsent, isMarkLeave } from '../../utils/examExcelUtils';

interface MainDashboardProps {
  onSelectStudent: (studentId: string) => void;
  onNavigateToTab: (tabId: string) => void;
}

export const MainDashboard: React.FC<MainDashboardProps> = ({
  onSelectStudent,
  onNavigateToTab,
}) => {
  const { isVisitor, openLoginModal, currentRole } = useAuth();
  const canOpenPortfolio =
    currentRole === 'admin' || currentRole === 'principal' || currentRole === 'class_teacher';
  const canOpenReports =
    currentRole === 'admin' ||
    currentRole === 'principal' ||
    currentRole === 'class_teacher' ||
    currentRole === 'subject_coordinator' ||
    currentRole === 'it_department';
  const canOpenBulkExamExcel =
    currentRole === 'admin' || currentRole === 'principal' || currentRole === 'it_department';
  const canOpenOperationsTabs = canOpenPortfolio;
  const syncTick = useCloudSyncTick();
  const settings = useMemo(() => StorageService.getSettings(), [syncTick]);
  const students = useMemo(() => StorageService.getStudents(), [syncTick]);
  const classes = useMemo(() => StorageService.getClasses(), [syncTick]);
  const subjects = useMemo(() => StorageService.getSubjects(), [syncTick]);
  const users = useMemo(() => StorageService.getUsers(), [syncTick]);
  const attendance = useMemo(() => StorageService.getAttendance(), [syncTick]);
  const marks = useMemo(() => StorageService.getMarks(), [syncTick]);
  const monitoring = useMemo(() => StorageService.getMonitoring(), [syncTick]);
  const complaints = useMemo(() => StorageService.getComplaints(), [syncTick]);
  const parentMeetings = useMemo(() => StorageService.getParentMeetings(), [syncTick]);

  // Dashboard Global Class & Section Filter + Hidden-by-Default Alert List Toggle
  const [dashboardClassId, setDashboardClassId] = useState<string>('ALL');
  const [dashboardSectionId, setDashboardSectionId] = useState<string>('ALL');
  const [isAlertDetailsOpen, setIsAlertDetailsOpen] = useState<boolean>(false);

  const selectedDashboardClass = useMemo(
    () => classes.find((c) => c.id === dashboardClassId) || null,
    [classes, dashboardClassId]
  );

  const availableDashboardSections = useMemo(() => {
    if (selectedDashboardClass?.sections?.length) {
      return selectedDashboardClass.sections;
    }
    const secSet = new Set<string>();
    classes.forEach((c) => (c.sections || []).forEach((s) => secSet.add(s)));
    const arr = Array.from(secSet).sort();
    return arr.length > 0 ? arr : ['A', 'B', 'C', 'D'];
  }, [selectedDashboardClass, classes]);

  const handleDashboardClassChange = (nextClassId: string) => {
    setDashboardClassId(nextClassId);
    setDashboardSectionId('ALL');
    if (nextClassId === 'ALL') {
      setIsAlertDetailsOpen(false);
    } else {
      setIsAlertDetailsOpen(true);
    }
  };

  const handleDashboardSectionChange = (nextSec: string) => {
    setDashboardSectionId(nextSec);
    if (dashboardClassId !== 'ALL' || nextSec !== 'ALL') {
      setIsAlertDetailsOpen(true);
    }
  };

  const scopedStudents = useMemo(() => {
    return students.filter((s) => {
      if (dashboardClassId !== 'ALL' && s.classId !== dashboardClassId) return false;
      if (
        dashboardSectionId !== 'ALL' &&
        s.sectionId.toUpperCase() !== dashboardSectionId.toUpperCase()
      ) {
        return false;
      }
      return true;
    });
  }, [students, dashboardClassId, dashboardSectionId]);

  const scopedStudentIdSet = useMemo(() => {
    return new Set<string>(scopedStudents.map((s) => s.id));
  }, [scopedStudents]);

  const scopedClassesCount = useMemo(() => {
    if (dashboardClassId === 'ALL') return classes.length;
    return selectedDashboardClass ? 1 : 0;
  }, [classes.length, dashboardClassId, selectedDashboardClass]);

  const scopedSectionsCount = useMemo(() => {
    if (dashboardClassId === 'ALL') {
      return classes.reduce((acc, c) => acc + c.sections.length, 0);
    }
    if (!selectedDashboardClass) return 0;
    return dashboardSectionId === 'ALL' ? selectedDashboardClass.sections.length : 1;
  }, [classes, dashboardClassId, dashboardSectionId, selectedDashboardClass]);

  // Compute live alerts from alert engine
  const studentsRequiringContact = useMemo(() => {
    return StorageService.getStudentsRequiringParentContact();
  }, [students, marks, attendance, monitoring, complaints, parentMeetings]);

  const filteredStudentsRequiringContact = useMemo(() => {
    return studentsRequiringContact.filter((item) => scopedStudentIdSet.has(item.student.id));
  }, [studentsRequiringContact, scopedStudentIdSet]);

  const classWiseAlertCounts = useMemo(() => {
    const map = new Map<string, { classId: string; className: string; count: number }>();
    studentsRequiringContact.forEach((item) => {
      const cid = item.student.classId;
      const existing = map.get(cid);
      if (existing) {
        existing.count += 1;
      } else {
        map.set(cid, {
          classId: cid,
          className: item.student.className,
          count: 1,
        });
      }
    });
    return Array.from(map.values()).sort((a, b) =>
      a.className.localeCompare(b.className, undefined, { numeric: true })
    );
  }, [studentsRequiringContact]);

  // Scoped records (Attendance, Marks, Complaints, Parent Meetings)
  const scopedAttendance = useMemo(() => {
    if (dashboardClassId === 'ALL' && dashboardSectionId === 'ALL') return attendance;
    return attendance.filter((a) => scopedStudentIdSet.has(a.studentId));
  }, [attendance, dashboardClassId, dashboardSectionId, scopedStudentIdSet]);

  const scopedMarks = useMemo(() => {
    if (dashboardClassId === 'ALL' && dashboardSectionId === 'ALL') return marks;
    return marks.filter((m) => scopedStudentIdSet.has(m.studentId));
  }, [marks, dashboardClassId, dashboardSectionId, scopedStudentIdSet]);

  const scopedComplaints = useMemo(() => {
    if (dashboardClassId === 'ALL' && dashboardSectionId === 'ALL') return complaints;
    return complaints.filter((c) => scopedStudentIdSet.has(c.studentId));
  }, [complaints, dashboardClassId, dashboardSectionId, scopedStudentIdSet]);

  const scopedParentMeetings = useMemo(() => {
    if (dashboardClassId === 'ALL' && dashboardSectionId === 'ALL') return parentMeetings;
    return parentMeetings.filter((m) => scopedStudentIdSet.has(m.studentId));
  }, [parentMeetings, dashboardClassId, dashboardSectionId, scopedStudentIdSet]);

  // Daily stats for current date or latest recorded date
  const latestDate = useMemo(() => {
    if (scopedAttendance.length === 0) return new Date().toISOString().split('T')[0];
    const dates = scopedAttendance.map((a) => a.date).sort();
    return dates[dates.length - 1];
  }, [scopedAttendance]);

  const todayAttendance = useMemo(() => {
    return scopedAttendance.filter((a) => a.date === latestDate);
  }, [scopedAttendance, latestDate]);

  const presentCount = todayAttendance.filter((a) => a.status === 'Present').length;
  const absentCount = todayAttendance.filter((a) => a.status === 'Absent').length;
  const leaveCount = todayAttendance.filter((a) => a.status === 'Leave').length;
  const lateCount = todayAttendance.filter((a) => a.status === 'Late').length;
  const pendingVerification = todayAttendance.filter((a) => !a.isVerified).length;

  // Academic stats (<60% low marks, excluding Leave)
  const lowMarksRecords = useMemo(() => {
    return scopedMarks.filter((m) => {
      if (isMarkLeave(m)) return false;
      const exactPct = getMarkExactPercentage(m);
      return (isMarkAbsent(m) || m.obtainedMarks !== null) && exactPct !== null && exactPct < (settings.lowMarksThreshold || 60);
    });
  }, [scopedMarks, settings]);

  const uniqueLowMarksStudents = useMemo(() => {
    return new Set(lowMarksRecords.map((m) => m.studentId)).size;
  }, [lowMarksRecords]);

  // Discipline stats
  const pendingComplaints = scopedComplaints.filter((c) => c.status === 'Pending').length;
  const repeatedComplaintsCount = useMemo(() => {
    let count = 0;
    const catMap: Record<string, number> = {};
    scopedComplaints.forEach((c) => {
      const key = `${c.studentId}_${c.category}`;
      catMap[key] = (catMap[key] || 0) + 1;
      if (catMap[key] === (settings.repeatedComplaintThreshold || 3)) {
        count++;
      }
    });
    return count;
  }, [scopedComplaints, settings]);

  // Consecutive absence count
  const consecutiveAbsenceCount = useMemo(() => {
    return filteredStudentsRequiringContact.filter((item) =>
      item.alerts.some((a) => a.category === 'Consecutive Absence')
    ).length;
  }, [filteredStudentsRequiringContact]);

  // Repeated notebook alerts count
  const repeatedNotebookCount = useMemo(() => {
    return filteredStudentsRequiringContact.filter((item) =>
      item.alerts.some((a) => a.category === 'Repeated Missing Notebook' || a.category === 'Repeated Missing Textbook')
    ).length;
  }, [filteredStudentsRequiringContact]);

  const studentLookupMap = useMemo(() => {
    const map = new Map<string, Student>();
    students.forEach((s) => map.set(s.id, s));
    return map;
  }, [students]);

  const currentScopeLabel = `${
    selectedDashboardClass ? selectedDashboardClass.name : 'All Classes'
  } • ${dashboardSectionId === 'ALL' ? 'All Sections' : `Section ${dashboardSectionId}`}`;

  const pendingApprovalUsers = useMemo(
    () => users.filter((u) => u.isApproved === false),
    [users]
  );

  return (
    <div className="space-y-6">
      {/* Pending Staff Approval Alert Banner (Admin Only) */}
      {currentRole === 'admin' && pendingApprovalUsers.length > 0 && (
        <div className="bg-amber-50 border-2 border-amber-400 rounded-2xl p-4 sm:p-5 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 text-amber-950 shadow-sm">
          <div className="flex items-start sm:items-center space-x-3">
            <div className="w-10 h-10 rounded-xl bg-amber-500 text-white flex items-center justify-center font-bold shrink-0 shadow-xs">
              <Clock className="w-5 h-5" />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="font-bold text-sm sm:text-base text-amber-950">
                  Staff Registration Requests Waiting for Approval
                </h3>
                <span className="text-[10px] uppercase font-extrabold bg-rose-600 text-white px-2 py-0.5 rounded-full animate-pulse">
                  {pendingApprovalUsers.length} Pending
                </span>
              </div>
              <p className="text-xs text-amber-900 mt-0.5">
                {pendingApprovalUsers
                  .slice(0, 3)
                  .map((u) => `${u.name} (${u.role.replace('_', ' ')})`)
                  .join(' • ')}
                {pendingApprovalUsers.length > 3 ? ` +${pendingApprovalUsers.length - 3} more` : ''}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => onNavigateToTab('pending_approvals')}
            className="px-4 py-2 bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold rounded-xl shadow-xs shrink-0 flex items-center space-x-1.5 transition-colors cursor-pointer"
          >
            <span>Review &amp; Approve Now</span>
            <ChevronRight className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Public Visitor Mode Notification */}
      {isVisitor && (
        <div className="bg-amber-50 border-2 border-amber-300 rounded-2xl p-4 sm:p-5 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 text-amber-950 shadow-xs">
          <div className="flex items-start sm:items-center space-x-3">
            <div className="w-10 h-10 rounded-xl bg-amber-500 text-white flex items-center justify-center font-bold shrink-0 shadow-xs">
              <Lock className="w-5 h-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h3 className="font-bold text-sm sm:text-base text-amber-950">
                  Public Visitor Portal View
                </h3>
                <span className="text-[10px] uppercase font-extrabold bg-amber-200 text-amber-900 px-2 py-0.5 rounded">
                  Dashboard Only
                </span>
              </div>
              <p className="text-xs text-amber-800 mt-0.5 max-w-2xl">
                Visitors have read-only overview access. To manage students, mark attendance, record exam marks, or configure curriculum, please log in with your authorized school credentials (Admin, Principal, or Teacher).
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => openLoginModal()}
            className="px-4 py-2 bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-bold rounded-xl shadow-xs shrink-0 flex items-center space-x-1.5 transition-colors cursor-pointer"
          >
            <LogIn className="w-4 h-4" />
            <span>Staff Login</span>
          </button>
        </div>
      )}

      {/* Welcome Banner */}
      <div className="bg-gradient-to-r from-emerald-800 via-emerald-700 to-teal-800 rounded-2xl p-6 text-white shadow-md relative overflow-hidden">
        <div className="absolute right-0 top-0 bottom-0 w-1/3 bg-radial from-emerald-500/20 to-transparent pointer-events-none" />
        <div className="relative z-10 flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div>
            <div className="inline-flex items-center space-x-1.5 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-emerald-900/60 text-emerald-200 border border-emerald-600/40 mb-2">
              <Sparkles className="w-3.5 h-3.5 text-amber-300" />
              <span>Real-Time Academic & Monitoring Intelligence</span>
            </div>
            <h2 className="text-xl sm:text-2xl font-bold tracking-tight">
              Green Island Foundation School Dashboard
            </h2>
            <p className="text-emerald-100/90 text-xs sm:text-sm mt-1 max-w-2xl">
              Automatic alert engine actively identifying students needing academic intervention,
              disciplinary review, consecutive attendance follow-up, or parent involvement.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {canOpenOperationsTabs && (
              <button
                onClick={() => onNavigateToTab('alerts')}
                className="px-3 sm:px-4 py-2 bg-rose-600 hover:bg-rose-500 text-white rounded-xl text-xs font-bold transition-all shadow-md flex items-center space-x-1.5"
              >
                <AlertTriangle className="w-4 h-4 shrink-0" />
                <span>Parent Desk ({studentsRequiringContact.length})</span>
              </button>
            )}
            {canOpenBulkExamExcel && (
              <button
                onClick={() => onNavigateToTab('excel_import')}
                className="px-3 sm:px-3.5 py-2 bg-amber-400 hover:bg-amber-300 text-slate-950 rounded-xl text-xs font-bold transition-all shadow-md"
              >
                Bulk Exam Excel Upload
              </button>
            )}
            {canOpenReports && (
              <button
                onClick={() => onNavigateToTab('reports')}
                className="px-3 sm:px-3.5 py-2 bg-white/15 hover:bg-white/25 text-white border border-white/30 rounded-xl text-xs font-bold transition-all"
              >
                {currentRole === 'subject_coordinator' ? 'Class & Subject Reports' : 'Export Reports'}
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Dashboard Class & Section Filter Bar */}
      <div className="bg-white rounded-2xl border border-slate-200/80 shadow-xs p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3 text-xs">
        <div className="flex items-center gap-2.5">
          <span className="p-2 rounded-xl bg-emerald-100 text-emerald-800 shrink-0">
            <Filter className="w-4 h-4" />
          </span>
          <div>
            <div className="font-bold text-slate-900">
              Dashboard Class &amp; Section Filter — <span className="text-emerald-700">{currentScopeLabel}</span>
            </div>
            <p className="text-[11px] text-slate-500">
              Filter all dashboard attendance, marks, discipline &amp; alert metrics by Class and Section.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            value={dashboardClassId}
            onChange={(e) => handleDashboardClassChange(e.target.value)}
            className="p-2 rounded-xl border border-slate-300 bg-slate-50 font-bold text-slate-800 min-w-[165px]"
          >
            <option value="ALL">All Classes (School-Wide)</option>
            {classes.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name} ({c.category})
              </option>
            ))}
          </select>

          <select
            value={dashboardSectionId}
            onChange={(e) => handleDashboardSectionChange(e.target.value)}
            className="p-2 rounded-xl border border-slate-300 bg-slate-50 font-bold text-slate-800 min-w-[130px]"
          >
            <option value="ALL">All Sections</option>
            {availableDashboardSections.map((sec) => (
              <option key={sec} value={sec}>
                Section {sec}
              </option>
            ))}
          </select>

          {(dashboardClassId !== 'ALL' || dashboardSectionId !== 'ALL') && (
            <button
              type="button"
              onClick={() => {
                setDashboardClassId('ALL');
                setDashboardSectionId('ALL');
                setIsAlertDetailsOpen(false);
              }}
              className="px-3 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold transition-colors"
            >
              Reset All
            </button>
          )}
        </div>
      </div>

      {/* Primary KPI Row */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3 sm:gap-4">
        {/* Total Students */}
        <div className="bg-white p-4 rounded-xl border border-slate-200/80 shadow-xs">
          <div className="flex items-center justify-between text-slate-500">
            <span className="text-xs font-medium">Total Students</span>
            <Users className="w-4 h-4 text-emerald-600" />
          </div>
          <div className="mt-2 text-2xl font-bold text-slate-900">
            {scopedStudents.length}
          </div>
          <div className="mt-1 text-[11px] text-emerald-600 font-medium">
            {scopedStudents.filter((s) => s.status === 'Active').length} Active
          </div>
        </div>

        {/* Classes & Sections */}
        <div className="bg-white p-4 rounded-xl border border-slate-200/80 shadow-xs">
          <div className="flex items-center justify-between text-slate-500">
            <span className="text-xs font-medium">Classes &amp; Scope</span>
            <BookOpen className="w-4 h-4 text-blue-600" />
          </div>
          <div className="mt-2 text-2xl font-bold text-slate-900">
            {scopedClassesCount}
          </div>
          <div className="mt-1 text-[11px] text-slate-500">
            {scopedSectionsCount} Active Section{scopedSectionsCount === 1 ? '' : 's'}
          </div>
        </div>

        {/* Present Today */}
        <div className="bg-white p-4 rounded-xl border border-slate-200/80 shadow-xs">
          <div className="flex items-center justify-between text-slate-500">
            <span className="text-xs font-medium">Present Today</span>
            <CheckCircle2 className="w-4 h-4 text-emerald-600" />
          </div>
          <div className="mt-2 text-2xl font-bold text-emerald-700">
            {presentCount}
          </div>
          <div className="mt-1 text-[11px] text-slate-500">
            {todayAttendance.length > 0
              ? `${Math.round((presentCount / (todayAttendance.length || 1)) * 100)}% attendance rate`
              : 'Date: ' + latestDate}
          </div>
        </div>

        {/* Absences / Consecutive Alert */}
        <div className="bg-white p-4 rounded-xl border border-slate-200/80 shadow-xs">
          <div className="flex items-center justify-between text-slate-500">
            <span className="text-xs font-medium">Absent Today</span>
            <XCircle className="w-4 h-4 text-rose-500" />
          </div>
          <div className="mt-2 text-2xl font-bold text-rose-600">
            {absentCount}
          </div>
          <div className="mt-1 text-[11px] text-amber-600 font-semibold">
            {consecutiveAbsenceCount} Consecutive (≥2d)
          </div>
        </div>

        {/* Low Marks (<60%) */}
        <div className="bg-white p-4 rounded-xl border border-slate-200/80 shadow-xs">
          <div className="flex items-center justify-between text-slate-500">
            <span className="text-xs font-medium">Below 60% Marks</span>
            <TrendingDown className="w-4 h-4 text-rose-600" />
          </div>
          <div className="mt-2 text-2xl font-bold text-rose-600">
            {uniqueLowMarksStudents}
          </div>
          <div className="mt-1 text-[11px] text-rose-500 font-medium">
            {lowMarksRecords.length} subject entries
          </div>
        </div>

        {/* Discipline / 3x Complaints */}
        <div className="bg-white p-4 rounded-xl border border-slate-200/80 shadow-xs">
          <div className="flex items-center justify-between text-slate-500">
            <span className="text-xs font-medium">Complaints</span>
            <ShieldAlert className="w-4 h-4 text-amber-600" />
          </div>
          <div className="mt-2 text-2xl font-bold text-slate-900">
            {scopedComplaints.length}
          </div>
          <div className="mt-1 text-[11px] text-rose-600 font-bold">
            {repeatedComplaintsCount} Repeated (3x alert)
          </div>
        </div>
      </div>

      {/* CRITICAL DASHBOARD SECTION: STUDENTS REQUIRING PARENT CONTACT (Collapsed by default; Class/Section filtered) */}
      <div className="bg-white rounded-2xl border-2 border-rose-200 shadow-md overflow-hidden">
        <div className="bg-gradient-to-r from-rose-50 via-amber-50 to-orange-50 px-5 py-3.5 border-b border-rose-100 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center space-x-2.5">
            <div className="w-8 h-8 rounded-lg bg-rose-600 text-white flex items-center justify-center font-bold shrink-0">
              <AlertTriangle className="w-4 h-4" />
            </div>
            <div>
              <h3 className="text-sm font-bold text-rose-950 uppercase tracking-wider flex flex-wrap items-center gap-2">
                <span>STUDENTS REQUIRING PARENT CONTACT</span>
                <span className="px-2 py-0.5 text-xs font-bold rounded-full bg-rose-600 text-white">
                  {filteredStudentsRequiringContact.length} Pending Actions
                </span>
                {(dashboardClassId !== 'ALL' || dashboardSectionId !== 'ALL') && (
                  <span className="px-2 py-0.5 text-[11px] font-bold rounded-full bg-white text-rose-800 border border-rose-200">
                    {currentScopeLabel}
                  </span>
                )}
              </h3>
              <p className="text-xs text-rose-800">
                Triggered automatically by low marks (&lt;60%), 2+ consecutive absences, repeated missing notebooks/books, or 3 repeated complaints.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {filteredStudentsRequiringContact.length > 0 && (
              <button
                type="button"
                onClick={() => setIsAlertDetailsOpen((prev) => !prev)}
                className={`px-3.5 py-1.5 rounded-xl text-xs font-bold flex items-center gap-1.5 transition-colors border shadow-xs ${
                  isAlertDetailsOpen
                    ? 'bg-rose-700 hover:bg-rose-800 text-white border-rose-700'
                    : 'bg-white hover:bg-rose-100 text-rose-800 border-rose-300'
                }`}
              >
                {isAlertDetailsOpen ? (
                  <>
                    <ChevronUp className="w-4 h-4" />
                    <span>Collapse Details</span>
                  </>
                ) : (
                  <>
                    <ChevronDown className="w-4 h-4" />
                    <span>Show Alert Details ({filteredStudentsRequiringContact.length})</span>
                  </>
                )}
              </button>
            )}
            {canOpenOperationsTabs && (
              <button
                onClick={() => onNavigateToTab('alerts')}
                className="text-xs font-bold text-rose-700 hover:text-rose-900 flex items-center space-x-1 hover:underline"
              >
                <span>Open Dedicated Parent Action Desk</span>
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>

        {filteredStudentsRequiringContact.length === 0 ? (
          <div className="p-8 text-center text-slate-500">
            <CheckCircle2 className="w-10 h-10 text-emerald-500 mx-auto mb-2" />
            <p className="text-sm font-semibold text-slate-700">
              All Student Profiles in {currentScopeLabel} in Good Standing
            </p>
            <p className="text-xs text-slate-400">No active RED or ORANGE early warning alerts in this scope.</p>
          </div>
        ) : !isAlertDetailsOpen ? (
          <div className="p-5 bg-rose-50/20 space-y-3 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-slate-700 font-medium">
                Student-level alerts are collapsed for clarity. Select a Class/Section above, click any class count below, or click <strong>Show Alert Details</strong> to inspect the list.
              </p>
            </div>
            {classWiseAlertCounts.length > 0 && (
              <div className="flex flex-wrap items-center gap-2 pt-1">
                <span className="text-[11px] font-bold text-slate-500 uppercase">By Class:</span>
                {classWiseAlertCounts.map((c) => {
                  const isActiveCls = dashboardClassId === c.classId;
                  return (
                    <button
                      key={c.classId}
                      type="button"
                      onClick={() => {
                        setDashboardClassId(c.classId);
                        setDashboardSectionId('ALL');
                        setIsAlertDetailsOpen(true);
                      }}
                      className={`px-2.5 py-1 rounded-lg border text-[11px] font-bold transition-colors ${
                        isActiveCls
                          ? 'bg-rose-600 border-rose-600 text-white'
                          : 'bg-white border-rose-200 text-rose-800 hover:bg-rose-50'
                      }`}
                    >
                      {c.className}: {c.count}
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50/80 text-slate-600 border-b border-slate-200 uppercase font-semibold text-[11px]">
                <tr>
                  <th className="py-2.5 px-4">Student & Roll No.</th>
                  <th className="py-2.5 px-3">Class & Section</th>
                  <th className="py-2.5 px-3">Severity & Reason</th>
                  <th className="py-2.5 px-3">Trigger Details</th>
                  <th className="py-2.5 px-3">Parent Contact</th>
                  <th className="py-2.5 px-3">Follow-up Status</th>
                  <th className="py-2.5 px-4 text-right">Quick Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredStudentsRequiringContact.map((item) => {
                  const { student, alerts, highestSeverity, parentMeeting } = item;
                  const isRed = highestSeverity === 'RED';

                  return (
                    <tr
                      key={student.id}
                      className={`hover:bg-slate-50 transition-colors ${
                        isRed ? 'bg-rose-50/30' : 'bg-amber-50/20'
                      }`}
                    >
                      <td className="py-3 px-4 font-semibold text-slate-900">
                        <div className="flex items-center space-x-2">
                          <span
                            className={`w-2.5 h-2.5 rounded-full shrink-0 ${
                              isRed ? 'bg-rose-600 animate-ping' : 'bg-amber-500'
                            }`}
                          />
                          <div>
                            <div className="text-slate-900 font-bold hover:text-emerald-700 cursor-pointer" onClick={() => onSelectStudent(student.id)}>
                              {student.name}
                            </div>
                            <div className="text-[11px] text-slate-400 font-normal">
                              Roll #{student.rollNo} • Adm: {student.admissionNo}
                            </div>
                          </div>
                        </div>
                      </td>

                      <td className="py-3 px-3 text-slate-700">
                        <span className="font-medium">{student.className}</span>
                        <span className="text-slate-400 text-[11px] block">{student.sectionName}</span>
                      </td>

                      <td className="py-3 px-3">
                        <span
                          className={`inline-flex items-center px-2 py-0.5 rounded text-[10px] font-bold uppercase tracking-wider ${
                            isRed
                              ? 'bg-rose-100 text-rose-800 border border-rose-300'
                              : 'bg-amber-100 text-amber-800 border border-amber-300'
                          }`}
                        >
                          {highestSeverity} ALERT
                        </span>
                        <div className="text-slate-800 font-medium text-xs mt-0.5">
                          {alerts.map((a) => a.title).join(' • ')}
                        </div>
                      </td>

                      <td className="py-3 px-3 text-slate-600 max-w-xs truncate text-[11px]">
                        {alerts[0]?.description}
                      </td>

                      <td className="py-3 px-3 text-slate-800 font-mono text-[11px]">
                        <div className="flex items-center space-x-1 text-slate-700">
                          <PhoneCall className="w-3 h-3 text-slate-400" />
                          <span>{student.parentContact}</span>
                        </div>
                        <div className="text-[10px] text-slate-400">
                          {student.fatherName}
                        </div>
                      </td>

                      <td className="py-3 px-3">
                        {parentMeeting ? (
                          <span className="inline-flex items-center px-2 py-0.5 rounded text-[11px] font-semibold bg-emerald-100 text-emerald-800">
                            Meeting: {parentMeeting.meetingDate}
                          </span>
                        ) : alerts.some((a) => a.parentContacted) ? (
                          <span className="inline-flex items-center px-2 py-0.5 rounded text-[11px] font-semibold bg-blue-100 text-blue-800">
                            Contacted (Diary/Phone)
                          </span>
                        ) : (
                          <span className="inline-flex items-center px-2 py-0.5 rounded text-[11px] font-bold bg-rose-100 text-rose-700 animate-pulse">
                            Needs Contact
                          </span>
                        )}
                      </td>

                      <td className="py-3 px-4 text-right">
                        <div className="flex items-center justify-end space-x-1.5">
                          {canOpenPortfolio ? (
                            <button
                              onClick={() => onSelectStudent(student.id)}
                              className="px-2.5 py-1 text-xs font-semibold bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg transition-colors"
                            >
                              Open Portfolio
                            </button>
                          ) : canOpenReports ? (
                            <button
                              onClick={() => onNavigateToTab('reports')}
                              className="px-2.5 py-1 text-xs font-semibold bg-indigo-600 hover:bg-indigo-700 text-white rounded-lg transition-colors"
                            >
                              View Reports
                            </button>
                          ) : (
                            <span className="text-[11px] text-slate-400">Read-Only</span>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            {filteredStudentsRequiringContact.length > 8 && (
              <div className="px-5 py-2.5 bg-slate-50 border-t border-slate-200 flex items-center justify-between text-xs">
                <span className="text-slate-500">
                  Showing {filteredStudentsRequiringContact.length} alert{filteredStudentsRequiringContact.length === 1 ? '' : 's'} in {currentScopeLabel}
                </span>
                <button
                  type="button"
                  onClick={() => setIsAlertDetailsOpen(false)}
                  className="px-3 py-1 rounded-lg bg-rose-100 hover:bg-rose-200 text-rose-800 font-bold flex items-center gap-1 transition-colors"
                >
                  <ChevronUp className="w-3.5 h-3.5" />
                  <span>Collapse Alert List</span>
                </button>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Analytics & Breakdown Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Attendance Verification & Daily Status */}
        <div className="bg-white p-5 rounded-2xl border border-slate-200/80 shadow-xs">
          <div className="flex items-center justify-between mb-4">
            <h4 className="text-sm font-bold text-slate-900 flex items-center space-x-2">
              <CalendarCheck className="w-4 h-4 text-emerald-600" />
              <span>Today's Attendance Status</span>
            </h4>
            <span className="text-xs text-slate-500 font-mono">{latestDate}</span>
          </div>

          <div className="space-y-3">
            <div>
              <div className="flex justify-between text-xs mb-1">
                <span className="text-slate-600 font-medium">Present ({presentCount})</span>
                <span className="font-semibold text-emerald-700">
                  {todayAttendance.length ? Math.round((presentCount / todayAttendance.length) * 100) : 0}%
                </span>
              </div>
              <div className="w-full h-2 rounded-full bg-slate-100 overflow-hidden">
                <div
                  className="h-full bg-emerald-500 rounded-full"
                  style={{ width: `${todayAttendance.length ? (presentCount / todayAttendance.length) * 100 : 0}%` }}
                />
              </div>
            </div>

            <div>
              <div className="flex justify-between text-xs mb-1">
                <span className="text-slate-600 font-medium">Absent ({absentCount})</span>
                <span className="font-semibold text-rose-600">
                  {todayAttendance.length ? Math.round((absentCount / todayAttendance.length) * 100) : 0}%
                </span>
              </div>
              <div className="w-full h-2 rounded-full bg-slate-100 overflow-hidden">
                <div
                  className="h-full bg-rose-500 rounded-full"
                  style={{ width: `${todayAttendance.length ? (absentCount / todayAttendance.length) * 100 : 0}%` }}
                />
              </div>
            </div>

            <div>
              <div className="flex justify-between text-xs mb-1">
                <span className="text-slate-600 font-medium">Late Arrivals ({lateCount})</span>
                <span className="font-semibold text-amber-600">
                  {todayAttendance.length ? Math.round((lateCount / todayAttendance.length) * 100) : 0}%
                </span>
              </div>
              <div className="w-full h-2 rounded-full bg-slate-100 overflow-hidden">
                <div
                  className="h-full bg-amber-500 rounded-full"
                  style={{ width: `${todayAttendance.length ? (lateCount / todayAttendance.length) * 100 : 0}%` }}
                />
              </div>
            </div>

            <div>
              <div className="flex justify-between text-xs mb-1">
                <span className="text-slate-600 font-medium">Official Leave ({leaveCount})</span>
                <span className="font-semibold text-blue-600">
                  {todayAttendance.length ? Math.round((leaveCount / todayAttendance.length) * 100) : 0}%
                </span>
              </div>
              <div className="w-full h-2 rounded-full bg-slate-100 overflow-hidden">
                <div
                  className="h-full bg-blue-500 rounded-full"
                  style={{ width: `${todayAttendance.length ? (leaveCount / todayAttendance.length) * 100 : 0}%` }}
                />
              </div>
            </div>
          </div>

          <div className="mt-5 pt-4 border-t border-slate-100 flex items-center justify-between">
            <span className="text-xs text-slate-500">
              {pendingVerification > 0 ? (
                <span className="text-amber-600 font-semibold flex items-center gap-1">
                  <Clock className="w-3.5 h-3.5" /> {pendingVerification} classes pending verification
                </span>
              ) : (
                <span className="text-emerald-700 font-medium flex items-center gap-1">
                  <CheckCircle2 className="w-3.5 h-3.5" /> All attendance finalized
                </span>
              )}
            </span>
            {canOpenOperationsTabs && (
              <button
                onClick={() => onNavigateToTab('attendance')}
                className="text-xs font-bold text-emerald-700 hover:text-emerald-900"
              >
                Manage Attendance →
              </button>
            )}
          </div>
        </div>

        {/* Academic Marks & Low Marks Alerts (<60%) */}
        <div className="bg-white p-5 rounded-2xl border border-slate-200/80 shadow-xs">
          <div className="flex items-center justify-between mb-4">
            <h4 className="text-sm font-bold text-slate-900 flex items-center space-x-2">
              <GraduationCap className="w-4 h-4 text-emerald-600" />
              <span>Academic Performance & Alerts</span>
            </h4>
            <span className="text-[10px] uppercase font-bold px-2 py-0.5 rounded bg-rose-100 text-rose-700">
              Threshold: &lt;60%
            </span>
          </div>

          <div className="space-y-3">
            {lowMarksRecords.length === 0 ? (
              <p className="text-xs text-slate-500 py-4 text-center">No scores below 60% recorded in {currentScopeLabel}.</p>
            ) : dashboardClassId === 'ALL' && !isAlertDetailsOpen ? (
              <div className="p-4 rounded-xl bg-rose-50/40 border border-rose-100 text-center space-y-2">
                <p className="text-xs font-semibold text-slate-700">
                  <strong>{uniqueLowMarksStudents}</strong> students have scores below 60% across <strong>{lowMarksRecords.length}</strong> subject entries.
                </p>
                <p className="text-[11px] text-slate-500">
                  Select a Class in the filter bar above or click Show Alert Details to view student-level low mark alerts.
                </p>
              </div>
            ) : (
              lowMarksRecords.slice(0, 4).map((rec) => {
                const isAbsent = isMarkAbsent(rec);
                const stdInfo = studentLookupMap.get(rec.studentId);
                return (
                  <div
                    key={rec.id}
                    className="p-2.5 rounded-xl border border-rose-100 bg-rose-50/40 flex items-center justify-between text-xs"
                  >
                    <div>
                      <span
                        className={`font-bold text-slate-900 ${canOpenPortfolio ? 'cursor-pointer hover:underline' : ''}`}
                        onClick={() => canOpenPortfolio && onSelectStudent(rec.studentId)}
                      >
                        {rec.studentName}
                      </span>{' '}
                      <span className="text-slate-400">
                        (Roll #{rec.rollNo}{stdInfo ? ` • ${stdInfo.className}-${stdInfo.sectionId}` : ''})
                      </span>
                      <div className="text-[11px] text-slate-500">
                        {rec.subjectName} • {isAbsent ? `AB (0)/${rec.totalMarks}` : `${rec.obtainedMarks}/${rec.totalMarks}`}
                      </div>
                    </div>
                    <div className="text-right">
                      <span className="text-xs font-bold text-rose-600 bg-white px-2 py-0.5 rounded border border-rose-200 shadow-xs">
                        {isAbsent ? 'AB (0%)' : `${getMarkExactPercentage(rec)}%`}
                      </span>
                      <div className="text-[10px] text-rose-500 font-semibold mt-0.5">
                        {isAbsent ? 'Absent' : 'Needs Help'}
                      </div>
                    </div>
                  </div>
                );
              })
            )}
          </div>

          <div className="mt-5 pt-4 border-t border-slate-100 flex items-center justify-between">
            <span className="text-xs text-slate-500">
              Total {lowMarksRecords.length} low mark alerts
            </span>
            {(canOpenOperationsTabs || currentRole === 'subject_teacher') && (
              <button
                onClick={() => onNavigateToTab('academics')}
                className="text-xs font-bold text-emerald-700 hover:text-emerald-900"
              >
                Marks & Examinations →
              </button>
            )}
            {canOpenReports && !canOpenOperationsTabs && (
              <button
                onClick={() => onNavigateToTab('reports')}
                className="text-xs font-bold text-indigo-700 hover:text-indigo-900"
              >
                Class & Subject Reports →
              </button>
            )}
          </div>
        </div>

        {/* Daily Monitoring & Discipline Overview */}
        <div className="bg-white p-5 rounded-2xl border border-slate-200/80 shadow-xs">
          <div className="flex items-center justify-between mb-4">
            <h4 className="text-sm font-bold text-slate-900 flex items-center space-x-2">
              <BookOpen className="w-4 h-4 text-emerald-600" />
              <span>Books & Discipline Monitoring</span>
            </h4>
            <span className="text-xs text-slate-500">This Week</span>
          </div>

          <div className="space-y-3">
            <div className="p-3 rounded-xl bg-amber-50/70 border border-amber-200/70 flex items-center justify-between text-xs">
              <div>
                <div className="font-bold text-amber-900">Missing Notebooks / Books</div>
                <div className="text-[11px] text-amber-800">
                  {repeatedNotebookCount} students with ≥3 missing copies in same subject
                </div>
              </div>
              {(canOpenOperationsTabs || currentRole === 'subject_teacher') && (
                <button
                  onClick={() => onNavigateToTab('monitoring')}
                  className="px-2.5 py-1 bg-amber-600 text-white font-bold rounded-lg text-[11px] hover:bg-amber-700"
                >
                  Inspect
                </button>
              )}
            </div>

            <div className="p-3 rounded-xl bg-rose-50/70 border border-rose-200/70 flex items-center justify-between text-xs">
              <div>
                <div className="font-bold text-rose-950">Disciplinary Complaints</div>
                <div className="text-[11px] text-rose-800">
                  {pendingComplaints} pending review • {repeatedComplaintsCount} with 3+ repeated incidents
                </div>
              </div>
              {(canOpenOperationsTabs || currentRole === 'subject_teacher') && (
                <button
                  onClick={() => onNavigateToTab('complaints')}
                  className="px-2.5 py-1 bg-rose-600 text-white font-bold rounded-lg text-[11px] hover:bg-rose-700"
                >
                  Inspect
                </button>
              )}
            </div>

            <div className="p-3 rounded-xl bg-emerald-50/70 border border-emerald-200/70 flex items-center justify-between text-xs">
              <div>
                <div className="font-bold text-emerald-950">Parent Communication</div>
                <div className="text-[11px] text-emerald-800">
                  {scopedParentMeetings.length} total meetings recorded • {scopedParentMeetings.filter((m) => m.meetingStatus === 'Scheduled').length} upcoming
                </div>
              </div>
              {canOpenOperationsTabs && (
                <button
                  onClick={() => onNavigateToTab('parent_meetings')}
                  className="px-2.5 py-1 bg-emerald-700 text-white font-bold rounded-lg text-[11px] hover:bg-emerald-800"
                >
                  Log
                </button>
              )}
            </div>
          </div>

          <div className="mt-5 pt-4 border-t border-slate-100 flex items-center justify-between">
            <span className="text-xs text-slate-500">Continuous 360° student tracking</span>
            {canOpenPortfolio && (
              <button
                onClick={() => onNavigateToTab('students')}
                className="text-xs font-bold text-emerald-700 hover:text-emerald-900"
              >
                All Student Portfolios →
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
