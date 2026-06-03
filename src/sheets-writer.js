import { calculateMetrics } from './metrics.js';
import { resolveSheetId } from './sheets-meta.js';

function toCellData(val) {
  if (val === '' || val === null || val === undefined) {
    return { userEnteredValue: { stringValue: '' } };
  }
  if (typeof val === 'number' && Number.isFinite(val)) {
    return { userEnteredValue: { numberValue: val } };
  }
  return { userEnteredValue: { stringValue: String(val) } };
}

function parseNumericCell(v) {
  if (v === null || v === undefined || v === '') return 0;
  const s = String(v).trim().replace(/,/g, '').replace(/\s/g, '');
  if (s === '') return 0;
  const n = Number(s);
  return Number.isFinite(n) ? n : 0;
}

function metricsToRow(metrics) {
  return [
    metrics.impressions,
    metrics.clicks,
    metrics.leads,
    metrics.spend,
    metrics.cpl ?? '',
    metrics.cpm ?? '',
    metrics.cpc ?? '',
    metrics.ctr ?? '',
  ];
}

/**
 * @param {import('googleapis').sheets_v4.Sheets} sheets
 * @param {string} spreadsheetId
 * @param {string} sheetName
 * @param {object} block
 * @param {number} dayOfMonth 1-31
 * @param {ReturnType<typeof calculateMetrics>} metrics
 */
export async function writeBlockData(
  sheets,
  spreadsheetId,
  sheetName,
  block,
  dayOfMonth,
  metrics
) {
  const row0 = block.dataStartRowIndex + (dayOfMonth - 1);
  if (row0 >= block.totalRowIndex) {
    console.log(`[sheets-writer] SKIP: day ${dayOfMonth} → row0=${row0} >= totalRowIndex=${block.totalRowIndex} for block "${block.blockName}" (dataStartRowIndex=${block.dataStartRowIndex})`);
    return;
  }

  const sheetId = await resolveSheetId(sheets, spreadsheetId, sheetName);

  const writes = [
    { col: block.columns.impressions, val: metrics.impressions },
    { col: block.columns.clicks, val: metrics.clicks },
    { col: block.columns.leads, val: metrics.leads },
    { col: block.columns.spend, val: metrics.spend },
  ];

  if (block.columns.addToCart >= 0 && metrics.addToCart !== undefined) {
    writes.push({ col: block.columns.addToCart, val: metrics.addToCart });
  }

  if (block.columns.cpl >= 0) {
    writes.push({ col: block.columns.cpl, val: metrics.cpl ?? '' });
  }
  if (block.columns.cpm >= 0) {
    writes.push({ col: block.columns.cpm, val: metrics.cpm ?? '' });
  }
  if (block.columns.cpc >= 0) {
    writes.push({ col: block.columns.cpc, val: metrics.cpc ?? '' });
  }
  if (block.columns.ctr >= 0) {
    writes.push({ col: block.columns.ctr, val: metrics.ctr ?? '' });
  }

  const requests = writes.map((w) => ({
    updateCells: {
      range: {
        sheetId,
        startRowIndex: row0,
        endRowIndex: row0 + 1,
        startColumnIndex: w.col,
        endColumnIndex: w.col + 1,
      },
      rows: [{ values: [toCellData(w.val)] }],
      fields: 'userEnteredValue',
    },
  }));

  await sheets.spreadsheets.batchUpdate({
    spreadsheetId,
    requestBody: { requests },
  });
  console.log(
    `[sheets-writer] Wrote day ${dayOfMonth} to block "${block.blockName}" row ${row0 + 1}`
  );
}

function columnKeysForRead() {
  return ['impressions', 'clicks', 'leads', 'spend'];
}

/**
 * @param {import('googleapis').sheets_v4.Sheets} sheets
 * @param {string} spreadsheetId
 * @param {string} sheetName
 * @param {object} block
 */
export async function updateTotals(sheets, spreadsheetId, sheetName, block) {
  const keys = columnKeysForRead();
  const cols = keys.map((k) => block.columns[k]);
  const minC = Math.min(...cols);
  const maxC = Math.max(...cols);

  const sheetId = await resolveSheetId(sheets, spreadsheetId, sheetName);

  const { data: batch } = await sheets.spreadsheets.values.batchGetByDataFilter({
    spreadsheetId,
    requestBody: {
      dataFilters: [
        {
          gridRange: {
            sheetId,
            startRowIndex: block.dataStartRowIndex,
            endRowIndex: block.totalRowIndex,
            startColumnIndex: minC,
            endColumnIndex: maxC + 1,
          },
        },
      ],
      majorDimension: 'ROWS',
    },
  });

  const valueRows = batch.valueRanges?.[0]?.valueRange?.values || [];

  let sumImp = 0;
  let sumClk = 0;
  let sumLeads = 0;
  let sumSpend = 0;

  for (const row of valueRows) {
    sumImp += parseNumericCell(row[block.columns.impressions - minC]);
    sumClk += parseNumericCell(row[block.columns.clicks - minC]);
    sumLeads += parseNumericCell(row[block.columns.leads - minC]);
    sumSpend += parseNumericCell(row[block.columns.spend - minC]);
  }

  const agg = calculateMetrics(sumImp, sumClk, sumLeads, sumSpend);

  const totalRow0 = block.totalRowIndex;
  const startCol = block.columns.impressions;
  const endColExclusive = startCol + 8;

  await sheets.spreadsheets.batchUpdate({
    spreadsheetId,
    requestBody: {
      requests: [
        {
          updateCells: {
            range: {
              sheetId,
              startRowIndex: totalRow0,
              endRowIndex: totalRow0 + 1,
              startColumnIndex: startCol,
              endColumnIndex: endColExclusive,
            },
            rows: [{ values: metricsToRow(agg).map(toCellData) }],
            fields: 'userEnteredValue',
          },
        },
      ],
    },
  });
  console.log(`[sheets-writer] Updated totals for block "${block.blockName}"`);
}
