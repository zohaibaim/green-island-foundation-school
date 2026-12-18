import React, { useState, useMemo } from 'react';
import { useAuth } from '../../context/AuthContext';
import { ClassGrade, ExamSubjectGroup, Student } from '../../types';
import {
  Users,
  CheckSquare,
  Square,
  Download,
  FileSpreadsheet,
  Search,
  Trash2,
  CheckCircle2,
  Layers,
  RotateCcw,
  X,
} from 'lucide-react';
import { isElectiveClassName } from '../../utils/examExcelUtils';

interface StudentSubjectGroupsPanelProps {
  classes: ClassGrade[];
  students: Student[];
  availableSubjects: { subjectName: string; totalMarks: number }[];
  allowedClassIds?: string[]; // If locked to specific exam/selected classes
  initialClassId: string;
  initialSectionId: string; // 'ALL' or 'B' or 'D' etc.
  studentSubjectMap: Record<string, string[]>;
  subjectGroups: ExamSubjectGroup[];
  examTitle?: string;
  onSaveMapping: (
    nextMap: Record<string, string[]>,
    nextGroups: ExamSubjectGroup[],
    saveToProfiles: boolean,
    affectedStudentIds: string[],
    assignedGroupName: string,
    assignedSubjects: string[] | null
  ) => void;
  onExportGroupTemplate?: (group: ExamSubjectGroup | undefined, classId: string, sectionScope: string) => void;
  onExportSectionSmartTemplate?: (classId: string, sectionScope: string) => void;
  onClose?: () => void;
}

const PRESET_GROUPS = [
  'Science - Biology',
  'Science - Computer',
  'Commerce / Economics',
  'Arts / Humanities',
];

export const StudentSubjectGroupsPanel: React.FC<StudentSubjectGroupsPanelProps> = ({
  classes,
  students,
  availableSubjects,
  allowedClassIds,
  initialClassId,
  initialSectionId,
  studentSubjectMap,
  subjectGroups,
  examTitle,
  onSaveMapping,
  onExportGroupTemplate,
  onExportSectionSmartTemplate,
  onClose,
}) => {
  const { canAccessAdminSettings } = useAuth();
  const isAdmin = canAccessAdminSettings();

  const selectableClasses = useMemo(() => {
    if (!allowedClassIds || allowedClassIds.length === 0) return classes;
    const filtered = classes.filter((c) => allowedClassIds.includes(c.id));
    return filtered.length > 0 ? filtered : classes;
  }, [classes, allowedClassIds]);

  const [filterClassId, setFilterClassId] = useState<string>(() => {
    if (selectableClasses.some((c) => c.id === initialClassId)) return initialClassId;
    const electiveCls = selectableClasses.find((c) => isElectiveClassName(c.name));
    return electiveCls?.id || selectableClasses[0]?.id || '';
  });

  const [filterSectionId, setFilterSectionId] = useState<string>(initialSectionId || 'ALL');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [groupViewFilter, setGroupViewFilter] = useState<string>('ALL'); // 'ALL' | 'UNASSIGNED' | groupId

  const [selectedStudentIds, setSelectedStudentIds] = useState<string[]>([]);
  const [groupNameInput, setGroupNameInput] = useState<string>('Science - Biology');
  const [checkedSubjects, setCheckedSubjects] = useState<string[]>(() =>
    availableSubjects.map((s) => s.subjectName)
  );
  const [saveToProfiles, setSaveToProfiles] = useState<boolean>(true);
  const [statusNotice, setStatusNotice] = useState<string>('');

  const activeClass = selectableClasses.find((c) => c.id === filterClassId) || selectableClasses[0];
  const availableSections = activeClass?.sections || ['A', 'B', 'C', 'D'];

  // Quick-jump chips specifically for IX-B, IX-D, X-B, X-D when those classes are in selectableClasses
  const priorityShortcuts = useMemo(() => {
    const list: { label: string; classId: string; sectionId: string }[] = [];
    selectableClasses.forEach((cls) => {
      if (!isElectiveClassName(cls.name)) return;
      ['B', 'D'].forEach((sec) => {
        if (cls.sections.includes(sec)) {
          list.push({
            label: `${cls.name.replace(/^Class\s+/i, '')}-${sec}`,
            classId: cls.id,
            sectionId: sec,
          });
        }
      });
    });
    return list;
  }, [selectableClasses]);

  const scopedStudents = useMemo(() => {
    return students
      .filter((s) => {
        if (s.status !== 'Active') return false;
        if (filterClassId && s.classId !== filterClassId) return false;
        if (filterSectionId !== 'ALL' && s.sectionId !== filterSectionId) return false;
        return true;
      })
      .sort((a, b) => {
        if (a.sectionId !== b.sectionId) return a.sectionId.localeCompare(b.sectionId);
        return a.rollNo.localeCompare(b.rollNo, undefined, { numeric: true });
      });
  }, [students, filterClassId, filterSectionId]);

  const getStudentEffectiveSubjects = (std: Student): { subjects: string[]; isCustom: boolean; groupLabel: string } => {
    const explicit = studentSubjectMap[std.id];
    const grp = subjectGroups.find((g) => g.studentIds.includes(std.id));
    if (Array.isArray(explicit)) {
      return {
        subjects: explicit,
        isCustom: true,
        groupLabel: grp?.name || std.subjectGroupName || 'Custom Subjects',
      };
    }
    if (Array.isArray(std.enrolledSubjects) && std.enrolledSubjects.length > 0) {
      const availSet = new Set(availableSubjects.map((a) => a.subjectName.toLowerCase()));
      const matching = std.enrolledSubjects.filter((sn) => availSet.has(sn.toLowerCase()));
      if (matching.length > 0) {
        return {
          subjects: matching,
          isCustom: true,
          groupLabel: grp?.name || std.subjectGroupName || 'Profile Subjects',
        };
      }
    }
    return {
      subjects: availableSubjects.map((s) => s.subjectName),
      isCustom: false,
      groupLabel: 'Default (All Subjects)',
    };
  };

  const visibleStudents = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return scopedStudents.filter((s) => {
      if (q) {
        const match =
          s.name.toLowerCase().includes(q) ||
          s.rollNo.toLowerCase().includes(q) ||
          s.admissionNo.toLowerCase().includes(q) ||
          s.fatherName.toLowerCase().includes(q);
        if (!match) return false;
      }
      if (groupViewFilter === 'UNASSIGNED') {
        const info = getStudentEffectiveSubjects(s);
        return !info.isCustom;
      }
      if (groupViewFilter !== 'ALL') {
        const grp = subjectGroups.find((g) => g.id === groupViewFilter);
        return grp ? grp.studentIds.includes(s.id) : true;
      }
      return true;
    });
  }, [scopedStudents, searchQuery, groupViewFilter, subjectGroups, studentSubjectMap, availableSubjects]);

  const scopedGroups = useMemo(() => {
    const scopedIdSet = new Set(scopedStudents.map((s) => s.id));
    return subjectGroups
      .map((g) => ({
        ...g,
        scopedCount: g.studentIds.filter((id) => scopedIdSet.has(id)).length,
      }))
      .filter((g) => g.scopedCount > 0 || g.studentIds.length === 0);
  }, [subjectGroups, scopedStudents]);

  const selectedMaxTotal = useMemo(() => {
    const set = new Set(checkedSubjects.map((s) => s.toLowerCase()));
    return availableSubjects
      .filter((a) => set.has(a.subjectName.toLowerCase()))
      .reduce((sum, a) => sum + (Number(a.totalMarks) || 0), 0);
  }, [checkedSubjects, availableSubjects]);

  const toggleStudent = (id: string) => {
    setSelectedStudentIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  const selectAllVisible = () => {
    const visIds = visibleStudents.map((s) => s.id);
    setSelectedStudentIds((prev) => Array.from(new Set([...prev, ...visIds])));
  };

  const selectUnassignedVisible = () => {
    const unassigned = visibleStudents
      .filter((s) => !getStudentEffectiveSubjects(s).isCustom)
      .map((s) => s.id);
    setSelectedStudentIds(unassigned);
  };

  const toggleSubject = (subjName: string) => {
    setCheckedSubjects((prev) =>
      prev.includes(subjName) ? prev.filter((x) => x !== subjName) : [...prev, subjName]
    );
  };

  const handleAssignToSelected = () => {
    if (selectedStudentIds.length === 0) return;
    if (checkedSubjects.length === 0) {
      setStatusNotice('Please tick at least 1 subject to assign to the selected students.');
      return;
    }

    const cleanGroupName = groupNameInput.trim() || 'Custom Group';
    const nextMap: Record<string, string[]> = { ...studentSubjectMap };
    selectedStudentIds.forEach((sid) => {
      nextMap[sid] = [...checkedSubjects];
    });

    const selectedSet = new Set(selectedStudentIds);
    // Remove newly assigned students from previous groups so membership stays clean
    const cleanedGroups: ExamSubjectGroup[] = subjectGroups
      .map((g) => ({
        ...g,
        studentIds: g.studentIds.filter((sid) => !selectedSet.has(sid)),
      }))
      .filter((g) => g.studentIds.length > 0);

    // Merge into existing group with same name (case-insensitive) OR create new
    const existingIdx = cleanedGroups.findIndex(
      (g) => g.name.trim().toLowerCase() === cleanGroupName.toLowerCase()
    );
    if (existingIdx !== -1) {
      cleanedGroups[existingIdx] = {
        ...cleanedGroups[existingIdx],
        subjectNames: [...checkedSubjects],
        studentIds: Array.from(new Set([...cleanedGroups[existingIdx].studentIds, ...selectedStudentIds])),
      };
    } else {
      cleanedGroups.push({
        id: 'grp-' + Date.now() + '-' + Math.random().toString(36).slice(2, 6),
        name: cleanGroupName,
        subjectNames: [...checkedSubjects],
        studentIds: [...selectedStudentIds],
      });
    }

    onSaveMapping(
      nextMap,
      cleanedGroups,
      saveToProfiles,
      selectedStudentIds,
      cleanGroupName,
      checkedSubjects
    );

    const count = selectedStudentIds.length;
    setSelectedStudentIds([]);
    setStatusNotice(
      `✓ Assigned ${checkedSubjects.length} subject(s) ("${cleanGroupName}") to ${count} student(s)! Now select the next batch or export Group-Wise Templates.`
    );
    setTimeout(() => setStatusNotice(''), 5500);
  };

  const handleResetCheckedStudents = () => {
    if (selectedStudentIds.length === 0) return;
    const selectedSet = new Set(selectedStudentIds);
    const nextMap: Record<string, string[]> = { ...studentSubjectMap };
    selectedStudentIds.forEach((sid) => {
      delete nextMap[sid];
    });
    const nextGroups = subjectGroups
      .map((g) => ({
        ...g,
        studentIds: g.studentIds.filter((sid) => !selectedSet.has(sid)),
      }))
      .filter((g) => g.studentIds.length > 0);

    onSaveMapping(nextMap, nextGroups, saveToProfiles, selectedStudentIds, '', null);
    setSelectedStudentIds([]);
    setStatusNotice(`✓ Reset ${selectedSet.size} student(s) back to default (All Exam Subjects).`);
    setTimeout(() => setStatusNotice(''), 4500);
  };

  const handleLoadGroupIntoEditor = (grp: ExamSubjectGroup) => {
    setGroupNameInput(grp.name);
    setCheckedSubjects(grp.subjectNames);
    const scopedIdSet = new Set(scopedStudents.map((s) => s.id));
    setSelectedStudentIds(grp.studentIds.filter((id) => scopedIdSet.has(id)));
  };

  const handleDeleteGroup = (grpId: string) => {
    if (!isAdmin) return;
    const grp = subjectGroups.find((g) => g.id === grpId);
    if (!grp) return;
    const nextMap = { ...studentSubjectMap };
    grp.studentIds.forEach((sid) => delete nextMap[sid]);
    const nextGroups = subjectGroups.filter((g) => g.id !== grpId);
    onSaveMapping(nextMap, nextGroups, saveToProfiles, grp.studentIds, '', null);
    if (groupViewFilter === grpId) setGroupViewFilter('ALL');
  };

  return (
    <div className="bg-white border-2 border-indigo-200 rounded-2xl p-4 sm:p-5 space-y-4 text-xs shadow-sm">
      {/* Header */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 border-b border-slate-100 pb-3">
        <div className="flex items-start gap-2.5">
          <span className="p-2 bg-indigo-100 text-indigo-800 rounded-xl shrink-0">
            <Layers className="w-5 h-5" />
          </span>
          <div>
            <h4 className="text-sm font-bold text-slate-900">
              Student-Wise & Group-Wise Subject Assignment {examTitle ? `— ${examTitle}` : ''}
            </h4>
            <p className="text-[11px] text-slate-500 mt-0.5">
              For mixed-subject classes (<strong>IX-B, IX-D, X-B, X-D</strong>): check multiple students at once, tick their subjects & Group Name, assign, then export <strong>Group-Wise</strong> or <strong>Smart Section</strong> Excel templates.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {onExportGroupTemplate && (
            <button
              type="button"
              onClick={() => onExportGroupTemplate(undefined, filterClassId, filterSectionId)}
              className="px-3 py-2 bg-indigo-700 hover:bg-indigo-800 text-white font-bold rounded-xl text-[11px] flex items-center gap-1.5 shadow-xs"
            >
              <FileSpreadsheet className="w-3.5 h-3.5" />
              <span>Export All Groups (.xlsx)</span>
            </button>
          )}
          {onExportSectionSmartTemplate && (
            <button
              type="button"
              onClick={() => onExportSectionSmartTemplate(filterClassId, filterSectionId)}
              className="px-3 py-2 bg-emerald-700 hover:bg-emerald-800 text-white font-bold rounded-xl text-[11px] flex items-center gap-1.5 shadow-xs"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Smart Section Template (.xlsx)</span>
            </button>
          )}
          {onClose && (
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 text-slate-400 hover:text-slate-700 hover:bg-slate-100 rounded-lg"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>
      </div>

      {/* Quick Priority Class-Section Chips (IX-B, IX-D, X-B, X-D) & Filters */}
      <div className="flex flex-wrap items-center gap-2 bg-slate-50 p-3 rounded-xl border border-slate-200">
        {priorityShortcuts.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5 mr-2">
            <span className="text-[10px] font-bold uppercase text-indigo-800">Quick Jump:</span>
            {priorityShortcuts.map((sc) => {
              const active = filterClassId === sc.classId && filterSectionId === sc.sectionId;
              return (
                <button
                  key={`${sc.classId}-${sc.sectionId}`}
                  type="button"
                  onClick={() => {
                    setFilterClassId(sc.classId);
                    setFilterSectionId(sc.sectionId);
                    setSelectedStudentIds([]);
                  }}
                  className={`px-2.5 py-1 rounded-lg font-bold text-[11px] border transition-colors ${
                    active
                      ? 'bg-indigo-700 text-white border-indigo-700'
                      : 'bg-white text-indigo-900 border-indigo-200 hover:bg-indigo-50'
                  }`}
                >
                  {sc.label}
                </button>
              );
            })}
          </div>
        )}

        <select
          value={filterClassId}
          onChange={(e) => {
            setFilterClassId(e.target.value);
            setSelectedStudentIds([]);
          }}
          className="p-1.5 px-2.5 rounded-lg border border-slate-300 bg-white font-semibold text-slate-800"
        >
          {selectableClasses.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </select>

        <select
          value={filterSectionId}
          onChange={(e) => {
            setFilterSectionId(e.target.value);
            setSelectedStudentIds([]);
          }}
          className="p-1.5 px-2.5 rounded-lg border border-slate-300 bg-white font-semibold text-slate-800"
        >
          <option value="ALL">All Sections</option>
          {availableSections.map((sec) => (
            <option key={sec} value={sec}>
              Section {sec}
            </option>
          ))}
        </select>

        <select
          value={groupViewFilter}
          onChange={(e) => setGroupViewFilter(e.target.value)}
          className="p-1.5 px-2.5 rounded-lg border border-slate-300 bg-white font-semibold text-slate-700"
        >
          <option value="ALL">Show: All Students ({scopedStudents.length})</option>
          <option value="UNASSIGNED">Show: Unassigned / Default Only</option>
          {scopedGroups.map((g) => (
            <option key={g.id} value={g.id}>
              Group: {g.name} ({g.scopedCount})
            </option>
          ))}
        </select>

        <div className="relative flex-1 min-w-[160px]">
          <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-2 pointer-events-none" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search student name, roll #, GR #..."
            className="w-full pl-8 pr-3 py-1.5 rounded-lg border border-slate-300 bg-white text-slate-800"
          />
        </div>
      </div>

      {/* Saved Subject Groups Strip */}
      {scopedGroups.length > 0 && (
        <div className="space-y-1.5">
          <div className="text-[10px] font-bold uppercase tracking-wide text-slate-500">
            Configured Subject Groups ({scopedGroups.length})
          </div>
          <div className="flex flex-wrap gap-2">
            {scopedGroups.map((grp) => (
              <div
                key={grp.id}
                className="flex items-center gap-2 px-3 py-1.5 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-950"
              >
                <div>
                  <span className="font-bold">{grp.name}</span>
                  <span className="text-[10px] text-emerald-700 ml-1.5">
                    ({grp.scopedCount} std • {grp.subjectNames.length} subj)
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => handleLoadGroupIntoEditor(grp)}
                  className="px-2 py-0.5 rounded bg-white border border-emerald-300 hover:bg-emerald-100 text-[10px] font-bold text-emerald-800"
                >
                  Edit
                </button>
                {onExportGroupTemplate && (
                  <button
                    type="button"
                    onClick={() => onExportGroupTemplate(grp, filterClassId, filterSectionId)}
                    title="Download Excel Template for this group only"
                    className="px-2 py-0.5 rounded bg-emerald-700 hover:bg-emerald-800 text-[10px] font-bold text-white flex items-center gap-1"
                  >
                    <Download className="w-3 h-3" />
                    <span>Template</span>
                  </button>
                )}
                {isAdmin && (
                  <button
                    type="button"
                    onClick={() => handleDeleteGroup(grp.id)}
                    title="Remove group (Admin Only)"
                    className="p-0.5 text-slate-400 hover:text-rose-600"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {statusNotice && (
        <div className="p-2.5 rounded-xl bg-emerald-50 border border-emerald-300 text-emerald-900 font-semibold flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
          <span>{statusNotice}</span>
        </div>
      )}

      {/* Two-Column Multi-Select Assignment Workspace */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        {/* Left: Multi-Select Students */}
        <div className="lg:col-span-7 border border-slate-200 rounded-xl overflow-hidden flex flex-col">
          <div className="p-3 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
            <div className="font-bold text-slate-800 flex items-center gap-1.5">
              <Users className="w-4 h-4 text-indigo-700" />
              <span>
                1. Multi-Select Students ({selectedStudentIds.length} Checked / {visibleStudents.length} Shown)
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={selectAllVisible}
                className="px-2 py-1 rounded bg-indigo-100 hover:bg-indigo-200 text-indigo-900 font-bold text-[10px]"
              >
                Select All ({visibleStudents.length})
              </button>
              <button
                type="button"
                onClick={selectUnassignedVisible}
                className="px-2 py-1 rounded bg-amber-100 hover:bg-amber-200 text-amber-900 font-bold text-[10px]"
              >
                Unassigned Only
              </button>
              {selectedStudentIds.length > 0 && (
                <button
                  type="button"
                  onClick={() => setSelectedStudentIds([])}
                  className="px-2 py-1 rounded bg-white border border-slate-300 text-slate-600 font-bold text-[10px]"
                >
                  Clear ({selectedStudentIds.length})
                </button>
              )}
            </div>
          </div>

          <div className="max-h-80 overflow-y-auto divide-y divide-slate-100">
            {visibleStudents.length === 0 ? (
              <div className="p-8 text-center text-slate-400">
                No active students found in {activeClass?.name}{' '}
                {filterSectionId === 'ALL' ? '(All Sections)' : `- Section ${filterSectionId}`}.
              </div>
            ) : (
              visibleStudents.map((std) => {
                const checked = selectedStudentIds.includes(std.id);
                const info = getStudentEffectiveSubjects(std);
                return (
                  <label
                    key={std.id}
                    onClick={() => toggleStudent(std.id)}
                    className={`flex items-start gap-2.5 p-2.5 cursor-pointer transition-colors ${
                      checked ? 'bg-indigo-50/70' : 'hover:bg-slate-50'
                    }`}
                  >
                    <span className="mt-0.5 text-indigo-700 shrink-0">
                      {checked ? (
                        <CheckSquare className="w-4 h-4 text-indigo-700" />
                      ) : (
                        <Square className="w-4 h-4 text-slate-400" />
                      )}
                    </span>
                    <div className="flex-1 min-w-0">
                      <div className="flex flex-wrap items-center justify-between gap-1">
                        <div className="font-bold text-slate-900 truncate">
                          <span className="font-mono text-slate-500 mr-1.5">#{std.rollNo}</span>
                          {std.name}
                          <span className="font-normal text-[10px] text-slate-400 ml-1.5">
                            ({std.admissionNo})
                          </span>
                        </div>
                        <span
                          className={`px-2 py-0.5 rounded text-[10px] font-bold shrink-0 ${
                            info.isCustom
                              ? 'bg-emerald-100 text-emerald-800'
                              : 'bg-slate-100 text-slate-500'
                          }`}
                        >
                          {std.className.replace(/^Class\s+/i, '')}-{std.sectionId} • {info.groupLabel}
                        </span>
                      </div>
                      <div className="flex flex-wrap gap-1 mt-1">
                        {info.subjects.map((sn) => (
                          <span
                            key={sn}
                            className={`px-1.5 py-0.5 rounded text-[9px] font-semibold ${
                              info.isCustom
                                ? 'bg-indigo-50 text-indigo-800 border border-indigo-100'
                                : 'bg-slate-100 text-slate-500'
                            }`}
                          >
                            {sn}
                          </span>
                        ))}
                      </div>
                    </div>
                  </label>
                );
              })
            )}
          </div>
        </div>

        {/* Right: Group Name & Multi-Select Subjects */}
        <div className="lg:col-span-5 border border-slate-200 rounded-xl p-3.5 bg-slate-50/50 flex flex-col justify-between gap-3">
          <div className="space-y-3">
            <div>
              <label className="block font-bold text-slate-700 mb-1">
                2. Subject Group Name (For Group-Wise Template)
              </label>
              <input
                type="text"
                value={groupNameInput}
                onChange={(e) => setGroupNameInput(e.target.value)}
                placeholder="e.g. Science - Biology, Computer Group..."
                className="w-full p-2 rounded-lg border border-slate-300 bg-white font-bold text-slate-900"
              />
              <div className="flex flex-wrap gap-1 mt-1.5">
                {PRESET_GROUPS.map((pg) => (
                  <button
                    key={pg}
                    type="button"
                    onClick={() => setGroupNameInput(pg)}
                    className={`px-2 py-0.5 rounded text-[10px] font-semibold border ${
                      groupNameInput === pg
                        ? 'bg-indigo-700 text-white border-indigo-700'
                        : 'bg-white text-slate-600 border-slate-200 hover:bg-indigo-50'
                    }`}
                  >
                    {pg}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <div className="flex items-center justify-between mb-1.5">
                <label className="font-bold text-slate-700">
                  3. Select Subjects ({checkedSubjects.length}/{availableSubjects.length})
                </label>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setCheckedSubjects(availableSubjects.map((s) => s.subjectName))}
                    className="text-[10px] font-bold text-indigo-700 hover:underline"
                  >
                    All
                  </button>
                  <span className="text-slate-300">|</span>
                  <button
                    type="button"
                    onClick={() => setCheckedSubjects([])}
                    className="text-[10px] font-bold text-slate-500 hover:underline"
                  >
                    Clear
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 max-h-48 overflow-y-auto p-1">
                {availableSubjects.map((paper) => {
                  const isTicked = checkedSubjects.includes(paper.subjectName);
                  return (
                    <button
                      key={paper.subjectName}
                      type="button"
                      onClick={() => toggleSubject(paper.subjectName)}
                      className={`p-2 rounded-lg border text-left flex items-center justify-between gap-1.5 transition-colors ${
                        isTicked
                          ? 'bg-emerald-700 text-white border-emerald-700 font-bold'
                          : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50 font-medium'
                      }`}
                    >
                      <span className="truncate flex items-center gap-1.5">
                        {isTicked ? (
                          <CheckSquare className="w-3.5 h-3.5 shrink-0" />
                        ) : (
                          <Square className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                        )}
                        <span className="truncate">{paper.subjectName}</span>
                      </span>
                      <span
                        className={`text-[10px] font-mono shrink-0 ${
                          isTicked ? 'text-emerald-100' : 'text-slate-400'
                        }`}
                      >
                        /{paper.totalMarks}
                      </span>
                    </button>
                  );
                })}
              </div>

              <div className="mt-2 text-[11px] font-semibold text-slate-600">
                Selected Subjects Grand Total:{' '}
                <strong className="text-emerald-800 font-mono">{selectedMaxTotal} Marks</strong>
              </div>
            </div>
          </div>

          <div className="space-y-2 pt-2 border-t border-slate-200">
            <label className="flex items-center gap-2 text-[11px] text-slate-600 cursor-pointer">
              <input
                type="checkbox"
                checked={saveToProfiles}
                onChange={(e) => setSaveToProfiles(e.target.checked)}
                className="rounded text-indigo-700"
              />
              <span>Remember these subjects on selected students&apos; profiles for future exams</span>
            </label>

            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                disabled={selectedStudentIds.length === 0 || checkedSubjects.length === 0}
                onClick={handleAssignToSelected}
                className="flex-1 px-4 py-2.5 bg-indigo-700 hover:bg-indigo-800 disabled:bg-slate-300 disabled:cursor-not-allowed text-white font-bold rounded-xl text-xs shadow-xs transition-colors"
              >
                Assign to {selectedStudentIds.length} Checked Student(s)
              </button>

              {selectedStudentIds.length > 0 && (
                <button
                  type="button"
                  onClick={handleResetCheckedStudents}
                  title="Reset checked students back to all exam subjects"
                  className="px-3 py-2.5 bg-white hover:bg-rose-50 text-slate-600 hover:text-rose-700 border border-slate-300 rounded-xl font-bold text-xs flex items-center gap-1"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>Reset</span>
                </button>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
