import { StorageService } from '../db/storage';
import { getMarkExactPercentage, isMarkAbsent, isMarkLeave } from './examExcelUtils';
import {
  AttendanceRecord,
  DailyActivity,
  DailySubjectMonitoring,
  Examination,
  HealthAndHygieneRecord,
  ParentMeeting,
  Student,
  StudentComplaint,
  StudentMarkRecord,
  TeacherObservation,
  UniformRecord,
} from '../types';

export interface GenericReportOutput {
  columns: string[];
  rows: (string | number)[][];
  summaryCards: { label: string; value: string | number; tone?: 'neutral' | 'emerald' | 'rose' | 'amber' }[];
  emptyMessage: string;
}

export interface ReportFilterParams {
  reportId: number;
  classId: string; // 'ALL' or classId
  sectionId: string; // 'ALL' or sectionId
  studentId: string;
  dateFilter: string; // '' for all dates, or YYYY-MM-DD
  monthFilter: string; // YYYY-MM
  subjectFilter: string; // 'ALL' or subjectName
}

function inClassScope(itemClassId: string, itemSectionId: string, classId: string, sectionId: string): boolean {
  if (classId !== 'ALL' && itemClassId !== classId) return false;
  if (sectionId !== 'ALL' && itemSectionId !== sectionId) return false;
  return true;
}

function studentInScope(std: Student | undefined, classId: string, sectionId: string): boolean {
  if (!std) return false;
  return inClassScope(std.classId, std.sectionId, classId, sectionId);
}

export function buildNonExamReportData(params: ReportFilterParams): GenericReportOutput {
  const { reportId, classId, sectionId, studentId, dateFilter, monthFilter, subjectFilter } = params;

  const settings = StorageService.getSettings();
  const students = StorageService.getStudents();
  const studentById = new Map(students.map((s) => [s.id, s]));
  const scopedStudents = students.filter((s) => inClassScope(s.classId, s.sectionId, classId, sectionId));

  const marks: StudentMarkRecord[] = StorageService.getMarks();
  const exams: Examination[] = StorageService.getExaminations();
  const examsById = new Map(exams.map((e) => [e.id, e]));
  const attendance: AttendanceRecord[] = StorageService.getAttendance();
  const monitoring: DailySubjectMonitoring[] = StorageService.getMonitoring();
  const complaints: StudentComplaint[] = StorageService.getComplaints();
  const health: HealthAndHygieneRecord[] = StorageService.getHealthRecords();
  const uniform: UniformRecord[] = StorageService.getUniformRecords();
  const observations: TeacherObservation[] = StorageService.getObservations();
  const activities: DailyActivity[] = StorageService.getActivities();
  const meetings: ParentMeeting[] = StorageService.getParentMeetings();

  const matchesTargetStudent = (sid: string) => !studentId || sid === studentId;

  // 1. Complete Student Profiles (Overall / Class-Wise / Section-Wise) OR Individual Student Portfolio
  if (reportId === 1) {
    const std = studentId ? studentById.get(studentId) : undefined;
    if (std) {
      const stdMarks = marks.filter((m) => m.studentId === std.id);
      const stdAtt = attendance.filter((a) => a.studentId === std.id);
      const presentCount = stdAtt.filter((a) => a.status === 'Present' || a.status === 'Late').length;
      const attPct = stdAtt.length > 0 ? Math.round((presentCount / stdAtt.length) * 100) : 100;
      const stdComplaints = complaints.filter((c) => c.studentId === std.id);
      const alerts = StorageService.getStudentAlerts(std.id);

      const rows: (string | number)[][] = stdMarks.map((m) => {
        const ex = examsById.get(m.examinationId);
        const exactPct = getMarkExactPercentage(m);
        const isLeave = isMarkLeave(m);
        const isAbsent = isMarkAbsent(m);
        return [
          ex?.name || m.examName || 'Examination',
          m.subjectName,
          isLeave ? 'Leave' : isAbsent ? 'AB (0)' : m.obtainedMarks !== null ? m.obtainedMarks : '-',
          isLeave ? `${m.totalMarks} (Excl)` : m.totalMarks,
          isLeave ? '-' : exactPct !== null ? `${exactPct}%` : '-',
          isLeave ? 'Leave' : isAbsent ? 'Absent' : m.grade,
          m.teacherName || '-',
        ];
      });

      return {
        columns: ['Examination', 'Subject', 'Obtained', 'Total', '%', 'Grade', 'Teacher'],
        rows,
        summaryCards: [
          { label: 'Student', value: `${std.name} (Roll #${std.rollNo})`, tone: 'neutral' },
          { label: 'Admission / Class', value: `${std.admissionNo} • ${std.className}-${std.sectionId}`, tone: 'neutral' },
          { label: 'Attendance Rate', value: `${attPct}% (${presentCount}/${stdAtt.length || 0})`, tone: attPct < 75 ? 'amber' : 'emerald' },
          { label: 'Active Alerts / Complaints', value: `${alerts.length} Alerts / ${stdComplaints.length} Logs`, tone: alerts.length > 0 ? 'rose' : 'emerald' },
        ],
        emptyMessage: `No examination marks recorded yet for ${std.name}. Personal profile, attendance (${stdAtt.length} logs), and alert summary are ready in the PDF.`,
      };
    }

    // Overall / Class-Wise / Section-Wise Complete Student Profiles Report
    const sortedStudents = [...scopedStudents].sort(
      (a, b) =>
        a.className.localeCompare(b.className, undefined, { numeric: true }) ||
        a.sectionId.localeCompare(b.sectionId) ||
        a.rollNo.localeCompare(b.rollNo, undefined, { numeric: true })
    );

    const alertsMap = StorageService.computeAllStudentAlerts();
    const attByStudent = new Map<string, AttendanceRecord[]>();
    attendance.forEach((a) => {
      let arr = attByStudent.get(a.studentId);
      if (!arr) {
        arr = [];
        attByStudent.set(a.studentId, arr);
      }
      arr.push(a);
    });

    let studentsWithAlerts = 0;
    const rows: (string | number)[][] = sortedStudents.map((s) => {
      const sAtt = attByStudent.get(s.id) || [];
      const presentCount = sAtt.filter((a) => a.status === 'Present' || a.status === 'Late').length;
      const attPct = sAtt.length > 0 ? `${Math.round((presentCount / sAtt.length) * 100)}%` : 'No Logs';
      const sAlerts = alertsMap.get(s.id) || [];
      if (sAlerts.length > 0) studentsWithAlerts += 1;

      return [
        s.rollNo,
        s.admissionNo,
        s.name,
        s.fatherName,
        `${s.className}-${s.sectionId}`,
        `${s.gender}${s.dob ? ` / ${s.dob}` : ''}`,
        s.parentContact || '-',
        s.address || '-',
        attPct,
        sAlerts.length > 0 ? `${sAlerts.length} Alert(s)` : 'Clear',
        s.status,
      ];
    });

    const activeCount = sortedStudents.filter((s) => s.status === 'Active').length;
    const sectionCombos = new Set(sortedStudents.map((s) => `${s.className}-${s.sectionId}`)).size;

    return {
      columns: [
        'Roll #',
        'Adm No',
        'Student Name',
        'Father Name',
        'Class-Sec',
        'Gender / DOB',
        'Parent Contact',
        'Address',
        'Attendance',
        'Alerts',
        'Status',
      ],
      rows,
      summaryCards: [
        { label: 'Total Student Profiles', value: sortedStudents.length, tone: 'neutral' },
        { label: 'Active Students', value: activeCount, tone: 'emerald' },
        { label: 'Class-Sections Covered', value: sectionCombos, tone: 'neutral' },
        {
          label: 'Students With Alerts',
          value: studentsWithAlerts,
          tone: studentsWithAlerts > 0 ? 'rose' : 'emerald',
        },
      ],
      emptyMessage: 'No student profiles found for the selected Class & Section scope.',
    };
  }

  // 9. Students Below 60% Low Marks Report
  if (reportId === 9) {
    const thresh = settings.lowMarksThreshold || 60;
    const filtered = marks.filter((m) => {
      if (!inClassScope(m.classId, m.sectionId, classId, sectionId)) return false;
      if (!matchesTargetStudent(m.studentId)) return false;
      if (subjectFilter !== 'ALL' && m.subjectName !== subjectFilter) return false;
      const ex = examsById.get(m.examinationId);
      const effectiveThresh = ex?.passingPercentage ?? thresh;
      const exactPct = getMarkExactPercentage(m);
      return !isMarkLeave(m) && m.obtainedMarks !== null && exactPct !== null && exactPct < effectiveThresh;
    });

    return {
      columns: ['Roll #', 'Student Name', 'Class-Sec', 'Examination', 'Subject', 'Obtained / Total', '%', 'Teacher'],
      rows: filtered.map((m) => {
        const std = studentById.get(m.studentId);
        const ex = examsById.get(m.examinationId);
        const exactPct = getMarkExactPercentage(m);
        return [
          m.rollNo,
          m.studentName,
          std ? `${std.className}-${std.sectionId}` : m.sectionId,
          ex?.name || m.examName || 'Exam',
          m.subjectName,
          isMarkAbsent(m) ? `AB (0) / ${m.totalMarks}` : `${m.obtainedMarks} / ${m.totalMarks}`,
          exactPct !== null ? `${exactPct}%` : '-',
          m.teacherName || '-',
        ];
      }),
      summaryCards: [
        { label: 'Low-Score Entries', value: filtered.length, tone: filtered.length > 0 ? 'rose' : 'emerald' },
        { label: 'Students Affected', value: new Set(filtered.map((f) => f.studentId)).size, tone: 'amber' },
        { label: 'Passing Threshold', value: `${thresh}%`, tone: 'neutral' },
      ],
      emptyMessage: `No marks below the passing threshold (${thresh}%) found for the selected filters.`,
    };
  }

  // 10. Daily Attendance Report
  if (reportId === 10) {
    const filtered = attendance
      .filter((a) => {
        if (!inClassScope(a.classId, a.sectionId, classId, sectionId)) return false;
        if (!matchesTargetStudent(a.studentId)) return false;
        if (dateFilter && a.date !== dateFilter) return false;
        return true;
      })
      .sort((a, b) => b.date.localeCompare(a.date) || a.rollNo.localeCompare(b.rollNo));

    const present = filtered.filter((a) => a.status === 'Present').length;
    const absent = filtered.filter((a) => a.status === 'Absent').length;
    const lateOrLeave = filtered.filter((a) => a.status === 'Late' || a.status === 'Leave' || a.status === 'Half Day').length;

    return {
      columns: ['Date', 'Roll #', 'Student Name', 'Class-Sec', 'Status', 'Arrival', 'Reason / Remarks', 'Recorded By'],
      rows: filtered.map((a) => {
        const std = studentById.get(a.studentId);
        return [
          a.date,
          a.rollNo,
          a.studentName,
          std ? `${std.className}-${std.sectionId}` : a.sectionId,
          a.status,
          a.arrivalTime || '-',
          a.reason || a.remarks || '-',
          a.recordedBy,
        ];
      }),
      summaryCards: [
        { label: 'Records Found', value: filtered.length, tone: 'neutral' },
        { label: 'Present', value: present, tone: 'emerald' },
        { label: 'Absent', value: absent, tone: absent > 0 ? 'rose' : 'neutral' },
        { label: 'Late / Leave', value: lateOrLeave, tone: 'amber' },
      ],
      emptyMessage: dateFilter
        ? `No attendance records found on ${dateFilter}. Clear the Date filter to view all logged dates.`
        : 'No attendance records found for the selected filters.',
    };
  }

  // 11. Monthly Attendance Report / 12. Annual Attendance Report
  if (reportId === 11 || reportId === 12) {
    const targetStudents = scopedStudents.filter((std) => matchesTargetStudent(std.id));
    const relevantAtt = attendance.filter((a) => {
      if (!inClassScope(a.classId, a.sectionId, classId, sectionId)) return false;
      if (!matchesTargetStudent(a.studentId)) return false;
      if (reportId === 11 && monthFilter) {
        return a.date.startsWith(monthFilter);
      }
      return true;
    });

    const attByStd = new Map<string, AttendanceRecord[]>();
    relevantAtt.forEach((a) => {
      let arr = attByStd.get(a.studentId);
      if (!arr) {
        arr = [];
        attByStd.set(a.studentId, arr);
      }
      arr.push(a);
    });

    const rows = targetStudents.map((std) => {
      const logs = attByStd.get(std.id) || [];
      const pres = logs.filter((a) => a.status === 'Present' || a.status === 'Late').length;
      const abs = logs.filter((a) => a.status === 'Absent').length;
      const late = logs.filter((a) => a.status === 'Late').length;
      const leave = logs.filter((a) => a.status === 'Leave' || a.status === 'Half Day').length;
      const pct = logs.length > 0 ? Math.round((pres / logs.length) * 100) : 100;
      return [
        std.rollNo,
        std.name,
        `${std.className}-${std.sectionId}`,
        logs.length,
        pres,
        abs,
        late,
        leave,
        logs.length > 0 ? `${pct}%` : 'No Logs',
      ];
    });

    return {
      columns: ['Roll #', 'Student Name', 'Class-Sec', 'Total Days', 'Present', 'Absent', 'Late', 'Leave', 'Attendance %'],
      rows,
      summaryCards: [
        { label: 'Students in Scope', value: targetStudents.length, tone: 'neutral' },
        { label: 'Period', value: reportId === 11 ? monthFilter || 'All Months' : settings.academicYear, tone: 'neutral' },
        { label: 'Total Attendance Entries', value: relevantAtt.length, tone: 'emerald' },
      ],
      emptyMessage: 'No active students found in the selected Class & Section.',
    };
  }

  // 13. Consecutive Absence / 14. Notebook / 15. Textbook / 16. Repeated Complaint / 20. Requiring Attention
  if ([13, 14, 15, 16, 20].includes(reportId)) {
    const attentionList = StorageService.getStudentsRequiringParentContact().filter(
      (item) =>
        inClassScope(item.student.classId, item.student.sectionId, classId, sectionId) &&
        matchesTargetStudent(item.student.id)
    );

    if (reportId === 16) {
      // Combine complaint logs + repeated complaint alerts
      const scopedComplaints = complaints
        .filter((c) => {
          if (!inClassScope(c.classId, c.sectionId, classId, sectionId)) return false;
          if (!matchesTargetStudent(c.studentId)) return false;
          if (subjectFilter !== 'ALL' && c.subject !== subjectFilter) return false;
          return true;
        })
        .sort((a, b) => b.date.localeCompare(a.date));

      return {
        columns: ['Date', 'Roll #', 'Student Name', 'Class-Sec', 'Category', 'Description', 'Reported By', 'Status'],
        rows: scopedComplaints.map((c) => {
          const std = studentById.get(c.studentId);
          return [
            c.date,
            c.rollNo,
            c.studentName,
            std ? `${std.className}-${std.sectionId}` : c.sectionId,
            c.category,
            c.description,
            c.reportingTeacherName,
            c.status,
          ];
        }),
        summaryCards: [
          { label: 'Total Complaints', value: scopedComplaints.length, tone: scopedComplaints.length > 0 ? 'rose' : 'emerald' },
          {
            label: '3x Repeated Alerts',
            value: attentionList.filter((i) => i.alerts.some((a) => a.category === 'Repeated Complaints')).length,
            tone: 'rose',
          },
          { label: 'Pending Action', value: scopedComplaints.filter((c) => c.status !== 'Resolved').length, tone: 'amber' },
        ],
        emptyMessage: 'No disciplinary complaints logged for the selected Class & Section.',
      };
    }

    const catMap: Record<number, string> = {
      13: 'Consecutive Absence',
      14: 'Repeated Missing Notebook',
      15: 'Repeated Missing Textbook',
    };
    const targetCategory = catMap[reportId];

    const matchingRows: (string | number)[][] = [];
    attentionList.forEach((item) => {
      const relevantAlerts = targetCategory
        ? item.alerts.filter((a) => a.category === targetCategory)
        : item.alerts;
      relevantAlerts.forEach((a) => {
        matchingRows.push([
          item.student.rollNo,
          item.student.name,
          `${item.student.className}-${item.student.sectionId}`,
          a.severity,
          a.category,
          a.description,
          item.student.parentContact,
          a.triggerDate,
        ]);
      });
    });

    return {
      columns: ['Roll #', 'Student Name', 'Class-Sec', 'Severity', 'Alert Category', 'Details', 'Parent Contact', 'Date'],
      rows: matchingRows,
      summaryCards: [
        { label: 'Alert Flags', value: matchingRows.length, tone: matchingRows.length > 0 ? 'rose' : 'emerald' },
        {
          label: 'Students Flagged',
          value: new Set(matchingRows.map((r) => `${r[0]}|${r[1]}`)).size,
          tone: 'amber',
        },
      ],
      emptyMessage: `All clear! No students triggered "${targetCategory || 'Attention'}" alerts in this scope.`,
    };
  }

  // 17. Parent Meeting & Follow-Up Report
  if (reportId === 17) {
    const scopedMeetings = meetings
      .filter((pm) => {
        if (!matchesTargetStudent(pm.studentId)) return false;
        const std = studentById.get(pm.studentId);
        if (std) return studentInScope(std, classId, sectionId);
        return classId === 'ALL';
      })
      .sort((a, b) => b.meetingDate.localeCompare(a.meetingDate));

    return {
      columns: ['Meeting Date', 'Roll #', 'Student Name', 'Class-Sec', 'Parent', 'Reason', 'Agreed Action Plan', 'Follow-up', 'Status'],
      rows: scopedMeetings.map((pm) => [
        pm.meetingDate,
        pm.rollNo,
        pm.studentName,
        `${pm.className}-${pm.sectionName}`,
        `${pm.parentName} (${pm.contactNumber})`,
        pm.meetingReason,
        pm.agreedActionPlan || '-',
        pm.followUpDate || '-',
        pm.meetingStatus,
      ]),
      summaryCards: [
        { label: 'Total Meetings', value: scopedMeetings.length, tone: 'neutral' },
        { label: 'Scheduled / Follow-up', value: scopedMeetings.filter((m) => m.meetingStatus !== 'Completed').length, tone: 'amber' },
        { label: 'Completed', value: scopedMeetings.filter((m) => m.meetingStatus === 'Completed').length, tone: 'emerald' },
      ],
      emptyMessage: 'No parent meetings logged for the selected Class & Section.',
    };
  }

  // 21. Hygiene and Uniform Inspection Report
  if (reportId === 21) {
    const combinedRows: (string | number)[][] = [];
    health.forEach((h) => {
      if (!matchesTargetStudent(h.studentId)) return;
      const std = studentById.get(h.studentId);
      if (!studentInScope(std, classId, sectionId)) return;
      if (dateFilter && h.date !== dateFilter) return;
      combinedRows.push([
        h.date,
        std?.rollNo || '-',
        std?.name || 'Student',
        std ? `${std.className}-${std.sectionId}` : '-',
        'Personal Hygiene',
        `Nails: ${h.nailsTrimmed}, Hair: ${h.hairMaintained}, Cleanliness: ${h.personalCleanliness}`,
        h.generalHygiene,
        h.teacherName,
      ]);
    });
    uniform.forEach((u) => {
      if (!matchesTargetStudent(u.studentId)) return;
      const std = studentById.get(u.studentId);
      if (!studentInScope(std, classId, sectionId)) return;
      if (dateFilter && u.date !== dateFilter) return;
      combinedRows.push([
        u.date,
        std?.rollNo || '-',
        std?.name || 'Student',
        std ? `${std.className}-${std.sectionId}` : '-',
        'School Uniform',
        `Uniform: ${u.properUniform}, Shoes: ${u.properShoes}, Belt/Badge: ${u.schoolBelt}/${u.schoolBadge}`,
        u.overallAppearance,
        u.teacherName,
      ]);
    });
    combinedRows.sort((a, b) => String(b[0]).localeCompare(String(a[0])));

    const needsImp = combinedRows.filter((r) => r[6] === 'Needs Improvement').length;

    return {
      columns: ['Date', 'Roll #', 'Student Name', 'Class-Sec', 'Inspection Type', 'Checklist Summary', 'Overall Status', 'Inspector'],
      rows: combinedRows,
      summaryCards: [
        { label: 'Total Inspections', value: combinedRows.length, tone: 'neutral' },
        { label: 'Satisfactory', value: combinedRows.length - needsImp, tone: 'emerald' },
        { label: 'Needs Improvement', value: needsImp, tone: needsImp > 0 ? 'amber' : 'emerald' },
      ],
      emptyMessage: 'No hygiene or uniform inspection logs recorded in this scope.',
    };
  }

  // 22. Teacher Observation & Feedback Report
  if (reportId === 22) {
    const scopedObs = observations
      .filter((o) => {
        if (!matchesTargetStudent(o.studentId)) return false;
        const std = studentById.get(o.studentId);
        if (!studentInScope(std, classId, sectionId)) return false;
        if (dateFilter && o.date !== dateFilter) return false;
        return true;
      })
      .sort((a, b) => b.date.localeCompare(a.date));

    return {
      columns: ['Date', 'Roll #', 'Student Name', 'Class-Sec', 'Category', 'Positive Remarks', 'Suggestions / Action', 'Teacher'],
      rows: scopedObs.map((o) => {
        const std = studentById.get(o.studentId);
        return [
          o.date,
          std?.rollNo || '-',
          o.studentName,
          std ? `${std.className}-${std.sectionId}` : '-',
          o.category || 'General',
          o.positiveRemarks || '-',
          o.improvementSuggestions || o.recommendedAction || '-',
          o.teacherName,
        ];
      }),
      summaryCards: [
        { label: 'Total Observations', value: scopedObs.length, tone: 'neutral' },
        { label: 'Students Covered', value: new Set(scopedObs.map((o) => o.studentId)).size, tone: 'emerald' },
      ],
      emptyMessage: 'No teacher observations logged for the selected Class & Section.',
    };
  }

  // 23. Daily Activity & Co-Curricular Report (plus fallback for monitoring)
  const scopedActivities = activities
    .filter((act) => {
      if (!matchesTargetStudent(act.studentId)) return false;
      const std = studentById.get(act.studentId);
      if (!studentInScope(std, classId, sectionId)) return false;
      if (dateFilter && act.date !== dateFilter) return false;
      return true;
    })
    .sort((a, b) => b.date.localeCompare(a.date));

  if (scopedActivities.length > 0 || reportId === 23) {
    // Also include daily subject monitoring if activities empty so teacher always sees daily classroom activity
    const scopedMon = monitoring
      .filter((m) => {
        if (!inClassScope(m.classId, m.sectionId, classId, sectionId)) return false;
        if (!matchesTargetStudent(m.studentId)) return false;
        if (dateFilter && m.date !== dateFilter) return false;
        if (subjectFilter !== 'ALL' && m.subjectName !== subjectFilter) return false;
        return true;
      })
      .sort((a, b) => b.date.localeCompare(a.date));

    const rows: (string | number)[][] = [
      ...scopedActivities.map((act) => {
        const std = studentById.get(act.studentId);
        return [
          act.date,
          std?.rollNo || '-',
          std?.name || 'Student',
          std ? `${std.className}-${std.sectionId}` : '-',
          act.activityType,
          `${act.title}: ${act.description}`,
          act.recordedBy,
        ];
      }),
      ...scopedMon.map((m) => {
        const std = studentById.get(m.studentId);
        return [
          m.date,
          m.rollNo,
          m.studentName,
          std ? `${std.className}-${std.sectionId}` : m.sectionId,
          `Daily Log (${m.subjectName})`,
          `Book: ${m.textbookBrought}, Notebook: ${m.notebookBrought}, HW: ${m.homeworkCompleted}, CW: ${m.classworkCompleted}`,
          m.teacherName,
        ];
      }),
    ];

    return {
      columns: ['Date', 'Roll #', 'Student Name', 'Class-Sec', 'Activity Type', 'Details', 'Recorded By'],
      rows,
      summaryCards: [
        { label: 'Total Logs', value: rows.length, tone: 'neutral' },
        { label: 'Co-Curricular', value: scopedActivities.length, tone: 'emerald' },
        { label: 'Daily Class Monitoring', value: scopedMon.length, tone: 'neutral' },
      ],
      emptyMessage: 'No daily classroom or co-curricular activities logged for the selected Class & Section.',
    };
  }

  return {
    columns: ['Roll #', 'Student Name', 'Father Name', 'Class-Sec', 'Parent Contact', 'Status'],
    rows: scopedStudents.map((s) => [
      s.rollNo,
      s.name,
      s.fatherName,
      `${s.className}-${s.sectionId}`,
      s.parentContact,
      s.status,
    ]),
    summaryCards: [{ label: 'Total Students', value: scopedStudents.length, tone: 'neutral' }],
    emptyMessage: 'No records available for the selected filters.',
  };
}
