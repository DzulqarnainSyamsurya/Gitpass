var SHEET_NAME = 'Peserta';
var HEADERS = [
  'Kode',
  'Nama',
  'Email',
  'WhatsApp',
  'Komunitas',
  'Daftar',
  'Check-in',
  'Souvenir'
];

function doPost(e) {
  try {
    var data = JSON.parse(e.postData.contents);
    var sheet = getSheet();

    if (data.action === 'delete') {
      removeRow(sheet, data.kode);
      return jsonResponse({ ok: true });
    }

    var row = [
      data.kode || '',
      data.nama || '',
      data.email || '',
      data.wa || '',
      data.komunitas || '',
      data.createdAt || '',
      data.checkinAt || '',
      data.voucherAt || ''
    ];
    upsertRow(sheet, data.kode, row);
    return jsonResponse({ ok: true });
  } catch (error) {
    return jsonResponse({ ok: false, error: String(error.message || error) });
  }
}

function getSheet() {
  var spreadsheet = SpreadsheetApp.getActiveSpreadsheet();
  var sheet = spreadsheet.getSheetByName(SHEET_NAME);
  if (!sheet) {
    sheet = spreadsheet.insertSheet(SHEET_NAME);
  }

  if (sheet.getLastRow() === 0) {
    sheet.appendRow(HEADERS);
  } else {
    var currentHeaders = sheet.getRange(1, 1, 1, HEADERS.length).getValues()[0];
    if (currentHeaders.join('|') !== HEADERS.join('|')) {
      sheet.getRange(1, 1, 1, HEADERS.length).setValues([HEADERS]);
    }
  }
  return sheet;
}

function upsertRow(sheet, kode, row) {
  var values = sheet.getDataRange().getValues();
  var i;
  for (i = 1; i < values.length; i++) {
    if (values[i][0] === kode) {
      sheet.getRange(i + 1, 1, 1, HEADERS.length).setValues([row]);
      return;
    }
  }
  sheet.appendRow(row);
}

function removeRow(sheet, kode) {
  var values = sheet.getDataRange().getValues();
  var i;
  for (i = values.length - 1; i >= 1; i--) {
    if (values[i][0] === kode) {
      sheet.deleteRow(i + 1);
    }
  }
}

function jsonResponse(data) {
  return ContentService.createTextOutput(JSON.stringify(data))
    .setMimeType(ContentService.MimeType.JSON);
}
