import * as XLSX from 'xlsx';
import { ClassGrade } from '../types';
import { normalizeSectionCode } from './examExcelUtils';

const ROMAN_TO_INT: Record<string, string> = {
  i: '1',
  ii: '2',
  iii: '3',
  iv: '4',
  v: '5',
  vi: '6',
  vii: '7',
  viii: '8',
  ix: '9',
  x: '10',
  xi: '11',
  xii: '12',
};

const INT_TO_ROMAN: Record<string, string> = {
  '1': 'i',
  '2': 'ii',
  '3': 'iii',
  '4': 'iv',
  '5': 'v',
  '6': 'vi',
  '7': 'vii',
  '8': 'viii',
  '9': 'ix',
  '10': 'x',
  '11': 'xi',
  '12': 'xii',
};

const SKIPPED_GUIDE_SHEETS = new Set([
  'photo_guide',
  'photo guide',
  'instructions',
  'instruction',
  'guide',
  'exam_details',
  'exam details',
  'readme',
]);

/**
 * Generates canonical comparison keys for any class label (handles Roman/Arabic numerals,
 * ECD 1 <-> ECD I, Grade/Std/Class prefixes, O Level aliases, ordinals, and parentheticals like "(Regular)").
 */
export function buildClassAliasKeys(raw: string): string[] {
  let cleaned = String(raw ?? '')
    .trim()
    .toLowerCase()
    .replace(/\s*\([^)]*\)/g, ' ') // strip "(Regular)", "(O Level)", "(Morning)", etc.
    .replace(/[._:]+/g, ' ')
    .replace(/\s*[-–—/]\s*/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  if (!cleaned) return [];

  // Normalize ordinals like 7th -> 7, 1st -> 1, 2nd -> 2, 3rd -> 3
  cleaned = cleaned.replace(/\b(\d{1,2})(?:st|nd|rd|th)\b/g, '$1');

  // Normalize common school aliases
  cleaned = cleaned
    .replace(/^(?:grade|gr|standard|std|cls)\s+/i, 'class ')
    .replace(/^ece\s+/i, 'ecd ')
    .replace(/^ecd(\d+|i{1,3}|iv|v)\b/i, 'ecd $1')
    .replace(/^(?:o['’\s-]*level|olevel|ol)\s*(\d+|i{1,2})\b/i, 'o level $1')
    .replace(/^class(\d+|i{1,3}|iv|v|vi{0,3}|ix|x|xi{0,2})\b/i, 'class $1')
    .replace(/\s+/g, ' ')
    .trim();

  const keys = new Set<string>([cleaned]);

  // Swap trailing Roman <-> Arabic tokens (including before optional trailing section like "class 9 a")
  const tokens = cleaned.split(' ');

  const addRomanArabicVariants = (toks: string[]) => {
    const out: string[] = [toks.join(' ')];
    for (let i = 0; i < toks.length; i++) {
      const t = toks[i];
      if (INT_TO_ROMAN[t]) {
        const copy = [...toks];
        copy[i] = INT_TO_ROMAN[t];
        out.push(copy.join(' '));
      } else if (ROMAN_TO_INT[t]) {
        const copy = [...toks];
        copy[i] = ROMAN_TO_INT[t];
        out.push(copy.join(' '));
      }
    }
    return out;
  };

  addRomanArabicVariants(tokens).forEach((v) => keys.add(v));

  // If prefixless single number/Roman or "<num/roman> <sec>" (e.g. "7", "x a"), also add "class ..." variants
  if (INT_TO_ROMAN[tokens[0]] || ROMAN_TO_INT[tokens[0]]) {
    if (tokens.length === 1) {
      const numTok = ROMAN_TO_INT[tokens[0]] || tokens[0];
      const romTok = INT_TO_ROMAN[tokens[0]] || tokens[0];
      keys.add(`class ${numTok}`);
      keys.add(`class ${romTok}`);
      keys.add(numTok);
      keys.add(romTok);
    } else {
      addRomanArabicVariants(tokens).forEach((v) => keys.add(`class ${v}`));
    }
  }

  // If starts with "class <num/roman> ...", also allow bare "<num/roman> ..."
  if (tokens[0] === 'class' && tokens.length >= 2) {
    const rest = tokens.slice(1);
    addRomanArabicVariants(rest).forEach((v) => keys.add(v));
  }

  return Array.from(keys);
}

/**
 * Extracts trailing section marker ONLY when not already part of the class name itself
 * (guards against treating Roman numerals I / V / X in "Class I" or "ECD V" as sections).
 */
export function splitCombinedClassAndSection(raw: string): {
  baseClassText: string;
  extractedSection: string;
} {
  const trimmed = String(raw ?? '')
    .trim()
    .replace(/\s*\((?:regular|o\s*level|morning|afternoon|boys|girls)\)\s*/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  if (!trimmed) {
    return { baseClassText: '', extractedSection: '' };
  }

  // Explicit delimiter + Section: "Class VII - Section B", "Class VII - Sec B", "Class VII (B)", "Class VII - B", "Class 7 / B"
  const explicitMatch = trimmed.match(
    /^(.+?)(?:\s*[-–—/,]\s*|\s*\(\s*)(?:section|sec\.?)?\s*([A-Za-z])(?:\s*\))?$/i
  );
  if (explicitMatch && explicitMatch[1].trim()) {
    return {
      baseClassText: explicitMatch[1].trim(),
      extractedSection: normalizeSectionCode(explicitMatch[2]),
    };
  }

  // Explicit keyword "Sec B" or "Section B" even with space separator
  const keywordMatch = trimmed.match(/^(.+?)\s+(?:section|sec\.?)\s*[-–—:]?\s*([A-Za-z])$/i);
  if (keywordMatch && keywordMatch[1].trim()) {
    return {
      baseClassText: keywordMatch[1].trim(),
      extractedSection: normalizeSectionCode(keywordMatch[2]),
    };
  }

  // Compact suffix like "7B", "9A", "10C"
  const compactDigitSec = trimmed.match(/^((?:class\s*|grade\s*|gr\s*|std\s*)?\d{1,2})\s*([A-Ha-h])$/i);
  if (compactDigitSec) {
    return {
      baseClassText: compactDigitSec[1].trim(),
      extractedSection: normalizeSectionCode(compactDigitSec[2]),
    };
  }

  // Space-separated trailing section letter (A-H excluding Roman I/V to never break "ECD I" or "Class V")
  const spaceLetterMatch = trimmed.match(/^(.+?)\s+([A-Ha-h])$/i);
  if (spaceLetterMatch) {
    const letter = spaceLetterMatch[2].toUpperCase();
    if (!['I', 'V'].includes(letter)) {
      return {
        baseClassText: spaceLetterMatch[1].trim(),
        extractedSection: letter,
      };
    }
  }

  return { baseClassText: trimmed, extractedSection: '' };
}

function findMatchingClass(text: string, classes: ClassGrade[]): ClassGrade | null {
  const rawLower = String(text ?? '').trim().toLowerCase();
  if (!rawLower) return null;

  // 1. Direct ID match
  const byId = classes.find((c) => c.id.trim().toLowerCase() === rawLower);
  if (byId) return byId;

  // 2. Canonical alias key intersection (prefer longest/exact key overlap)
  const targetKeys = buildClassAliasKeys(text);
  if (targetKeys.length === 0) return null;
  const targetKeySet = new Set(targetKeys);

  // First check exact normalized full-string match against class name (with/without "(Regular)")
  const directNorm = targetKeys[0];
  const exactHit = classes.find((c) => {
    const cKeys = buildClassAliasKeys(c.name);
    return cKeys[0] === directNorm;
  });
  if (exactHit) return exactHit;

  // Then check full alias key overlap (e.g. "Class 7" <-> "Class VII", "ECD 1" <-> "ECD I")
  const aliasHit = classes.find((c) => {
    const cKeys = buildClassAliasKeys(c.name);
    return cKeys.some((k) => targetKeySet.has(k));
  });
  return aliasHit || null;
}

export interface ResolvedStudentClassResult {
  classObj: ClassGrade | null;
  extractedSection: string;
  usedFallback: boolean;
  unrecognizedClassText: string;
}

/**
 * Resolves a student's Class & optional embedded Section from Excel row values + sheet/banner hints.
 * Also supports schools with section-split class definitions (e.g. Excel has Class="X" & Section="A"
 * while system has "Class X A", "Class X B", etc.).
 * Never silently dumps an explicit unrecognized Class string into ECD I / fallback.
 */
export function resolveStudentClassAndSection(
  rawClassVal: any,
  classes: ClassGrade[],
  fallbackClassId: string,
  sheetClassHint?: string,
  rawSectionVal?: any,
  sheetSectionHint?: string
): ResolvedStudentClassResult {
  const rawText = String(rawClassVal ?? '').trim();
  const hintText = String(sheetClassHint ?? '').trim();
  const knownSection =
    normalizeSectionCode(String(rawSectionVal ?? '')) ||
    normalizeSectionCode(String(sheetSectionHint ?? ''));

  const tryResolveText = (inputText: string): { classObj: ClassGrade; extractedSection: string } | null => {
    if (!inputText) return null;

    // Step 1: Match full string first (preserves distinct classes like "Class IX A", "Class X D", "ECD I", "Class V")
    const direct = findMatchingClass(inputText, classes);
    if (direct) {
      const clsSecSuffix = direct.name.match(/\s+([A-Da-d])$/);
      return {
        classObj: direct,
        extractedSection: clsSecSuffix ? clsSecSuffix[1].toUpperCase() : '',
      };
    }

    // Step 2: Split trailing section ("Class VII - B", "Class 7 B", "7-C", "ECD 1 - A") and match base class
    const { baseClassText, extractedSection } = splitCombinedClassAndSection(inputText);
    if (baseClassText && baseClassText !== inputText) {
      const baseMatched = findMatchingClass(baseClassText, classes);
      if (baseMatched) {
        return { classObj: baseMatched, extractedSection };
      }
    }

    // Step 3: If school defines section-split classes ("Class X A", "Class IX B") and Excel has Class="X" + Section="A"
    const secToAppend = extractedSection || knownSection;
    if (secToAppend) {
      const cleanBase = (baseClassText || inputText).replace(/\s*\([^)]*\)/g, '').trim();
      const combinedMatch =
        findMatchingClass(`${cleanBase} ${secToAppend}`, classes) ||
        findMatchingClass(`${inputText} ${secToAppend}`, classes);
      if (combinedMatch) {
        return { classObj: combinedMatch, extractedSection: secToAppend };
      }
    }

    return null;
  };

  if (rawText) {
    const resolved = tryResolveText(rawText);
    if (resolved) {
      return {
        classObj: resolved.classObj,
        extractedSection: resolved.extractedSection,
        usedFallback: false,
        unrecognizedClassText: '',
      };
    }
    return {
      classObj: null,
      extractedSection: splitCombinedClassAndSection(rawText).extractedSection,
      usedFallback: false,
      unrecognizedClassText: rawText,
    };
  }

  if (hintText) {
    const resolvedFromHint = tryResolveText(hintText);
    if (resolvedFromHint) {
      return {
        classObj: resolvedFromHint.classObj,
        extractedSection: resolvedFromHint.extractedSection,
        usedFallback: false,
        unrecognizedClassText: '',
      };
    }
  }

  const fallbackCls = classes.find((c) => c.id === fallbackClassId) || classes[0] || null;
  return {
    classObj: fallbackCls,
    extractedSection: '',
    usedFallback: true,
    unrecognizedClassText: '',
  };
}

const STUDENT_HEADER_KEYWORDS = [
  'student full name',
  'student name',
  'full name',
  'name',
  'admission',
  'adm no',
  'class',
  'grade',
  'section',
  'sec',
  'roll',
  'father',
  'gender',
  'dob',
  'date of birth',
  'contact',
  'phone',
  'mobile',
  'address',
];

function scoreHeaderRow(cells: any[]): number {
  let score = 0;
  for (const c of cells) {
    const text = String(c ?? '')
      .trim()
      .toLowerCase()
      .replace(/[*_:]+/g, ' ')
      .replace(/\s+/g, ' ');
    if (!text || text.length > 45) continue;
    if (STUDENT_HEADER_KEYWORDS.some((kw) => text === kw || text.includes(kw))) {
      score++;
    }
  }
  return score;
}

function extractHintsFromSheetNameAndBanners(
  sheetName: string,
  bannerLines: string[],
  classes: ClassGrade[]
): { sheetClassHint: string; sheetSectionHint: string } {
  let sheetClassHint = '';
  let sheetSectionHint = '';

  const inspectCandidate = (text: string) => {
    const clean = String(text ?? '').trim();
    if (!clean) return;

    // Look for explicit "Class: ..." or "Section: ..." tags
    const clsTag = clean.match(/class\s*[:=-]\s*([^|,\n]+)/i);
    if (clsTag && !sheetClassHint) {
      const candidate = clsTag[1].trim();
      const test = resolveStudentClassAndSection(candidate, classes, '');
      if (test.classObj) {
        sheetClassHint = test.classObj.name;
        if (test.extractedSection && !sheetSectionHint) {
          sheetSectionHint = test.extractedSection;
        }
      }
    }

    const secTag = clean.match(/\b(?:section|sec\.?)\s*[:=-]?\s*([A-Ha-h])\b/i);
    if (secTag && !sheetSectionHint) {
      sheetSectionHint = secTag[1].toUpperCase();
    }

    if (!sheetClassHint) {
      // Check whole string (e.g. sheet tab named "Class VII - B" or "ECD I" or "7-A")
      const directTest = resolveStudentClassAndSection(clean.replace(/[_]+/g, ' '), classes, '');
      if (directTest.classObj) {
        sheetClassHint = directTest.classObj.name;
        if (directTest.extractedSection && !sheetSectionHint) {
          sheetSectionHint = directTest.extractedSection;
        }
      }
    }
  };

  bannerLines.forEach(inspectCandidate);
  inspectCandidate(sheetName);

  return { sheetClassHint, sheetSectionHint };
}

export interface ParsedStudentSheetRow extends Record<string, any> {
  __rowNum__: number;
  __sheetIdx: number;
  __sheetName: string;
  __sheetClassHint: string;
  __sheetSectionHint: string;
}

/**
 * Parses ALL student data worksheets in an uploaded Excel/CSV workbook.
 * Automatically skips guide sheets, finds header rows even below school title banners,
 * and derives optional sheet/banner class & section hints.
 */
export function parseStudentWorkbookRows(
  buffer: ArrayBuffer,
  classes: ClassGrade[]
): ParsedStudentSheetRow[] {
  const wb = XLSX.read(buffer, { type: 'array', cellDates: true });
  const allRows: ParsedStudentSheetRow[] = [];

  wb.SheetNames.forEach((wsName, sheetIdx) => {
    const cleanSheetName = wsName.trim().toLowerCase();
    if (SKIPPED_GUIDE_SHEETS.has(cleanSheetName)) return;

    const ws = wb.Sheets[wsName];
    if (!ws) return;

    const aoa = XLSX.utils.sheet_to_json<any[]>(ws, {
      header: 1,
      defval: '',
      raw: false,
    });
    if (!aoa || aoa.length === 0) return;

    // Detect best header row within top 15 rows
    let headerRowIdx = -1;
    let bestScore = -1;
    const scanLimit = Math.min(15, aoa.length);
    for (let r = 0; r < scanLimit; r++) {
      const rowArr = aoa[r] || [];
      const nonEmpty = rowArr.filter((v) => String(v ?? '').trim() !== '').length;
      if (nonEmpty === 0) continue;
      const sc = scoreHeaderRow(rowArr);
      if (sc > bestScore) {
        bestScore = sc;
        headerRowIdx = r;
      }
    }

    // Fallback to first non-empty row if header keywords weren't strongly matched
    if (headerRowIdx === -1) {
      headerRowIdx = aoa.findIndex((rowArr) =>
        (rowArr || []).some((v) => String(v ?? '').trim() !== '')
      );
    }
    if (headerRowIdx === -1) return;

    const rawHeaders = (aoa[headerRowIdx] || []).map((h, colIdx) => {
      const txt = String(h ?? '').trim();
      return txt || `__EMPTY_${colIdx}`;
    });

    // Deduplicate duplicate column headings safely
    const headerCounts = new Map<string, number>();
    const headers = rawHeaders.map((h) => {
      const count = headerCounts.get(h) || 0;
      headerCounts.set(h, count + 1);
      return count === 0 ? h : `${h}_${count + 1}`;
    });

    const bannerLines = aoa
      .slice(0, headerRowIdx)
      .map((r) => (r || []).map((c) => String(c ?? '').trim()).filter(Boolean).join(' '))
      .filter(Boolean);

    const { sheetClassHint, sheetSectionHint } = extractHintsFromSheetNameAndBanners(
      wsName,
      bannerLines,
      classes
    );

    for (let r = headerRowIdx + 1; r < aoa.length; r++) {
      const rowArr = aoa[r] || [];
      const hasContent = rowArr.some((v) => v !== undefined && v !== null && String(v).trim() !== '');
      if (!hasContent) continue;

      // Skip repeated header lines inside combined sheets
      if (scoreHeaderRow(rowArr) >= 4) {
        const lowerCells = rowArr.map((v) => String(v ?? '').trim().toLowerCase());
        if (lowerCells.some((v) => v.includes('student full name') || v === 'admission number')) {
          continue;
        }
      }

      const rowObj: ParsedStudentSheetRow = {
        __rowNum__: r,
        __sheetIdx: sheetIdx,
        __sheetName: wsName,
        __sheetClassHint: sheetClassHint,
        __sheetSectionHint: sheetSectionHint,
      };
      headers.forEach((h, cIdx) => {
        if (cIdx < rowArr.length) {
          rowObj[h] = rowArr[cIdx];
        } else {
          rowObj[h] = '';
        }
      });

      allRows.push(rowObj);
    }
  });

  return allRows;
}
