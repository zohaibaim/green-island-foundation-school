import {
  Student,
  ClassGrade,
  Subject,
  User,
  AttendanceRecord,
  DailySubjectMonitoring,
  StudentComplaint,
  Examination,
  StudentMarkRecord,
  HealthAndHygieneRecord,
  UniformRecord,
  TeacherObservation,
  DailyActivity,
  ParentMeeting,
  UploadedDoc,
  SystemSettings,
  StudentAlert,
  AlertSeverity,
} from '../types';
import { getMarkExactPercentage, isMarkAbsent, isMarkLeave } from '../utils/examExcelUtils';
import {
  syncProfileToSupabase,
  deleteProfileFromSupabase,
  syncClassesToSupabase,
  deleteClassFromSupabase,
  syncSubjectsToSupabase,
  deleteSubjectFromSupabase,
  syncStudentsToSupabase,
  deleteStudentFromSupabase,
  syncAttendanceToSupabase,
  syncMarksToSupabase,
  deleteMarksFromSupabase,
  syncDailyMonitoringToSupabase,
  syncComplaintsToSupabase,
  syncExaminationsToSupabase,
  deleteExaminationFromSupabase,
  syncParentMeetingsToSupabase,
  syncHealthRecordsToSupabase,
  syncUniformRecordsToSupabase,
  syncObservationsToSupabase,
  syncSettingsToSupabase,
  pushAllLocalToSupabase,
  clearAllStudentsInSupabase,
  clearAllPortalDataInSupabase,
  emitCloudSyncEvent,
} from './supabaseClient';


import {
  INITIAL_SETTINGS,
  INITIAL_CLASSES,
  INITIAL_SUBJECTS,
  INITIAL_USERS,
  INITIAL_STUDENTS,
  INITIAL_ATTENDANCE,
  INITIAL_MONITORING,
  INITIAL_COMPLAINTS,
  INITIAL_EXAMINATIONS,
  INITIAL_MARKS,
  INITIAL_HEALTH,
  INITIAL_UNIFORM,
  INITIAL_OBSERVATIONS,
  INITIAL_ACTIVITIES,
  INITIAL_PARENT_MEETINGS,
  INITIAL_DOCS,
  DEMO_USERS,
  DEMO_STUDENTS,
  DEMO_ATTENDANCE,
  DEMO_MONITORING,
  DEMO_COMPLAINTS,
  DEMO_EXAMINATIONS,
  DEMO_MARKS,
  DEMO_HEALTH,
  DEMO_UNIFORM,
  DEMO_OBSERVATIONS,
  DEMO_ACTIVITIES,
  DEMO_PARENT_MEETINGS,
  DEMO_DOCS,
} from './initialData';

const STORAGE_KEYS = {
  SETTINGS: 'gifs_settings_v2',
  CLASSES: 'gifs_classes_v2',
  SUBJECTS: 'gifs_subjects_v2',
  USERS: 'gifs_users_v2',
  STUDENTS: 'gifs_students_v2',
  ATTENDANCE: 'gifs_attendance_v2',
  MONITORING: 'gifs_monitoring_v2',
  COMPLAINTS: 'gifs_complaints_v2',
  EXAMINATIONS: 'gifs_examinations_v2',
  MARKS: 'gifs_marks_v2',
  HEALTH: 'gifs_health_v2',
  UNIFORM: 'gifs_uniform_v2',
  OBSERVATIONS: 'gifs_observations_v2',
  ACTIVITIES: 'gifs_activities_v2',
  PARENT_MEETINGS: 'gifs_parent_meetings_v2',
  DOCS: 'gifs_docs_v2',
};

function loadItem<T>(key: string, defaultValue: T): T {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return defaultValue;
    return JSON.parse(raw);
  } catch (e) {
    console.error('Failed reading storage key:', key, e);
    return defaultValue;
  }
}

function saveItem<T>(key: string, val: T): void {
  try {
    localStorage.setItem(key, JSON.stringify(val));
  } catch (e) {
    console.error('Failed saving storage key:', key, e);
  }
}

export class StorageService {
  // Settings
  static getSettings(): SystemSettings {
    const s = loadItem<SystemSettings>(STORAGE_KEYS.SETTINGS, INITIAL_SETTINGS);
    if (!s.schoolAddress || s.schoolAddress.includes('Plot ST-14') || s.schoolName.toUpperCase() === s.schoolName) {
      s.schoolAddress = '144-D Hali Road, P.E.C.H.S, Block 2, Karachi';
      s.schoolName = 'Green Island Foundation School';
      s.schoolSubtitle = '(A Project of GIT)';
      this.saveSettings(s);
    }
    return s;
  }

  static saveSettings(settings: SystemSettings): void {
    saveItem(STORAGE_KEYS.SETTINGS, settings);
    syncSettingsToSupabase(settings).catch(() => {});
  }

  // Classes
  static getClasses(): ClassGrade[] {
    return loadItem<ClassGrade[]>(STORAGE_KEYS.CLASSES, INITIAL_CLASSES);
  }

  static saveClasses(classes: ClassGrade[]): void {
    saveItem(STORAGE_KEYS.CLASSES, classes);
    syncClassesToSupabase(classes).catch(() => {});
  }

  static addClass(cls: Omit<ClassGrade, 'id'>): ClassGrade {
    const classes = this.getClasses();
    const newClass: ClassGrade = {
      ...cls,
      id: 'cls-' + Date.now() + '-' + Math.random().toString(36).substr(2, 4),
    };
    classes.push(newClass);
    this.saveClasses(classes);
    return newClass;
  }

  static updateClass(id: string, updates: Partial<ClassGrade>): ClassGrade | null {
    const classes = this.getClasses();
    const idx = classes.findIndex((c) => c.id === id);
    if (idx === -1) return null;
    classes[idx] = { ...classes[idx], ...updates };
    this.saveClasses(classes);
    return classes[idx];
  }

  static deleteClass(id: string): boolean {
    const classes = this.getClasses();
    const filtered = classes.filter((c) => c.id !== id);
    if (filtered.length !== classes.length) {
      saveItem(STORAGE_KEYS.CLASSES, filtered);
      deleteClassFromSupabase(id).catch(() => {});
      return true;
    }
    return false;
  }

  static addSectionToClass(classId: string, sectionName: string): boolean {
    const classes = this.getClasses();
    const target = classes.find((c) => c.id === classId);
    if (!target) return false;
    const cleanSection = sectionName.trim().toUpperCase().replace(/^SECTION\s+/i, '');
    if (!cleanSection || target.sections.includes(cleanSection)) return false;
    target.sections.push(cleanSection);
    target.sections.sort();
    this.saveClasses(classes);
    return true;
  }

  static removeSectionFromClass(classId: string, sectionName: string): boolean {
    const classes = this.getClasses();
    const target = classes.find((c) => c.id === classId);
    if (!target) return false;
    const cleanSection = sectionName.trim().toUpperCase().replace(/^SECTION\s+/i, '');
    target.sections = target.sections.filter((s) => s !== cleanSection);
    this.saveClasses(classes);
    return true;
  }

  // Subjects
  static getSubjects(): Subject[] {
    return loadItem<Subject[]>(STORAGE_KEYS.SUBJECTS, INITIAL_SUBJECTS);
  }

  static saveSubjects(subjects: Subject[]): void {
    saveItem(STORAGE_KEYS.SUBJECTS, subjects);
    syncSubjectsToSupabase(subjects).catch(() => {});
  }

  static addSubject(subj: Omit<Subject, 'id'>): Subject {
    const subjects = this.getSubjects();
    const newSubj: Subject = {
      ...subj,
      id: 'sub-' + Date.now() + '-' + Math.random().toString(36).substr(2, 4),
    };
    subjects.push(newSubj);
    this.saveSubjects(subjects);
    return newSubj;
  }

  static updateSubject(id: string, updates: Partial<Subject>): Subject | null {
    const subjects = this.getSubjects();
    const idx = subjects.findIndex((s) => s.id === id);
    if (idx === -1) return null;
    subjects[idx] = { ...subjects[idx], ...updates };
    this.saveSubjects(subjects);
    return subjects[idx];
  }

  static deleteSubject(id: string): boolean {
    const subjects = this.getSubjects();
    const filtered = subjects.filter((s) => s.id !== id);
    if (filtered.length !== subjects.length) {
      saveItem(STORAGE_KEYS.SUBJECTS, filtered);
      deleteSubjectFromSupabase(id).catch(() => {});
      return true;
    }
    return false;
  }

  // Users
  static getUsers(): User[] {
    const users = loadItem<User[]>(STORAGE_KEYS.USERS, INITIAL_USERS);
    let changed = false;
    const mapped = users.map((u) => {
      let pwd = u.password;
      if (u.email && u.email.trim().toLowerCase() === 'zohaib.aim@gmail.com') {
        if (!pwd || pwd === 'admin123') {
          pwd = 'Malik@456';
          changed = true;
        }
      } else if (!pwd) {
        pwd = u.role === 'admin' ? 'Malik@456' : u.role === 'principal' ? 'principal123' : 'teacher123';
        changed = true;
      }
      return {
        ...u,
        password: pwd,
        isActive: u.isActive !== false,
      };
    });
    if (changed) {
      saveItem(STORAGE_KEYS.USERS, mapped);
    }
    return mapped;
  }

  static saveUsers(users: User[]): void {
    saveItem(STORAGE_KEYS.USERS, users);
    emitCloudSyncEvent([STORAGE_KEYS.USERS]);
  }

  static addUser(user: Omit<User, 'id'>): User {
    const users = this.getUsers();
    const newUser: User = {
      ...user,
      id: 'u-' + Date.now() + '-' + Math.random().toString(36).substr(2, 4),
      password: user.password || (user.role === 'admin' ? 'Malik@456' : 'teacher123'),
      isActive: user.isActive !== false,
      isApproved: true, // Created directly by Admin
    };
    users.push(newUser);
    this.saveUsers(users);
    syncProfileToSupabase(newUser).catch(() => {});
    return newUser;
  }

  static registerPendingUser(
    userData: Omit<User, 'id'>,
    options?: { skipCloudSync?: boolean }
  ): { success: boolean; error?: string; user?: User } {
    const users = this.getUsers();
    const cleanEmail = userData.email.trim().toLowerCase();
    const existingIndex = users.findIndex((u) => u.email.trim().toLowerCase() === cleanEmail);

    if (existingIndex >= 0) {
      const existing = users[existingIndex];
      // If approved and active, they should log in
      if (existing.isApproved === true && existing.isActive !== false) {
        return { success: false, error: 'This email address is already registered. Please sign in with your credentials.' };
      }
      // If pending or previously reset, update and re-submit request for approval
      const updatedUser: User = {
        ...existing,
        ...userData,
        email: cleanEmail,
        isActive: true,
        isApproved: false,
        registrationDate: new Date().toISOString(),
      };
      users[existingIndex] = updatedUser;
      this.saveUsers(users);
      if (!options?.skipCloudSync) {
        syncProfileToSupabase(updatedUser).catch(() => {});
      }
      return { success: true, user: updatedUser };
    }

    const newUser: User = {
      ...userData,
      id: 'u-' + Date.now() + '-' + Math.random().toString(36).substr(2, 4),
      email: cleanEmail,
      isActive: true,
      isApproved: false, // Must be verified and approved by School Admin
      registrationDate: new Date().toISOString(),
    };
    users.push(newUser);
    this.saveUsers(users);
    if (!options?.skipCloudSync) {
      syncProfileToSupabase(newUser).catch(() => {});
    }
    return { success: true, user: newUser };
  }

  static getPendingUsers(): User[] {
    const users = this.getUsers();
    return users.filter((u) => u.isApproved === false);
  }

  static approveUser(id: string, overrides?: Partial<User>): boolean {
    const users = this.getUsers();
    const idx = users.findIndex((u) => u.id === id);
    if (idx === -1) return false;
    users[idx] = {
      ...users[idx],
      ...overrides,
      isApproved: true,
      isActive: true,
    };
    this.saveUsers(users);
    syncProfileToSupabase(users[idx]).catch(() => {});
    return true;
  }

  static rejectUser(id: string): boolean {
    return this.deleteUser(id);
  }

  static updateUser(id: string, updates: Partial<User>): User | null {
    const users = this.getUsers();
    const idx = users.findIndex((u) => u.id === id);
    if (idx === -1) return null;
    users[idx] = { ...users[idx], ...updates };
    this.saveUsers(users);
    syncProfileToSupabase(users[idx]).catch(() => {});
    return users[idx];
  }

  static updateUserPassword(id: string, newPassword: string): boolean {
    const users = this.getUsers();
    const idx = users.findIndex((u) => u.id === id);
    if (idx === -1) return false;
    users[idx].password = newPassword;
    this.saveUsers(users);
    syncProfileToSupabase(users[idx]).catch(() => {});
    return true;
  }

  static deleteUser(id: string): boolean {
    const users = this.getUsers();
    const userToDelete = users.find((u) => u.id === id);
    const filtered = users.filter((u) => u.id !== id);
    if (filtered.length !== users.length) {
      this.saveUsers(filtered);
      if (userToDelete) {
        deleteProfileFromSupabase(userToDelete.email).catch(() => {});
      }
      deleteProfileFromSupabase(id).catch(() => {});
      return true;
    }
    return false;
  }

  static authenticateUser(email: string, password: string): { success: boolean; user?: User; error?: string } {
    const users = this.getUsers();
    const cleanEmail = email.trim().toLowerCase();
    const user = users.find((u) => u.email.trim().toLowerCase() === cleanEmail);

    if (!user) {
      return { success: false, error: 'No user account found with this email address.' };
    }

    if (user.isApproved === false) {
      return {
        success: false,
        error: 'Your registration request is pending review by the School Administrator. Once verified and approved, you will be able to log in.',
      };
    }

    if (user.isActive === false) {
      return { success: false, error: 'This account has been deactivated by the Administrator. Please contact admin.' };
    }

    const isTargetAdmin = user.email.trim().toLowerCase() === 'zohaib.aim@gmail.com';
    const expectedPassword =
      user.password ||
      (isTargetAdmin || user.role === 'admin' ? 'Malik@456' : user.role === 'principal' ? 'principal123' : 'teacher123');
    if (expectedPassword !== password) {
      return { success: false, error: 'Incorrect password. Please verify your credentials.' };
    }

    return { success: true, user };
  }

  // Students
  static getStudents(): Student[] {
    return loadItem<Student[]>(STORAGE_KEYS.STUDENTS, INITIAL_STUDENTS);
  }

  static saveStudents(students: Student[]): void {
    saveItem(STORAGE_KEYS.STUDENTS, students);
    syncStudentsToSupabase(students).catch(() => {});
  }

  static addStudent(student: Omit<Student, 'id' | 'createdAt' | 'updatedAt'>): Student {
    const students = this.getStudents();
    const newStudent: Student = {
      ...student,
      id: 'std-' + Date.now() + '-' + Math.random().toString(36).substr(2, 4),
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    students.push(newStudent);
    saveItem(STORAGE_KEYS.STUDENTS, students);
    syncStudentsToSupabase([newStudent]).catch(() => {});
    return newStudent;
  }

  static addStudentsBatch(items: Omit<Student, 'id' | 'createdAt' | 'updatedAt'>[]): Student[] {
    if (!items || items.length === 0) return [];
    const students = this.getStudents();
    const now = Date.now();
    const nowIso = new Date(now).toISOString();
    const added: Student[] = items.map((student, idx) => ({
      ...student,
      id: `std-${now + idx}-${Math.random().toString(36).substr(2, 4)}`,
      createdAt: nowIso,
      updatedAt: nowIso,
    }));
    const updated = [...students, ...added];
    saveItem(STORAGE_KEYS.STUDENTS, updated);
    syncStudentsToSupabase(added).catch(() => {});
    emitCloudSyncEvent([STORAGE_KEYS.STUDENTS]);
    return added;
  }

  static updateStudent(id: string, updates: Partial<Student>): Student | null {
    const students = this.getStudents();
    const idx = students.findIndex((s) => s.id === id);
    if (idx === -1) return null;
    students[idx] = {
      ...students[idx],
      ...updates,
      updatedAt: new Date().toISOString(),
    };
    saveItem(STORAGE_KEYS.STUDENTS, students);
    syncStudentsToSupabase([students[idx]]).catch(() => {});
    emitCloudSyncEvent([STORAGE_KEYS.STUDENTS]);
    return students[idx];
  }

  static deleteStudent(id: string): boolean {
    const students = this.getStudents();
    const filtered = students.filter((s) => s.id !== id);
    if (filtered.length !== students.length) {
      saveItem(STORAGE_KEYS.STUDENTS, filtered);
      saveItem(STORAGE_KEYS.ATTENDANCE, this.getAttendance().filter((a) => a.studentId !== id));
      saveItem(STORAGE_KEYS.MONITORING, this.getMonitoring().filter((m) => m.studentId !== id));
      saveItem(STORAGE_KEYS.COMPLAINTS, this.getComplaints().filter((c) => c.studentId !== id));
      saveItem(STORAGE_KEYS.MARKS, this.getMarks().filter((m) => m.studentId !== id));
      saveItem(STORAGE_KEYS.HEALTH, this.getHealthRecords().filter((h) => h.studentId !== id));
      saveItem(STORAGE_KEYS.UNIFORM, this.getUniformRecords().filter((u) => u.studentId !== id));
      saveItem(STORAGE_KEYS.OBSERVATIONS, this.getObservations().filter((o) => o.studentId !== id));
      saveItem(STORAGE_KEYS.ACTIVITIES, this.getActivities().filter((a) => a.studentId !== id));
      saveItem(STORAGE_KEYS.PARENT_MEETINGS, this.getParentMeetings().filter((p) => p.studentId !== id));
      saveItem(STORAGE_KEYS.DOCS, this.getDocs().filter((d) => d.studentId !== id));
      deleteStudentFromSupabase(id).catch(() => {});
      emitCloudSyncEvent([STORAGE_KEYS.STUDENTS]);
      return true;
    }
    return false;
  }

  // Attendance
  static getAttendance(): AttendanceRecord[] {
    return loadItem<AttendanceRecord[]>(STORAGE_KEYS.ATTENDANCE, INITIAL_ATTENDANCE);
  }

  static saveAttendance(records: AttendanceRecord[]): void {
    saveItem(STORAGE_KEYS.ATTENDANCE, records);
  }

  static markAttendance(
    records: Omit<AttendanceRecord, 'id' | 'updatedAt'>[]
  ): AttendanceRecord[] {
    const current = this.getAttendance();
    const updated = [...current];

    records.forEach((rec) => {
      // Find existing record for same student and date
      const existingIdx = updated.findIndex(
        (r) => r.studentId === rec.studentId && r.date === rec.date
      );
      const recordToSave: AttendanceRecord = {
        ...rec,
        id: existingIdx !== -1 ? updated[existingIdx].id : 'att-' + Date.now() + '-' + Math.random().toString(36).substr(2, 4),
        updatedAt: new Date().toISOString(),
      };
      if (existingIdx !== -1) {
        updated[existingIdx] = recordToSave;
      } else {
        updated.push(recordToSave);
      }
    });

    this.saveAttendance(updated);
    syncAttendanceToSupabase(updated).catch(() => {});
    emitCloudSyncEvent([STORAGE_KEYS.ATTENDANCE]);
    return updated;
  }

  // Daily Subject Monitoring
  static getMonitoring(): DailySubjectMonitoring[] {
    return loadItem<DailySubjectMonitoring[]>(STORAGE_KEYS.MONITORING, INITIAL_MONITORING);
  }

  static saveMonitoring(records: DailySubjectMonitoring[]): void {
    saveItem(STORAGE_KEYS.MONITORING, records);
  }

  static addMonitoring(record: Omit<DailySubjectMonitoring, 'id' | 'createdAt'>): DailySubjectMonitoring {
    const current = this.getMonitoring();
    const existingIdx = current.findIndex(
      (m) =>
        m.studentId === record.studentId &&
        m.date === record.date &&
        m.subjectName === record.subjectName
    );

    const savedRec: DailySubjectMonitoring = {
      ...record,
      id: existingIdx !== -1 ? current[existingIdx].id : 'mon-' + Date.now() + '-' + Math.random().toString(36).substr(2, 4),
      createdAt: existingIdx !== -1 ? current[existingIdx].createdAt : new Date().toISOString(),
    };

    if (existingIdx !== -1) {
      current[existingIdx] = savedRec;
    } else {
      current.push(savedRec);
    }

    this.saveMonitoring(current);
    syncDailyMonitoringToSupabase([savedRec]).catch(() => {});
    return savedRec;
  }

  static saveBulkMonitoring(records: Omit<DailySubjectMonitoring, 'id' | 'createdAt'>[]): void {
    if (records.length === 0) return;
    const current = this.getMonitoring();
    const indexByKey = new Map<string, number>();
    current.forEach((m, idx) => {
      indexByKey.set(`${m.studentId}|${m.date}|${m.subjectName}`, idx);
    });
    const toSync: DailySubjectMonitoring[] = [];
    const nowIso = new Date().toISOString();

    records.forEach((record) => {
      const key = `${record.studentId}|${record.date}|${record.subjectName}`;
      const existingIdx = indexByKey.get(key);
      const savedRec: DailySubjectMonitoring = {
        ...record,
        id:
          existingIdx !== undefined
            ? current[existingIdx].id
            : 'mon-' + Date.now() + '-' + Math.random().toString(36).substr(2, 4),
        createdAt: existingIdx !== undefined ? current[existingIdx].createdAt : nowIso,
      };
      if (existingIdx !== undefined) {
        current[existingIdx] = savedRec;
      } else {
        indexByKey.set(key, current.length);
        current.push(savedRec);
      }
      toSync.push(savedRec);
    });

    this.saveMonitoring(current);
    syncDailyMonitoringToSupabase(toSync).catch(() => {});
    emitCloudSyncEvent([STORAGE_KEYS.MONITORING]);
  }

  // Complaints
  static getComplaints(): StudentComplaint[] {
    return loadItem<StudentComplaint[]>(STORAGE_KEYS.COMPLAINTS, INITIAL_COMPLAINTS);
  }

  static saveComplaints(complaints: StudentComplaint[]): void {
    saveItem(STORAGE_KEYS.COMPLAINTS, complaints);
    syncComplaintsToSupabase(complaints).catch(() => {});
  }

  static addComplaint(complaint: Omit<StudentComplaint, 'id' | 'createdAt' | 'updatedAt'>): StudentComplaint {
    const current = this.getComplaints();
    const newComplaint: StudentComplaint = {
      ...complaint,
      id: 'cmp-' + Date.now() + '-' + Math.random().toString(36).substr(2, 4),
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    current.push(newComplaint);
    saveItem(STORAGE_KEYS.COMPLAINTS, current);
    syncComplaintsToSupabase([newComplaint]).catch(() => {});
    emitCloudSyncEvent([STORAGE_KEYS.COMPLAINTS]);
    return newComplaint;
  }

  static updateComplaint(id: string, updates: Partial<StudentComplaint>): StudentComplaint | null {
    const current = this.getComplaints();
    const idx = current.findIndex((c) => c.id === id);
    if (idx === -1) return null;
    current[idx] = {
      ...current[idx],
      ...updates,
      updatedAt: new Date().toISOString(),
    };
    saveItem(STORAGE_KEYS.COMPLAINTS, current);
    syncComplaintsToSupabase([current[idx]]).catch(() => {});
    emitCloudSyncEvent([STORAGE_KEYS.COMPLAINTS]);
    return current[idx];
  }

  // Examinations & Marks
  static getExaminations(): Examination[] {
    return loadItem<Examination[]>(STORAGE_KEYS.EXAMINATIONS, INITIAL_EXAMINATIONS);
  }

  static saveExaminations(exams: Examination[]): void {
    saveItem(STORAGE_KEYS.EXAMINATIONS, exams);
    syncExaminationsToSupabase(exams).catch(() => {});
  }

  static addExamination(exam: Omit<Examination, 'id' | 'createdAt'>): Examination {
    const exams = this.getExaminations();
    const totalExamMarks =
      exam.totalExamMarks ?? exam.subjects.reduce((sum, s) => sum + (Number(s.totalMarks) || 0), 0);
    const newExam: Examination = {
      ...exam,
      totalExamMarks,
      id: 'exam-' + Date.now() + '-' + Math.random().toString(36).substr(2, 4),
      createdAt: new Date().toISOString(),
    };
    exams.push(newExam);
    saveItem(STORAGE_KEYS.EXAMINATIONS, exams);
    syncExaminationsToSupabase([newExam]).catch(() => {});
    return newExam;
  }

  static updateExamination(id: string, updates: Partial<Examination>): Examination | null {
    const exams = this.getExaminations();
    const idx = exams.findIndex((e) => e.id === id);
    if (idx === -1) return null;
    const mergedSubjects = updates.subjects ?? exams[idx].subjects;
    const totalExamMarks =
      updates.totalExamMarks ?? mergedSubjects.reduce((sum, s) => sum + (Number(s.totalMarks) || 0), 0);
    exams[idx] = {
      ...exams[idx],
      ...updates,
      totalExamMarks,
    };
    saveItem(STORAGE_KEYS.EXAMINATIONS, exams);
    syncExaminationsToSupabase([exams[idx]]).catch(() => {});
    return exams[idx];
  }

  static deleteExamination(id: string): boolean {
    const exams = this.getExaminations();
    const targetExam = exams.find((e) => e.id === id);
    const filtered = exams.filter((e) => e.id !== id);
    if (filtered.length !== exams.length) {
      saveItem(STORAGE_KEYS.EXAMINATIONS, filtered);
      // Preserve student marks even if the exam configuration is deleted
      const currentMarks = loadItem<StudentMarkRecord[]>(STORAGE_KEYS.MARKS, INITIAL_MARKS);
      let marksTagged = false;
      const preservedMarks = currentMarks.map((m) => {
        if (m.examinationId === id) {
          marksTagged = true;
          return {
            ...m,
            examName: m.examName || targetExam?.name || 'Archived Exam',
            examCategory: m.examCategory || targetExam?.category || 'Exam Marks',
          };
        }
        return m;
      });
      if (marksTagged) {
        saveItem(STORAGE_KEYS.MARKS, preservedMarks);
      }
      deleteExaminationFromSupabase(id, targetExam?.name, targetExam?.category).catch(() => {});
      emitCloudSyncEvent([STORAGE_KEYS.EXAMINATIONS, STORAGE_KEYS.MARKS]);
      return true;
    }
    return false;
  }

  static getMarks(): StudentMarkRecord[] {
    return loadItem<StudentMarkRecord[]>(STORAGE_KEYS.MARKS, INITIAL_MARKS);
  }

  static saveMarks(marks: StudentMarkRecord[]): void {
    saveItem(STORAGE_KEYS.MARKS, marks);
  }

  static saveBulkMarks(marksRecords: Omit<StudentMarkRecord, 'id'>[]): void {
    const current = this.getMarks();
    const exams = this.getExaminations();

    // Deduplicate existing entries cleanly by (examinationId, studentId, lowercase trimmed subjectName)
    const dedupMap = new Map<string, StudentMarkRecord>();
    current.forEach((m) => {
      const cleanSubj = String(m.subjectName || '').trim();
      const key = `${m.examinationId}::${m.studentId}::${cleanSubj.toLowerCase()}`;
      dedupMap.set(key, { ...m, subjectName: cleanSubj });
    });

    const touchedRecords: StudentMarkRecord[] = [];
    const examById = new Map(exams.map((e) => [e.id, e]));

    marksRecords.forEach((item) => {
      const linkedExam = examById.get(item.examinationId);
      const cleanSubj = String(item.subjectName || '').trim();
      const enrichedItem = {
        ...item,
        subjectName: cleanSubj,
        examName: item.examName || linkedExam?.name,
        examCategory: item.examCategory || linkedExam?.category,
      };
      const key = `${enrichedItem.examinationId}::${enrichedItem.studentId}::${cleanSubj.toLowerCase()}`;
      const prev = dedupMap.get(key);

      if (prev) {
        const editHistory = [...(prev.editHistory || [])];
        if (
          prev.obtainedMarks !== enrichedItem.obtainedMarks ||
          prev.attendanceStatus !== enrichedItem.attendanceStatus
        ) {
          editHistory.push({
            editedBy: enrichedItem.teacherName,
            editedAt: new Date().toISOString(),
            previousMarks: prev.obtainedMarks,
            newMarks: enrichedItem.obtainedMarks,
          });
        }
        const replaced: StudentMarkRecord = {
          ...enrichedItem,
          id: prev.id,
          editHistory,
        };
        dedupMap.set(key, replaced);
        touchedRecords.push(replaced);
      } else {
        const subjSlug = cleanSubj.toLowerCase().replace(/[^a-z0-9]+/g, '_');
        const created: StudentMarkRecord = {
          ...enrichedItem,
          id: `mrk-${enrichedItem.examinationId}-${enrichedItem.studentId}-${subjSlug}`.replace(
            /[^a-zA-Z0-9_-]/g,
            '_'
          ),
        };
        dedupMap.set(key, created);
        touchedRecords.push(created);
      }
    });

    this.saveMarks(Array.from(dedupMap.values()));
    if (touchedRecords.length > 0) {
      syncMarksToSupabase(touchedRecords).catch(() => {});
    }
    emitCloudSyncEvent([STORAGE_KEYS.MARKS]);
  }

  static clearMarksForClasses(classIds: string[], examinationIds?: string[]): number {
    if (!classIds || classIds.length === 0) return 0;
    const classSet = new Set(classIds);
    const examSet = examinationIds && examinationIds.length > 0 ? new Set(examinationIds) : null;
    const current = this.getMarks();
    const remaining = current.filter((m) => {
      if (!classSet.has(m.classId)) return true;
      if (examSet && !examSet.has(m.examinationId)) return true;
      return false;
    });
    const removedCount = current.length - remaining.length;
    this.saveMarks(remaining);
    deleteMarksFromSupabase(classIds, examinationIds).catch(() => {});
    emitCloudSyncEvent([STORAGE_KEYS.MARKS]);
    return removedCount;
  }

  // Health and Hygiene
  static getHealthRecords(): HealthAndHygieneRecord[] {
    return loadItem<HealthAndHygieneRecord[]>(STORAGE_KEYS.HEALTH, INITIAL_HEALTH);
  }

  static saveHealthRecord(record: Omit<HealthAndHygieneRecord, 'id'>): HealthAndHygieneRecord {
    const current = this.getHealthRecords();
    const existingIdx = current.findIndex(
      (h) => h.studentId === record.studentId && h.date === record.date
    );
    const savedRec: HealthAndHygieneRecord = {
      ...record,
      id: existingIdx !== -1 ? current[existingIdx].id : 'hlth-' + Date.now() + '-' + Math.random().toString(36).substr(2, 4),
    };
    if (existingIdx !== -1) {
      current[existingIdx] = savedRec;
    } else {
      current.push(savedRec);
    }
    saveItem(STORAGE_KEYS.HEALTH, current);
    syncHealthRecordsToSupabase([savedRec]).catch(() => {});
    return savedRec;
  }

  static saveBulkHealthRecords(records: Omit<HealthAndHygieneRecord, 'id'>[]): void {
    if (records.length === 0) return;
    const current = this.getHealthRecords();
    const indexByKey = new Map<string, number>();
    current.forEach((h, idx) => indexByKey.set(`${h.studentId}|${h.date}`, idx));
    const toSync: HealthAndHygieneRecord[] = [];

    records.forEach((record) => {
      const key = `${record.studentId}|${record.date}`;
      const existingIdx = indexByKey.get(key);
      const savedRec: HealthAndHygieneRecord = {
        ...record,
        id:
          existingIdx !== undefined
            ? current[existingIdx].id
            : 'hlth-' + Date.now() + '-' + Math.random().toString(36).substr(2, 4),
      };
      if (existingIdx !== undefined) {
        current[existingIdx] = savedRec;
      } else {
        indexByKey.set(key, current.length);
        current.push(savedRec);
      }
      toSync.push(savedRec);
    });

    saveItem(STORAGE_KEYS.HEALTH, current);
    syncHealthRecordsToSupabase(toSync).catch(() => {});
    emitCloudSyncEvent([STORAGE_KEYS.HEALTH]);
  }

  // Uniform
  static getUniformRecords(): UniformRecord[] {
    return loadItem<UniformRecord[]>(STORAGE_KEYS.UNIFORM, INITIAL_UNIFORM);
  }

  static saveUniformRecord(record: Omit<UniformRecord, 'id'>): UniformRecord {
    const current = this.getUniformRecords();
    const existingIdx = current.findIndex(
      (u) => u.studentId === record.studentId && u.date === record.date
    );
    const savedRec: UniformRecord = {
      ...record,
      id: existingIdx !== -1 ? current[existingIdx].id : 'uni-' + Date.now() + '-' + Math.random().toString(36).substr(2, 4),
    };
    if (existingIdx !== -1) {
      current[existingIdx] = savedRec;
    } else {
      current.push(savedRec);
    }
    saveItem(STORAGE_KEYS.UNIFORM, current);
    syncUniformRecordsToSupabase([savedRec]).catch(() => {});
    return savedRec;
  }

  static saveBulkUniformRecords(records: Omit<UniformRecord, 'id'>[]): void {
    if (records.length === 0) return;
    const current = this.getUniformRecords();
    const indexByKey = new Map<string, number>();
    current.forEach((u, idx) => indexByKey.set(`${u.studentId}|${u.date}`, idx));
    const toSync: UniformRecord[] = [];

    records.forEach((record) => {
      const key = `${record.studentId}|${record.date}`;
      const existingIdx = indexByKey.get(key);
      const savedRec: UniformRecord = {
        ...record,
        id:
          existingIdx !== undefined
            ? current[existingIdx].id
            : 'uni-' + Date.now() + '-' + Math.random().toString(36).substr(2, 4),
      };
      if (existingIdx !== undefined) {
        current[existingIdx] = savedRec;
      } else {
        indexByKey.set(key, current.length);
        current.push(savedRec);
      }
      toSync.push(savedRec);
    });

    saveItem(STORAGE_KEYS.UNIFORM, current);
    syncUniformRecordsToSupabase(toSync).catch(() => {});
    emitCloudSyncEvent([STORAGE_KEYS.UNIFORM]);
  }

  // Teacher Observations
  static getObservations(): TeacherObservation[] {
    return loadItem<TeacherObservation[]>(STORAGE_KEYS.OBSERVATIONS, INITIAL_OBSERVATIONS);
  }

  static addObservation(record: Omit<TeacherObservation, 'id'>): TeacherObservation {
    const current = this.getObservations();
    const newRec: TeacherObservation = {
      ...record,
      id: 'obs-' + Date.now() + '-' + Math.random().toString(36).substr(2, 4),
    };
    current.push(newRec);
    saveItem(STORAGE_KEYS.OBSERVATIONS, current);
    syncObservationsToSupabase([newRec]).catch(() => {});
    return newRec;
  }

  // Activities
  static getActivities(): DailyActivity[] {
    return loadItem<DailyActivity[]>(STORAGE_KEYS.ACTIVITIES, INITIAL_ACTIVITIES);
  }

  static addActivity(record: Omit<DailyActivity, 'id'>): DailyActivity {
    const current = this.getActivities();
    const newRec: DailyActivity = {
      ...record,
      id: 'act-' + Date.now() + '-' + Math.random().toString(36).substr(2, 4),
    };
    current.push(newRec);
    saveItem(STORAGE_KEYS.ACTIVITIES, current);
    return newRec;
  }

  // Parent Meetings
  static getParentMeetings(): ParentMeeting[] {
    return loadItem<ParentMeeting[]>(STORAGE_KEYS.PARENT_MEETINGS, INITIAL_PARENT_MEETINGS);
  }

  static saveParentMeetings(meetings: ParentMeeting[]): void {
    saveItem(STORAGE_KEYS.PARENT_MEETINGS, meetings);
    syncParentMeetingsToSupabase(meetings).catch(() => {});
  }

  static addParentMeeting(record: Omit<ParentMeeting, 'id' | 'createdAt'>): ParentMeeting {
    const current = this.getParentMeetings();
    const newRec: ParentMeeting = {
      ...record,
      id: 'pm-' + Date.now() + '-' + Math.random().toString(36).substr(2, 4),
      createdAt: new Date().toISOString(),
    };
    current.push(newRec);
    saveItem(STORAGE_KEYS.PARENT_MEETINGS, current);
    syncParentMeetingsToSupabase([newRec]).catch(() => {});
    return newRec;
  }

  static updateParentMeeting(id: string, updates: Partial<ParentMeeting>): ParentMeeting | null {
    const current = this.getParentMeetings();
    const idx = current.findIndex((m) => m.id === id);
    if (idx === -1) return null;
    current[idx] = { ...current[idx], ...updates };
    saveItem(STORAGE_KEYS.PARENT_MEETINGS, current);
    syncParentMeetingsToSupabase([current[idx]]).catch(() => {});
    return current[idx];
  }

  // Documents
  static getDocs(): UploadedDoc[] {
    return loadItem<UploadedDoc[]>(STORAGE_KEYS.DOCS, INITIAL_DOCS);
  }

  static addDoc(record: Omit<UploadedDoc, 'id'>): UploadedDoc {
    const current = this.getDocs();
    const newDoc: UploadedDoc = {
      ...record,
      id: 'doc-' + Date.now() + '-' + Math.random().toString(36).substr(2, 4),
    };
    current.push(newDoc);
    saveItem(STORAGE_KEYS.DOCS, current);
    return newDoc;
  }

  // ==========================================
  // CENTRALIZED AUTOMATIC ALERT ENGINE
  // (Sections 9.1, 10.2, 11.1, 12.1, 13, 26)
  // ==========================================
  private static buildAlertsForStudent(
    student: Student,
    studentMarks: StudentMarkRecord[],
    studentAttRaw: AttendanceRecord[],
    studentMon: DailySubjectMonitoring[],
    studentComps: StudentComplaint[],
    relatedMeeting: ParentMeeting | undefined,
    examsById: Map<string, Examination>,
    thresholds: {
      lowMarksThresh: number;
      missingNotebookThresh: number;
      consecutiveAbsenceThresh: number;
      complaintThresh: number;
    }
  ): StudentAlert[] {
    const { lowMarksThresh, missingNotebookThresh, consecutiveAbsenceThresh, complaintThresh } = thresholds;
    const studentAlerts: StudentAlert[] = [];

    // 1. ACADEMIC LOW MARKS ALERT (RED ALERT)
    studentMarks.forEach((m) => {
      if (isMarkLeave(m)) return;
      const examDef = examsById.get(m.examinationId);
      const effectiveThresh = examDef?.passingPercentage ?? lowMarksThresh;
      const exactPct = getMarkExactPercentage(m);
      const isAbsent = isMarkAbsent(m);
      if ((isAbsent || m.obtainedMarks !== null) && exactPct !== null && exactPct < effectiveThresh) {
        studentAlerts.push({
          id: `alert-marks-${m.id}`,
          studentId: student.id,
          studentName: student.name,
          rollNo: student.rollNo,
          className: student.className,
          sectionName: student.sectionName,
          parentContact: student.parentContact,
          severity: 'RED',
          category: 'Low Marks (<60%)',
          title: isAbsent
            ? `Absent in ${m.subjectName} (0% Counted)`
            : `Low Marks in ${m.subjectName} (${exactPct}%)`,
          description: isAbsent
            ? `Marked Absent in ${m.subjectName} (0/${m.totalMarks} counted in total). Below passing threshold of ${effectiveThresh}%.`
            : `Obtained ${m.obtainedMarks}/${m.totalMarks} (${exactPct}%) in ${m.subjectName}. Below passing threshold of ${effectiveThresh}%. Immediate academic support recommended.`,
          triggerDate: m.date,
          relatedSubject: m.subjectName,
          status: relatedMeeting ? 'Meeting Scheduled' : 'Active',
          parentContacted: Boolean(relatedMeeting),
          parentMeetingDate: relatedMeeting?.meetingDate,
          responsibleTeacher: m.teacherName || 'Subject Teacher',
        });
      }
    });

    // 2. CONSECUTIVE ABSENCE ALERT (ORANGE ALERT) — ISO YYYY-MM-DD strings sort cleanly without new Date()
    const studentAtt = [...studentAttRaw].sort((a, b) => b.date.localeCompare(a.date));

    let consecutiveUnexplainedAbsences = 0;
    let firstAbsendDate = '';
    for (const rec of studentAtt) {
      if (rec.status === 'Absent') {
        consecutiveUnexplainedAbsences++;
        firstAbsendDate = rec.date;
      } else if (rec.status === 'Present' || rec.status === 'Late' || rec.status === 'Half Day') {
        break;
      }
    }

    if (consecutiveUnexplainedAbsences >= consecutiveAbsenceThresh) {
      studentAlerts.push({
        id: `alert-att-${student.id}`,
        studentId: student.id,
        studentName: student.name,
        rollNo: student.rollNo,
        className: student.className,
        sectionName: student.sectionName,
        parentContact: student.parentContact,
        severity: 'ORANGE',
        category: 'Consecutive Absence',
        title: `Consecutive Absence (${consecutiveUnexplainedAbsences} Days)`,
        description: `Absent for ${consecutiveUnexplainedAbsences} consecutive working days starting from ${firstAbsendDate}. Urgent parent contact required.`,
        triggerDate: firstAbsendDate || new Date().toISOString().split('T')[0],
        relatedCount: consecutiveUnexplainedAbsences,
        status: 'Active',
        parentContacted: false,
        responsibleTeacher: 'Class Teacher',
      });
    }

    // 3. REPEATED MISSING NOTEBOOK OR BOOK ALERT (ORANGE ALERT)
    const subjectNotebookCounts: Record<string, { count: number; dates: string[]; teacher: string }> = {};
    const subjectBookCounts: Record<string, { count: number; dates: string[]; teacher: string }> = {};

    studentMon.forEach((item) => {
      if (item.notebookBrought === 'No') {
        if (!subjectNotebookCounts[item.subjectName]) {
          subjectNotebookCounts[item.subjectName] = { count: 0, dates: [], teacher: item.teacherName };
        }
        subjectNotebookCounts[item.subjectName].count++;
        subjectNotebookCounts[item.subjectName].dates.push(item.date);
      }
      if (item.textbookBrought === 'No') {
        if (!subjectBookCounts[item.subjectName]) {
          subjectBookCounts[item.subjectName] = { count: 0, dates: [], teacher: item.teacherName };
        }
        subjectBookCounts[item.subjectName].count++;
        subjectBookCounts[item.subjectName].dates.push(item.date);
      }
    });

    Object.entries(subjectNotebookCounts).forEach(([subj, data]) => {
      if (data.count >= missingNotebookThresh) {
        studentAlerts.push({
          id: `alert-nb-${student.id}-${subj}`,
          studentId: student.id,
          studentName: student.name,
          rollNo: student.rollNo,
          className: student.className,
          sectionName: student.sectionName,
          parentContact: student.parentContact,
          severity: 'ORANGE',
          category: 'Repeated Missing Notebook',
          title: `Repeated Missing Notebook: ${subj} (${data.count}x)`,
          description: `Failed to bring required ${subj} notebook ${data.count} times this school period (Dates: ${data.dates.join(', ')}). Parent attention required.`,
          triggerDate: data.dates[data.dates.length - 1],
          relatedSubject: subj,
          relatedCount: data.count,
          status: 'Active',
          parentContacted: false,
          responsibleTeacher: data.teacher,
        });
      }
    });

    Object.entries(subjectBookCounts).forEach(([subj, data]) => {
      if (data.count >= missingNotebookThresh) {
        studentAlerts.push({
          id: `alert-bk-${student.id}-${subj}`,
          studentId: student.id,
          studentName: student.name,
          rollNo: student.rollNo,
          className: student.className,
          sectionName: student.sectionName,
          parentContact: student.parentContact,
          severity: 'ORANGE',
          category: 'Repeated Missing Textbook',
          title: `Repeated Missing Textbook: ${subj} (${data.count}x)`,
          description: `Failed to bring compulsory ${subj} textbook ${data.count} times. Parent follow-up advised.`,
          triggerDate: data.dates[data.dates.length - 1],
          relatedSubject: subj,
          relatedCount: data.count,
          status: 'Active',
          parentContacted: false,
          responsibleTeacher: data.teacher,
        });
      }
    });

    // 4. REPEATED COMPLAINTS IN SAME CATEGORY (RED ALERT)
    const categoryCounts: Record<string, { count: number; complaints: StudentComplaint[] }> = {};
    studentComps.forEach((c) => {
      if (!categoryCounts[c.category]) {
        categoryCounts[c.category] = { count: 0, complaints: [] };
      }
      categoryCounts[c.category].count++;
      categoryCounts[c.category].complaints.push(c);
    });

    Object.entries(categoryCounts).forEach(([category, data]) => {
      if (data.count >= complaintThresh) {
        const dates = data.complaints.map((c) => c.date).join(', ');
        studentAlerts.push({
          id: `alert-cmp-${student.id}-${category}`,
          studentId: student.id,
          studentName: student.name,
          rollNo: student.rollNo,
          className: student.className,
          sectionName: student.sectionName,
          parentContact: student.parentContact,
          severity: 'RED',
          category: 'Repeated Complaints',
          title: `3 Repeated Complaints: ${category}`,
          description: `Accumulated ${data.count} disciplinary complaints in "${category}" (Logged dates: ${dates}). Formal parent meeting recommended.`,
          triggerDate: data.complaints[data.complaints.length - 1].date,
          relatedCount: data.count,
          status: 'Active',
          parentContacted: data.complaints.some((c) => c.parentContacted),
          responsibleTeacher: data.complaints[data.complaints.length - 1].reportingTeacherName,
        });
      }
    });

    return studentAlerts;
  }

  static computeAllStudentAlerts(): Map<string, StudentAlert[]> {
    const settings = this.getSettings();
    const students = this.getStudents();
    const marks = this.getMarks();
    const attendance = this.getAttendance();
    const monitoring = this.getMonitoring();
    const complaints = this.getComplaints();
    const parentMeetings = this.getParentMeetings();
    const examsList = this.getExaminations();

    const thresholds = {
      lowMarksThresh: settings.lowMarksThreshold || 60,
      missingNotebookThresh: settings.repeatedMissingNotebookThreshold || 3,
      consecutiveAbsenceThresh: settings.consecutiveAbsenceThreshold || 2,
      complaintThresh: settings.repeatedComplaintThreshold || 3,
    };

    const examsById = new Map(examsList.map((e) => [e.id, e]));
    const meetingByStudent = new Map<string, ParentMeeting>();
    parentMeetings.forEach((pm) => {
      if (!meetingByStudent.has(pm.studentId)) meetingByStudent.set(pm.studentId, pm);
    });

    const marksByStudent = new Map<string, StudentMarkRecord[]>();
    marks.forEach((m) => {
      let arr = marksByStudent.get(m.studentId);
      if (!arr) {
        arr = [];
        marksByStudent.set(m.studentId, arr);
      }
      arr.push(m);
    });

    const attByStudent = new Map<string, AttendanceRecord[]>();
    attendance.forEach((a) => {
      let arr = attByStudent.get(a.studentId);
      if (!arr) {
        arr = [];
        attByStudent.set(a.studentId, arr);
      }
      arr.push(a);
    });

    const monByStudent = new Map<string, DailySubjectMonitoring[]>();
    monitoring.forEach((m) => {
      let arr = monByStudent.get(m.studentId);
      if (!arr) {
        arr = [];
        monByStudent.set(m.studentId, arr);
      }
      arr.push(m);
    });

    const cmpByStudent = new Map<string, StudentComplaint[]>();
    complaints.forEach((c) => {
      let arr = cmpByStudent.get(c.studentId);
      if (!arr) {
        arr = [];
        cmpByStudent.set(c.studentId, arr);
      }
      arr.push(c);
    });

    const alertsMap = new Map<string, StudentAlert[]>();
    students.forEach((student) => {
      alertsMap.set(
        student.id,
        this.buildAlertsForStudent(
          student,
          marksByStudent.get(student.id) || [],
          attByStudent.get(student.id) || [],
          monByStudent.get(student.id) || [],
          cmpByStudent.get(student.id) || [],
          meetingByStudent.get(student.id),
          examsById,
          thresholds
        )
      );
    });

    return alertsMap;
  }

  // Get active alerts for specific student (O(N) single-student scan instead of computing whole school)
  static getStudentAlerts(studentId: string): StudentAlert[] {
    if (!studentId) return [];
    const student = this.getStudents().find((s) => s.id === studentId);
    if (!student) return [];
    const settings = this.getSettings();
    const examsById = new Map(this.getExaminations().map((e) => [e.id, e]));
    const thresholds = {
      lowMarksThresh: settings.lowMarksThreshold || 60,
      missingNotebookThresh: settings.repeatedMissingNotebookThreshold || 3,
      consecutiveAbsenceThresh: settings.consecutiveAbsenceThreshold || 2,
      complaintThresh: settings.repeatedComplaintThreshold || 3,
    };
    return this.buildAlertsForStudent(
      student,
      this.getMarks().filter((m) => m.studentId === studentId),
      this.getAttendance().filter((a) => a.studentId === studentId),
      this.getMonitoring().filter((m) => m.studentId === studentId),
      this.getComplaints().filter((c) => c.studentId === studentId),
      this.getParentMeetings().find((pm) => pm.studentId === studentId),
      examsById,
      thresholds
    );
  }

  // Get student overall severity
  static getStudentStatus(studentId: string): { status: AlertSeverity; activeAlerts: StudentAlert[] } {
    const alerts = this.getStudentAlerts(studentId);
    if (alerts.some((a) => a.severity === 'RED')) {
      return { status: 'RED', activeAlerts: alerts };
    }
    if (alerts.some((a) => a.severity === 'ORANGE')) {
      return { status: 'ORANGE', activeAlerts: alerts };
    }
    return { status: 'GREEN', activeAlerts: alerts };
  }

  // Get all students requiring parent contact across the school
  static getStudentsRequiringParentContact(): {
    student: Student;
    alerts: StudentAlert[];
    highestSeverity: AlertSeverity;
    parentMeeting?: ParentMeeting;
  }[] {
    const students = this.getStudents();
    const alertsMap = this.computeAllStudentAlerts();
    const meetings = this.getParentMeetings();

    const list: {
      student: Student;
      alerts: StudentAlert[];
      highestSeverity: AlertSeverity;
      parentMeeting?: ParentMeeting;
    }[] = [];

    students.forEach((s) => {
      const studentAlerts = alertsMap.get(s.id) || [];
      if (studentAlerts.length > 0) {
        const hasRed = studentAlerts.some((a) => a.severity === 'RED');
        const hasOrange = studentAlerts.some((a) => a.severity === 'ORANGE');
        const highestSeverity: AlertSeverity = hasRed ? 'RED' : hasOrange ? 'ORANGE' : 'GREEN';
        const meeting = meetings.find((m) => m.studentId === s.id);

        list.push({
          student: s,
          alerts: studentAlerts,
          highestSeverity,
          parentMeeting: meeting,
        });
      }
    });

    // Sort Red first, then Orange
    return list.sort((a, b) => {
      if (a.highestSeverity === 'RED' && b.highestSeverity !== 'RED') return -1;
      if (b.highestSeverity === 'RED' && a.highestSeverity !== 'RED') return 1;
      return a.student.name.localeCompare(b.student.name);
    });
  }

  // Delete all student profiles & student records (keeps classes, subjects, exams, staff & settings intact)
  static async deleteAllStudents(): Promise<void> {
    saveItem(STORAGE_KEYS.STUDENTS, []);
    saveItem(STORAGE_KEYS.ATTENDANCE, []);
    saveItem(STORAGE_KEYS.MONITORING, []);
    saveItem(STORAGE_KEYS.COMPLAINTS, []);
    saveItem(STORAGE_KEYS.MARKS, []);
    saveItem(STORAGE_KEYS.HEALTH, []);
    saveItem(STORAGE_KEYS.UNIFORM, []);
    saveItem(STORAGE_KEYS.OBSERVATIONS, []);
    saveItem(STORAGE_KEYS.ACTIVITIES, []);
    saveItem(STORAGE_KEYS.PARENT_MEETINGS, []);
    saveItem(STORAGE_KEYS.DOCS, []);
    await clearAllStudentsInSupabase();
    emitCloudSyncEvent([
      STORAGE_KEYS.STUDENTS,
      STORAGE_KEYS.ATTENDANCE,
      STORAGE_KEYS.MONITORING,
      STORAGE_KEYS.COMPLAINTS,
      STORAGE_KEYS.MARKS,
      STORAGE_KEYS.HEALTH,
      STORAGE_KEYS.UNIFORM,
      STORAGE_KEYS.OBSERVATIONS,
      STORAGE_KEYS.PARENT_MEETINGS,
    ]);
  }

  // Reset database to initial blank dataset (locally & in Supabase cloud)
  static async resetToDefault(): Promise<void> {
    saveItem(STORAGE_KEYS.SETTINGS, INITIAL_SETTINGS);
    saveItem(STORAGE_KEYS.CLASSES, INITIAL_CLASSES);
    saveItem(STORAGE_KEYS.SUBJECTS, INITIAL_SUBJECTS);
    saveItem(STORAGE_KEYS.USERS, INITIAL_USERS);
    saveItem(STORAGE_KEYS.STUDENTS, INITIAL_STUDENTS);
    saveItem(STORAGE_KEYS.ATTENDANCE, INITIAL_ATTENDANCE);
    saveItem(STORAGE_KEYS.MONITORING, INITIAL_MONITORING);
    saveItem(STORAGE_KEYS.COMPLAINTS, INITIAL_COMPLAINTS);
    saveItem(STORAGE_KEYS.EXAMINATIONS, INITIAL_EXAMINATIONS);
    saveItem(STORAGE_KEYS.MARKS, INITIAL_MARKS);
    saveItem(STORAGE_KEYS.HEALTH, INITIAL_HEALTH);
    saveItem(STORAGE_KEYS.UNIFORM, INITIAL_UNIFORM);
    saveItem(STORAGE_KEYS.OBSERVATIONS, INITIAL_OBSERVATIONS);
    saveItem(STORAGE_KEYS.ACTIVITIES, INITIAL_ACTIVITIES);
    saveItem(STORAGE_KEYS.PARENT_MEETINGS, INITIAL_PARENT_MEETINGS);
    saveItem(STORAGE_KEYS.DOCS, INITIAL_DOCS);
    localStorage.setItem('gifs_active_user_id', INITIAL_USERS[0].id);

    await clearAllPortalDataInSupabase(INITIAL_USERS[0].email);
    await pushAllLocalToSupabase();
    emitCloudSyncEvent(Object.values(STORAGE_KEYS));
  }

  // Completely wipe to blank database with custom admin email/name (locally & in Supabase cloud)
  static async wipeDatabaseToCleanState(adminName?: string, adminEmail?: string, adminPassword?: string): Promise<void> {
    const cleanAdmin: User = {
      id: '00000000-0000-4000-8000-000000000001',
      name: adminName || 'Zohaib (Administrator)',
      email: (adminEmail || 'zohaib.aim@gmail.com').toLowerCase(),
      role: 'admin',
      phone: '',
      designation: 'Super Administrator & School Head',
      password: adminPassword || 'Malik@456',
      isActive: true,
      isApproved: true,
    };

    saveItem(STORAGE_KEYS.SETTINGS, INITIAL_SETTINGS);
    saveItem(STORAGE_KEYS.CLASSES, INITIAL_CLASSES);
    saveItem(STORAGE_KEYS.SUBJECTS, INITIAL_SUBJECTS);
    saveItem(STORAGE_KEYS.USERS, [cleanAdmin]);
    saveItem(STORAGE_KEYS.STUDENTS, []);
    saveItem(STORAGE_KEYS.ATTENDANCE, []);
    saveItem(STORAGE_KEYS.MONITORING, []);
    saveItem(STORAGE_KEYS.COMPLAINTS, []);
    saveItem(STORAGE_KEYS.EXAMINATIONS, []);
    saveItem(STORAGE_KEYS.MARKS, []);
    saveItem(STORAGE_KEYS.HEALTH, []);
    saveItem(STORAGE_KEYS.UNIFORM, []);
    saveItem(STORAGE_KEYS.OBSERVATIONS, []);
    saveItem(STORAGE_KEYS.ACTIVITIES, []);
    saveItem(STORAGE_KEYS.PARENT_MEETINGS, []);
    saveItem(STORAGE_KEYS.DOCS, []);
    localStorage.setItem('gifs_active_user_id', cleanAdmin.id);

    await clearAllPortalDataInSupabase(cleanAdmin.email);
    await pushAllLocalToSupabase();
    emitCloudSyncEvent(Object.values(STORAGE_KEYS));
  }

  // Load complete pre-configured demonstration dataset
  static loadSampleDemoData(): void {
    saveItem(STORAGE_KEYS.SETTINGS, INITIAL_SETTINGS);
    saveItem(STORAGE_KEYS.CLASSES, INITIAL_CLASSES);
    saveItem(STORAGE_KEYS.SUBJECTS, INITIAL_SUBJECTS);
    saveItem(STORAGE_KEYS.USERS, DEMO_USERS);
    saveItem(STORAGE_KEYS.STUDENTS, DEMO_STUDENTS);
    saveItem(STORAGE_KEYS.ATTENDANCE, DEMO_ATTENDANCE);
    saveItem(STORAGE_KEYS.MONITORING, DEMO_MONITORING);
    saveItem(STORAGE_KEYS.COMPLAINTS, DEMO_COMPLAINTS);
    saveItem(STORAGE_KEYS.EXAMINATIONS, DEMO_EXAMINATIONS);
    saveItem(STORAGE_KEYS.MARKS, DEMO_MARKS);
    saveItem(STORAGE_KEYS.HEALTH, DEMO_HEALTH);
    saveItem(STORAGE_KEYS.UNIFORM, DEMO_UNIFORM);
    saveItem(STORAGE_KEYS.OBSERVATIONS, DEMO_OBSERVATIONS);
    saveItem(STORAGE_KEYS.ACTIVITIES, DEMO_ACTIVITIES);
    saveItem(STORAGE_KEYS.PARENT_MEETINGS, DEMO_PARENT_MEETINGS);
    saveItem(STORAGE_KEYS.DOCS, DEMO_DOCS);
    localStorage.setItem('gifs_active_user_id', DEMO_USERS[0].id);
    pushAllLocalToSupabase().catch(() => {});
    emitCloudSyncEvent(Object.values(STORAGE_KEYS));
  }

  // Master Database Backup (JSON Export)
  static exportDatabaseJSON(): string {
    const backupData = {
      version: '1.0',
      exportedAt: new Date().toISOString(),
      school: this.getSettings().schoolName,
      data: {
        settings: this.getSettings(),
        classes: this.getClasses(),
        subjects: this.getSubjects(),
        users: this.getUsers(),
        students: this.getStudents(),
        attendance: this.getAttendance(),
        monitoring: this.getMonitoring(),
        complaints: this.getComplaints(),
        examinations: this.getExaminations(),
        marks: this.getMarks(),
        health: this.getHealthRecords(),
        uniform: this.getUniformRecords(),
        observations: this.getObservations(),
        activities: this.getActivities(),
        parentMeetings: this.getParentMeetings(),
        docs: this.getDocs(),
      },
    };
    return JSON.stringify(backupData, null, 2);
  }

  // Master Database Restore (JSON Import)
  static importDatabaseJSON(jsonStr: string): { success: boolean; message: string; counts?: Record<string, number> } {
    try {
      const parsed = JSON.parse(jsonStr);
      const data = parsed.data || parsed;
      if (!data.classes || !data.students) {
        return { success: false, message: 'Invalid backup file format: Missing core classes or students tables.' };
      }

      if (data.settings) saveItem(STORAGE_KEYS.SETTINGS, data.settings);
      if (data.classes) saveItem(STORAGE_KEYS.CLASSES, data.classes);
      if (data.subjects) saveItem(STORAGE_KEYS.SUBJECTS, data.subjects);
      if (data.users) saveItem(STORAGE_KEYS.USERS, data.users);
      if (data.students) saveItem(STORAGE_KEYS.STUDENTS, data.students);
      if (data.attendance) saveItem(STORAGE_KEYS.ATTENDANCE, data.attendance);
      if (data.monitoring) saveItem(STORAGE_KEYS.MONITORING, data.monitoring);
      if (data.complaints) saveItem(STORAGE_KEYS.COMPLAINTS, data.complaints);
      if (data.examinations) saveItem(STORAGE_KEYS.EXAMINATIONS, data.examinations);
      if (data.marks) saveItem(STORAGE_KEYS.MARKS, data.marks);
      if (data.health) saveItem(STORAGE_KEYS.HEALTH, data.health);
      if (data.uniform) saveItem(STORAGE_KEYS.UNIFORM, data.uniform);
      if (data.observations) saveItem(STORAGE_KEYS.OBSERVATIONS, data.observations);
      if (data.activities) saveItem(STORAGE_KEYS.ACTIVITIES, data.activities);
      if (data.parentMeetings) saveItem(STORAGE_KEYS.PARENT_MEETINGS, data.parentMeetings);
      if (data.docs) saveItem(STORAGE_KEYS.DOCS, data.docs);

      pushAllLocalToSupabase().catch(() => {});

      return {
        success: true,
        message: 'Master database successfully restored!',
        counts: {
          students: data.students?.length || 0,
          classes: data.classes?.length || 0,
          subjects: data.subjects?.length || 0,
          teachers: data.users?.length || 0,
          attendance: data.attendance?.length || 0,
          marks: data.marks?.length || 0,
          complaints: data.complaints?.length || 0,
        },
      };
    } catch (e: any) {
      return { success: false, message: 'JSON Parse Error: ' + (e?.message || 'Invalid file format') };
    }
  }

  // Trigger JSON file download
  static downloadDatabaseBackupFile(): void {
    const jsonStr = this.exportDatabaseJSON();
    const blob = new Blob([jsonStr], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `GIFS_Master_Database_Backup_${new Date().toISOString().split('T')[0]}.json`;
    link.click();
    URL.revokeObjectURL(url);
  }

  // Generate full Supabase / PostgreSQL schema script (Section 25 & 29)
  static generateSupabaseSchemaSQL(): string {
    return `-- ==============================================================================
-- GREEN ISLAND FOUNDATION SCHOOL
-- Student Portfolio, Academic Records & Daily Monitoring Management System
-- Idempotent PostgreSQL & Supabase Realtime Setup Script
-- Safe to run on both brand-new and existing Supabase databases
-- ==============================================================================

-- 1. EXTENSIONS
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";

-- 2. SYSTEM ROLES ENUMS (Idempotent)
DO $$ BEGIN CREATE TYPE app_role AS ENUM ('admin', 'principal', 'class_teacher', 'subject_teacher', 'subject_coordinator', 'it_department', 'general_user'); EXCEPTION WHEN duplicate_object THEN null; END $$;
ALTER TYPE app_role ADD VALUE IF NOT EXISTS 'subject_coordinator';
ALTER TYPE app_role ADD VALUE IF NOT EXISTS 'it_department';
DO $$ BEGIN CREATE TYPE student_status_enum AS ENUM ('Active', 'Inactive', 'Transferred', 'Graduated'); EXCEPTION WHEN duplicate_object THEN null; END $$;
DO $$ BEGIN CREATE TYPE attendance_status_enum AS ENUM ('Present', 'Absent', 'Late', 'Leave', 'Half Day'); EXCEPTION WHEN duplicate_object THEN null; END $$;
DO $$ BEGIN CREATE TYPE tristate_enum AS ENUM ('Yes', 'No', 'Not Applicable'); EXCEPTION WHEN duplicate_object THEN null; END $$;
DO $$ BEGIN CREATE TYPE hygiene_status_enum AS ENUM ('Satisfactory', 'Needs Improvement', 'Not Applicable'); EXCEPTION WHEN duplicate_object THEN null; END $$;

-- 3. PROFILES / USERS TABLE
CREATE TABLE IF NOT EXISTS public.profiles (
  id TEXT PRIMARY KEY DEFAULT uuid_generate_v4()::text,
  name TEXT NOT NULL,
  email TEXT UNIQUE NOT NULL,
  role app_role NOT NULL DEFAULT 'general_user',
  password TEXT,
  phone TEXT,
  designation TEXT NOT NULL,
  is_approved BOOLEAN DEFAULT TRUE,
  is_active BOOLEAN DEFAULT TRUE,
  assigned_classes JSONB DEFAULT '[]'::jsonb,
  assigned_subjects JSONB DEFAULT '[]'::jsonb,
  selected_subject_names JSONB DEFAULT '[]'::jsonb,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- Seed Primary Administrator Account (UUID & TEXT compatible)
INSERT INTO public.profiles (id, name, email, role, password, designation, is_approved, is_active)
VALUES ('00000000-0000-4000-8000-000000000001', 'Zohaib (Administrator)', 'zohaib.aim@gmail.com', 'admin', 'Malik@456', 'Super Administrator & School Head', TRUE, TRUE)
ON CONFLICT (email) DO UPDATE SET password = 'Malik@456', is_approved = TRUE, is_active = TRUE;

-- 4. CLASSES & SECTIONS
CREATE TABLE IF NOT EXISTS public.classes (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  category TEXT NOT NULL CHECK (category IN ('Regular', 'O Level')),
  sections JSONB NOT NULL DEFAULT '["A", "B", "C", "D"]'::jsonb,
  is_active BOOLEAN DEFAULT TRUE,
  display_order INT DEFAULT 1
);

-- 5. SUBJECTS
CREATE TABLE IF NOT EXISTS public.subjects (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  code TEXT NOT NULL UNIQUE,
  class_ids JSONB DEFAULT '[]'::jsonb
);

-- 6. STUDENTS TABLE
CREATE TABLE IF NOT EXISTS public.students (
  id TEXT PRIMARY KEY,
  admission_no TEXT NOT NULL UNIQUE,
  roll_no TEXT NOT NULL,
  name TEXT NOT NULL,
  father_name TEXT NOT NULL,
  mother_name TEXT,
  guardian_name TEXT,
  dob DATE NOT NULL,
  gender TEXT NOT NULL,
  admission_date DATE NOT NULL,
  academic_year TEXT NOT NULL,
  class_id TEXT REFERENCES public.classes(id),
  section_id TEXT NOT NULL,
  class_name TEXT NOT NULL,
  section_name TEXT NOT NULL,
  previous_school TEXT,
  parent_contact TEXT NOT NULL,
  alternative_contact TEXT,
  emergency_contact TEXT,
  address TEXT NOT NULL,
  medical_info TEXT,
  special_educational_needs TEXT,
  remarks TEXT,
  status student_status_enum DEFAULT 'Active',
  photo_url TEXT,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- 7. ATTENDANCE TABLE
CREATE TABLE IF NOT EXISTS public.attendance (
  id TEXT PRIMARY KEY,
  student_id TEXT REFERENCES public.students(id) ON DELETE CASCADE,
  student_name TEXT NOT NULL,
  roll_no TEXT NOT NULL,
  class_id TEXT NOT NULL,
  section_id TEXT NOT NULL,
  date DATE NOT NULL,
  status attendance_status_enum NOT NULL DEFAULT 'Present',
  arrival_time TEXT,
  late_duration_minutes INT,
  reason TEXT,
  remarks TEXT,
  is_verified BOOLEAN DEFAULT FALSE,
  verified_by TEXT,
  recorded_by TEXT NOT NULL,
  updated_at TIMESTAMPTZ DEFAULT NOW(),
  UNIQUE (student_id, date)
);

-- 8. DAILY SUBJECT MONITORING (BOOKS, NOTEBOOKS, WORK)
CREATE TABLE IF NOT EXISTS public.daily_monitoring (
  id TEXT PRIMARY KEY,
  date DATE NOT NULL,
  student_id TEXT REFERENCES public.students(id) ON DELETE CASCADE,
  student_name TEXT NOT NULL,
  roll_no TEXT NOT NULL,
  class_id TEXT NOT NULL,
  section_id TEXT NOT NULL,
  subject_name TEXT NOT NULL,
  teacher_id TEXT NOT NULL,
  teacher_name TEXT NOT NULL,
  textbook_brought tristate_enum DEFAULT 'Yes',
  notebook_brought tristate_enum DEFAULT 'Yes',
  homework_completed tristate_enum DEFAULT 'Yes',
  classwork_completed tristate_enum DEFAULT 'Yes',
  assignment_completed tristate_enum DEFAULT 'Not Applicable',
  required_material_brought tristate_enum DEFAULT 'Yes',
  remarks TEXT,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

-- 9. STUDENT COMPLAINTS & DISCIPLINE
CREATE TABLE IF NOT EXISTS public.complaints (
  id TEXT PRIMARY KEY,
  student_id TEXT REFERENCES public.students(id) ON DELETE CASCADE,
  student_name TEXT NOT NULL,
  roll_no TEXT NOT NULL,
  class_id TEXT NOT NULL,
  section_id TEXT NOT NULL,
  date DATE NOT NULL,
  reporting_teacher_id TEXT NOT NULL,
  reporting_teacher_name TEXT NOT NULL,
  subject TEXT,
  category TEXT NOT NULL,
  description TEXT NOT NULL,
  supporting_doc_url TEXT,
  action_taken TEXT,
  follow_up_remarks TEXT,
  principal_remarks TEXT,
  follow_up_date DATE,
  status TEXT DEFAULT 'Pending',
  parent_contacted BOOLEAN DEFAULT FALSE,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- 10. EXAMINATIONS
CREATE TABLE IF NOT EXISTS public.examinations (
  id TEXT PRIMARY KEY,
  academic_year TEXT NOT NULL,
  class_id TEXT NOT NULL,
  section_id TEXT NOT NULL,
  name TEXT NOT NULL,
  category TEXT NOT NULL,
  date DATE NOT NULL,
  passing_percentage INT DEFAULT 60,
  total_exam_marks INT DEFAULT 0,
  created_by TEXT,
  subjects JSONB NOT NULL DEFAULT '[]'::jsonb,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

ALTER TABLE public.examinations ADD COLUMN IF NOT EXISTS passing_percentage INT DEFAULT 60;
ALTER TABLE public.examinations ADD COLUMN IF NOT EXISTS total_exam_marks INT DEFAULT 0;
ALTER TABLE public.examinations ADD COLUMN IF NOT EXISTS created_by TEXT;

-- 11. STUDENT MARKS (ON DELETE SET NULL preserves marks if exam is deleted by mistake)
CREATE TABLE IF NOT EXISTS public.student_marks (
  id TEXT PRIMARY KEY,
  examination_id TEXT REFERENCES public.examinations(id) ON DELETE SET NULL,
  exam_name TEXT,
  exam_category TEXT,
  student_id TEXT REFERENCES public.students(id) ON DELETE CASCADE,
  student_name TEXT NOT NULL,
  roll_no TEXT NOT NULL,
  class_id TEXT NOT NULL,
  section_id TEXT NOT NULL,
  subject_name TEXT NOT NULL,
  total_marks NUMERIC NOT NULL,
  obtained_marks NUMERIC,
  percentage NUMERIC,
  grade TEXT,
  remarks TEXT,
  teacher_id TEXT,
  teacher_name TEXT,
  date DATE NOT NULL,
  edit_history JSONB DEFAULT '[]'::jsonb,
  UNIQUE (examination_id, student_id, subject_name)
);

ALTER TABLE public.student_marks ADD COLUMN IF NOT EXISTS exam_name TEXT;
ALTER TABLE public.student_marks ADD COLUMN IF NOT EXISTS exam_category TEXT;

-- 12. PARENT MEETINGS & COMMUNICATION
CREATE TABLE IF NOT EXISTS public.parent_meetings (
  id TEXT PRIMARY KEY,
  student_id TEXT REFERENCES public.students(id) ON DELETE CASCADE,
  student_name TEXT NOT NULL,
  roll_no TEXT NOT NULL,
  class_name TEXT NOT NULL,
  section_name TEXT NOT NULL,
  parent_name TEXT NOT NULL,
  contact_number TEXT NOT NULL,
  meeting_date DATE NOT NULL,
  meeting_reason TEXT NOT NULL,
  related_alert_id TEXT,
  teacher_attending TEXT NOT NULL,
  principal_remarks TEXT,
  parent_feedback TEXT,
  agreed_action_plan TEXT,
  follow_up_date DATE,
  meeting_status TEXT DEFAULT 'Scheduled',
  created_at TIMESTAMPTZ DEFAULT NOW()
);

-- 13. HEALTH & HYGIENE, UNIFORM, OBSERVATIONS & SETTINGS
CREATE TABLE IF NOT EXISTS public.health_records (
  id TEXT PRIMARY KEY,
  student_id TEXT REFERENCES public.students(id) ON DELETE CASCADE,
  date DATE NOT NULL,
  nails_trimmed hygiene_status_enum DEFAULT 'Satisfactory',
  hair_maintained hygiene_status_enum DEFAULT 'Satisfactory',
  haircut_standard hygiene_status_enum DEFAULT 'Satisfactory',
  personal_cleanliness hygiene_status_enum DEFAULT 'Satisfactory',
  general_hygiene hygiene_status_enum DEFAULT 'Satisfactory',
  remarks TEXT,
  teacher_name TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS public.uniform_records (
  id TEXT PRIMARY KEY,
  student_id TEXT REFERENCES public.students(id) ON DELETE CASCADE,
  date DATE NOT NULL,
  proper_uniform hygiene_status_enum DEFAULT 'Satisfactory',
  clean_uniform hygiene_status_enum DEFAULT 'Satisfactory',
  proper_shoes hygiene_status_enum DEFAULT 'Satisfactory',
  proper_socks hygiene_status_enum DEFAULT 'Satisfactory',
  school_belt hygiene_status_enum DEFAULT 'Satisfactory',
  school_tie hygiene_status_enum DEFAULT 'Satisfactory',
  school_badge hygiene_status_enum DEFAULT 'Satisfactory',
  overall_appearance hygiene_status_enum DEFAULT 'Satisfactory',
  remarks TEXT,
  teacher_name TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS public.teacher_observations (
  id TEXT PRIMARY KEY,
  student_id TEXT REFERENCES public.students(id) ON DELETE CASCADE,
  student_name TEXT NOT NULL,
  date DATE NOT NULL,
  teacher_name TEXT NOT NULL,
  positive_remarks TEXT DEFAULT '',
  improvement_suggestions TEXT DEFAULT '',
  teacher_observations TEXT DEFAULT '',
  recommended_action TEXT DEFAULT '',
  category TEXT DEFAULT 'General'
);

CREATE TABLE IF NOT EXISTS public.system_settings (
  id TEXT PRIMARY KEY,
  data JSONB NOT NULL,
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- 14. ROW LEVEL SECURITY (RLS) POLICIES FOR ALL TABLES
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.classes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.subjects ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.students ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.attendance ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.daily_monitoring ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.complaints ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.examinations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.student_marks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.parent_meetings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.health_records ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.uniform_records ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.teacher_observations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.system_settings ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Portal access profiles" ON public.profiles;
DROP POLICY IF EXISTS "Portal access classes" ON public.classes;
DROP POLICY IF EXISTS "Portal access subjects" ON public.subjects;
DROP POLICY IF EXISTS "Portal access students" ON public.students;
DROP POLICY IF EXISTS "Portal access attendance" ON public.attendance;
DROP POLICY IF EXISTS "Portal access daily_monitoring" ON public.daily_monitoring;
DROP POLICY IF EXISTS "Portal access complaints" ON public.complaints;
DROP POLICY IF EXISTS "Portal access examinations" ON public.examinations;
DROP POLICY IF EXISTS "Portal access student_marks" ON public.student_marks;
DROP POLICY IF EXISTS "Portal access parent_meetings" ON public.parent_meetings;
DROP POLICY IF EXISTS "Portal access health_records" ON public.health_records;
DROP POLICY IF EXISTS "Portal access uniform_records" ON public.uniform_records;
DROP POLICY IF EXISTS "Portal access teacher_observations" ON public.teacher_observations;
DROP POLICY IF EXISTS "Portal access system_settings" ON public.system_settings;

CREATE POLICY "Portal access profiles" ON public.profiles FOR ALL USING (true) WITH CHECK (true);
CREATE POLICY "Portal access classes" ON public.classes FOR ALL USING (true) WITH CHECK (true);
CREATE POLICY "Portal access subjects" ON public.subjects FOR ALL USING (true) WITH CHECK (true);
CREATE POLICY "Portal access students" ON public.students FOR ALL USING (true) WITH CHECK (true);
CREATE POLICY "Portal access attendance" ON public.attendance FOR ALL USING (true) WITH CHECK (true);
CREATE POLICY "Portal access daily_monitoring" ON public.daily_monitoring FOR ALL USING (true) WITH CHECK (true);
CREATE POLICY "Portal access complaints" ON public.complaints FOR ALL USING (true) WITH CHECK (true);
CREATE POLICY "Portal access examinations" ON public.examinations FOR ALL USING (true) WITH CHECK (true);
CREATE POLICY "Portal access student_marks" ON public.student_marks FOR ALL USING (true) WITH CHECK (true);
CREATE POLICY "Portal access parent_meetings" ON public.parent_meetings FOR ALL USING (true) WITH CHECK (true);
CREATE POLICY "Portal access health_records" ON public.health_records FOR ALL USING (true) WITH CHECK (true);
CREATE POLICY "Portal access uniform_records" ON public.uniform_records FOR ALL USING (true) WITH CHECK (true);
CREATE POLICY "Portal access teacher_observations" ON public.teacher_observations FOR ALL USING (true) WITH CHECK (true);
CREATE POLICY "Portal access system_settings" ON public.system_settings FOR ALL USING (true) WITH CHECK (true);

-- 15. ENABLE REALTIME LIVE BROADCAST ACROSS ALL OPEN DEVICES
DO $$
DECLARE
  tbl TEXT;
  tbls TEXT[] := ARRAY['profiles','classes','subjects','students','attendance','daily_monitoring','complaints','examinations','student_marks','parent_meetings','health_records','uniform_records','teacher_observations','system_settings'];
BEGIN
  FOREACH tbl IN ARRAY tbls LOOP
    BEGIN
      EXECUTE format('ALTER PUBLICATION supabase_realtime ADD TABLE public.%I', tbl);
    EXCEPTION WHEN duplicate_object THEN NULL;
    END;
  END LOOP;
END $$;

-- 16. AUTOMATIC LOW MARKS ALERT VIEW
DROP VIEW IF EXISTS public.students_requiring_attention;
CREATE VIEW public.students_requiring_attention AS
SELECT
  s.id AS student_id,
  s.name,
  s.roll_no,
  s.class_name,
  s.section_name,
  s.parent_contact,
  sm.subject_name,
  sm.percentage,
  'RED' AS severity,
  'Low Marks (<60%)' AS alert_category
FROM public.student_marks sm
JOIN public.students s ON s.id = sm.student_id
WHERE sm.percentage < 60;
`;
  }
}
