export function normalizeTabTitle(title) {
  return String(title ?? '')
    .replace(/\u00a0/g, ' ')
    .trim()
    .replace(/\s+/g, ' ');
}

/**
 * @param {import('googleapis').sheets_v4.Sheets} sheets
 * @param {string} spreadsheetId
 * @param {string} sheetName
 * @returns {Promise<number>}
 */
export async function resolveSheetId(sheets, spreadsheetId, sheetName) {
  const { data: meta } = await sheets.spreadsheets.get({ spreadsheetId });
  const wanted = normalizeTabTitle(sheetName);
  const sheet = meta.sheets?.find(
    (s) => normalizeTabTitle(s.properties?.title) === wanted
  );
  if (sheet?.properties?.sheetId == null) {
    const titles =
      meta.sheets?.map((s) => s.properties?.title).filter(Boolean) ?? [];
    throw new Error(
      `Sheet tab "${sheetName}" not found. Available tabs: ${titles.join(', ')}`
    );
  }
  return sheet.properties.sheetId;
}
