var PARTICIPANT_SHEET = 'Peserta';
var COMMUNITY_SHEET = 'Komunitas';
var PARTICIPANT_HEADERS = [
  'Kode',
  'Nama',
  'Email',
  'WhatsApp',
  'Komunitas',
  'Daftar',
  'Check-in',
  'Souvenir',
  'ID Instansi',
  'Data Tambahan',
  'ID Peserta'
];
var COMMUNITY_HEADERS = [
  'ID',
  'Nama',
  'Kategori',
  'Kuota',
  'Aktif',
  'Form Builder'
];

function doGet(e) {
  try {
    if (!e || !e.parameter || e.parameter.action !== 'state') {
      return jsonResponse({ ok: false, error: 'Aksi GET tidak dikenal.' });
    }
    if (!isAuthorized(e.parameter.token)) {
      return jsonResponse({ ok: false, error: 'Unauthorized.' });
    }
    return jsonResponse({
      ok: true,
      communities: readCommunities(),
      participants: readParticipants()
    });
  } catch (error) {
    return jsonResponse({ ok: false, error: String(error.message || error) });
  }
}

function doPost(e) {
  try {
    var data = JSON.parse(e.postData.contents);
    if (!isAuthorized(data.token)) {
      return jsonResponse({ ok: false, error: 'Unauthorized.' });
    }
    if (data.action === 'community-upsert') {
      upsertCommunity(getCommunitySheet(), data);
      if (data.previousName && data.previousName !== data.nama) {
        renameCommunityParticipants(getParticipantSheet(), data.id, data.previousName, data.nama);
      }
      return jsonResponse({ ok: true });
    }
    if (data.action === 'community-delete') {
      removeCommunity(getCommunitySheet(), data.id);
      return jsonResponse({ ok: true });
    }

    var sheet = getParticipantSheet();
    if (data.action === 'delete') {
      removeParticipant(sheet, data.kode);
      return jsonResponse({ ok: true });
    }
    if (data.action !== 'upsert') {
      return jsonResponse({ ok: false, error: 'Aksi POST tidak dikenal.' });
    }

    var row = [
      data.kode || '',
      data.nama || '',
      data.email || '',
      data.wa || '',
      data.komunitas || '',
      data.createdAt || '',
      data.checkinAt || '',
      data.voucherAt || '',
      data.communityId || '',
      JSON.stringify(data.fields || {}),
      data.id || ''
    ];
    upsertParticipant(sheet, data.kode, row);
    return jsonResponse({ ok: true });
  } catch (error) {
    return jsonResponse({ ok: false, error: String(error.message || error) });
  }
}

function getParticipantSheet() {
  return getSheet(PARTICIPANT_SHEET, PARTICIPANT_HEADERS);
}

function getCommunitySheet() {
  var sheet = getSheet(COMMUNITY_SHEET, COMMUNITY_HEADERS);
  if (sheet.getLastRow() === 1) {
    defaultCommunities().forEach(function(community) {
      upsertCommunity(sheet, community);
    });
  }
  return sheet;
}

function getSheet(name, headers) {
  var spreadsheet = SpreadsheetApp.getActiveSpreadsheet();
  var sheet = spreadsheet.getSheetByName(name);
  if (!sheet) {
    sheet = spreadsheet.insertSheet(name);
  }
  if (sheet.getLastRow() === 0) {
    sheet.appendRow(headers);
  } else {
    var currentHeaders = sheet.getRange(1, 1, 1, headers.length).getValues()[0];
    if (currentHeaders.join('|') !== headers.join('|')) {
      sheet.getRange(1, 1, 1, headers.length).setValues([headers]);
    }
  }
  return sheet;
}

function defaultCommunities() {
  var formFields = [
    { key: 'nama', label: 'Nama lengkap', type: 'text', required: true, builtin: true, options: [] },
    { key: 'email', label: 'Email', type: 'email', required: true, builtin: true, options: [] },
    { key: 'wa', label: 'Nomor WhatsApp', type: 'tel', required: true, builtin: true, options: [] }
  ];
  return [
    { id: 'community-makassar-runners', nama: 'Makassar Runners', kategori: 'Olahraga', kuota: 60 },
    { id: 'community-pedal-daeng', nama: 'Pedal Daeng', kategori: 'Olahraga', kuota: 50 },
    { id: 'community-anak-motor-sulsel', nama: 'Anak Motor Sulsel', kategori: 'Otomotif', kuota: 80 },
    { id: 'community-klub-mobil-klasik', nama: 'Klub Mobil Klasik', kategori: 'Otomotif', kuota: 40 },
    { id: 'community-fotografer-makassar', nama: 'Fotografer Makassar', kategori: 'Kreatif', kuota: 50 },
    { id: 'community-desainer-muda', nama: 'Desainer Muda', kategori: 'Kreatif', kuota: 40 },
    { id: 'community-pegiat-kuliner', nama: 'Pegiat Kuliner', kategori: 'Kreatif', kuota: 40 },
    { id: 'community-umum', nama: 'Umum / Tanpa Komunitas', kategori: 'Umum', kuota: 140 }
  ].map(function(community) {
    community.active = true;
    community.formFields = formFields;
    return community;
  });
}

function upsertParticipant(sheet, kode, row) {
  var values = sheet.getDataRange().getValues();
  var i;
  for (i = 1; i < values.length; i++) {
    if (String(values[i][0]) === String(kode)) {
      sheet.getRange(i + 1, 1, 1, PARTICIPANT_HEADERS.length).setValues([row]);
      return;
    }
  }
  sheet.appendRow(row);
}

function removeParticipant(sheet, kode) {
  var values = sheet.getDataRange().getValues();
  var i;
  for (i = values.length - 1; i >= 1; i--) {
    if (String(values[i][0]) === String(kode)) {
      sheet.deleteRow(i + 1);
    }
  }
}

function upsertCommunity(sheet, community) {
  var row = [
    community.id || '',
    community.nama || '',
    community.kategori || '',
    Number(community.kuota) || 0,
    community.active !== false,
    JSON.stringify(community.formFields || [])
  ];
  var values = sheet.getDataRange().getValues();
  var i;
  for (i = 1; i < values.length; i++) {
    if (String(values[i][0]) === String(community.id)) {
      sheet.getRange(i + 1, 1, 1, COMMUNITY_HEADERS.length).setValues([row]);
      return;
    }
  }
  sheet.appendRow(row);
}

function removeCommunity(sheet, id) {
  var values = sheet.getDataRange().getValues();
  var i;
  for (i = values.length - 1; i >= 1; i--) {
    if (String(values[i][0]) === String(id)) {
      sheet.deleteRow(i + 1);
    }
  }
}

function renameCommunityParticipants(sheet, id, previousName, nama) {
  var values = sheet.getDataRange().getValues();
  var i;
  for (i = 1; i < values.length; i++) {
    if (String(values[i][8] || '') === String(id) || String(values[i][4] || '') === String(previousName)) {
      sheet.getRange(i + 1, 5).setValue(nama);
      sheet.getRange(i + 1, 9).setValue(id);
    }
  }
}

function readCommunities() {
  var sheet = getCommunitySheet();
  var values = sheet.getDataRange().getValues();
  return values.slice(1).filter(function(row) {
    return row[0];
  }).map(function(row) {
    return {
      id: String(row[0]),
      nama: String(row[1] || ''),
      kategori: String(row[2] || ''),
      kuota: Number(row[3]) || 0,
      active: row[4] !== false && String(row[4]).toLowerCase() !== 'false',
      formFields: parseJson(row[5], [])
    };
  });
}

function readParticipants() {
  var sheet = getParticipantSheet();
  var values = sheet.getDataRange().getValues();
  return values.slice(1).filter(function(row) {
    return row[0];
  }).map(function(row) {
    return {
      id: String(row[10] || row[0]),
      kode: String(row[0]),
      nama: String(row[1] || ''),
      email: String(row[2] || ''),
      wa: String(row[3] || ''),
      komunitas: String(row[4] || ''),
      createdAt: timestampValue(row[5]),
      checkinAt: timestampValue(row[6]),
      voucherAt: timestampValue(row[7]),
      communityId: String(row[8] || ''),
      fields: parseJson(row[9], {})
    };
  });
}

function timestampValue(value) {
  if (!value) return '';
  var date = value instanceof Date ? value : new Date(value);
  return isNaN(date.getTime()) ? String(value) : date.toISOString();
}

function parseJson(value, fallback) {
  if (!value) return fallback;
  try {
    return JSON.parse(String(value));
  } catch (error) {
    return fallback;
  }
}

function isAuthorized(token) {
  var expected = PropertiesService.getScriptProperties().getProperty('GETPASS_WEBHOOK_TOKEN');
  return Boolean(expected && token && String(token) === expected);
}

function jsonResponse(data) {
  return ContentService.createTextOutput(JSON.stringify(data))
    .setMimeType(ContentService.MimeType.JSON);
}
