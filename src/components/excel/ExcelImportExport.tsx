import React, { useState, useMemo } from 'react';
import { StorageService } from '../../db/storage';
import { useAuth } from '../../context/AuthContext';
import { useCloudSync } from '../../hooks/useCloudSync';
import { PORTAL_STORAGE_KEYS } from '../../db/supabaseClient';
import { Student } from '../../types';
import {
  FileSpreadsheet,
  Upload,
  Download,
  CheckCircle2,
  AlertCircle,
  ArrowRight,
  Info,
  ImagePlus,
  Trash2,
  Plus,
  Table,
  Paperclip,
  X,
  GraduationCap,
  Save,
  AlertTriangle,
  Users,
} from 'lucide-react';
import * as XLSX from 'xlsx';
import { compressPassportPhoto, extractEmbeddedPhotosFromXlsx } from '../../utils/imageUtils';
import {
  exportExamSectionTemplateWorkbook,
  exportExamAllSectionsWorkbook,
  exportExamSelectedScopeWorkbook,
  parseMultipleExamMarksFiles,
  ParsedExamWorkbookResult,
  getMarkExactPercentage,
  normalizeSectionCode,
} from '../../utils/examExcelUtils';
import {
  parseStudentWorkbookRows,
  resolveStudentClassAndSection,
} from '../../utils/studentExcelUtils';

type StudentPayload = Omit<Student, 'id' | 'createdAt' | 'updatedAt'>;

const TEMPLATE_COLUMNS: { key: string; required: boolean; example: string }[] = [
  { key: 'Student Full Name', required: true, example: 'Danish Khan' },
  { key: 'Admission Number', required: true, example: 'GIFS-2026-0501' },
  { key: 'Class', required: true, example: 'Class IX' },
  { key: 'Section', required: true, example: 'A' },
  { key: 'Roll Number', required: true, example: '12' },
  { key: 'Gender', required: true, example: 'Male' },
  { key: 'Date of Birth', required: true, example: '2012-04-15' },
  { key: "Father's Name", required: true, example: 'Mansoor Khan' },
  { key: 'Parent Contact Number', required: true, example: '0300-1234567' },
  { key: 'Residential Address', required: true, example: 'Gulshan-e-Iqbal, Karachi' },
  { key: 'Medical Care & Allergies', required: false, example: 'None' },
  { key: 'Student Photo', required: false, example: 'Filename or attach via pin' },
];

export const ExcelImportExport: React.FC<{ onNavigateToStudent: (id: string) => void }> = ({
  onNavigateToStudent,
}) => {
  const { currentUser, currentRole, canEnterMarksForSubject, canBulkUploadExamMarks, canAccessAdminSettings } = useAuth();
  const isAdmin = canAccessAdminSettings();
  const [syncTick, setSyncTick] = useState(0);
  useCloudSync((keys) => {
    if (
      keys.length === 0 ||
      keys.some((k) =>
        [
          PORTAL_STORAGE_KEYS.CLASSES,
          PORTAL_STORAGE_KEYS.EXAMINATIONS,
          PORTAL_STORAGE_KEYS.STUDENTS,
          PORTAL_STORAGE_KEYS.MARKS,
        ].includes(k)
      )
    ) {
      setSyncTick((t) => t + 1);
    }
  });
  const classes = useMemo(() => StorageService.getClasses(), [syncTick]);
  const isItDepartment = currentRole === 'it_department';

  const [importMode, setImportMode] = useState<'students' | 'exam_marks'>(() =>
    currentRole === 'it_department' ? 'exam_marks' : 'students'
  );
  const effectiveImportMode: 'students' | 'exam_marks' = isItDepartment ? 'exam_marks' : importMode;

  // Exam Marks Bulk Import State (Multi-Class, Multi-Section & Multi-File)
  const [marksSelectedClassIds, setMarksSelectedClassIds] = useState<string[]>(() =>
    classes[0]?.id ? [classes[0].id] : ['c9']
  );
  const [marksSelectedSections, setMarksSelectedSections] = useState<string[]>(() =>
    classes[0]?.sections?.length ? [...classes[0].sections] : ['A', 'B', 'C', 'D']
  );
  const [marksExamKey, setMarksExamKey] = useState<string>('');
  const [marksExcelFileNames, setMarksExcelFileNames] = useState<string[]>([]);
  const [marksParseError, setMarksParseError] = useState<string>('');
  const [marksParseResult, setMarksParseResult] = useState<ParsedExamWorkbookResult | null>(null);
  const [marksImportSuccess, setMarksImportSuccess] = useState<string>('');
  const [isParsingMarks, setIsParsingMarks] = useState<boolean>(false);

  // Clean Uploaded Marks Modal State (Single or Multiple Classes)
  const [isCleanMarksModalOpen, setIsCleanMarksModalOpen] = useState<boolean>(false);
  const [cleanClassIds, setCleanClassIds] = useState<string[]>([]);
  const [cleanScopeMode, setCleanScopeMode] = useState<'selected_exam' | 'all_exams'>('all_exams');

  // Wizard Steps (1 through 3) for Student Registration
  const [step, setStep] = useState<number>(1);
  const [academicYear, setAcademicYear] = useState<string>('2026-2027');
  const [selectedClassId, setSelectedClassId] = useState<string>(classes[0]?.id || 'c9');
  const [selectedSectionId, setSelectedSectionId] = useState<string>(classes[0]?.sections[0] || 'A');

  const defaultSelectedClass = classes.find((c) => c.id === selectedClassId) || classes[0];

  const handleDefaultClassChange = (newClassId: string) => {
    setSelectedClassId(newClassId);
    const cls = classes.find((c) => c.id === newClassId);
    if (cls && cls.sections.length > 0 && !cls.sections.includes(selectedSectionId)) {
      setSelectedSectionId(cls.sections[0]);
    }
  };

  // Parsed Data & Validation
  const [fileName, setFileName] = useState<string>('');
  const [parseError, setParseError] = useState<string>('');
  const [rawRows, setRawRows] = useState<any[]>([]);
  const [validatedStudents, setValidatedStudents] = useState<{
    data: StudentPayload;
    isValid: boolean;
    errors: string[];
    isDuplicate: boolean;
  }[]>([]);
  const [importedStudents, setImportedStudents] = useState<Student[]>([]);
  const [photoHints, setPhotoHints] = useState<string[]>([]);
  const [photoFileNames, setPhotoFileNames] = useState<string[]>([]);
  const [isParsing, setIsParsing] = useState<boolean>(false);
  const [batchMatchNotice, setBatchMatchNotice] = useState<string>('');

  // Format cell values cleanly (including Excel Date objects)
  const formatExcelDate = (val: any, fallback: string): string => {
    if (val === undefined || val === null || val === '') return fallback;
    if (val instanceof Date && !isNaN(val.getTime())) {
      return val.toISOString().split('T')[0];
    }
    const str = String(val).trim();
    if (!str) return fallback;
    // Handle DD/MM/YYYY or DD-MM-YYYY
    const dmy = str.match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{4})$/);
    if (dmy) {
      const dd = dmy[1].padStart(2, '0');
      const mm = dmy[2].padStart(2, '0');
      const yyyy = dmy[3];
      return `${yyyy}-${mm}-${dd}`;
    }
    return str;
  };

  // Case-insensitive & alias-friendly column lookup (ignores *, _, :, ., /, whitespace)
  const getCell = (row: Record<string, any>, aliases: string[]): any => {
    const normKey = (s: string) =>
      s
        .trim()
        .toLowerCase()
        .replace(/['’]/g, '')
        .replace(/[\s_*:./-]+/g, ' ')
        .trim();
    const normalizedKeys = new Map<string, any>();
    Object.keys(row).forEach((k) => {
      if (k.startsWith('__')) return;
      const nk = normKey(k);
      if (nk && !normalizedKeys.has(nk)) {
        normalizedKeys.set(nk, row[k]);
      }
    });
    for (const alias of aliases) {
      const norm = normKey(alias);
      if (normalizedKeys.has(norm)) {
        const v = normalizedKeys.get(norm);
        if (v !== undefined && v !== null && String(v).trim() !== '') {
          return v;
        }
      }
    }
    return '';
  };

  // Re-evaluate validation across current student payloads
  const revalidateList = (payloads: StudentPayload[]) => {
    const dbStudents = StorageService.getStudents();
    const seenAdm = new Set<string>();
    const seenClassRoll = new Set<string>();

    const checked = payloads.map((payload) => {
      const errors: string[] = [];
      if (!payload.name.trim()) errors.push('Student Full Name required');
      if (!payload.fatherName.trim()) errors.push('Father Name required');
      if (!payload.rollNo.trim()) errors.push('Roll Number required');
      if (!payload.classId) {
        errors.push(
          payload.className && payload.className !== 'Unrecognized Class'
            ? `Unrecognized Class "${payload.className}" (select valid class)`
            : 'Valid Class required'
        );
      }
      if (!payload.sectionId) errors.push('Valid Section required');

      const admKey = payload.admissionNo.trim().toLowerCase();
      const rollKey = `${payload.classId}|${payload.sectionId}|${payload.rollNo.trim().toLowerCase()}`;

      const dupAdmDb = Boolean(admKey) && dbStudents.some((s) => s.admissionNo.trim().toLowerCase() === admKey);
      const dupRollDb =
        Boolean(payload.classId) &&
        dbStudents.some(
          (s) =>
            s.classId === payload.classId &&
            s.sectionId.toUpperCase() === payload.sectionId.toUpperCase() &&
            s.rollNo.trim().toLowerCase() === payload.rollNo.trim().toLowerCase()
        );
      const dupAdmBatch = Boolean(admKey) && seenAdm.has(admKey);
      const dupRollBatch = Boolean(payload.classId) && seenClassRoll.has(rollKey);

      if (dupAdmDb || dupAdmBatch) errors.push(`Duplicate Admission No (${payload.admissionNo})`);
      if (dupRollDb || dupRollBatch) errors.push(`Roll #${payload.rollNo} duplicate in ${payload.className}-${payload.sectionId}`);

      if (admKey) seenAdm.add(admKey);
      if (payload.classId) seenClassRoll.add(rollKey);

      return {
        data: payload,
        isValid: errors.length === 0,
        errors,
        isDuplicate: dupAdmDb || dupRollDb || dupAdmBatch || dupRollBatch,
      };
    });

    setValidatedStudents(checked);
  };

  // Download Sample Template with the 11 Register New Student headings + Student Photo column + Photo Guide
  const handleDownloadTemplate = () => {
    const defaultClsName = defaultSelectedClass?.name || 'Class IX';
    const defaultSec = selectedSectionId || 'A';
    const secondSec = defaultSelectedClass?.sections[1] || defaultSec;

    const templateData = [
      {
        'Student Full Name': 'Danish Khan',
        'Admission Number': 'GIFS-2026-0501',
        'Class': defaultClsName,
        'Section': defaultSec,
        'Roll Number': '01',
        'Gender': 'Male',
        'Date of Birth': '2012-04-15',
        "Father's Name": 'Mansoor Khan',
        'Parent Contact Number': '0300-1234567',
        'Residential Address': 'Gulshan-e-Iqbal, Karachi',
        'Medical Care & Allergies': 'None',
        'Student Photo': '',
      },
      {
        'Student Full Name': 'Fatima Zehra',
        'Admission Number': 'GIFS-2026-0502',
        'Class': defaultClsName,
        'Section': secondSec,
        'Roll Number': '02',
        'Gender': 'Female',
        'Date of Birth': '2012-07-22',
        "Father's Name": 'Syed Ali Raza',
        'Parent Contact Number': '0300-9988776',
        'Residential Address': 'Clifton Block 5, Karachi',
        'Medical Care & Allergies': 'Mild asthma',
        'Student Photo': '',
      },
    ];

    const worksheet = XLSX.utils.json_to_sheet(templateData);
    worksheet['!cols'] = [
      { wch: 22 }, // Student Full Name
      { wch: 18 }, // Admission Number
      { wch: 13 }, // Class
      { wch: 10 }, // Section
      { wch: 12 }, // Roll Number
      { wch: 10 }, // Gender
      { wch: 14 }, // Date of Birth
      { wch: 20 }, // Father's Name
      { wch: 20 }, // Parent Contact Number
      { wch: 28 }, // Residential Address
      { wch: 24 }, // Medical Care & Allergies
      { wch: 22 }, // Student Photo (filename or blank for paperclip attach)
    ];

    const guideSheet = XLSX.utils.json_to_sheet([
      {
        Step: 'Option 1 (Attach via Pin in Portal - Normal Row Height)',
        Instructions:
          'Fill student details in Excel keeping rows at normal height and "Student Photo" blank (or write the photo filename like 01.jpg). Upload the .xlsx file in the Portal and click the Paperclip Pin (Attach Photo) on each row—only the filename shows so rows stay compact.',
      },
      {
        Step: 'Option 2 (Batch Photo Upload)',
        Instructions:
          'Name your photo files by Admission No (e.g. GIFS-2026-0501.jpg), Roll No (e.g. 01.jpg), or the filename written in the Student Photo column, then click "Batch Upload Photos" after uploading the Excel file.',
      },
      {
        Step: 'Option 3 (Embedded Picture in Excel)',
        Instructions:
          'You may also embed images directly in Excel (Insert -> Pictures -> Place in Cell) or paste an HTTPS image link; the portal extracts them automatically.',
      },
    ]);
    guideSheet['!cols'] = [{ wch: 40 }, { wch: 95 }];

    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, worksheet, 'Students_Template');
    XLSX.utils.book_append_sheet(workbook, guideSheet, 'Photo_Guide');
    XLSX.writeFile(workbook, 'Green_Island_Student_Import_Template.xlsx');
  };

  // Build blank student row using selected default Class/Section/Year
  const createBlankPayload = (indexOffset: number, existingTotal: number): StudentPayload => {
    const today = new Date().toISOString().split('T')[0];
    const cls = classes.find((c) => c.id === selectedClassId) || classes[0];
    const yearPrefix = academicYear.split('-')[0] || '2026';
    const seq = existingTotal + indexOffset + 1;
    return {
      name: '',
      fatherName: '',
      admissionNo: `GIFS-${yearPrefix}-${String(1000 + seq)}`,
      rollNo: String(indexOffset + 1).padStart(2, '0'),
      dob: '2012-01-01',
      gender: 'Male',
      admissionDate: today,
      academicYear,
      classId: cls?.id || selectedClassId,
      sectionId: selectedSectionId,
      className: cls?.name || 'Class IX',
      sectionName: `Section ${selectedSectionId}`,
      parentContact: '',
      address: 'Karachi',
      photoUrl: undefined,
      medicalInfo: undefined,
      status: 'Active',
    };
  };

  const handleOpenInteractiveTemplate = (rowCount = 5) => {
    const dbCount = StorageService.getStudents().length;
    const starterRows = Array.from({ length: rowCount }, (_, i) => createBlankPayload(i, dbCount));
    setParseError('');
    setBatchMatchNotice('');
    setPhotoHints([]);
    setPhotoFileNames([]);
    setFileName('Interactive Portal Template');
    setRawRows(starterRows);
    revalidateList(starterRows);
    setStep(2);
  };

  const handleAddTemplateRows = (count = 1) => {
    const dbCount = StorageService.getStudents().length;
    const currentPayloads = validatedStudents.map((v) => v.data);
    const added = Array.from({ length: count }, (_, i) =>
      createBlankPayload(currentPayloads.length + i, dbCount)
    );
    const next = [...currentPayloads, ...added];
    setRawRows(next);
    revalidateList(next);
  };

  const handleRemovePreviewRow = (index: number) => {
    const next = validatedStudents.filter((_, i) => i !== index).map((v) => v.data);
    setPhotoFileNames((prev) => prev.filter((_, i) => i !== index));
    setPhotoHints((prev) => prev.filter((_, i) => i !== index));
    setRawRows(next);
    revalidateList(next);
  };

  // Handle File Upload & Parse (extracts both tabular cells AND embedded Excel pictures!)
  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setParseError('');
    setBatchMatchNotice('');
    setFileName(file.name);
    setIsParsing(true);
    const reader = new FileReader();

    reader.onload = async (evt) => {
      try {
        const buffer = evt.target?.result as ArrayBuffer;
        const nonEmptyRows = parseStudentWorkbookRows(buffer, classes);
        if (nonEmptyRows.length === 0) {
          setParseError('The uploaded Excel file appears empty. Please enter student rows under the headings and re-upload.');
          setIsParsing(false);
          return;
        }

        // Extract any embedded photos pasted inside the .xlsx worksheet
        const embeddedPhotos = await extractEmbeddedPhotosFromXlsx(buffer);
        const extractedHints: string[] = [];
        const extractedFileNames: string[] = [];

        const enrichedRows = await Promise.all(
          nonEmptyRows.map(async (row, idx) => {
            const excelRowIdx = typeof row.__rowNum__ === 'number' ? row.__rowNum__ : idx + 1;
            const rawPhotoCell = String(
              getCell(row, ['Student Photo', 'Photo', 'Photo URL', 'Picture', 'Image', 'Passport Photo']) || ''
            ).trim();
            extractedHints[idx] = rawPhotoCell.toLowerCase();

            let resolvedPhoto = row.__sheetIdx === 0 ? embeddedPhotos.get(excelRowIdx) || '' : '';
            if (resolvedPhoto) {
              extractedFileNames[idx] = rawPhotoCell || `excel_photo_row_${idx + 1}.jpg`;
            } else if (/^https?:\/\//i.test(rawPhotoCell) || /^data:image\//i.test(rawPhotoCell)) {
              try {
                resolvedPhoto = await compressPassportPhoto(rawPhotoCell);
              } catch {
                resolvedPhoto = rawPhotoCell;
              }
              extractedFileNames[idx] = /^https?:\/\//i.test(rawPhotoCell)
                ? rawPhotoCell.split('/').pop()?.split('?')[0] || 'linked_photo.jpg'
                : `photo_row_${idx + 1}.jpg`;
            } else {
              extractedFileNames[idx] = '';
            }

            return {
              ...row,
              __resolvedPhotoUrl: resolvedPhoto,
            };
          })
        );

        setPhotoHints(extractedHints);
        setPhotoFileNames(extractedFileNames);
        setRawRows(enrichedRows);
        validateImportData(enrichedRows);
        setStep(2);
      } catch (err) {
        setParseError('Failed to read Excel file. Please ensure it is a valid .xlsx, .xls, or .csv file.');
      } finally {
        setIsParsing(false);
      }
    };

    reader.readAsArrayBuffer(file);
    e.target.value = '';
  };

  // Validate Imported Data & Map All 20 Registration Fields
  const validateImportData = (rows: any[]) => {
    const existingDbCount = StorageService.getStudents().length;
    const today = new Date().toISOString().split('T')[0];

    const payloads: StudentPayload[] = rows.map((row: any, idx: number) => {
      const rawClass = getCell(row, ['Class', 'Class Name', 'Grade', 'ClassName', 'Class Grade', 'Std', 'Standard']);
      const rawSection = getCell(row, ['Section', 'Sec', 'Section Name', 'SectionName', 'Section Code']);
      const clsResolution = resolveStudentClassAndSection(
        rawClass,
        classes,
        selectedClassId,
        row.__sheetClassHint,
        rawSection,
        row.__sheetSectionHint
      );
      const finalCls = clsResolution.classObj;

      const explicitSectionNorm = normalizeSectionCode(String(rawSection || ''));
      const sheetSectionNorm = normalizeSectionCode(String(row.__sheetSectionHint || ''));
      const chosenSectionRaw =
        explicitSectionNorm ||
        clsResolution.extractedSection ||
        sheetSectionNorm ||
        (finalCls && finalCls.sections.includes(selectedSectionId)
          ? selectedSectionId
          : finalCls?.sections[0] || selectedSectionId || 'A');

      // Match section casing against configured sections of the target class when possible
      const matchedClassSec = finalCls?.sections.find(
        (sec) => normalizeSectionCode(sec).toLowerCase() === chosenSectionRaw.toLowerCase()
      );
      const finalSectionId = matchedClassSec || chosenSectionRaw || 'A';

      const name = String(getCell(row, ['Student Full Name', 'Student Name', 'Full Name', 'Name', 'StudentName'])).trim();
      const fatherName = String(getCell(row, ['Father Name', "Father's Name", 'Fathers Name', 'Father', 'FatherName'])).trim();
      const motherName = String(getCell(row, ['Mother Name', "Mother's Name", 'Mothers Name', 'Mother', 'MotherName'])).trim();
      const guardianName = String(getCell(row, ['Guardian Name', 'Guardian'])).trim() || fatherName;

      const rollNo = String(
        getCell(row, ['Roll Number', 'Roll No', 'Roll #', 'RollNo']) || String(idx + 1).padStart(2, '0')
      ).trim();

      const rawAdm = String(
        getCell(row, ['Admission Number', 'Admission No', 'Adm No', 'AdmissionNo'])
      ).trim();
      const admissionNo = rawAdm || `GIFS-${academicYear.split('-')[0]}-${1001 + existingDbCount + idx}`;

      const rawGender = String(getCell(row, ['Gender', 'Sex']) || 'Male').trim().toLowerCase();
      const gender: 'Male' | 'Female' | 'Other' = rawGender.startsWith('f')
        ? 'Female'
        : rawGender.startsWith('o')
        ? 'Other'
        : 'Male';

      const dob = formatExcelDate(getCell(row, ['Date of Birth', 'DOB', 'Birth Date']), '2012-01-01');
      const admissionDate = formatExcelDate(getCell(row, ['Admission Date', 'Adm Date']), today);
      const rowAcademicYear = String(getCell(row, ['Academic Year', 'Session']) || academicYear).trim();

      const parentContact = String(
        getCell(row, ['Parent Contact Number', 'Parent Contact', 'Contact', 'Phone', 'Mobile']) || '0300-0000000'
      ).trim();
      const alternativeContact = String(
        getCell(row, ['Alternative Contact', 'Alt Contact', 'Secondary Contact'])
      ).trim();
      const emergencyContact = String(
        getCell(row, ['Emergency Contact', 'Emergency Phone'])
      ).trim();

      const address = String(
        getCell(row, ['Residential Address', 'Address', 'Home Address']) || 'Karachi'
      ).trim();
      const previousSchool = String(getCell(row, ['Previous School', 'Last School'])).trim();
      const medicalInfo = String(
        getCell(row, ['Medical Care & Allergies', 'Medical Info', 'Medical', 'Allergies'])
      ).trim();
      const specialEducationalNeeds = String(
        getCell(row, ['Special Educational Needs', 'Special Needs', 'SEN'])
      ).trim();
      const remarks = String(getCell(row, ['Remarks', 'Notes'])).trim();

      return {
        name,
        fatherName,
        motherName: motherName || undefined,
        guardianName: guardianName || undefined,
        admissionNo,
        rollNo,
        dob,
        gender,
        admissionDate,
        academicYear: rowAcademicYear,
        classId: finalCls ? finalCls.id : '',
        sectionId: finalSectionId,
        className: finalCls ? finalCls.name : clsResolution.unrecognizedClassText || 'Unrecognized Class',
        sectionName: `Section ${finalSectionId}`,
        previousSchool: previousSchool || undefined,
        parentContact,
        alternativeContact: alternativeContact || undefined,
        emergencyContact: emergencyContact || undefined,
        address,
        photoUrl: row.__resolvedPhotoUrl || undefined,
        medicalInfo: medicalInfo || undefined,
        specialEducationalNeeds: specialEducationalNeeds || undefined,
        remarks: remarks || undefined,
        status: 'Active',
      };
    });

    revalidateList(payloads);
  };

  // Allow inline editing directly in Step 2 preview
  const updatePreviewRow = (
    index: number,
    patch: {
      classId?: string;
      sectionId?: string;
      rollNo?: string;
      admissionNo?: string;
      name?: string;
      fatherName?: string;
      parentContact?: string;
      gender?: 'Male' | 'Female' | 'Other';
      dob?: string;
      address?: string;
      photoUrl?: string | undefined;
    }
  ) => {
    const nextPayloads = validatedStudents.map((item, i) => {
      if (i !== index) return item.data;
      const nextClassId = patch.classId ?? item.data.classId;
      const clsObj = classes.find((c) => c.id === nextClassId);
      let nextSectionId = patch.sectionId ?? item.data.sectionId;
      if (patch.classId && clsObj && clsObj.sections.length > 0 && !clsObj.sections.includes(nextSectionId)) {
        nextSectionId = clsObj.sections[0];
      }
      return {
        ...item.data,
        classId: nextClassId,
        className: clsObj?.name || item.data.className,
        sectionId: nextSectionId,
        sectionName: `Section ${nextSectionId}`,
        rollNo: patch.rollNo !== undefined ? patch.rollNo : item.data.rollNo,
        admissionNo: patch.admissionNo !== undefined ? patch.admissionNo : item.data.admissionNo,
        name: patch.name !== undefined ? patch.name : item.data.name,
        fatherName: patch.fatherName !== undefined ? patch.fatherName : item.data.fatherName,
        parentContact: patch.parentContact !== undefined ? patch.parentContact : item.data.parentContact,
        gender: patch.gender !== undefined ? patch.gender : item.data.gender,
        dob: patch.dob !== undefined ? patch.dob : item.data.dob,
        address: patch.address !== undefined ? patch.address : item.data.address,
        photoUrl: 'photoUrl' in patch ? patch.photoUrl : item.data.photoUrl,
      };
    });
    revalidateList(nextPayloads);
  };

  const handleRowPhotoUpload = async (index: number, file?: File) => {
    if (!file) return;
    try {
      const compressed = await compressPassportPhoto(file);
      setPhotoFileNames((prev) => {
        const next = [...prev];
        next[index] = file.name;
        return next;
      });
      updatePreviewRow(index, { photoUrl: compressed });
    } catch {
      setBatchMatchNotice('Could not process selected photo. Please use a valid JPG/PNG image.');
    }
  };

  // Batch upload multiple passport photos and auto-match by filename to Admission #, Roll #, Name, or Excel Student Photo filename
  const handleBatchPhotoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    if (files.length === 0) return;

    let matchedCount = 0;
    const fileEntries = await Promise.all(
      files.map(async (file) => {
        const fullNameLower = file.name.trim().toLowerCase();
        const baseNameLower = fullNameLower.replace(/\.[^.]+$/, '').trim();
        let compressed = '';
        try {
          compressed = await compressPassportPhoto(file);
        } catch {
          compressed = '';
        }
        return { originalName: file.name, fullNameLower, baseNameLower, compressed };
      })
    );

    const nextFileNames = [...photoFileNames];
    const nextPayloads = validatedStudents.map((item, idx) => {
      const adm = item.data.admissionNo.trim().toLowerCase();
      const roll = item.data.rollNo.trim().toLowerCase();
      const rollPadded = roll.padStart(2, '0');
      const rollUnpadded = roll.replace(/^0+/, '') || roll;
      const stdName = item.data.name.trim().toLowerCase();
      const hint = (photoHints[idx] || '').trim().toLowerCase();
      const hintBase = hint.replace(/\.[^.]+$/, '');

      const match = fileEntries.find((f) => {
        if (!f.compressed) return false;
        if (hint && (f.fullNameLower === hint || f.baseNameLower === hintBase)) return true;
        if (adm && f.baseNameLower === adm) return true;
        if (roll && (f.baseNameLower === roll || f.baseNameLower === rollPadded || f.baseNameLower === rollUnpadded)) return true;
        if (stdName && f.baseNameLower === stdName) return true;
        return false;
      });

      if (match && match.compressed) {
        matchedCount++;
        nextFileNames[idx] = match.originalName;
        return { ...item.data, photoUrl: match.compressed };
      }
      return item.data;
    });

    setPhotoFileNames(nextFileNames);
    revalidateList(nextPayloads);
    setBatchMatchNotice(
      matchedCount > 0
        ? `Matched & attached ${matchedCount} passport photo${matchedCount > 1 ? 's' : ''} automatically.`
        : 'No filenames matched Admission No, Roll No, or Student Name. Click the attachment pin on any row to select a file.'
    );
    e.target.value = '';
  };

  // Confirm Import & Save All Valid Students
  const handleConfirmImport = () => {
    const validPayloads = validatedStudents.filter((item) => item.isValid).map((item) => item.data);
    const added = StorageService.addStudentsBatch(validPayloads);

    setImportedStudents(added);
    setStep(3);
  };

  const handleExportAllSchoolData = () => {
    const studentsData = StorageService.getStudents();
    const classesData = StorageService.getClasses();
    const marksData = StorageService.getMarks();

    const wb = XLSX.utils.book_new();

    const wsStudents = XLSX.utils.json_to_sheet(
      studentsData.map((s) => ({
        'Student Full Name': s.name,
        'Admission Number': s.admissionNo,
        'Class': s.className,
        'Section': s.sectionId,
        'Roll Number': s.rollNo,
        'Gender': s.gender,
        'Date of Birth': s.dob,
        'Admission Date': s.admissionDate,
        'Academic Year': s.academicYear,
        'Father Name': s.fatherName,
        'Mother Name': s.motherName || '',
        'Guardian Name': s.guardianName || '',
        'Parent Contact Number': s.parentContact,
        'Alternative Contact': s.alternativeContact || '',
        'Emergency Contact': s.emergencyContact || '',
        'Residential Address': s.address,
        'Previous School': s.previousSchool || '',
        'Medical Care & Allergies': s.medicalInfo || '',
        'Special Educational Needs': s.specialEducationalNeeds || '',
        'Remarks': s.remarks || '',
        'Student Photo': s.photoUrl
          ? s.photoUrl.startsWith('data:')
            ? '[Passport Photo Saved in Portal]'
            : s.photoUrl
          : '',
        'Status': s.status,
      }))
    );
    XLSX.utils.book_append_sheet(wb, wsStudents, 'All_Students');

    const wsClasses = XLSX.utils.json_to_sheet(
      classesData.map((c) => ({
        ClassID: c.id,
        Name: c.name,
        Category: c.category,
        Sections: c.sections.join(', '),
      }))
    );
    XLSX.utils.book_append_sheet(wb, wsClasses, 'Classes');

    const wsMarks = XLSX.utils.json_to_sheet(
      marksData.map((m) => ({
        Student: m.studentName,
        RollNo: m.rollNo,
        Subject: m.subjectName,
        Obtained: m.obtainedMarks,
        Total: m.totalMarks,
        Percentage: getMarkExactPercentage(m),
        Grade: m.grade,
      }))
    );
    XLSX.utils.book_append_sheet(wb, wsMarks, 'Exam_Marks');

    XLSX.writeFile(wb, `GIFS_Master_All_Data_${new Date().toISOString().split('T')[0]}.xlsx`);
  };

  const selClass = classes.find((c) => c.id === selectedClassId) || classes[0];

  const studentClassSectionBreakdown = useMemo(() => {
    const counts = new Map<string, number>();
    validatedStudents.forEach((item) => {
      const label = item.data.classId
        ? `${item.data.className} - Sec ${item.data.sectionId}`
        : `Unrecognized (${item.data.className || 'Blank'})`;
      counts.set(label, (counts.get(label) || 0) + 1);
    });
    return Array.from(counts.entries());
  }, [validatedStudents]);

  // Exam Marks computed helpers (Multi-Class & Multi-Section)
  const allExamsList = useMemo(() => StorageService.getExaminations(), [syncTick]);
  const allStudentsList = useMemo(() => StorageService.getStudents(), [syncTick]);
  const allMarksList = useMemo(() => StorageService.getMarks(), [syncTick]);

  const marksSelectedClasses = useMemo(
    () => classes.filter((c) => marksSelectedClassIds.includes(c.id)),
    [classes, marksSelectedClassIds]
  );

  const marksAvailableSections = useMemo(() => {
    const secSet = new Set<string>();
    const pool = marksSelectedClasses.length > 0 ? marksSelectedClasses : classes;
    pool.forEach((c) => (c.sections || []).forEach((s) => secSet.add(normalizeSectionCode(s))));
    const list = Array.from(secSet);
    return list.length > 0 ? list.sort() : ['A', 'B', 'C', 'D'];
  }, [marksSelectedClasses, classes]);

  const effectiveSelectedSections = useMemo(() => {
    const normalizedSel = marksSelectedSections.map((s) => normalizeSectionCode(s));
    const valid = normalizedSel.filter((s) => marksAvailableSections.includes(s));
    return valid.length > 0 ? valid : marksAvailableSections;
  }, [marksSelectedSections, marksAvailableSections]);

  // Group examinations matching selected classes & sections by (name + category)
  const marksExamGroups = useMemo(() => {
    const matching = allExamsList.filter(
      (ex) =>
        marksSelectedClassIds.includes(ex.classId) &&
        (ex.sectionId === 'ALL' || effectiveSelectedSections.includes(normalizeSectionCode(ex.sectionId)))
    );
    const groupMap = new Map<
      string,
      {
        key: string;
        name: string;
        category: string;
        exams: typeof allExamsList;
        subjectLabels: string[];
      }
    >();
    matching.forEach((ex) => {
      const key = `${ex.name.trim().toLowerCase()}||${ex.category}`;
      if (!groupMap.has(key)) {
        groupMap.set(key, {
          key,
          name: ex.name,
          category: ex.category,
          exams: [],
          subjectLabels: [],
        });
      }
      const grp = groupMap.get(key)!;
      grp.exams.push(ex);
      (ex.subjects || []).forEach((s) => {
        const lbl = `${s.subjectName} (${s.totalMarks})`;
        if (!grp.subjectLabels.includes(lbl)) grp.subjectLabels.push(lbl);
      });
    });
    return Array.from(groupMap.values());
  }, [allExamsList, marksSelectedClassIds, effectiveSelectedSections]);

  const activeMarksExamGroup =
    marksExamGroups.find((g) => g.key === marksExamKey) || marksExamGroups[0] || null;
  const activeTargetExams = activeMarksExamGroup?.exams || [];

  const marksScopedStudents = useMemo(() => {
    return allStudentsList.filter(
      (s) =>
        marksSelectedClassIds.includes(s.classId) &&
        effectiveSelectedSections.includes(normalizeSectionCode(s.sectionId)) &&
        String(s.status || 'Active').toLowerCase() !== 'inactive'
    );
  }, [allStudentsList, marksSelectedClassIds, effectiveSelectedSections]);

  const clearMarksPreviewState = () => {
    setMarksParseResult(null);
    setMarksParseError('');
    setMarksImportSuccess('');
    setMarksExcelFileNames([]);
  };

  const handleToggleMarksClass = (classId: string) => {
    setMarksSelectedClassIds((prev) => {
      const exists = prev.includes(classId);
      const next = exists ? (prev.length > 1 ? prev.filter((id) => id !== classId) : prev) : [...prev, classId];

      // Check if user currently had ALL sections of previous classes selected
      const prevSecSet = new Set<string>();
      classes
        .filter((c) => prev.includes(c.id))
        .forEach((c) => (c.sections || []).forEach((s) => prevSecSet.add(normalizeSectionCode(s))));

      const nextSecSet = new Set<string>();
      classes
        .filter((c) => next.includes(c.id))
        .forEach((c) => (c.sections || []).forEach((s) => nextSecSet.add(normalizeSectionCode(s))));
      const avail = Array.from(nextSecSet).sort();

      setMarksSelectedSections((curSec) => {
        const normCur = curSec.map((s) => normalizeSectionCode(s));
        const hadAllPrev = prevSecSet.size > 0 && Array.from(prevSecSet).every((s) => normCur.includes(s));
        if (hadAllPrev) return avail;
        const kept = normCur.filter((s) => avail.includes(s));
        return kept.length > 0 ? kept : avail;
      });
      return next;
    });
    clearMarksPreviewState();
  };

  const handleSelectAllMarksClasses = () => {
    const allIds = classes.map((c) => c.id);
    setMarksSelectedClassIds(allIds);
    const secSet = new Set<string>();
    classes.forEach((c) => (c.sections || []).forEach((s) => secSet.add(normalizeSectionCode(s))));
    setMarksSelectedSections(Array.from(secSet).sort());
    clearMarksPreviewState();
  };

  const handleToggleMarksSection = (sec: string) => {
    const normSec = normalizeSectionCode(sec);
    setMarksSelectedSections((prev) => {
      const validPrev = prev
        .map((s) => normalizeSectionCode(s))
        .filter((s) => marksAvailableSections.includes(s));
      if (validPrev.includes(normSec)) {
        return validPrev.length > 1 ? validPrev.filter((s) => s !== normSec) : validPrev;
      }
      return [...validPrev, normSec].sort();
    });
    clearMarksPreviewState();
  };

  const handleSelectAllMarksSections = () => {
    setMarksSelectedSections([...marksAvailableSections]);
    clearMarksPreviewState();
  };

  const handleDownloadMarksTemplateFromHub = (mode: 'selected' | 'all_sections') => {
    if (activeTargetExams.length === 0 || marksSelectedClasses.length === 0) return;
    if (
      marksSelectedClasses.length === 1 &&
      effectiveSelectedSections.length === 1 &&
      mode === 'selected'
    ) {
      const cls = marksSelectedClasses[0];
      const sec = effectiveSelectedSections[0];
      const ex =
        activeTargetExams.find(
          (e) => e.classId === cls.id && (e.sectionId === 'ALL' || normalizeSectionCode(e.sectionId) === sec)
        ) || activeTargetExams[0];
      exportExamSectionTemplateWorkbook(ex, cls, sec, allStudentsList, allMarksList);
    } else if (
      marksSelectedClasses.length === 1 &&
      mode === 'all_sections' &&
      activeTargetExams.length === 1 &&
      activeTargetExams[0].sectionId === 'ALL'
    ) {
      const cls = marksSelectedClasses[0];
      const ex = activeTargetExams[0];
      exportExamAllSectionsWorkbook(ex, cls, allStudentsList, allMarksList);
    } else {
      const targetSecList =
        mode === 'all_sections'
          ? Array.from(
              new Set(marksSelectedClasses.flatMap((c) => (c.sections || []).map((s) => normalizeSectionCode(s))))
            ).sort()
          : effectiveSelectedSections;
      exportExamSelectedScopeWorkbook(
        activeTargetExams,
        marksSelectedClasses,
        targetSecList.length > 0 ? targetSecList : marksAvailableSections,
        allStudentsList,
        allMarksList
      );
    }
  };

  const handleUploadMarksExcelFromHub = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const fileList = e.target.files ? Array.from(e.target.files) : [];
    e.target.value = '';
    if (fileList.length === 0 || activeTargetExams.length === 0 || !activeMarksExamGroup) return;

    setMarksExcelFileNames(fileList.map((f) => f.name));
    setMarksParseError('');
    setMarksImportSuccess('');
    setMarksParseResult(null);
    setIsParsingMarks(true);

    try {
      const canUploadMarksSubject = (subj: string, cid: string, sid: string) =>
        canBulkUploadExamMarks() || canEnterMarksForSubject(subj, cid, sid);

      // Include sibling exams across selected/other classes sharing same exam name+category so multi-sheet/multi-class workbooks match cleanly
      const sameTermOtherExams = allExamsList.filter(
        (ex) =>
          !activeTargetExams.some((t) => t.id === ex.id) &&
          ex.name.trim().toLowerCase() === activeMarksExamGroup.name.trim().toLowerCase() &&
          ex.category === activeMarksExamGroup.category
      );
      const targetExamPool = [...activeTargetExams, ...sameTermOtherExams];
      const activeFallbackStudents = allStudentsList.filter(
        (s) => String(s.status || 'Active').toLowerCase() !== 'inactive'
      );

      const parsed = await parseMultipleExamMarksFiles(
        fileList,
        targetExamPool,
        classes,
        marksScopedStudents,
        effectiveSelectedSections,
        canUploadMarksSubject,
        currentUser,
        activeFallbackStudents
      );
      setMarksParseResult(parsed);
    } catch (err: any) {
      setMarksParseError(err?.message || 'Could not read Excel marks file(s).');
    } finally {
      setIsParsingMarks(false);
    }
  };

  const handleConfirmMarksImportFromHub = () => {
    if (!marksParseResult || !activeMarksExamGroup || marksParseResult.recordsToSave.length === 0) return;
    const existingKeys = new Set(
      allMarksList.map(
        (m) => `${m.examinationId}::${m.studentId}::${String(m.subjectName || '').trim().toLowerCase()}`
      )
    );
    let replacedCount = 0;
    let addedCount = 0;
    marksParseResult.recordsToSave.forEach((rec) => {
      const k = `${rec.examinationId}::${rec.studentId}::${String(rec.subjectName || '').trim().toLowerCase()}`;
      if (existingKeys.has(k)) replacedCount += 1;
      else addedCount += 1;
    });
    StorageService.saveBulkMarks(marksParseResult.recordsToSave);
    const scopeText =
      marksParseResult.scopeSummary ||
      `${marksSelectedClasses.map((c) => c.name).join(', ')} • Sections: ${effectiveSelectedSections.join(', ')}`;
    const breakdownText =
      replacedCount > 0 && addedCount > 0
        ? `${addedCount} new & ${replacedCount} replaced`
        : replacedCount > 0
        ? `${replacedCount} existing marks replaced with updated values`
        : `${addedCount} new`;
    setMarksImportSuccess(
      `Successfully saved ${marksParseResult.recordsToSave.length} subject mark entries (${breakdownText}) for ${marksParseResult.validStudentsCount} students across ${scopeText} (${activeMarksExamGroup.name})!`
    );
    setMarksParseResult(null);
    setMarksExcelFileNames([]);
  };

  const openCleanMarksModal = () => {
    if (!isAdmin) return;
    setCleanClassIds([...marksSelectedClassIds]);
    setCleanScopeMode(activeMarksExamGroup ? 'selected_exam' : 'all_exams');
    setIsCleanMarksModalOpen(true);
  };

  const marksCountByClass = useMemo(() => {
    const map = new Map<string, number>();
    allMarksList.forEach((m) => {
      map.set(m.classId, (map.get(m.classId) || 0) + 1);
    });
    return map;
  }, [allMarksList]);

  const cleanTargetExamIds = useMemo(() => {
    if (cleanScopeMode !== 'selected_exam' || !activeMarksExamGroup) return undefined;
    const ids = allExamsList
      .filter(
        (ex) =>
          cleanClassIds.includes(ex.classId) &&
          ex.name.trim().toLowerCase() === activeMarksExamGroup.name.trim().toLowerCase() &&
          ex.category === activeMarksExamGroup.category
      )
      .map((ex) => ex.id);
    return ids.length > 0 ? ids : activeTargetExams.map((ex) => ex.id);
  }, [cleanScopeMode, activeMarksExamGroup, allExamsList, cleanClassIds, activeTargetExams]);

  const marksCountToClean = useMemo(() => {
    if (cleanClassIds.length === 0) return 0;
    const clsSet = new Set(cleanClassIds);
    const exSet = cleanTargetExamIds ? new Set(cleanTargetExamIds) : null;
    return allMarksList.filter((m) => {
      if (!clsSet.has(m.classId)) return false;
      if (exSet && !exSet.has(m.examinationId)) return false;
      return true;
    }).length;
  }, [allMarksList, cleanClassIds, cleanTargetExamIds]);

  const handleConfirmCleanMarks = () => {
    if (!isAdmin || cleanClassIds.length === 0 || marksCountToClean === 0) return;
    const removed = StorageService.clearMarksForClasses(cleanClassIds, cleanTargetExamIds);
    const cleanedNames = classes
      .filter((c) => cleanClassIds.includes(c.id))
      .map((c) => c.name)
      .join(', ');
    setIsCleanMarksModalOpen(false);
    clearMarksPreviewState();
    setMarksImportSuccess(
      `Cleaned ${removed} uploaded mark entries for ${cleanedNames}${
        cleanScopeMode === 'selected_exam' && activeMarksExamGroup
          ? ` (${activeMarksExamGroup.name})`
          : ' (All Examinations)'
      }. You can now re-upload Excel marks freshly.`
    );
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="bg-white rounded-2xl border border-slate-200/80 shadow-xs p-5 space-y-4">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="flex items-center space-x-3">
            <span className="p-2.5 bg-emerald-100 text-emerald-800 rounded-xl">
              <FileSpreadsheet className="w-6 h-6" />
            </span>
            <div>
              <h2 className="text-lg font-bold text-slate-900">
                {effectiveImportMode === 'students'
                  ? 'Bulk Student Registration & Master Excel Export'
                  : 'Bulk Exam Marks Import (Class & Section Wise)'}
              </h2>
              <p className="text-xs text-slate-500">
                {effectiveImportMode === 'students'
                  ? 'Download the complete Excel template with all Student Registration headings, fill student rows, and import all at once'
                  : 'Select Class, Section & Exam → Export Excel Marks Template → Fill all subject marks → Import back to update every student automatically'}
              </p>
            </div>
          </div>

          {!isItDepartment && (
            <div className="flex flex-wrap items-center gap-2">
              {effectiveImportMode === 'students' && (
                <button
                  type="button"
                  onClick={handleDownloadTemplate}
                  className="px-3.5 py-2 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-300 rounded-xl text-xs font-bold shadow-xs flex items-center gap-1.5 transition-colors"
                >
                  <Download className="w-4 h-4 text-emerald-600" />
                  <span>Download Full Registration Template (.xlsx)</span>
                </button>
              )}
              <button
                type="button"
                onClick={handleExportAllSchoolData}
                className="px-3.5 py-2 bg-indigo-700 hover:bg-indigo-800 text-white rounded-xl text-xs font-bold shadow-xs flex items-center gap-1.5 transition-colors"
              >
                <FileSpreadsheet className="w-4 h-4" />
                <span>Export All School Data (.xlsx)</span>
              </button>
            </div>
          )}
        </div>

        {/* Mode Switcher */}
        {!isItDepartment && (
          <div className="flex flex-wrap items-center gap-2 pt-3 border-t border-slate-100">
            <button
              type="button"
              onClick={() => setImportMode('students')}
              className={`px-4 py-2 rounded-xl text-xs font-bold flex items-center gap-2 transition-colors ${
                effectiveImportMode === 'students'
                  ? 'bg-emerald-700 text-white shadow-xs'
                  : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
              }`}
            >
              <Users className="w-4 h-4" />
              <span>Bulk Student Registration</span>
            </button>
            <button
              type="button"
              onClick={() => setImportMode('exam_marks')}
              className={`px-4 py-2 rounded-xl text-xs font-bold flex items-center gap-2 transition-colors ${
                effectiveImportMode === 'exam_marks'
                  ? 'bg-indigo-600 text-white shadow-xs'
                  : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
              }`}
            >
              <GraduationCap className="w-4 h-4" />
              <span>Bulk Exam Marks Import (Class & Section)</span>
            </button>
          </div>
        )}

        {/* Wizard Step Pills (Students mode only) */}
        {effectiveImportMode === 'students' && (
          <div className="pt-3 border-t border-slate-100 flex items-center justify-between text-xs">
          <div className="flex items-center space-x-2">
            <span
              className={`w-6 h-6 rounded-full flex items-center justify-center font-bold text-xs ${
                step >= 1 ? 'bg-emerald-700 text-white' : 'bg-slate-100 text-slate-400'
              }`}
            >
              1
            </span>
            <span className={`font-semibold ${step >= 1 ? 'text-slate-900' : 'text-slate-400'}`}>
              Template & File Upload
            </span>
            <ArrowRight className="w-3.5 h-3.5 text-slate-300" />

            <span
              className={`w-6 h-6 rounded-full flex items-center justify-center font-bold text-xs ${
                step >= 2 ? 'bg-emerald-700 text-white' : 'bg-slate-100 text-slate-400'
              }`}
            >
              2
            </span>
            <span className={`font-semibold ${step >= 2 ? 'text-slate-900' : 'text-slate-400'}`}>
              Validation & Inline Edit Preview
            </span>
            <ArrowRight className="w-3.5 h-3.5 text-slate-300" />

            <span
              className={`w-6 h-6 rounded-full flex items-center justify-center font-bold text-xs ${
                step >= 3 ? 'bg-emerald-700 text-white' : 'bg-slate-100 text-slate-400'
              }`}
            >
              3
            </span>
            <span className={`font-semibold ${step >= 3 ? 'text-slate-900' : 'text-slate-400'}`}>
              Added to Portfolios
            </span>
          </div>
        </div>
        )}
      </div>

      {/* BULK EXAM MARKS IMPORT SECTION */}
      {effectiveImportMode === 'exam_marks' && (
        <div className="space-y-5">
          <div className="bg-white rounded-2xl border border-slate-200/80 shadow-xs p-5 space-y-5 text-xs">
            {/* Step 1: Multi-Class Selection */}
            <div className="space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label className="font-bold text-slate-700">
                  1. Select Class(es) — <span className="text-indigo-700">{marksSelectedClasses.length} selected</span>
                </label>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={handleSelectAllMarksClasses}
                    className="px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 font-semibold text-[11px]"
                  >
                    Select All Classes
                  </button>
                  {marksSelectedClasses.length > 1 && (
                    <button
                      type="button"
                      onClick={() => {
                        const first = marksSelectedClasses[0];
                        if (first) {
                          setMarksSelectedClassIds([first.id]);
                          clearMarksPreviewState();
                        }
                      }}
                      className="px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-600 font-semibold text-[11px]"
                    >
                      Single Class Only
                    </button>
                  )}
                </div>
              </div>

              <div className="flex flex-wrap gap-2">
                {classes.map((c) => {
                  const selected = marksSelectedClassIds.includes(c.id);
                  return (
                    <button
                      key={c.id}
                      type="button"
                      onClick={() => handleToggleMarksClass(c.id)}
                      className={`px-3 py-1.5 rounded-xl border text-xs font-bold transition-colors flex items-center gap-1.5 ${
                        selected
                          ? 'bg-emerald-700 border-emerald-700 text-white shadow-xs'
                          : 'bg-slate-50 border-slate-300 text-slate-700 hover:bg-slate-100'
                      }`}
                    >
                      <span>{selected ? '✓' : '+'}</span>
                      <span>{c.name}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Step 2 & 3: Multi-Section & Examination Selection */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 pt-2 border-t border-slate-100">
              <div className="space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label className="font-bold text-slate-700">
                    2. Select Section(s) —{' '}
                    <span className="text-indigo-700">
                      {effectiveSelectedSections.length === marksAvailableSections.length
                        ? `All Sections (${effectiveSelectedSections.join(', ')})`
                        : effectiveSelectedSections.map((s) => `Sec ${s}`).join(', ')}
                    </span>
                  </label>
                  <button
                    type="button"
                    onClick={handleSelectAllMarksSections}
                    className={`px-2.5 py-1 rounded-lg font-bold text-[11px] border transition-colors ${
                      effectiveSelectedSections.length === marksAvailableSections.length
                        ? 'bg-indigo-600 border-indigo-600 text-white'
                        : 'bg-indigo-50 border-indigo-200 text-indigo-700 hover:bg-indigo-100'
                    }`}
                  >
                    All Sections ({marksAvailableSections.join(', ')})
                  </button>
                </div>

                <div className="flex flex-wrap gap-2">
                  {marksAvailableSections.map((sec) => {
                    const checked = effectiveSelectedSections.includes(sec);
                    return (
                      <button
                        key={sec}
                        type="button"
                        onClick={() => handleToggleMarksSection(sec)}
                        className={`px-3.5 py-2 rounded-xl border text-xs font-bold transition-colors flex items-center gap-1.5 ${
                          checked
                            ? 'bg-indigo-600 border-indigo-600 text-white shadow-xs'
                            : 'bg-slate-50 border-slate-300 text-slate-700 hover:bg-slate-100'
                        }`}
                      >
                        <span>{checked ? '✓' : '+'}</span>
                        <span>Section {sec}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="space-y-2">
                <label className="block font-bold text-slate-700">
                  3. Select Created Examination ({marksExamGroups.length})
                </label>
                <select
                  value={activeMarksExamGroup?.key || ''}
                  onChange={(e) => {
                    setMarksExamKey(e.target.value);
                    clearMarksPreviewState();
                  }}
                  className="w-full p-2.5 rounded-xl border border-slate-300 bg-slate-50 font-bold text-slate-900"
                >
                  {marksExamGroups.length === 0 ? (
                    <option value="">
                      No Exam Configured for selected Class(es) & Section(s)
                    </option>
                  ) : (
                    marksExamGroups.map((grp) => (
                      <option key={grp.key} value={grp.key}>
                        {grp.name} ({grp.category}) — {grp.exams.length} Exam Config
                        {grp.exams.length > 1 ? 's' : ''} matched
                      </option>
                    ))
                  )}
                </select>
              </div>
            </div>

            {activeMarksExamGroup ? (
              <div className="p-4 rounded-xl bg-emerald-50 border border-emerald-200 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                <div className="space-y-1">
                  <div className="font-bold text-emerald-950 text-sm">
                    {marksSelectedClasses.map((c) => c.name).join(', ')} •{' '}
                    {effectiveSelectedSections.length === marksAvailableSections.length
                      ? `All Sections (${effectiveSelectedSections.join(', ')})`
                      : `Sections: ${effectiveSelectedSections.join(', ')}`}{' '}
                    • {activeMarksExamGroup.name}
                  </div>
                  <div className="text-[11px] text-emerald-800">
                    Active Students in Scope: <strong>{marksScopedStudents.length}</strong> • Subjects:{' '}
                    <strong>{activeMarksExamGroup.subjectLabels.join(', ')}</strong>
                  </div>
                  <div className="text-[11px] text-emerald-700">
                    Download the multi-section/multi-class template OR upload one or multiple filled section Excel files (.xlsx) together below.
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => handleDownloadMarksTemplateFromHub('selected')}
                    className="px-4 py-2 bg-emerald-700 hover:bg-emerald-800 text-white font-bold rounded-xl shadow-xs flex items-center gap-1.5"
                  >
                    <Download className="w-4 h-4" />
                    <span>
                      {marksSelectedClasses.length === 1 && effectiveSelectedSections.length === 1
                        ? `Download Section ${effectiveSelectedSections[0]} Template`
                        : 'Download Selected Scope Template (.xlsx)'}
                    </span>
                  </button>
                  {marksSelectedClasses.length === 1 && marksAvailableSections.length > 1 && effectiveSelectedSections.length === 1 && (
                    <button
                      type="button"
                      onClick={() => handleDownloadMarksTemplateFromHub('all_sections')}
                      className="px-3.5 py-2 bg-white hover:bg-emerald-100 text-emerald-800 border border-emerald-300 font-bold rounded-xl flex items-center gap-1.5"
                    >
                      <FileSpreadsheet className="w-4 h-4" />
                      <span>All Sections (.xlsx)</span>
                    </button>
                  )}
                  {isAdmin && (
                    <button
                      type="button"
                      onClick={openCleanMarksModal}
                      className="px-3.5 py-2 bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-300 font-bold rounded-xl flex items-center gap-1.5 transition-colors"
                      title="Clean uploaded marks for one or multiple classes (Admin Only)"
                    >
                      <Trash2 className="w-4 h-4" />
                      <span>Clean Class Marks</span>
                    </button>
                  )}
                </div>
              </div>
            ) : (
              <div className="p-4 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 font-semibold flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0" />
                <span>
                  No examination configured for the selected Class(es) and Section(s) yet. Go to Examinations & Marks → Create & Configure Exams first.
                </span>
              </div>
            )}

            {activeMarksExamGroup && (
              <div className="p-6 rounded-xl border-2 border-dashed border-indigo-200 bg-indigo-50/40 text-center space-y-2">
                <div className="font-bold text-slate-900 text-sm">
                  Upload Filled Exam Marks Excel File(s) (.xlsx) — Single or Multiple Sections / Classes
                </div>
                <p className="text-[11px] text-slate-500 max-w-xl mx-auto">
                  You can select <strong>multiple section files at once</strong> (e.g. Section A, Section B, Section C .xlsx files together) OR one combined multi-sheet workbook. Each student&apos;s marks automatically route to their exact Class &amp; Section, and <strong>re-uploading a corrected file automatically replaces previous marks</strong>.
                </p>
                <div className="pt-1">
                  <label className="inline-flex items-center gap-2 px-5 py-2.5 bg-indigo-600 hover:bg-indigo-700 text-white font-bold rounded-xl cursor-pointer shadow-xs">
                    <Upload className="w-4 h-4" />
                    <span>
                      {isParsingMarks
                        ? 'Reading Excel File(s)...'
                        : marksExcelFileNames.length > 0
                        ? `Replace Selected Files (${marksExcelFileNames.length} file${marksExcelFileNames.length > 1 ? 's' : ''})`
                        : 'Select Filled Excel File(s) (.xlsx)'}
                    </span>
                    <input
                      type="file"
                      multiple
                      accept=".xlsx,.xls,.csv"
                      disabled={isParsingMarks || marksScopedStudents.length === 0}
                      onChange={handleUploadMarksExcelFromHub}
                      className="hidden"
                    />
                  </label>
                </div>
                {marksExcelFileNames.length > 0 && (
                  <div className="text-[11px] text-indigo-800 font-semibold pt-1">
                    Selected: {marksExcelFileNames.join(' • ')}
                  </div>
                )}
              </div>
            )}

            {marksParseError && (
              <div className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-900 font-semibold flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
                <span>{marksParseError}</span>
              </div>
            )}

            {marksImportSuccess && (
              <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-900 font-semibold flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                <span>{marksImportSuccess}</span>
              </div>
            )}

            {marksParseResult && (
              <div className="space-y-3 pt-2">
                <div className="flex flex-wrap items-center justify-between gap-2 p-3 rounded-xl bg-slate-50 border border-slate-200">
                  <div className="flex flex-wrap items-center gap-2.5">
                    {marksParseResult.filesProcessed && marksParseResult.filesProcessed > 1 && (
                      <span className="px-2 py-0.5 rounded bg-slate-200 text-slate-800 font-bold">
                        {marksParseResult.filesProcessed} Files
                      </span>
                    )}
                    <span className="font-bold text-slate-800">
                      Sheets: <span className="text-indigo-700">{marksParseResult.sheetUsed}</span>
                    </span>
                    <span className="px-2 py-0.5 rounded bg-emerald-100 text-emerald-800 font-bold">
                      {marksParseResult.validStudentsCount} Students Ready
                    </span>
                    <span className="px-2 py-0.5 rounded bg-indigo-100 text-indigo-800 font-bold">
                      {marksParseResult.recordsToSave.length} Subject Mark Entries
                    </span>
                    {marksParseResult.errorRowsCount > 0 && (
                      <span className="px-2 py-0.5 rounded bg-rose-100 text-rose-800 font-bold">
                        {marksParseResult.errorRowsCount} Row(s) With Errors
                      </span>
                    )}
                  </div>
                  <button
                    type="button"
                    disabled={marksParseResult.recordsToSave.length === 0}
                    onClick={handleConfirmMarksImportFromHub}
                    className="px-5 py-2 bg-emerald-700 hover:bg-emerald-800 disabled:bg-slate-300 text-white font-bold rounded-xl shadow-xs flex items-center gap-1.5"
                  >
                    <Save className="w-4 h-4" />
                    <span>Confirm &amp; Save All Marks ({marksParseResult.recordsToSave.length})</span>
                  </button>
                </div>

                {marksParseResult.scopeSummary && (
                  <div className="px-3 py-2 rounded-lg bg-indigo-50/70 border border-indigo-200 text-[11px] font-semibold text-indigo-900">
                    Breakdown: {marksParseResult.scopeSummary}
                  </div>
                )}

                <div className="border border-slate-200 rounded-xl overflow-x-auto max-h-80">
                  <table className="w-full text-left text-[11px]">
                    <thead className="bg-slate-100 text-slate-600 uppercase font-bold sticky top-0">
                      <tr>
                        <th className="py-2 px-2.5">Class / Sec</th>
                        <th className="py-2 px-2.5">Roll #</th>
                        <th className="py-2 px-2.5">Student Name</th>
                        {marksParseResult.matchedSubjectNames.map((subj) => (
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
                      {marksParseResult.rows.map((row, idx) => (
                        <tr
                          key={`${row.sourceFileName || ''}-${row.sheetName || ''}-${row.rowNumber}-${idx}`}
                          className={row.errors.length > 0 ? 'bg-rose-50/70' : 'hover:bg-slate-50'}
                        >
                          <td className="py-2 px-2.5 font-semibold text-indigo-800 whitespace-nowrap">
                            {row.matchedStudent
                              ? `${row.matchedStudent.className.replace(/\s*\([^)]*\)/g, '')} - ${row.matchedStudent.sectionId}`
                              : [row.excelClass, row.excelSection ? `Sec ${row.excelSection}` : '']
                                  .filter(Boolean)
                                  .join(' ') || '-'}
                          </td>
                          <td className="py-2 px-2.5 font-mono font-bold text-slate-700">
                            {row.matchedStudent?.rollNo || row.excelRollNo}
                          </td>
                          <td className="py-2 px-2.5 font-bold text-slate-900">
                            {row.matchedStudent?.name || row.excelName}
                          </td>
                          {marksParseResult.matchedSubjectNames.map((subj) => {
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
                                ) : cell?.attendanceStatus === 'Leave' ? (
                                  <span
                                    className="px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 text-[10px] font-bold"
                                    title="On Leave (Excluded from obtained & total marks)"
                                  >
                                    Leave
                                  </span>
                                ) : cell?.attendanceStatus === 'Absent' ? (
                                  <span
                                    className="px-1.5 py-0.5 rounded bg-rose-100 text-rose-800 text-[10px] font-extrabold"
                                    title={`Absent (0/${cell.totalMarks} counted in total)`}
                                  >
                                    AB (0/{cell.totalMarks})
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
                            {row.totalMaxEntered > 0
                              ? `${row.totalObtained}/${row.totalMaxEntered}`
                              : row.overallGrade === 'Leave'
                              ? 'Leave'
                              : '-'}
                          </td>
                          <td className="py-2 px-2 text-center font-mono font-bold">
                            {row.overallPct !== null
                              ? `${row.overallPct}%`
                              : row.overallGrade === 'Leave'
                              ? 'Leave'
                              : '-'}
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
        </div>
      )}

      {/* Step 1: Target Class & File Upload */}
      {effectiveImportMode === 'students' && step === 1 && (
        <div className="bg-white rounded-2xl border border-slate-200/80 shadow-xs p-6 space-y-6">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 text-xs">
            <div>
              <label className="block text-slate-600 font-semibold mb-1">Academic Year (Fallback)</label>
              <select
                value={academicYear}
                onChange={(e) => setAcademicYear(e.target.value)}
                className="w-full p-2.5 rounded-xl border border-slate-300 bg-slate-50 font-bold"
              >
                <option value="2026-2027">2026-2027 (Current)</option>
                <option value="2027-2028">2027-2028</option>
              </select>
            </div>

            <div>
              <label className="block text-slate-600 font-semibold mb-1">Default Class (Fallback)</label>
              <select
                value={selectedClassId}
                onChange={(e) => handleDefaultClassChange(e.target.value)}
                className="w-full p-2.5 rounded-xl border border-slate-300 bg-slate-50 font-bold"
              >
                {classes.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name} ({c.category})
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-slate-600 font-semibold mb-1">Default Section (Fallback)</label>
              <select
                value={selectedSectionId}
                onChange={(e) => setSelectedSectionId(e.target.value)}
                className="w-full p-2.5 rounded-xl border border-slate-300 bg-slate-50 font-bold"
              >
                {(selClass?.sections || ['A', 'B', 'C', 'D']).map((sec) => (
                  <option key={sec} value={sec}>
                    Section {sec}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Registration Headings Breakdown */}
          <div className="p-4 rounded-xl bg-emerald-50/70 border border-emerald-200 space-y-2.5">
            <div className="flex items-center gap-1.5 text-xs font-bold text-emerald-950">
              <Info className="w-4 h-4 text-emerald-700 shrink-0" />
              <span>Exact Student Registration Headings Included in Excel Template (12 Columns):</span>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {TEMPLATE_COLUMNS.map((col) => (
                <span
                  key={col.key}
                  className={`px-2 py-0.5 rounded-md text-[11px] font-semibold border ${
                    col.required
                      ? 'bg-white text-emerald-900 border-emerald-300'
                      : 'bg-white/70 text-slate-600 border-slate-200'
                  }`}
                >
                  {col.key}
                  {col.required ? ' *' : ''}
                </span>
              ))}
            </div>
            <p className="text-[11px] text-emerald-800">
              <strong>Multi-Class &amp; Multi-Section Support:</strong> Fill all classes and sections in one Excel sheet (or separate sheets per class/section)—every student automatically routes to the exact <strong>Class</strong> &amp; <strong>Section</strong> listed in Excel (the fallback dropdowns above are only used when a row leaves Class or Section blank). Rows stay at <strong>normal compact height</strong>.
            </p>
          </div>

          {parseError && (
            <div className="p-3 bg-rose-50 border border-rose-200 text-rose-900 rounded-xl text-xs font-semibold flex items-center gap-2">
              <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
              <span>{parseError}</span>
            </div>
          )}

          {/* Two Ways to Bulk Import with Photos */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {/* Option A: Upload Excel File */}
            <div className="border-2 border-dashed border-slate-300 hover:border-emerald-500 rounded-2xl p-6 text-center bg-slate-50/50 hover:bg-emerald-50/20 transition-all flex flex-col justify-between">
              <div>
                <Upload className="w-10 h-10 text-emerald-600 mx-auto mb-2.5" />
                <h3 className="text-sm font-bold text-slate-900">
                  Upload Filled Excel Template (.xlsx / .csv)
                </h3>
                <p className="text-xs text-slate-500 mt-1 max-w-sm mx-auto">
                  Upload your normal-height Excel file, then click the <strong>Paperclip Pin</strong> on any row to attach photos from your computer or phone storage (shows filename only, keeping rows compact).
                </p>
              </div>
              <div className="mt-4">
                <label className="px-5 py-2.5 bg-emerald-700 hover:bg-emerald-800 text-white font-bold rounded-xl text-xs shadow-xs cursor-pointer inline-flex items-center gap-2">
                  <span>{isParsing ? 'Reading File & Extracting Photos...' : 'Select Excel File'}</span>
                  <input
                    type="file"
                    accept=".xlsx, .xls, .csv"
                    onChange={handleFileUpload}
                    disabled={isParsing}
                    className="hidden"
                  />
                </label>
              </div>
            </div>

            {/* Option B: Interactive On-Screen Bulk Template with Clickable Photo Attachment Pins */}
            <div className="border-2 border-emerald-200 hover:border-emerald-500 rounded-2xl p-6 text-center bg-emerald-50/30 hover:bg-emerald-50/60 transition-all flex flex-col justify-between">
              <div>
                <Table className="w-10 h-10 text-indigo-600 mx-auto mb-2.5" />
                <h3 className="text-sm font-bold text-slate-900">
                  Interactive Bulk Template (With Attachment Pin Per Row)
                </h3>
                <p className="text-xs text-slate-600 mt-1 max-w-sm mx-auto">
                  Fill student rows directly in compact normal-height rows—each row has a <strong>Paperclip Attachment Pin</strong> to select a photo from storage and display its file name cleanly.
                </p>
              </div>
              <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
                <button
                  type="button"
                  onClick={() => handleOpenInteractiveTemplate(5)}
                  className="px-5 py-2.5 bg-indigo-700 hover:bg-indigo-800 text-white font-bold rounded-xl text-xs shadow-xs inline-flex items-center gap-2"
                >
                  <Paperclip className="w-4 h-4" />
                  <span>Open Interactive Template Sheet</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Step 2: Validation & Preview */}
      {effectiveImportMode === 'students' && step === 2 && (
        <div className="space-y-4">
          <div className="bg-white rounded-2xl border border-slate-200/80 shadow-xs p-5">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
              <div>
                <span className="text-slate-400">Blank Row Fallback:</span>{' '}
                <strong className="text-slate-900">
                  {selClass?.name} - Section {selectedSectionId} ({academicYear})
                </strong>
                <div className="text-slate-500 mt-0.5">
                  File: <strong>{fileName}</strong> • Total Rows: <strong>{rawRows.length}</strong> • Valid:{' '}
                  <strong className="text-emerald-700">{validatedStudents.filter((s) => s.isValid).length}</strong> • Photos Attached:{' '}
                  <strong className="text-indigo-700">{validatedStudents.filter((s) => Boolean(s.data.photoUrl)).length}</strong>
                </div>
                {studentClassSectionBreakdown.length > 0 && (
                  <div className="flex flex-wrap items-center gap-1.5 mt-2">
                    <span className="text-[11px] font-semibold text-slate-600">Detected Distribution:</span>
                    {studentClassSectionBreakdown.map(([label, count]) => (
                      <span
                        key={label}
                        className={`px-2 py-0.5 rounded-md text-[11px] font-bold border ${
                          label.startsWith('Unrecognized')
                            ? 'bg-rose-50 text-rose-800 border-rose-200'
                            : 'bg-emerald-50 text-emerald-800 border-emerald-200'
                        }`}
                      >
                        {label}: {count}
                      </span>
                    ))}
                  </div>
                )}
                {batchMatchNotice && (
                  <p className="text-[11px] font-semibold text-emerald-700 mt-1">{batchMatchNotice}</p>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => handleAddTemplateRows(1)}
                  className="px-3 py-2 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-200 font-bold rounded-xl inline-flex items-center gap-1 transition-colors"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Add Row</span>
                </button>
                <label className="px-3.5 py-2 bg-indigo-50 hover:bg-indigo-100 text-indigo-800 border border-indigo-200 font-bold rounded-xl cursor-pointer inline-flex items-center gap-1.5 transition-colors">
                  <ImagePlus className="w-3.5 h-3.5" />
                  <span>Batch Upload Photos</span>
                  <input
                    type="file"
                    accept="image/*"
                    multiple
                    onChange={handleBatchPhotoUpload}
                    className="hidden"
                  />
                </label>
                <button
                  type="button"
                  onClick={() => setStep(1)}
                  className="px-3.5 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 font-semibold rounded-xl"
                >
                  Back
                </button>
                <button
                  type="button"
                  onClick={handleConfirmImport}
                  disabled={validatedStudents.filter((s) => s.isValid).length === 0}
                  className="px-5 py-2 bg-emerald-700 hover:bg-emerald-800 text-white font-bold rounded-xl shadow-xs disabled:opacity-50"
                >
                  Confirm & Add ({validatedStudents.filter((s) => s.isValid).length} Students)
                </button>
              </div>
            </div>
            <p className="text-[11px] text-slate-500 mt-2 pt-2 border-t border-slate-100">
              Click the <strong>Paperclip Pin</strong> on any row to attach a photo from your computer or storage—only the file name is shown so row height stays normal and compact.
            </p>
          </div>

          {/* Validation Table with Inline Editable Registration Boxes */}
          <div className="bg-white rounded-2xl border border-slate-200/80 shadow-xs overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 text-slate-600 border-b border-slate-200 uppercase font-semibold text-[11px]">
                  <tr>
                    <th className="py-2 px-3">Status</th>
                    <th className="py-2 px-2">Student Photo (Attach)</th>
                    <th className="py-2 px-2">Class</th>
                    <th className="py-2 px-2">Section</th>
                    <th className="py-2 px-2">Roll No</th>
                    <th className="py-2 px-2">Student Full Name</th>
                    <th className="py-2 px-2">Father Name</th>
                    <th className="py-2 px-2">Admission No</th>
                    <th className="py-2 px-2">Parent Contact</th>
                    <th className="py-2 px-2">Gender &amp; DOB</th>
                    <th className="py-2 px-2">Address</th>
                    <th className="py-2 px-3">Validation</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {validatedStudents.map((item, idx) => {
                    const rowClassObj = classes.find((c) => c.id === item.data.classId) || classes[0];
                    const attachedName =
                      photoFileNames[idx] ||
                      (item.data.photoUrl ? `photo_${item.data.rollNo || idx + 1}.jpg` : '');
                    const hintName = photoHints[idx] || '';

                    return (
                      <tr
                        key={idx}
                        className={!item.isValid ? 'bg-rose-50/60' : 'hover:bg-slate-50'}
                      >
                        <td className="py-1.5 px-3">
                          <div className="flex items-center gap-1">
                            {item.isValid ? (
                              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                            ) : (
                              <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
                            )}
                            {validatedStudents.length > 1 && (
                              <button
                                type="button"
                                title="Remove row"
                                onClick={() => handleRemovePreviewRow(idx)}
                                className="p-0.5 text-slate-300 hover:text-rose-600"
                              >
                                <Trash2 className="w-3 h-3" />
                              </button>
                            )}
                          </div>
                        </td>
                        <td className="py-1.5 px-2 whitespace-nowrap">
                          <div className="flex items-center gap-1">
                            <label
                              title={
                                item.data.photoUrl
                                  ? `Attached: ${attachedName} (click to change file)`
                                  : 'Click paperclip to attach student photo from storage'
                              }
                              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-[11px] font-semibold cursor-pointer transition-colors max-w-[165px] ${
                                item.data.photoUrl
                                  ? 'bg-emerald-50 border-emerald-300 text-emerald-800 hover:bg-emerald-100'
                                  : 'bg-slate-50 border-slate-300 text-slate-700 hover:bg-emerald-50 hover:border-emerald-400'
                              }`}
                            >
                              <Paperclip className="w-3.5 h-3.5 shrink-0" />
                              <span className="truncate">
                                {item.data.photoUrl
                                  ? attachedName
                                  : hintName
                                  ? `Attach (${hintName})`
                                  : 'Attach Photo'}
                              </span>
                              <input
                                type="file"
                                accept="image/*"
                                onChange={(e) => {
                                  const f = e.target.files?.[0];
                                  handleRowPhotoUpload(idx, f);
                                  e.target.value = '';
                                }}
                                className="hidden"
                              />
                            </label>
                            {item.data.photoUrl && (
                              <button
                                type="button"
                                title="Remove attached photo"
                                onClick={() => {
                                  setPhotoFileNames((prev) => {
                                    const next = [...prev];
                                    next[idx] = '';
                                    return next;
                                  });
                                  updatePreviewRow(idx, { photoUrl: undefined });
                                }}
                                className="p-1 text-slate-400 hover:text-rose-600 rounded shrink-0"
                              >
                                <X className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                        </td>
                        <td className="py-1.5 px-2">
                          <select
                            value={item.data.classId}
                            onChange={(e) => updatePreviewRow(idx, { classId: e.target.value })}
                            className={`p-1.5 rounded-lg border font-semibold text-xs ${
                              !item.data.classId
                                ? 'border-rose-400 bg-rose-50 text-rose-800'
                                : 'border-slate-300 bg-white text-slate-800'
                            }`}
                          >
                            {!item.data.classId && (
                              <option value="">Select Class ({item.data.className || 'Required'})</option>
                            )}
                            {classes.map((c) => (
                              <option key={c.id} value={c.id}>
                                {c.name}
                              </option>
                            ))}
                          </select>
                        </td>
                        <td className="py-1.5 px-2">
                          <select
                            value={item.data.sectionId}
                            onChange={(e) => updatePreviewRow(idx, { sectionId: e.target.value })}
                            className="p-1.5 rounded-lg border border-slate-300 bg-white font-semibold text-xs text-slate-800"
                          >
                            {Array.from(
                              new Set([
                                ...(rowClassObj?.sections || ['A', 'B', 'C', 'D']),
                                ...(item.data.sectionId ? [item.data.sectionId] : []),
                              ])
                            ).map((sec) => (
                              <option key={sec} value={sec}>
                                Sec {sec}
                              </option>
                            ))}
                          </select>
                        </td>
                        <td className="py-1.5 px-2">
                          <input
                            type="text"
                            value={item.data.rollNo}
                            onChange={(e) => updatePreviewRow(idx, { rollNo: e.target.value })}
                            className="w-16 p-1.5 rounded-lg border border-slate-300 bg-white font-mono font-bold text-xs text-slate-800 text-center"
                          />
                        </td>
                        <td className="py-1.5 px-2">
                          <input
                            type="text"
                            placeholder="Student full name"
                            value={item.data.name}
                            onChange={(e) => updatePreviewRow(idx, { name: e.target.value })}
                            className="w-36 p-1.5 rounded-lg border border-slate-300 bg-white font-bold text-xs text-slate-900"
                          />
                        </td>
                        <td className="py-1.5 px-2">
                          <input
                            type="text"
                            placeholder="Father name"
                            value={item.data.fatherName}
                            onChange={(e) => updatePreviewRow(idx, { fatherName: e.target.value })}
                            className="w-32 p-1.5 rounded-lg border border-slate-300 bg-white text-xs text-slate-800"
                          />
                        </td>
                        <td className="py-1.5 px-2">
                          <input
                            type="text"
                            value={item.data.admissionNo}
                            onChange={(e) => updatePreviewRow(idx, { admissionNo: e.target.value })}
                            className="w-32 p-1.5 rounded-lg border border-slate-300 bg-white font-mono text-xs text-slate-700"
                          />
                        </td>
                        <td className="py-1.5 px-2">
                          <input
                            type="text"
                            placeholder="0300-1234567"
                            value={item.data.parentContact}
                            onChange={(e) => updatePreviewRow(idx, { parentContact: e.target.value })}
                            className="w-28 p-1.5 rounded-lg border border-slate-300 bg-white font-mono text-xs text-slate-700"
                          />
                        </td>
                        <td className="py-1.5 px-2 whitespace-nowrap">
                          <div className="flex items-center gap-1">
                            <select
                              value={item.data.gender}
                              onChange={(e) =>
                                updatePreviewRow(idx, {
                                  gender: e.target.value as 'Male' | 'Female' | 'Other',
                                })
                              }
                              className="p-1.5 rounded-lg border border-slate-300 bg-white text-xs font-medium"
                            >
                              <option value="Male">Male</option>
                              <option value="Female">Female</option>
                            </select>
                            <input
                              type="date"
                              value={item.data.dob}
                              onChange={(e) => updatePreviewRow(idx, { dob: e.target.value })}
                              className="w-28 p-1.5 rounded-lg border border-slate-300 bg-white font-mono text-[11px]"
                            />
                          </div>
                        </td>
                        <td className="py-1.5 px-2">
                          <input
                            type="text"
                            value={item.data.address}
                            onChange={(e) => updatePreviewRow(idx, { address: e.target.value })}
                            className="w-32 p-1.5 rounded-lg border border-slate-300 bg-white text-xs text-slate-700"
                          />
                        </td>
                        <td className="py-1.5 px-3">
                          {item.isValid ? (
                            <span className="text-emerald-700 font-semibold text-[11px]">
                              Ready
                            </span>
                          ) : (
                            <span className="text-rose-700 font-bold text-[11px]">
                              {item.errors.join('; ')}
                            </span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* Step 3: Success Confirmation */}
      {effectiveImportMode === 'students' && step === 3 && (
        <div className="bg-white rounded-2xl border border-slate-200/80 shadow-xs p-8 text-center space-y-5">
          <div className="w-16 h-16 rounded-full bg-emerald-100 text-emerald-700 flex items-center justify-center mx-auto">
            <CheckCircle2 className="w-8 h-8" />
          </div>
          <h3 className="text-lg font-bold text-slate-900">
            Successfully Registered {importedStudents.length} Students!
          </h3>
          <p className="text-xs text-slate-500 max-w-md mx-auto">
            All valid students have been added to Green Island Foundation School with full personal details and portfolios ready.
          </p>

          {importedStudents.length > 0 && (
            <div className="max-w-xl mx-auto bg-slate-50 rounded-xl border border-slate-200 p-3 text-left max-h-48 overflow-y-auto divide-y divide-slate-200/70 text-xs">
              {importedStudents.map((s) => (
                <div key={s.id} className="py-1.5 flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2.5">
                    {s.photoUrl ? (
                      <img
                        src={s.photoUrl}
                        alt={s.name}
                        className="w-7 h-9 rounded object-cover border border-slate-200 shrink-0"
                      />
                    ) : (
                      <div className="w-7 h-9 rounded bg-emerald-700 text-white flex items-center justify-center font-bold text-xs shrink-0">
                        {s.name.charAt(0)}
                      </div>
                    )}
                    <div>
                      <span className="font-bold text-slate-900">{s.name}</span>{' '}
                      <span className="text-slate-500">
                        (Roll #{s.rollNo} • {s.className} - Sec {s.sectionId})
                      </span>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => onNavigateToStudent(s.id)}
                    className="text-emerald-700 font-bold hover:underline shrink-0"
                  >
                    Open Portfolio →
                  </button>
                </div>
              ))}
            </div>
          )}

          <div className="pt-2 flex justify-center space-x-3">
            <button
              type="button"
              onClick={() => {
                setStep(1);
                setRawRows([]);
                setValidatedStudents([]);
                setImportedStudents([]);
              }}
              className="px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 font-semibold rounded-xl text-xs"
            >
              Import More Students
            </button>
            <button
              type="button"
              onClick={() => onNavigateToStudent('')}
              className="px-5 py-2 bg-emerald-700 hover:bg-emerald-800 text-white font-bold rounded-xl text-xs shadow-xs"
            >
              Open Student Directory →
            </button>
          </div>
        </div>
      )}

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
                    Remove uploaded marks for selected class(es) so you can re-upload clean Excel sheets.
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
                    const count = marksCountByClass.get(c.id) || 0;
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

              {activeMarksExamGroup && (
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
                      <div className="font-bold">Only {activeMarksExamGroup.name}</div>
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
                    {marksCountToClean} subject mark entries will be permanently removed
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
                disabled={cleanClassIds.length === 0 || marksCountToClean === 0}
                onClick={handleConfirmCleanMarks}
                className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 disabled:bg-slate-300 disabled:cursor-not-allowed text-white font-bold text-xs flex items-center gap-1.5 shadow-xs"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Confirm Clean Marks ({marksCountToClean})</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
