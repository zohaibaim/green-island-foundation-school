import JSZip from 'jszip';

const PASSPORT_WIDTH = 240;
const PASSPORT_HEIGHT = 300; // 4:5 passport portrait ratio

function loadImageElement(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    if (/^https?:\/\//i.test(src)) {
      img.crossOrigin = 'anonymous';
    }
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Could not load image file.'));
    img.src = src;
  });
}

/**
 * Crops and compresses any image into a crisp 240x300 (4:5) passport-size JPEG data URL (~15-25 KB)
 * so it stays fast in localStorage and syncs cleanly with Supabase.
 */
export async function compressPassportPhoto(source: File | Blob | string): Promise<string> {
  let objectUrl: string | null = null;
  const srcString =
    typeof source === 'string'
      ? source.trim()
      : (() => {
          objectUrl = URL.createObjectURL(source);
          return objectUrl;
        })();

  try {
    const img = await loadImageElement(srcString);
    const srcW = img.naturalWidth || img.width || PASSPORT_WIDTH;
    const srcH = img.naturalHeight || img.height || PASSPORT_HEIGHT;

    const canvas = document.createElement('canvas');
    canvas.width = PASSPORT_WIDTH;
    canvas.height = PASSPORT_HEIGHT;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      return typeof source === 'string' ? source : await blobToDataUrl(source);
    }

    // Crisp white studio background for transparent PNGs
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, PASSPORT_WIDTH, PASSPORT_HEIGHT);

    // Center-crop ("cover") biased slightly upward (30%) to keep faces centered in passport frame
    const targetRatio = PASSPORT_WIDTH / PASSPORT_HEIGHT;
    const srcRatio = srcW / srcH;

    let sx = 0;
    let sy = 0;
    let sWidth = srcW;
    let sHeight = srcH;

    if (srcRatio > targetRatio) {
      sWidth = srcH * targetRatio;
      sx = (srcW - sWidth) / 2;
    } else if (srcRatio < targetRatio) {
      sHeight = srcW / targetRatio;
      sy = (srcH - sHeight) * 0.28;
    }

    ctx.drawImage(img, sx, sy, sWidth, sHeight, 0, 0, PASSPORT_WIDTH, PASSPORT_HEIGHT);
    return canvas.toDataURL('image/jpeg', 0.82);
  } catch (err) {
    // If an external https:// URL blocks CORS canvas export, keep the valid URL directly
    if (typeof source === 'string' && /^https?:\/\//i.test(source.trim())) {
      return source.trim();
    }
    throw err;
  } finally {
    if (objectUrl) {
      URL.revokeObjectURL(objectUrl);
    }
  }
}

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Failed to read image bytes.'));
    reader.readAsDataURL(blob);
  });
}

function getMimeFromPath(path: string): string {
  const lower = path.toLowerCase();
  if (lower.endsWith('.png')) return 'image/png';
  if (lower.endsWith('.webp')) return 'image/webp';
  if (lower.endsWith('.gif')) return 'image/gif';
  if (lower.endsWith('.bmp')) return 'image/bmp';
  return 'image/jpeg';
}

function resolveZipPath(baseFile: string, relativeTarget: string): string {
  if (!relativeTarget) return '';
  if (relativeTarget.startsWith('/')) {
    return relativeTarget.replace(/^\/+/, '');
  }
  const baseParts = baseFile.split('/').slice(0, -1);
  const relParts = relativeTarget.split('/');
  for (const part of relParts) {
    if (!part || part === '.') continue;
    if (part === '..') {
      baseParts.pop();
    } else {
      baseParts.push(part);
    }
  }
  return baseParts.join('/');
}

function getLocalTagName(el: Element): string {
  return el.localName || el.tagName.split(':').pop() || '';
}

function findFirstChildByLocalName(parent: Element, localName: string): Element | null {
  for (let i = 0; i < parent.children.length; i++) {
    const child = parent.children[i];
    if (getLocalTagName(child) === localName) return child;
  }
  return null;
}

function findDescendantByLocalName(root: Element | Document, localName: string): Element | null {
  const all = root.getElementsByTagName('*');
  for (let i = 0; i < all.length; i++) {
    if (getLocalTagName(all[i]) === localName) return all[i];
  }
  return null;
}

function getAttrByLocalName(el: Element, localAttrName: string): string {
  for (let i = 0; i < el.attributes.length; i++) {
    const attr = el.attributes[i];
    const name = attr.localName || attr.name.split(':').pop() || '';
    if (name === localAttrName) return attr.value;
  }
  return '';
}

function parseRelsMap(relsXml: string, ownerFilePath: string): Map<string, { type: string; target: string }> {
  const map = new Map<string, { type: string; target: string }>();
  const parser = new DOMParser();
  const doc = parser.parseFromString(relsXml, 'application/xml');
  const rels = doc.getElementsByTagName('*');
  for (let i = 0; i < rels.length; i++) {
    const el = rels[i];
    if (getLocalTagName(el) !== 'Relationship') continue;
    const id = el.getAttribute('Id') || '';
    const type = el.getAttribute('Type') || '';
    const target = el.getAttribute('Target') || '';
    if (id && target) {
      map.set(id, { type, target: resolveZipPath(ownerFilePath, target) });
    }
  }
  return map;
}

/**
 * Extracts embedded images from an .xlsx workbook buffer (both classic floating/cell-anchored
 * drawings in xl/drawings/drawing*.xml and Excel 365 "Place in Cell" richData images),
 * keyed by 0-based Excel row index (where row 0 is the header row, row 1 is the first data row, etc.).
 */
export async function extractEmbeddedPhotosFromXlsx(arrayBuffer: ArrayBuffer): Promise<Map<number, string>> {
  const rowPhotos = new Map<number, string>();

  let zip: JSZip;
  try {
    zip = await JSZip.loadAsync(arrayBuffer);
  } catch {
    return rowPhotos; // e.g., CSV or legacy .xls
  }

  const parser = new DOMParser();

  // 1. Identify first worksheet path
  let firstSheetPath = 'xl/worksheets/sheet1.xml';
  const workbookFile = zip.file('xl/workbook.xml');
  const workbookRelsFile = zip.file('xl/_rels/workbook.xml.rels');

  if (workbookFile && workbookRelsFile) {
    try {
      const wbDoc = parser.parseFromString(await workbookFile.async('text'), 'application/xml');
      const wbRels = parseRelsMap(await workbookRelsFile.async('text'), 'xl/workbook.xml');
      const sheetEl = findDescendantByLocalName(wbDoc, 'sheet');
      const rId = sheetEl ? getAttrByLocalName(sheetEl, 'id') : '';
      const target = rId ? wbRels.get(rId)?.target : '';
      if (target && zip.file(target)) {
        firstSheetPath = target;
      }
    } catch {
      // keep default sheet1.xml
    }
  }

  const readMediaAsPassportPhoto = async (mediaPath: string): Promise<string | null> => {
    const mediaFile = zip.file(mediaPath);
    if (!mediaFile) return null;
    try {
      const ab = await mediaFile.async('arraybuffer');
      const blob = new Blob([ab], { type: getMimeFromPath(mediaPath) });
      return await compressPassportPhoto(blob);
    } catch {
      return null;
    }
  };

  // 2. Method A: Classic Excel drawings (xl/drawings/drawing*.xml)
  const sheetFileName = firstSheetPath.split('/').pop() || 'sheet1.xml';
  const sheetRelsPath = firstSheetPath.replace(sheetFileName, `_rels/${sheetFileName}.rels`);
  const drawingPaths: string[] = [];

  const sheetRelsFile = zip.file(sheetRelsPath);
  if (sheetRelsFile) {
    try {
      const rels = parseRelsMap(await sheetRelsFile.async('text'), firstSheetPath);
      rels.forEach((entry) => {
        if (entry.type.toLowerCase().includes('drawing') || entry.target.toLowerCase().includes('drawing')) {
          drawingPaths.push(entry.target);
        }
      });
    } catch {
      // ignore
    }
  }

  if (drawingPaths.length === 0 && zip.file('xl/drawings/drawing1.xml')) {
    drawingPaths.push('xl/drawings/drawing1.xml');
  }

  for (const drawingPath of drawingPaths) {
    const drawingFile = zip.file(drawingPath);
    if (!drawingFile) continue;

    const drawingFileName = drawingPath.split('/').pop() || 'drawing1.xml';
    const drawingRelsPath = drawingPath.replace(drawingFileName, `_rels/${drawingFileName}.rels`);
    const drawingRelsFile = zip.file(drawingRelsPath);
    if (!drawingRelsFile) continue;

    try {
      const drawingRels = parseRelsMap(await drawingRelsFile.async('text'), drawingPath);
      const drawingDoc = parser.parseFromString(await drawingFile.async('text'), 'application/xml');
      const allNodes = drawingDoc.getElementsByTagName('*');

      for (let i = 0; i < allNodes.length; i++) {
        const node = allNodes[i];
        const tag = getLocalTagName(node);
        if (tag !== 'twoCellAnchor' && tag !== 'oneCellAnchor') continue;

        const fromEl = findFirstChildByLocalName(node, 'from');
        const rowEl = fromEl ? findFirstChildByLocalName(fromEl, 'row') : null;
        const rowIndex = rowEl ? parseInt((rowEl.textContent || '').trim(), 10) : NaN;
        if (Number.isNaN(rowIndex)) continue;

        const blipEl = findDescendantByLocalName(node, 'blip');
        const embedId = blipEl ? getAttrByLocalName(blipEl, 'embed') : '';
        const mediaTarget = embedId ? drawingRels.get(embedId)?.target : '';
        if (!mediaTarget) continue;

        if (!rowPhotos.has(rowIndex)) {
          const photoDataUrl = await readMediaAsPassportPhoto(mediaTarget);
          if (photoDataUrl) {
            rowPhotos.set(rowIndex, photoDataUrl);
          }
        }
      }
    } catch {
      // continue to next drawing or richData
    }
  }

  // 3. Method B: Excel 365 "Place in Cell" images (vm= attribute + xl/metadata.xml + xl/richData/*)
  const sheetXmlFile = zip.file(firstSheetPath);
  const rvFile = zip.file('xl/richData/rdrichvalue.xml');
  const rvRelFile = zip.file('xl/richData/richValueRel.xml');
  const rvRelsRelFile = zip.file('xl/richData/_rels/richValueRel.xml.rels');

  if (sheetXmlFile && rvFile && rvRelFile && rvRelsRelFile) {
    try {
      const sheetDoc = parser.parseFromString(await sheetXmlFile.async('text'), 'application/xml');
      const rvDoc = parser.parseFromString(await rvFile.async('text'), 'application/xml');
      const rvRelDoc = parser.parseFromString(await rvRelFile.async('text'), 'application/xml');
      const rvRelsMap = parseRelsMap(await rvRelsRelFile.async('text'), 'xl/richData/richValueRel.xml');

      // Map richValueRel index -> media path
      const relMediaByIdx: string[] = [];
      const relItems = rvRelDoc.getElementsByTagName('*');
      for (let i = 0; i < relItems.length; i++) {
        if (getLocalTagName(relItems[i]) === 'rel') {
          const rId = getAttrByLocalName(relItems[i], 'id');
          relMediaByIdx.push(rId ? rvRelsMap.get(rId)?.target || '' : '');
        }
      }

      // Map richValue index -> richValueRel index (first <v> inside <rv>)
      const rvToRelIdx: number[] = [];
      const rvItems = rvDoc.getElementsByTagName('*');
      for (let i = 0; i < rvItems.length; i++) {
        if (getLocalTagName(rvItems[i]) === 'rv') {
          const firstV = findFirstChildByLocalName(rvItems[i], 'v');
          const parsed = firstV ? parseInt((firstV.textContent || '').trim(), 10) : NaN;
          rvToRelIdx.push(Number.isNaN(parsed) ? -1 : parsed);
        }
      }

      // Optional xl/metadata.xml mapping from vm (1-based) -> rv index
      const vmToRvIdx = new Map<number, number>();
      const metadataFile = zip.file('xl/metadata.xml');
      if (metadataFile) {
        const metaDoc = parser.parseFromString(await metadataFile.async('text'), 'application/xml');
        const vmSection = findDescendantByLocalName(metaDoc, 'valueMetadata');
        if (vmSection) {
          let vmIdx = 1;
          for (let i = 0; i < vmSection.children.length; i++) {
            const bk = vmSection.children[i];
            if (getLocalTagName(bk) !== 'bk') continue;
            const rc = findFirstChildByLocalName(bk, 'rc');
            const vAttr = rc ? parseInt(rc.getAttribute('v') || '', 10) : NaN;
            if (!Number.isNaN(vAttr)) {
              vmToRvIdx.set(vmIdx, vAttr);
            }
            vmIdx++;
          }
        }
      }

      // Walk sheet cells with vm="..."
      const allCells = sheetDoc.getElementsByTagName('*');
      for (let i = 0; i < allCells.length; i++) {
        const cell = allCells[i];
        if (getLocalTagName(cell) !== 'c') continue;
        const vmAttr = cell.getAttribute('vm');
        const ref = cell.getAttribute('r') || '';
        if (!vmAttr || !ref) continue;

        const rowMatch = ref.match(/(\d+)$/);
        if (!rowMatch) continue;
        const rowIndex = parseInt(rowMatch[1], 10) - 1; // Convert 1-based Excel row ("2") -> 0-based (1)
        if (rowPhotos.has(rowIndex)) continue;

        const vmNum = parseInt(vmAttr, 10);
        const rvIdx = vmToRvIdx.has(vmNum) ? vmToRvIdx.get(vmNum)! : vmNum - 1;
        const relIdx = rvToRelIdx[rvIdx];
        const mediaPath = relIdx !== undefined && relIdx >= 0 ? relMediaByIdx[relIdx] : '';
        if (!mediaPath) continue;

        const photoDataUrl = await readMediaAsPassportPhoto(mediaPath);
        if (photoDataUrl) {
          rowPhotos.set(rowIndex, photoDataUrl);
        }
      }
    } catch {
      // ignore richData fallback error
    }
  }

  return rowPhotos;
}
