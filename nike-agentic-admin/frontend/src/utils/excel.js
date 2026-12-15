import * as XLSX from 'xlsx';

const VALID_CATEGORIES = ['Footwear', 'Apparel', 'Accessories'];

export async function parseInventorySpreadsheet(file) {
  const buffer = await file.arrayBuffer();
  const workbook = XLSX.read(buffer, { type: 'array' });
  const firstSheetName = workbook.SheetNames[0];
  if (!firstSheetName) {
    throw new Error('Spreadsheet has no sheets.');
  }
  const worksheet = workbook.Sheets[firstSheetName];
  const rawRows = XLSX.utils.sheet_to_json(worksheet, { defval: '' });

  return rawRows.map((raw, idx) => {
    const normalized = {};
    for (const [k, v] of Object.entries(raw)) {
      normalized[String(k).trim().toLowerCase()] = v;
    }

    const sku = String(normalized.sku || '').trim().toUpperCase();
    const name = String(normalized.name || '').trim();
    const categoryRaw = String(normalized.category || '').trim();
    const category =
      VALID_CATEGORIES.find((c) => c.toLowerCase() === categoryRaw.toLowerCase()) || categoryRaw;
    const price = Number(normalized.price);
    const stock = Number(normalized.stock);
    const thresholdRaw = normalized.lowstockthreshold ?? normalized.low_stock_threshold ?? 15;
    const lowStockThreshold = thresholdRaw === '' ? 15 : Number(thresholdRaw);
    const status = String(normalized.status || 'ACTIVE').trim().toUpperCase();

    const issues = [];
    if (!sku) issues.push('Missing SKU');
    if (!name) issues.push('Missing Name');
    if (!VALID_CATEGORIES.includes(category)) issues.push('Invalid Category');
    if (!Number.isFinite(price) || price < 0) issues.push('Invalid Price');
    if (!Number.isInteger(stock) || stock < 0) issues.push('Invalid Stock');
    if (!Number.isInteger(lowStockThreshold) || lowStockThreshold < 0) {
      issues.push('Invalid Threshold');
    }

    return {
      rowNumber: idx + 1,
      sku,
      name,
      category,
      price,
      stock,
      lowStockThreshold,
      status,
      valid: issues.length === 0,
      issues,
    };
  });
}

export function exportDataset(rows, filenameBase, format = 'csv') {
  const worksheet = XLSX.utils.json_to_sheet(rows);
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, worksheet, 'Export');
  const ext = format === 'xlsx' ? 'xlsx' : 'csv';
  XLSX.writeFile(workbook, `${filenameBase}.${ext}`, {
    bookType: ext === 'xlsx' ? 'xlsx' : 'csv',
  });
}
