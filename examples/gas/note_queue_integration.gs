/**
 * 既存 onOpen() への追加例
 *
 * .addSeparator()
 * .addItem('7. note queue に追加', 'enqueueSelectedArticleToNoteQueue')
 * .addItem('8. note 結果を同期', 'syncNoteQueueResults')
 * .addItem('【一括】チェック済みを note queue に追加', 'enqueueCheckedArticlesToNoteQueue')
 */

const SHEET_NAME = '記事一覧';
const NOTE_QUEUE_ROOT_FOLDER_ID = '1O6JEAnVjxi7nyi7gs3b5ZUm50dFXzz8p';
const NOTE_CHECK_COLUMN = 12;   // L列
const NOTE_URL_COLUMN = 22;     // V列
const NOTE_STATUS_COLUMN = 23;  // W列
const NOTE_ERROR_COLUMN = 24;   // X列

function enqueueSelectedArticleToNoteQueue() {
  const sheet = getArticleSheet_();
  const row = sheet.getActiveRange().getRow();

  if (row < 2) {
    SpreadsheetApp.getUi().alert('記事データの行を選択してください。');
    return;
  }

  enqueueNoteJobRow_(sheet, row);
  SpreadsheetApp.getUi().alert(`row ${row} を note queue に追加しました。`);
}

function enqueueCheckedArticlesToNoteQueue() {
  const sheet = getArticleSheet_();
  const lastRow = sheet.getLastRow();
  const inboxFolder = getQueueFolderByName_('inbox');
  let count = 0;

  for (let row = 2; row <= lastRow; row++) {
    const isChecked = sheet.getRange(row, NOTE_CHECK_COLUMN).getValue();
    if (!isChecked) {
      continue;
    }
    enqueueNoteJobRow_(sheet, row, inboxFolder);
    count++;
  }

  SpreadsheetApp.getUi().alert(`${count}件を note queue に追加しました。`);
}

function syncNoteQueueResults() {
  const sheet = getArticleSheet_();
  const folder = getQueueFolderByName_('results');
  const files = folder.getFiles();
  let synced = 0;

  while (files.hasNext()) {
    const file = files.next();
    const payload = JSON.parse(file.getBlob().getDataAsString('UTF-8'));
    const row = Number(payload.sheetRow || 0);

    if (row >= 2) {
      if (payload.ok) {
        sheet.getRange(row, NOTE_URL_COLUMN).setValue(payload.noteUrl || '');
        sheet.getRange(row, NOTE_STATUS_COLUMN).setValue(payload.published ? 'note_published' : 'note_drafted');
        sheet.getRange(row, NOTE_ERROR_COLUMN).clearContent();
      } else {
        sheet.getRange(row, NOTE_STATUS_COLUMN).setValue('note_error');
        sheet.getRange(row, NOTE_ERROR_COLUMN).setValue(payload.error || 'unknown error');
      }
      synced++;
    }

    file.setTrashed(true);
  }

  SpreadsheetApp.getUi().alert(`${synced}件の note 結果を同期しました。`);
}

function enqueueNoteJobRow_(sheet, row, inboxFolder) {
  const payload = buildNoteJobPayload_(sheet, row);
  const fileName = payload.job_id + '.json';
  const folder = inboxFolder || getQueueFolderByName_('inbox');

  folder.createFile(fileName, JSON.stringify(payload, null, 2), MimeType.PLAIN_TEXT);
  sheet.getRange(row, NOTE_STATUS_COLUMN).setValue('note_queued');
  sheet.getRange(row, NOTE_ERROR_COLUMN).clearContent();
}

function buildNoteJobPayload_(sheet, row) {
  return {
    job_id: 'sheet-row-' + row + '-' + Date.now(),
    sheet_row: row,
    title: sheet.getRange(row, 7).getValue(),              // G: リライトタイトル
    final_content: sheet.getRange(row, 9).getValue(),      // I: LP追加後本文
    eyecatch_url: sheet.getRange(row, 10).getValue(),      // J: アイキャッチ
    section_image_url: sheet.getRange(row, 11).getValue(), // K: 見出し画像
    note_url: sheet.getRange(row, NOTE_URL_COLUMN).getValue(),
    publish: false,
    category: sheet.getRange(row, 2).getValue(),
    wp_post_id: sheet.getRange(row, 1).getValue(),
    source_url: sheet.getRange(row, 3).getValue()
  };
}

function getArticleSheet_() {
  const spreadsheet = SpreadsheetApp.getActiveSpreadsheet();
  return spreadsheet.getSheetByName(SHEET_NAME);
}

function getQueueFolderByName_(folderName) {
  let root;
  try {
    root = DriveApp.getFolderById(NOTE_QUEUE_ROOT_FOLDER_ID);
  } catch (error) {
    throw new Error(
      'note-queue 親フォルダにアクセスできません。' +
      ' NOTE_QUEUE_ROOT_FOLDER_ID を確認し、現在GASを実行しているGoogleアカウントに権限があるか確認してください。' +
      ' folderId=' + NOTE_QUEUE_ROOT_FOLDER_ID
    );
  }
  const folders = root.getFoldersByName(folderName);
  if (!folders.hasNext()) {
    throw new Error('note-queue 配下に "' + folderName + '" フォルダが見つかりません。');
  }
  return folders.next();
}

function debugNoteQueueAccess() {
  const spreadsheet = SpreadsheetApp.getActiveSpreadsheet();
  const sheet = spreadsheet.getSheetByName(SHEET_NAME);
  const root = DriveApp.getFolderById(NOTE_QUEUE_ROOT_FOLDER_ID);
  const childFolders = [];
  const folders = root.getFolders();

  while (folders.hasNext()) {
    childFolders.push(folders.next().getName());
  }

  Logger.log({
    spreadsheetId: spreadsheet.getId(),
    spreadsheetName: spreadsheet.getName(),
    sheetFound: Boolean(sheet),
    rootFolderId: root.getId(),
    rootFolderName: root.getName(),
    childFolders: childFolders.sort()
  });
}
