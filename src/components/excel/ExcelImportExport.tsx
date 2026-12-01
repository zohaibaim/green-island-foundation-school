import React, { useState, useMemo } from 'react';
import { StorageService } from '../../db/storage';
import { useAuth } from '../../context/AuthContext';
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
  parseExamMarksExcelFile,
  ParsedExamWorkbookResult,
} from '../../utils/examExcelUtils';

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
  const { currentUser, canEnterMarksForSubject } = useAuth();
  const classes = StorageService.getClasses();

  const [importMode, setImportMode] = useState<'students' | 'exam_marks'>('students');

  // Exam Marks Bulk Import State
  const [marksClassId, setMarksClassId] = useState<string>(classes[0]?.id || 'c9');
  const [marksSectionId, setMarksSectionId] = useState<string>(classes[0]?.sections[0] || 'A');
  const [marksExamId, setMarksExamId] = useState<string>('');
  const [marksExcelFileName, setMarksExcelFileName] = useState<string>('');
  const [marksParseError, setMarksParseError] = useState<string>('');
  const [marksParseResult, setMarksParseResult] = useState<ParsedExamWorkbookResult | null>(null);
  const [marksImportSuccess, setMarksImportSuccess] = useState<string>('');
  const [isParsingMarks, setIsParsingMarks] = useState<boolean>(false);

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

  // Case-insensitive & alias-friendly column lookup
  const getCell = (row: Record<string, any>, aliases: string[]): any => {
    const normalizedKeys = new Map<string, any>();
    Object.keys(row).forEach((k) => {
      normalizedKeys.set(k.trim().toLowerCase().replace(/[\s_*]+/g, ' '), row[k]);
    });
    for (const alias of aliases) {
      const norm = alias.trim().toLowerCase().replace(/[\s_*]+/g, ' ');
      if (normalizedKeys.has(norm)) {
        const v = normalizedKeys.get(norm);
        if (v !== undefined && v !== null && String(v).trim() !== '') {
          return v;
        }
      }
    }
    return '';
  };

  // Resolve Class string from Excel (handles "Class IX", "IX", "9", "Class 9", "O Level 1", "OL1", etc.)
  const resolveClassFromExcel = (rawClassVal: any) => {
    const val = String(rawClassVal ?? '').trim();
    if (!val) {
      return classes.find((c) => c.id === selectedClassId) || classes[0];
    }
    const lower = val.toLowerCase().replace(/\s+/g, ' ');
    const romanMap: Record<string, string> = {
      '1': 'i', 'i': 'i', 'class 1': 'class i', 'class i': 'class i',
      '2': 'ii', 'ii': 'ii', 'class 2': 'class ii', 'class ii': 'class ii',
      '3': 'iii', 'iii': 'iii', 'class 3': 'class iii', 'class iii': 'class iii',
      '4': 'iv', 'iv': 'iv', 'class 4': 'class iv', 'class iv': 'class iv',
      '5': 'v', 'v': 'v', 'class 5': 'class v', 'class v': 'class v',
      '6': 'vi', 'vi': 'vi', 'class 6': 'class vi', 'class vi': 'class vi',
      '7': 'vii', 'vii': 'vii', 'class 7': 'class vii', 'class vii': 'class vii',
      '8': 'viii', 'viii': 'viii', 'class 8': 'class viii', 'class viii': 'class viii',
      '9': 'ix', 'ix': 'ix', 'class 9': 'class ix', 'class ix': 'class ix',
      '10': 'x', 'x': 'x', 'class 10': 'class x', 'class x': 'class x',
      'ol1': 'o level 1', 'o-level 1': 'o level 1', 'o level 1': 'o level 1',
      'ol2': 'o level 2', 'o-level 2': 'o level 2', 'o level 2': 'o level 2',
    };

    const normalized = romanMap[lower] || lower;
    const matched = classes.find((c) => {
      const cname = c.name.toLowerCase();
      return (
        cname === lower ||
        cname === normalized ||
        cname.replace('class ', '') === normalized ||
        c.id.toLowerCase() === lower
      );
    });
    return matched || null;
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
      if (!payload.classId) errors.push('Valid Class required');
      if (!payload.sectionId) errors.push('Valid Section required');

      const admKey = payload.admissionNo.trim().toLowerCase();
      const rollKey = `${payload.classId}|${payload.sectionId}|${payload.rollNo.trim().toLowerCase()}`;

      const dupAdmDb = Boolean(admKey) && dbStudents.some((s) => s.admissionNo.trim().toLowerCase() === admKey);
      const dupRollDb = dbStudents.some(
        (s) =>
          s.classId === payload.classId &&
          s.sectionId.toUpperCase() === payload.sectionId.toUpperCase() &&
          s.rollNo.trim().toLowerCase() === payload.rollNo.trim().toLowerCase()
      );
      const dupAdmBatch = Boolean(admKey) && seenAdm.has(admKey);
      const dupRollBatch = seenClassRoll.has(rollKey);

      if (dupAdmDb || dupAdmBatch) errors.push(`Duplicate Admission No (${payload.admissionNo})`);
      if (dupRollDb || dupRollBatch) errors.push(`Roll #${payload.rollNo} duplicate in ${payload.className}-${payload.sectionId}`);

      if (admKey) seenAdm.add(admKey);
      seenClassRoll.add(rollKey);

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
        const wb = XLSX.read(buffer, { type: 'array', cellDates: true });
        const wsName = wb.SheetNames[0];
        const ws = wb.Sheets[wsName];
        const data = XLSX.utils.sheet_to_json(ws, { defval: '', raw: false }) as any[];
        const nonEmptyRows = data.filter((r) =>
          Object.values(r).some((v) => v !== undefined && v !== null && String(v).trim() !== '')
        );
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

            let resolvedPhoto = embeddedPhotos.get(excelRowIdx) || '';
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
      const rawClass = getCell(row, ['Class', 'Class Name', 'Grade', 'ClassName']);
      const rawSection = getCell(row, ['Section', 'Sec', 'Section Name', 'SectionName']);
      const resolvedCls = resolveClassFromExcel(rawClass);
      const fallbackCls = classes.find((c) => c.id === selectedClassId) || classes[0];
      const finalCls = resolvedCls || fallbackCls;

      const cleanSectionRaw = String(rawSection || selectedSectionId || 'A')
        .trim()
        .toUpperCase()
        .replace(/^SECTION\s+/i, '');
      const finalSectionId = cleanSectionRaw || finalCls?.sections[0] || 'A';

      const name = String(getCell(row, ['Student Full Name', 'Student Name', 'Full Name', 'Name', 'StudentName'])).trim();
      const fatherName = String(getCell(row, ['Father Name', "Father's Name", 'Father', 'FatherName'])).trim();
      const motherName = String(getCell(row, ['Mother Name', "Mother's Name", 'Mother', 'MotherName'])).trim();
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
        classId: finalCls?.id || selectedClassId,
        sectionId: finalSectionId,
        className: finalCls?.name || (String(rawClass) || 'Class IX'),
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
    const added: Student[] = [];
    validatedStudents.forEach((item) => {
      if (item.isValid) {
        const created = StorageService.addStudent(item.data);
        added.push(created);
      }
    });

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
        Percentage: m.percentage,
        Grade: m.grade,
      }))
    );
    XLSX.utils.book_append_sheet(wb, wsMarks, 'Exam_Marks');

    XLSX.writeFile(wb, `GIFS_Master_All_Data_${new Date().toISOString().split('T')[0]}.xlsx`);
  };

  const selClass = classes.find((c) => c.id === selectedClassId) || classes[0];

  // Exam Marks computed helpers
  const allExamsList = StorageService.getExaminations();
  const allStudentsList = StorageService.getStudents();
  const allMarksList = StorageService.getMarks();
  const marksClassObj = classes.find((c) => c.id === marksClassId) || classes[0];
  const marksAvailableSections = marksClassObj?.sections || ['A', 'B', 'C', 'D'];

  const marksExamsForClass = useMemo(() => {
    return allExamsList.filter(
      (ex) => ex.classId === marksClassId && (ex.sectionId === 'ALL' || ex.sectionId === marksSectionId)
    );
  }, [allExamsList, marksClassId, marksSectionId]);

  const activeMarksExam =
    marksExamsForClass.find((ex) => ex.id === marksExamId) || marksExamsForClass[0] || null;

  const marksSectionStudents = useMemo(() => {
    return allStudentsList.filter(
      (s) => s.classId === marksClassId && s.sectionId === marksSectionId && s.status === 'Active'
    );
  }, [allStudentsList, marksClassId, marksSectionId]);

  const handleMarksClassChange = (newClassId: string) => {
    setMarksClassId(newClassId);
    const cls = classes.find((c) => c.id === newClassId);
    if (cls && cls.sections.length > 0 && !cls.sections.includes(marksSectionId)) {
      setMarksSectionId(cls.sections[0]);
    }
    setMarksParseResult(null);
    setMarksParseError('');
    setMarksImportSuccess('');
  };

  const handleDownloadMarksTemplateFromHub = (allSections = false) => {
    if (!activeMarksExam || !marksClassObj) return;
    if (allSections) {
      exportExamAllSectionsWorkbook(activeMarksExam, marksClassObj, allStudentsList, allMarksList);
    } else {
      exportExamSectionTemplateWorkbook(
        activeMarksExam,
        marksClassObj,
        marksSectionId,
        allStudentsList,
        allMarksList
      );
    }
  };

  const handleUploadMarksExcelFromHub = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !activeMarksExam) return;

    setMarksExcelFileName(file.name);
    setMarksParseError('');
    setMarksImportSuccess('');
    setMarksParseResult(null);
    setIsParsingMarks(true);

    try {
      const parsed = await parseExamMarksExcelFile(
        file,
        activeMarksExam,
        marksClassId,
        marksSectionId,
        marksSectionStudents,
        canEnterMarksForSubject,
        currentUser
      );
      setMarksParseResult(parsed);
    } catch (err: any) {
      setMarksParseError(err?.message || 'Could not read Excel marks file.');
    } finally {
      setIsParsingMarks(false);
    }
  };

  const handleConfirmMarksImportFromHub = () => {
    if (!marksParseResult || !activeMarksExam || marksParseResult.recordsToSave.length === 0) return;
    StorageService.saveBulkMarks(marksParseResult.recordsToSave);
    setMarksImportSuccess(
      `Successfully saved ${marksParseResult.recordsToSave.length} subject mark entries for ${marksParseResult.validStudentsCount} students in ${marksClassObj?.name} - Section ${marksSectionId} (${activeMarksExam.name})!`
    );
    setMarksParseResult(null);
    setMarksExcelFileName('');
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
                {importMode === 'students'
                  ? 'Bulk Student Registration & Master Excel Export'
                  : 'Bulk Exam Marks Import (Class & Section Wise)'}
              </h2>
              <p className="text-xs text-slate-500">
                {importMode === 'students'
                  ? 'Download the complete Excel template with all Student Registration headings, fill student rows, and import all at once'
                  : 'Select Class, Section & Exam → Export Excel Marks Template → Fill all subject marks → Import back to update every student automatically'}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {importMode === 'students' && (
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
        </div>

        {/* Mode Switcher */}
        <div className="flex flex-wrap items-center gap-2 pt-3 border-t border-slate-100">
          <button
            type="button"
            onClick={() => setImportMode('students')}
            className={`px-4 py-2 rounded-xl text-xs font-bold flex items-center gap-2 transition-colors ${
              importMode === 'students'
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
              importMode === 'exam_marks'
                ? 'bg-indigo-600 text-white shadow-xs'
                : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
            }`}
          >
            <GraduationCap className="w-4 h-4" />
            <span>Bulk Exam Marks Import (Class & Section)</span>
          </button>
        </div>

        {/* Wizard Step Pills (Students mode only) */}
        {importMode === 'students' && (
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
      {importMode === 'exam_marks' && (
        <div className="space-y-5">
          <div className="bg-white rounded-2xl border border-slate-200/80 shadow-xs p-5 space-y-4 text-xs">
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <div>
                <label className="block font-bold text-slate-600 mb-1">1. Select Class</label>
                <select
                  value={marksClassId}
                  onChange={(e) => handleMarksClassChange(e.target.value)}
                  className="w-full p-2.5 rounded-xl border border-slate-300 bg-slate-50 font-semibold text-slate-900"
                >
                  {classes.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name} ({c.category})
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block font-bold text-slate-600 mb-1">2. Select Section</label>
                <select
                  value={marksSectionId}
                  onChange={(e) => {
                    setMarksSectionId(e.target.value);
                    setMarksParseResult(null);
                    setMarksParseError('');
                  }}
                  className="w-full p-2.5 rounded-xl border border-slate-300 bg-slate-50 font-semibold text-slate-900"
                >
                  {marksAvailableSections.map((sec) => (
                    <option key={sec} value={sec}>
                      Section {sec}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block font-bold text-slate-600 mb-1">
                  3. Select Created Examination ({marksExamsForClass.length})
                </label>
                <select
                  value={activeMarksExam?.id || ''}
                  onChange={(e) => {
                    setMarksExamId(e.target.value);
                    setMarksParseResult(null);
                    setMarksParseError('');
                  }}
                  className="w-full p-2.5 rounded-xl border border-slate-300 bg-slate-50 font-bold text-slate-900"
                >
                  {marksExamsForClass.length === 0 ? (
                    <option value="">No Exam Configured for {marksClassObj?.name}</option>
                  ) : (
                    marksExamsForClass.map((ex) => (
                      <option key={ex.id} value={ex.id}>
                        {ex.name} ({ex.category}) — Total: {ex.totalExamMarks}
                      </option>
                    ))
                  )}
                </select>
              </div>
            </div>

            {activeMarksExam ? (
              <div className="p-4 rounded-xl bg-emerald-50 border border-emerald-200 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                <div className="space-y-1">
                  <div className="font-bold text-emerald-950 text-sm">
                    {marksClassObj?.name} - Section {marksSectionId} • {activeMarksExam.name}
                  </div>
                  <div className="text-[11px] text-emerald-800">
                    Active Students: <strong>{marksSectionStudents.length}</strong> • Allowed Subjects:{' '}
                    <strong>{activeMarksExam.subjects.map((s) => `${s.subjectName} (${s.totalMarks})`).join(', ')}</strong>
                  </div>
                  <div className="text-[11px] text-emerald-700">
                    Template includes Roll #, GR #, Student Name, Father Name, Exam Name, all Subject columns, Total Obtained, Percentage (%) & Grade formulas.
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => handleDownloadMarksTemplateFromHub(false)}
                    className="px-4 py-2 bg-emerald-700 hover:bg-emerald-800 text-white font-bold rounded-xl shadow-xs flex items-center gap-1.5"
                  >
                    <Download className="w-4 h-4" />
                    <span>Download Section {marksSectionId} Template</span>
                  </button>
                  {activeMarksExam.sectionId === 'ALL' && marksAvailableSections.length > 1 && (
                    <button
                      type="button"
                      onClick={() => handleDownloadMarksTemplateFromHub(true)}
                      className="px-3.5 py-2 bg-white hover:bg-emerald-100 text-emerald-800 border border-emerald-300 font-bold rounded-xl flex items-center gap-1.5"
                    >
                      <FileSpreadsheet className="w-4 h-4" />
                      <span>All Sections (.xlsx)</span>
                    </button>
                  )}
                </div>
              </div>
            ) : (
              <div className="p-4 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 font-semibold flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0" />
                <span>
                  No examination configured for {marksClassObj?.name} - Section {marksSectionId} yet. Go to Examinations & Marks → Create & Configure Exams first.
                </span>
              </div>
            )}

            {activeMarksExam && (
              <div className="p-6 rounded-xl border-2 border-dashed border-indigo-200 bg-indigo-50/40 text-center space-y-2">
                <div className="font-bold text-slate-900 text-sm">
                  Upload Filled Exam Marks Excel (.xlsx) for {marksClassObj?.name} - Section {marksSectionId}
                </div>
                <p className="text-[11px] text-slate-500 max-w-lg mx-auto">
                  After entering subject marks in the downloaded Excel sheet, upload it here to update all students and subjects at once.
                </p>
                <div className="pt-1">
                  <label className="inline-flex items-center gap-2 px-5 py-2.5 bg-indigo-600 hover:bg-indigo-700 text-white font-bold rounded-xl cursor-pointer shadow-xs">
                    <Upload className="w-4 h-4" />
                    <span>
                      {isParsingMarks
                        ? 'Reading Excel...'
                        : marksExcelFileName
                        ? `Replace File (${marksExcelFileName})`
                        : 'Select Filled Excel File (.xlsx)'}
                    </span>
                    <input
                      type="file"
                      accept=".xlsx,.xls,.csv"
                      disabled={isParsingMarks || marksSectionStudents.length === 0}
                      onChange={handleUploadMarksExcelFromHub}
                      className="hidden"
                    />
                  </label>
                </div>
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
                  <div className="flex flex-wrap items-center gap-3">
                    <span className="font-bold text-slate-800">
                      Sheet: <span className="text-indigo-700">{marksParseResult.sheetUsed}</span>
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
                    <span>Confirm & Save All Marks ({marksParseResult.recordsToSave.length})</span>
                  </button>
                </div>

                <div className="border border-slate-200 rounded-xl overflow-x-auto max-h-80">
                  <table className="w-full text-left text-[11px]">
                    <thead className="bg-slate-100 text-slate-600 uppercase font-bold sticky top-0">
                      <tr>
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
                      {marksParseResult.rows.map((row) => (
                        <tr
                          key={row.rowNumber}
                          className={row.errors.length > 0 ? 'bg-rose-50/70' : 'hover:bg-slate-50'}
                        >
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
        </div>
      )}

      {/* Step 1: Target Class & File Upload */}
      {importMode === 'students' && step === 1 && (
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
              Excel rows stay at <strong>normal compact height</strong>: write a photo filename (or leave blank) in <strong>Student Photo</strong>, then click the <strong>Paperclip Pin (Attach Photo)</strong> on each row after upload—only the file name is shown so rows never stretch.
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
      {importMode === 'students' && step === 2 && (
        <div className="space-y-4">
          <div className="bg-white rounded-2xl border border-slate-200/80 shadow-xs p-5">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
              <div>
                <span className="text-slate-400">Default Fallback:</span>{' '}
                <strong className="text-slate-900">
                  {selClass?.name} - Section {selectedSectionId} ({academicYear})
                </strong>
                <div className="text-slate-500 mt-0.5">
                  File: <strong>{fileName}</strong> • Total Rows: <strong>{rawRows.length}</strong> • Valid:{' '}
                  <strong className="text-emerald-700">{validatedStudents.filter((s) => s.isValid).length}</strong> • Photos Attached:{' '}
                  <strong className="text-indigo-700">{validatedStudents.filter((s) => Boolean(s.data.photoUrl)).length}</strong>
                </div>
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
                            className="p-1.5 rounded-lg border border-slate-300 bg-white font-semibold text-xs text-slate-800"
                          >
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
                            {(rowClassObj?.sections || ['A', 'B', 'C', 'D']).map((sec) => (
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
      {importMode === 'students' && step === 3 && (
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
    </div>
  );
};
