const SHEET_NAME = '記事一覧';
const NOTE_QUEUE_ROOT_FOLDER_ID = '1O6JEAnVjxi7nyi7gs3b5ZUm50dFXzz8p';
const NOTE_URL_COLUMN = 22;    // V列想定
const NOTE_STATUS_COLUMN = 23; // W列想定

function enqueueSelectedArticleToNoteQueue() {
  const sheet = getArticleSheet_();
  const row = sheet.getActiveRange().getRow();

  if (row < 2) {
    SpreadsheetApp.getUi().alert('記事データの行を選択してください。');
    return;
  }

  const payload = buildNoteJobPayload_(sheet, row);
  const fileName = payload.job_id + '.json';
  const folder = getQueueFolderByName_('inbox');
  folder.createFile(fileName, JSON.stringify(payload, null, 2), MimeType.PLAIN_TEXT);

  sheet.getRange(row, NOTE_STATUS_COLUMN).setValue('note_queued');
  SpreadsheetApp.getActiveSpreadsheet().toast(`row ${row} を note queue に追加しました`, 'note queue', 5);
}

function syncNoteQueueResults() {
  const sheet = getArticleSheet_();
  const folder = getQueueFolderByName_('results');
  const files = folder.getFiles();

  while (files.hasNext()) {
    const file = files.next();
    const payload = JSON.parse(file.getBlob().getDataAsString('UTF-8'));
    if (!payload.ok) {
      markQueueError_(sheet, payload);
      file.setTrashed(true);
      continue;
    }

    const row = Number(payload.sheetRow || 0);
    if (row >= 2) {
      sheet.getRange(row, NOTE_URL_COLUMN).setValue(payload.noteUrl || '');
      sheet.getRange(row, NOTE_STATUS_COLUMN).setValue(payload.published ? 'note_published' : 'note_drafted');
    }

    file.setTrashed(true);
  }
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

function buildNoteJobPayload_(sheet, row) {
  return {
    job_id: 'sheet-row-' + row + '-' + Date.now(),
    sheet_row: row,
    title: sheet.getRange(row, 7).getValue(),             // G
    final_content: sheet.getRange(row, 9).getValue(),     // I
    eyecatch_url: sheet.getRange(row, 10).getValue(),     // J
    section_image_url: sheet.getRange(row, 11).getValue(),// K
    note_url: sheet.getRange(row, NOTE_URL_COLUMN).getValue(),
    publish: false,
    category: sheet.getRange(row, 2).getValue(),
    wp_post_id: sheet.getRange(row, 1).getValue(),
    source_url: sheet.getRange(row, 3).getValue()
  };
}

function markQueueError_(sheet, payload) {
  const row = Number(payload.sheetRow || 0);
  if (row >= 2) {
    sheet.getRange(row, NOTE_STATUS_COLUMN).setValue('note_error');
    if (payload.error) {
      sheet.getRange(row, NOTE_STATUS_COLUMN + 1).setValue(payload.error); // X列などエラー詳細用
    }
  }
}
