const NOTE_BRIDGE_TUNNEL_URL = 'https://your-tunnel.example.com/jobs';
const NOTE_BRIDGE_TOKEN_PROPERTY = 'NOTE_BRIDGE_TOKEN';

function sendSelectedArticleToNoteBridge() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sheet = ss.getSheetByName('記事一覧');
  const row = sheet.getActiveRange().getRow();

  if (row < 2) {
    SpreadsheetApp.getUi().alert('記事データの行を選択してください。');
    return;
  }

  const payload = buildNoteJobFromSheetRow_(sheet, row);
  const token = PropertiesService.getScriptProperties().getProperty(NOTE_BRIDGE_TOKEN_PROPERTY);

  const response = UrlFetchApp.fetch(NOTE_BRIDGE_TUNNEL_URL, {
    method: 'post',
    contentType: 'application/json',
    headers: token ? { Authorization: 'Bearer ' + token } : {},
    payload: JSON.stringify(payload),
    muteHttpExceptions: true,
  });

  const json = JSON.parse(response.getContentText());
  if (!json.ok) {
    throw new Error('Bridge error: ' + response.getContentText());
  }

  if (json.result && json.result.noteUrl) {
    sheet.getRange(row, 22).setValue(json.result.noteUrl); // V列など note_url 用
    sheet.getRange(row, 23).setValue('note_drafted');      // W列など run_status 用
  }
}

function buildNoteJobFromSheetRow_(sheet, row) {
  return {
    job_id: 'sheet-row-' + row + '-' + Date.now(),
    sheet_row: row,
    title: sheet.getRange(row, 7).getValue(),          // G: リライトタイトル
    final_content: sheet.getRange(row, 9).getValue(),  // I: LP追加後本文
    eyecatch_url: sheet.getRange(row, 10).getValue(),  // J: アイキャッチ
    section_image_url: sheet.getRange(row, 11).getValue(), // K: 見出し画像
    note_url: sheet.getRange(row, 22).getValue(),      // 既存 note URL があれば編集
    publish: false,
    category: sheet.getRange(row, 2).getValue(),
    wp_post_id: sheet.getRange(row, 1).getValue(),
    source_url: sheet.getRange(row, 3).getValue(),
  };
}
