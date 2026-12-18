import React, { useState, useMemo, useEffect } from 'react';
import { StorageService } from '../../db/storage';
import { useAuth } from '../../context/AuthContext';
import { useCloudSync } from '../../hooks/useCloudSync';
import { Student, AlertSeverity } from '../../types';
import {
  Users,
  Search,
  Filter,
  Plus,
  Download,
  AlertTriangle,
  CheckCircle2,
  ExternalLink,
  ChevronRight,
  Phone,
  Trash2,
  Edit,
  Sparkles,
  Camera,
  Paperclip,
  Save,
  X,
} from 'lucide-react';
import * as XLSX from 'xlsx';
import { compressPassportPhoto } from '../../utils/imageUtils';
import { syncStudentsToSupabase } from '../../db/supabaseClient';
import { AdminPasswordConfirmModal } from '../common/AdminPasswordConfirmModal';

interface StudentListProps {
  onSelectStudent: (studentId: string) => void;
}

export const StudentList: React.FC<StudentListProps> = ({ onSelectStudent }) => {
  const { canEditStudentDetails, canManageUsers } = useAuth();
  const [students, setStudents] = useState<Student[]>(() => StorageService.getStudents());
  const [syncTick, setSyncTick] = useState(0);
  const classes = useMemo(() => StorageService.getClasses(), [syncTick]);

  useCloudSync(() => {
    setStudents(StorageService.getStudents());
    setSyncTick((t) => t + 1);
  });

  // Quick Navigation State (Section 7: Select Class → Select Section → Enter Roll Number → Open)
  const [quickClassId, setQuickClassId] = useState<string>('c9');
  const [quickSectionId, setQuickSectionId] = useState<string>('A');
  const [quickRollNo, setQuickRollNo] = useState<string>('');

  // Filters
  const [selectedClassFilter, setSelectedClassFilter] = useState<string>('ALL');
  const [selectedSectionFilter, setSelectedSectionFilter] = useState<string>('ALL');
  const [selectedAlertFilter, setSelectedAlertFilter] = useState<string>('ALL');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [showAllStudents, setShowAllStudents] = useState<boolean>(false);
  const STUDENT_LIST_LIMIT = 100;

  // Modal State for New Student
  const [isAddModalOpen, setIsAddModalOpen] = useState(false);
  const [newStudentData, setNewStudentData] = useState({
    name: '',
    admissionNo: '',
    rollNo: '',
    fatherName: '',
    motherName: '',
    dob: '2012-01-01',
    gender: 'Male' as 'Male' | 'Female',
    admissionDate: new Date().toISOString().split('T')[0],
    academicYear: '2026-2027',
    classId: 'c9',
    sectionId: 'A',
    parentContact: '',
    emergencyContact: '',
    address: 'Karachi',
    photoUrl: '',
    medicalInfo: '',
    remarks: '',
  });
  const [deleteTarget, setDeleteTarget] = useState<
    { mode: 'single'; id: string; name: string } | { mode: 'all' } | null
  >(null);
  const [isDeleting, setIsDeleting] = useState(false);
  const [statusNotice, setStatusNotice] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [uploadingPhotoIds, setUploadingPhotoIds] = useState<Record<string, boolean>>({});
  const [attachedPhotoNames, setAttachedPhotoNames] = useState<Record<string, string>>({});
  const [sessionSavedPhotoCount, setSessionSavedPhotoCount] = useState<number>(0);
  const [isSyncingPhotos, setIsSyncingPhotos] = useState<boolean>(false);

  const alertsMap = useMemo(() => StorageService.computeAllStudentAlerts(), [students]);

  // Handle Quick Navigation Open
  const handleQuickNavigate = (e: React.FormEvent) => {
    e.preventDefault();
    if (!quickRollNo.trim()) return;
    const selectedClass = classes.find((c) => c.id === quickClassId);
    const target = students.find(
      (s) =>
        s.classId === quickClassId &&
        s.sectionId === quickSectionId &&
        s.rollNo.padStart(2, '0') === quickRollNo.trim().padStart(2, '0')
    );
    if (target) {
      onSelectStudent(target.id);
    } else {
      setStatusNotice({
        type: 'error',
        text: `No student found with Roll #${quickRollNo} in ${selectedClass?.name || 'selected class'} Section ${quickSectionId}.`,
      });
      setTimeout(() => setStatusNotice(null), 4000);
    }
  };

  // Filtered Students
  const filteredStudents = useMemo(() => {
    return students.filter((s) => {
      if (selectedClassFilter !== 'ALL' && s.classId !== selectedClassFilter) return false;
      if (selectedSectionFilter !== 'ALL' && s.sectionId !== selectedSectionFilter) return false;

      const studentAlerts = alertsMap.get(s.id) || [];
      const hasRed = studentAlerts.some((a) => a.severity === 'RED');
      const hasOrange = studentAlerts.some((a) => a.severity === 'ORANGE');

      if (selectedAlertFilter === 'RED' && !hasRed) return false;
      if (selectedAlertFilter === 'ORANGE' && (!hasOrange || hasRed)) return false;
      if (selectedAlertFilter === 'GREEN' && (hasRed || hasOrange)) return false;

      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        const matches =
          s.name.toLowerCase().includes(q) ||
          s.rollNo.includes(q) ||
          s.admissionNo.toLowerCase().includes(q) ||
          s.fatherName.toLowerCase().includes(q) ||
          s.parentContact.includes(q);
        if (!matches) return false;
      }

      return true;
    });
  }, [students, selectedClassFilter, selectedSectionFilter, selectedAlertFilter, searchQuery, alertsMap]);

  useEffect(() => {
    setShowAllStudents(false);
  }, [selectedClassFilter, selectedSectionFilter, selectedAlertFilter, searchQuery]);

  const visibleStudents = useMemo(
    () => (showAllStudents ? filteredStudents : filteredStudents.slice(0, STUDENT_LIST_LIMIT)),
    [filteredStudents, showAllStudents]
  );

  // Export to Excel using SheetJS
  const handleExportExcel = () => {
    const exportData = filteredStudents.map((s) => {
      const studentAlerts = alertsMap.get(s.id) || [];
      const highestAlert = studentAlerts.some((a) => a.severity === 'RED')
        ? 'RED ALERT'
        : studentAlerts.some((a) => a.severity === 'ORANGE')
        ? 'ORANGE ALERT'
        : 'GREEN';

      return {
        'Admission No': s.admissionNo,
        'Roll No': s.rollNo,
        'Student Name': s.name,
        'Father Name': s.fatherName,
        'Class': s.className,
        'Section': s.sectionName,
        'Date of Birth': s.dob,
        'Gender': s.gender,
        'Parent Contact': s.parentContact,
        'Address': s.address,
        'Alert Status': highestAlert,
        'Active Alerts': studentAlerts.map((a) => a.title).join('; '),
      };
    });

    const worksheet = XLSX.utils.json_to_sheet(exportData);
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, worksheet, 'Students');
    XLSX.writeFile(workbook, `Green_Island_Students_${new Date().toISOString().split('T')[0]}.xlsx`);
  };

  // Add Student Handler
  const handleCreateStudent = (e: React.FormEvent) => {
    e.preventDefault();
    const selClass = classes.find((c) => c.id === newStudentData.classId);
    const created = StorageService.addStudent({
      ...newStudentData,
      photoUrl: newStudentData.photoUrl || undefined,
      className: selClass?.name || 'Class IX',
      sectionName: `Section ${newStudentData.sectionId}`,
      status: 'Active',
    });
    setStudents(StorageService.getStudents());
    setNewStudentData((prev) => ({
      ...prev,
      name: '',
      admissionNo: '',
      rollNo: '',
      fatherName: '',
      parentContact: '',
      photoUrl: '',
      medicalInfo: '',
      remarks: '',
    }));
    setIsAddModalOpen(false);
    onSelectStudent(created.id);
  };

  const handleNewStudentPhoto = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const compressed = await compressPassportPhoto(file);
      setNewStudentData((prev) => ({ ...prev, photoUrl: compressed }));
    } catch {
      // ignore invalid file
    }
  };

  // Inline Class-List Paperclip Photo Attach & Instant Save
  const handleRowPhotoAttach = async (student: Student, e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setUploadingPhotoIds((prev) => ({ ...prev, [student.id]: true }));
    try {
      const compressed = await compressPassportPhoto(file);
      const updated = StorageService.updateStudent(student.id, { photoUrl: compressed });
      if (updated) {
        setStudents(StorageService.getStudents());
        setAttachedPhotoNames((prev) => ({ ...prev, [student.id]: file.name }));
        setSessionSavedPhotoCount((c) => c + 1);
        setStatusNotice({
          type: 'success',
          text: `Passport photo attached & saved for ${student.name} (Roll #${student.rollNo}).`,
        });
        setTimeout(() => setStatusNotice(null), 3500);
      }
    } catch {
      setStatusNotice({
        type: 'error',
        text: `Could not attach "${file.name}". Please choose a valid JPG/PNG/WebP image.`,
      });
      setTimeout(() => setStatusNotice(null), 4000);
    } finally {
      setUploadingPhotoIds((prev) => ({ ...prev, [student.id]: false }));
    }
  };

  const handleRowPhotoRemove = (student: Student) => {
    if (!canManageUsers()) return;
    StorageService.updateStudent(student.id, { photoUrl: undefined });
    setStudents(StorageService.getStudents());
    setAttachedPhotoNames((prev) => {
      const next = { ...prev };
      delete next[student.id];
      return next;
    });
    setStatusNotice({
      type: 'success',
      text: `Photo removed for ${student.name}.`,
    });
    setTimeout(() => setStatusNotice(null), 3000);
  };

  const handleSaveAndSyncClassPhotos = async () => {
    if (filteredStudents.length === 0) return;
    setIsSyncingPhotos(true);
    try {
      await syncStudentsToSupabase(filteredStudents);
      const withPhotos = filteredStudents.filter((s) => Boolean(s.photoUrl)).length;
      setSessionSavedPhotoCount(0);
      setStatusNotice({
        type: 'success',
        text: `All class photos saved & synced to cloud (${withPhotos} of ${filteredStudents.length} students have passport photos).`,
      });
      setTimeout(() => setStatusNotice(null), 4500);
    } catch {
      setStatusNotice({
        type: 'error',
        text: 'Photos are saved locally, but cloud sync could not complete right now. Please check connection.',
      });
      setTimeout(() => setStatusNotice(null), 4500);
    } finally {
      setIsSyncingPhotos(false);
    }
  };

  // Delete Single Student (Admin Only — opens in-app confirmation modal)
  const handleDeleteStudent = (id: string, name: string) => {
    if (!canManageUsers()) return;
    setDeleteTarget({ mode: 'single', id, name });
  };

  const handleConfirmDeleteAction = async () => {
    if (!deleteTarget || !canManageUsers()) return;
    setIsDeleting(true);
    try {
      if (deleteTarget.mode === 'single') {
        StorageService.deleteStudent(deleteTarget.id);
        setStudents(StorageService.getStudents());
        setStatusNotice({
          type: 'success',
          text: `Student "${deleteTarget.name}" permanently deleted from portal and cloud.`,
        });
      } else {
        await StorageService.deleteAllStudents();
        setStudents(StorageService.getStudents());
        setStatusNotice({
          type: 'success',
          text: 'All student profiles and related records have been permanently deleted.',
        });
      }
      setTimeout(() => setStatusNotice(null), 4500);
    } finally {
      setIsDeleting(false);
      setDeleteTarget(null);
    }
  };

  return (
    <div className="space-y-6">
      {/* Quick Navigation Process (Section 7 requirement) */}
      <div className="bg-gradient-to-r from-emerald-800 to-teal-900 rounded-2xl p-4 sm:p-5 text-white shadow-md">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div>
            <span className="text-[10px] font-bold uppercase tracking-wider bg-emerald-700/80 px-2 py-0.5 rounded text-emerald-100">
              Quick Navigation Process
            </span>
            <h3 className="text-base sm:text-lg font-bold mt-1">
              Select Class → Select Section → Enter Roll No → Open Portfolio
            </h3>
            <p className="text-xs text-emerald-200 mt-0.5">
              Instantly jump directly to any student's complete 22-tab digital record.
            </p>
          </div>

          <form onSubmit={handleQuickNavigate} className="flex flex-wrap items-center gap-2 w-full md:w-auto">
            <select
              value={quickClassId}
              onChange={(e) => setQuickClassId(e.target.value)}
              className="flex-1 sm:flex-none px-3 py-2 rounded-xl bg-white text-slate-800 text-xs font-semibold focus:outline-none"
            >
              {classes.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>

            <select
              value={quickSectionId}
              onChange={(e) => setQuickSectionId(e.target.value)}
              className="flex-1 sm:flex-none px-3 py-2 rounded-xl bg-white text-slate-800 text-xs font-semibold focus:outline-none"
            >
              <option value="A">Section A</option>
              <option value="B">Section B</option>
              <option value="C">Section C</option>
              <option value="D">Section D</option>
            </select>

            <input
              type="text"
              placeholder="Roll # (e.g. 01)"
              value={quickRollNo}
              onChange={(e) => setQuickRollNo(e.target.value)}
              className="w-28 sm:w-28 px-3 py-2 rounded-xl bg-white text-slate-800 text-xs font-semibold placeholder:text-slate-400 focus:outline-none"
            />

            <button
              type="submit"
              className="w-full sm:w-auto px-4 py-2 bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold rounded-xl text-xs transition-colors shadow-xs text-center"
            >
              Open Profile →
            </button>
          </form>
        </div>
      </div>

      {/* Control Bar: Filters, Search, Export, Register */}
      <div className="bg-white p-4 rounded-2xl border border-slate-200/80 shadow-xs space-y-3">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
          {/* Search Input */}
          <div className="relative flex-1 max-w-md">
            <Search className="w-4 h-4 absolute left-3 top-2.5 text-slate-400" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search by student name, roll #, admission #, phone..."
              className="w-full pl-9 pr-4 py-2 text-xs rounded-xl border border-slate-200 focus:outline-none focus:ring-2 focus:ring-emerald-500 bg-slate-50 focus:bg-white transition-all"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              onClick={handleExportExcel}
              className="px-3.5 py-2 bg-white border border-slate-200 hover:border-emerald-500 text-slate-700 hover:text-emerald-700 rounded-xl text-xs font-semibold shadow-xs flex items-center gap-1.5 transition-colors"
            >
              <Download className="w-3.5 h-3.5 text-emerald-600" />
              <span>Export Excel ({filteredStudents.length})</span>
            </button>

            {canEditStudentDetails() && sessionSavedPhotoCount > 0 && (
              <button
                type="button"
                disabled={isSyncingPhotos}
                onClick={handleSaveAndSyncClassPhotos}
                className="px-3.5 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-bold shadow-xs flex items-center gap-1.5 transition-colors disabled:opacity-60"
              >
                <Save className="w-3.5 h-3.5" />
                <span>{isSyncingPhotos ? 'Saving Photos...' : `Save & Sync Photos (${sessionSavedPhotoCount})`}</span>
              </button>
            )}

            {canManageUsers() && students.length > 0 && (
              <button
                type="button"
                onClick={() => setDeleteTarget({ mode: 'all' })}
                className="px-3.5 py-2 bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 rounded-xl text-xs font-bold shadow-xs flex items-center gap-1.5 transition-colors"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Delete All Students ({students.length})</span>
              </button>
            )}

            {canEditStudentDetails() && (
              <button
                onClick={() => setIsAddModalOpen(true)}
                className="px-4 py-2 bg-emerald-700 hover:bg-emerald-800 text-white rounded-xl text-xs font-bold shadow-xs flex items-center gap-1.5 transition-colors"
              >
                <Plus className="w-4 h-4" />
                <span>Register Student</span>
              </button>
            )}
          </div>
        </div>

        {statusNotice && (
          <div
            className={`p-3 rounded-xl text-xs font-semibold flex items-center gap-2 ${
              statusNotice.type === 'success'
                ? 'bg-emerald-50 border border-emerald-200 text-emerald-900'
                : 'bg-rose-50 border border-rose-200 text-rose-900'
            }`}
          >
            {statusNotice.type === 'success' ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
            ) : (
              <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
            )}
            <span>{statusNotice.text}</span>
          </div>
        )}

        {/* Filter Pills */}
        <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-slate-100 text-xs">
          <span className="text-slate-400 text-[11px] font-semibold flex items-center gap-1">
            <Filter className="w-3 h-3" /> Filters:
          </span>

          <select
            value={selectedClassFilter}
            onChange={(e) => setSelectedClassFilter(e.target.value)}
            className="p-1.5 px-2.5 rounded-lg border border-slate-200 bg-slate-50 text-slate-700 font-medium text-xs"
          >
            <option value="ALL">All Classes</option>
            {classes.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>

          <select
            value={selectedSectionFilter}
            onChange={(e) => setSelectedSectionFilter(e.target.value)}
            className="p-1.5 px-2.5 rounded-lg border border-slate-200 bg-slate-50 text-slate-700 font-medium text-xs"
          >
            <option value="ALL">All Sections</option>
            <option value="A">Section A</option>
            <option value="B">Section B</option>
            <option value="C">Section C</option>
            <option value="D">Section D</option>
          </select>

          <select
            value={selectedAlertFilter}
            onChange={(e) => setSelectedAlertFilter(e.target.value)}
            className="p-1.5 px-2.5 rounded-lg border border-slate-200 bg-slate-50 text-slate-700 font-medium text-xs"
          >
            <option value="ALL">All Alert Statuses</option>
            <option value="RED">RED Alerts Only (&lt;60% or 3x Complaints)</option>
            <option value="ORANGE">ORANGE Alerts Only (Consecutive Absent / 3x Notebook)</option>
            <option value="GREEN">GREEN Only (Good Standing)</option>
          </select>

          <span className="ml-auto text-slate-400 text-[11px]">
            Showing <strong>{filteredStudents.length}</strong> of {students.length} students
          </span>
        </div>
      </div>

      {/* Students Table */}
      <div className="bg-white rounded-2xl border border-slate-200/80 shadow-xs overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 text-slate-600 border-b border-slate-200 uppercase font-semibold text-[11px]">
              <tr>
                <th className="py-3 px-4">Student Name & Roll No</th>
                <th className="py-3 px-3">Class & Section</th>
                <th className="py-3 px-3">Admission No</th>
                <th className="py-3 px-3">Father / Guardian</th>
                <th className="py-3 px-3">Parent Phone</th>
                <th className="py-3 px-3">Attach Photo</th>
                <th className="py-3 px-3">Alert Status</th>
                <th className="py-3 px-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filteredStudents.length === 0 ? (
                <tr>
                  <td colSpan={8} className="py-8 text-center text-slate-400 text-xs">
                    No students match the selected filters.
                  </td>
                </tr>
              ) : (
                visibleStudents.map((std) => {
                  const studentAlerts = alertsMap.get(std.id) || [];
                  const isRed = studentAlerts.some((a) => a.severity === 'RED');
                  const isOrange = studentAlerts.some((a) => a.severity === 'ORANGE');

                  return (
                    <tr
                      key={std.id}
                      className="hover:bg-slate-50/80 transition-colors group cursor-pointer"
                      onClick={() => onSelectStudent(std.id)}
                    >
                      <td className="py-3 px-4">
                        <div className="flex items-center space-x-3">
                          {std.photoUrl ? (
                            <img
                              src={std.photoUrl}
                              alt={std.name}
                              className="w-8 h-10 rounded-lg object-cover border border-slate-200 shrink-0 bg-white"
                            />
                          ) : (
                            <div className="w-8 h-10 rounded-lg bg-emerald-700 text-white flex items-center justify-center font-bold text-xs uppercase shrink-0">
                              {std.name.charAt(0)}
                            </div>
                          )}
                          <div>
                            <span className="font-bold text-slate-900 group-hover:text-emerald-700 transition-colors">
                              {std.name}
                            </span>
                            <div className="text-[11px] text-slate-400 font-normal">
                              Roll #{std.rollNo} • {std.gender}
                            </div>
                          </div>
                        </div>
                      </td>

                      <td className="py-3 px-3">
                        <span className="font-semibold text-slate-800">{std.className}</span>
                        <span className="text-slate-400 block text-[11px]">{std.sectionName}</span>
                      </td>

                      <td className="py-3 px-3 font-mono text-slate-600 font-medium">
                        {std.admissionNo}
                      </td>

                      <td className="py-3 px-3 text-slate-700">
                        {std.fatherName}
                      </td>

                      <td className="py-3 px-3 font-mono text-slate-700 text-[11px]">
                        <div className="flex items-center space-x-1">
                          <Phone className="w-3 h-3 text-slate-400" />
                          <span>{std.parentContact}</span>
                        </div>
                      </td>

                      <td className="py-3 px-3" onClick={(e) => e.stopPropagation()}>
                        {canEditStudentDetails(std) ? (
                          <div className="flex items-center gap-1">
                            <label
                              title={
                                std.photoUrl
                                  ? attachedPhotoNames[std.id]
                                    ? `Saved: ${attachedPhotoNames[std.id]} (Click to change)`
                                    : 'Passport photo saved (Click to change)'
                                  : 'Click to attach student passport photo'
                              }
                              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[11px] font-semibold border cursor-pointer transition-colors whitespace-nowrap ${
                                uploadingPhotoIds[std.id]
                                  ? 'bg-amber-50 border-amber-200 text-amber-800 cursor-wait'
                                  : std.photoUrl
                                  ? 'bg-emerald-50 hover:bg-emerald-100 border-emerald-200 text-emerald-800'
                                  : 'bg-slate-50 hover:bg-emerald-50 border-slate-300 hover:border-emerald-400 text-slate-700 hover:text-emerald-800'
                              }`}
                            >
                              <Paperclip className="w-3.5 h-3.5 shrink-0" />
                              <span className="max-w-[95px] truncate">
                                {uploadingPhotoIds[std.id]
                                  ? 'Saving...'
                                  : std.photoUrl
                                  ? attachedPhotoNames[std.id] || 'Saved ✓'
                                  : 'Attach Photo'}
                              </span>
                              <input
                                type="file"
                                accept="image/*"
                                disabled={Boolean(uploadingPhotoIds[std.id])}
                                onChange={(e) => handleRowPhotoAttach(std, e)}
                                className="hidden"
                              />
                            </label>
                            {canManageUsers() && std.photoUrl && !uploadingPhotoIds[std.id] && (
                              <button
                                type="button"
                                onClick={() => handleRowPhotoRemove(std)}
                                title="Remove attached photo (Admin Only)"
                                className="p-1 text-slate-400 hover:text-rose-600 rounded hover:bg-rose-50 transition-colors"
                              >
                                <X className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                        ) : (
                          <span className="inline-flex items-center gap-1 text-[11px] text-slate-400 font-medium">
                            <Paperclip className="w-3 h-3" />
                            <span>{std.photoUrl ? 'Attached' : 'No Photo'}</span>
                          </span>
                        )}
                      </td>

                      <td className="py-3 px-3">
                        {isRed ? (
                          <span className="inline-flex items-center px-2 py-0.5 rounded text-[10px] font-extrabold uppercase bg-rose-100 text-rose-800 border border-rose-300">
                            RED ALERT ({studentAlerts.length})
                          </span>
                        ) : isOrange ? (
                          <span className="inline-flex items-center px-2 py-0.5 rounded text-[10px] font-extrabold uppercase bg-amber-100 text-amber-800 border border-amber-300">
                            ORANGE ALERT ({studentAlerts.length})
                          </span>
                        ) : (
                          <span className="inline-flex items-center px-2 py-0.5 rounded text-[10px] font-bold uppercase bg-emerald-100 text-emerald-800">
                            GREEN PASS
                          </span>
                        )}
                      </td>

                      <td className="py-3 px-4 text-right" onClick={(e) => e.stopPropagation()}>
                        <div className="flex items-center justify-end space-x-1.5">
                          <button
                            onClick={() => onSelectStudent(std.id)}
                            className="px-2.5 py-1 text-xs font-semibold bg-emerald-50 hover:bg-emerald-100 text-emerald-800 rounded-lg transition-colors border border-emerald-200"
                          >
                            Open Portfolio →
                          </button>

                          {canManageUsers() && (
                            <button
                              onClick={() => handleDeleteStudent(std.id, std.name)}
                              title="Delete Student (Admin)"
                              className="p-1 text-slate-400 hover:text-rose-600 rounded"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
        {filteredStudents.length > STUDENT_LIST_LIMIT && (
          <div className="px-4 py-3 bg-slate-50 border-t border-slate-200 flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="text-slate-600">
              {showAllStudents
                ? `Displaying all ${filteredStudents.length} students.`
                : `Showing first ${STUDENT_LIST_LIMIT} of ${filteredStudents.length} students for fast scrolling. Use filters above or click Show All.`}
            </span>
            <button
              type="button"
              onClick={() => setShowAllStudents((prev) => !prev)}
              className="px-3.5 py-1.5 rounded-lg bg-emerald-50 hover:bg-emerald-100 text-emerald-800 font-bold border border-emerald-200 transition-colors"
            >
              {showAllStudents ? `Show First ${STUDENT_LIST_LIMIT}` : `Show All ${filteredStudents.length} Students`}
            </button>
          </div>
        )}
      </div>

      {/* Registration Modal */}
      {isAddModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-xs p-4">
          <div className="bg-white rounded-2xl shadow-2xl max-w-2xl w-full max-h-[90vh] overflow-y-auto p-6 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div>
                <h3 className="text-base font-bold text-slate-900">
                  Register New Student Portfolio
                </h3>
                <p className="text-xs text-slate-500">
                  GREEN ISLAND FOUNDATION SCHOOL • Academic Year 2026-2027
                </p>
              </div>
              <button
                onClick={() => setIsAddModalOpen(false)}
                className="text-slate-400 hover:text-slate-600 text-sm font-bold"
              >
                ✕
              </button>
            </div>

            <form onSubmit={handleCreateStudent} className="space-y-4 text-xs">
              {/* Passport-Size Student Photo Picker */}
              <div className="flex items-center gap-4 p-3 rounded-xl bg-slate-50 border border-slate-200">
                <div className="w-16 h-20 rounded-xl border-2 border-dashed border-slate-300 bg-white overflow-hidden flex items-center justify-center shrink-0">
                  {newStudentData.photoUrl ? (
                    <img
                      src={newStudentData.photoUrl}
                      alt="Passport preview"
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <Camera className="w-6 h-6 text-slate-300" />
                  )}
                </div>
                <div className="space-y-1.5">
                  <div className="font-bold text-slate-800">Student Passport-Size Photo (Optional)</div>
                  <p className="text-[11px] text-slate-500">
                    Automatically cropped to standard 4:5 passport portrait proportions. You can also add or change it later in the student profile.
                  </p>
                  <div className="flex items-center gap-2">
                    <label className="px-3 py-1.5 bg-emerald-700 hover:bg-emerald-800 text-white font-bold rounded-lg cursor-pointer inline-flex items-center gap-1.5">
                      <Camera className="w-3.5 h-3.5" />
                      <span>{newStudentData.photoUrl ? 'Change Photo' : 'Upload Photo'}</span>
                      <input
                        type="file"
                        accept="image/*"
                        onChange={handleNewStudentPhoto}
                        className="hidden"
                      />
                    </label>
                    {newStudentData.photoUrl && (
                      <button
                        type="button"
                        onClick={() => setNewStudentData((prev) => ({ ...prev, photoUrl: '' }))}
                        className="px-2.5 py-1.5 bg-white border border-slate-300 text-rose-600 font-semibold rounded-lg hover:bg-rose-50"
                      >
                        Remove
                      </button>
                    )}
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-slate-600 font-semibold mb-1">Student Full Name *</label>
                  <input
                    type="text"
                    required
                    value={newStudentData.name}
                    onChange={(e) => setNewStudentData({ ...newStudentData, name: e.target.value })}
                    placeholder="e.g. Danish Khan"
                    className="w-full p-2 rounded-lg border border-slate-300"
                  />
                </div>
                <div>
                  <label className="block text-slate-600 font-semibold mb-1">Admission Number *</label>
                  <input
                    type="text"
                    required
                    value={newStudentData.admissionNo}
                    onChange={(e) => setNewStudentData({ ...newStudentData, admissionNo: e.target.value })}
                    placeholder="e.g. GIFS-2026-0501"
                    className="w-full p-2 rounded-lg border border-slate-300 font-mono"
                  />
                </div>
                <div>
                  <label className="block text-slate-600 font-semibold mb-1">Class *</label>
                  <select
                    value={newStudentData.classId}
                    onChange={(e) => setNewStudentData({ ...newStudentData, classId: e.target.value })}
                    className="w-full p-2 rounded-lg border border-slate-300 font-medium"
                  >
                    {classes.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name} ({c.category})
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-slate-600 font-semibold mb-1">Section *</label>
                  <select
                    value={newStudentData.sectionId}
                    onChange={(e) => setNewStudentData({ ...newStudentData, sectionId: e.target.value })}
                    className="w-full p-2 rounded-lg border border-slate-300 font-medium"
                  >
                    <option value="A">Section A</option>
                    <option value="B">Section B</option>
                    <option value="C">Section C</option>
                    <option value="D">Section D</option>
                  </select>
                </div>
                <div>
                  <label className="block text-slate-600 font-semibold mb-1">Roll Number *</label>
                  <input
                    type="text"
                    required
                    value={newStudentData.rollNo}
                    onChange={(e) => setNewStudentData({ ...newStudentData, rollNo: e.target.value })}
                    placeholder="e.g. 12"
                    className="w-full p-2 rounded-lg border border-slate-300 font-mono"
                  />
                </div>
                <div>
                  <label className="block text-slate-600 font-semibold mb-1">Gender *</label>
                  <select
                    value={newStudentData.gender}
                    onChange={(e) => setNewStudentData({ ...newStudentData, gender: e.target.value as any })}
                    className="w-full p-2 rounded-lg border border-slate-300"
                  >
                    <option value="Male">Male</option>
                    <option value="Female">Female</option>
                  </select>
                </div>
                <div>
                  <label className="block text-slate-600 font-semibold mb-1">Date of Birth *</label>
                  <input
                    type="date"
                    required
                    value={newStudentData.dob}
                    onChange={(e) => setNewStudentData({ ...newStudentData, dob: e.target.value })}
                    className="w-full p-2 rounded-lg border border-slate-300"
                  />
                </div>
                <div>
                  <label className="block text-slate-600 font-semibold mb-1">Father's Name *</label>
                  <input
                    type="text"
                    required
                    value={newStudentData.fatherName}
                    onChange={(e) => setNewStudentData({ ...newStudentData, fatherName: e.target.value })}
                    placeholder="e.g. Mansoor Khan"
                    className="w-full p-2 rounded-lg border border-slate-300"
                  />
                </div>
                <div>
                  <label className="block text-slate-600 font-semibold mb-1">Parent Contact Number *</label>
                  <input
                    type="tel"
                    required
                    value={newStudentData.parentContact}
                    onChange={(e) => setNewStudentData({ ...newStudentData, parentContact: e.target.value })}
                    placeholder="0300-1234567"
                    className="w-full p-2 rounded-lg border border-slate-300 font-mono"
                  />
                </div>
                <div>
                  <label className="block text-slate-600 font-semibold mb-1">Residential Address *</label>
                  <input
                    type="text"
                    required
                    value={newStudentData.address}
                    onChange={(e) => setNewStudentData({ ...newStudentData, address: e.target.value })}
                    placeholder="e.g. Gulshan-e-Iqbal, Karachi"
                    className="w-full p-2 rounded-lg border border-slate-300"
                  />
                </div>
              </div>

              <div>
                <label className="block text-slate-600 font-semibold mb-1">Medical Care & Allergies</label>
                <input
                  type="text"
                  value={newStudentData.medicalInfo}
                  onChange={(e) => setNewStudentData({ ...newStudentData, medicalInfo: e.target.value })}
                  placeholder="Optional medical alert for school clinic..."
                  className="w-full p-2 rounded-lg border border-slate-300"
                />
              </div>

              <div className="flex items-center justify-end space-x-2 pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setIsAddModalOpen(false)}
                  className="px-4 py-2 bg-slate-100 text-slate-700 font-semibold rounded-xl"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 bg-emerald-700 hover:bg-emerald-800 text-white font-bold rounded-xl shadow-xs"
                >
                  Create Student Portfolio
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* 2-Step Admin Password + Yes/No Confirmation Modal */}
      <AdminPasswordConfirmModal
        isOpen={canManageUsers() && Boolean(deleteTarget)}
        title={
          deleteTarget?.mode === 'all'
            ? `Delete All ${students.length} Student Profiles?`
            : `Delete Student: ${deleteTarget?.name || ''}?`
        }
        description={
          deleteTarget?.mode === 'all'
            ? `This will permanently remove all ${students.length} students and their attendance, exam marks, monitoring, complaints, and meeting records from both this portal and Supabase cloud.`
            : `This will permanently delete "${deleteTarget?.name || ''}" and all associated records from this portal and Supabase cloud.`
        }
        subNote={
          deleteTarget?.mode === 'all'
            ? 'Classes, Subjects, Exams setup, and Teacher/Admin accounts will remain safe.'
            : undefined
        }
        confirmYesLabel={
          deleteTarget?.mode === 'all' ? 'Yes, Delete All Students' : 'Yes, Delete Student'
        }
        onConfirm={handleConfirmDeleteAction}
        onCancel={() => {
          if (!isDeleting) setDeleteTarget(null);
        }}
      />
    </div>
  );
};
