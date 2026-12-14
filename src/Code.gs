/**
 * 윗치폼 주문 조회 웹앱 - 서버 코드 (Google Apps Script)
 *
 * 이 스크립트는 "관리용 시트"에 붙어 있다(확장 프로그램 > Apps Script).
 * - 원본 주문 시트(윗치폼 내보내기)는 읽기만 한다.
 * - 수령 완료·특전 지급 기록은 관리용 시트에만 "추가"로 남긴다(지우지 않음).
 * - 아이패드로는 필요한 열만 보낸다. 환불 계좌, 이메일, 주소 등은 보내지 않는다.
 */

// ---- 관리용 시트의 탭 이름 ----------------------------------------------
var SETTINGS_TAB = '설정';
var COMPLETION_TAB = '완료기록';
var BONUS_TAB = '특전지급';
// 안전결제(QR 인증) 명단 탭: 이름이 "안전결제"를 포함하거나 "건별 세부 내역"으로 시작하는 탭을 모두 읽는다.
// 윗치폼 정산의 "건별 세부 내역" 엑셀을 가져오면 이 이름의 탭이 생긴다. 판매자마다 탭을 따로 둬도 된다.
var SAFEPAY_TAB = /안전결제|^\s*건별\s*세부\s*내역/;
// 화면 아래에 보이는 코드 버전. 아이패드에 새 코드가 배포됐는지 확인할 때 쓴다.
var APP_VERSION = '2026-12-12e';

// ---- 설정 탭의 위치 ---------------------------------------------------------
// A1: "특전 기준 금액", B1: 금액
// 3행: 시트 목록 머리글, 4행부터: 표시 이름 | 시트 주소 | 탭 이름 | 색
var THRESHOLD_CELL = 'B1';
var SOURCE_HEADER_ROW = 3;
var DEFAULT_THRESHOLD = 30000;
var DEFAULT_COLORS = ['#2563eb', '#db2777', '#059669', '#d97706'];

// ---- 윗치폼 내보내기 시트의 열 이름 ------------------------------------------
// 윗치폼이 열 이름을 바꾸면 여기만 고치면 된다.
var COLUMNS = {
  orderNo: '주문번호',
  time: '작성시간',
  name: '주문자명',
  nickname: '닉네임',
  phone: '주문자연락처',
  total: '총 주문금액',
  status: '진행상태'
};
// "[상품1] 상품 이름" 형태의 열을 상품 수량 열로 본다.
var PRODUCT_HEADER = /^\[상품\s*\d+\]\s*(.+)$/;

// ---- 웹앱 진입점 --------------------------------------------------------------

function doGet() {
  return HtmlService.createTemplateFromFile('index')
    .evaluate()
    .setTitle('주문 조회')
    .addMetaTag('viewport', 'width=device-width, initial-scale=1, maximum-scale=1');
}

/** index.html 안에서 다른 html 파일을 끼워 넣을 때 쓴다. */
function include(name) {
  return HtmlService.createHtmlOutputFromFile(name).getContent();
}

// ---- 관리용 시트 메뉴와 초기 설정 -----------------------------------------------

function onOpen() {
  SpreadsheetApp.getUi()
    .createMenu('주문 조회')
    .addItem('초기 설정 (처음 한 번)', 'setup')
    .addItem('안전결제 명단 확인', 'checkSafePay')
    .addToUi();
}

/**
 * 처음 한 번 실행한다. 설정·완료기록·특전지급 탭을 만들고,
 * 웹앱이 이 시트를 찾을 수 있도록 시트 ID를 저장한다.
 * 이미 있는 탭과 내용은 건드리지 않는다.
 */
function setup() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  PropertiesService.getScriptProperties().setProperty('ADMIN_SHEET_ID', ss.getId());

  var settings = ss.getSheetByName(SETTINGS_TAB);
  if (!settings) {
    settings = ss.insertSheet(SETTINGS_TAB);
    settings.getRange('A1:B1').setValues([['특전 기준 금액', DEFAULT_THRESHOLD]]);
    settings.getRange(SOURCE_HEADER_ROW, 1, 3, 4).setValues([
      ['표시 이름', '시트 주소', '탭 이름 (비우면 첫 탭)', '색 (비우면 기본색)'],
      ['서가람', '여기에 서가람 주문 시트 주소를 붙여 넣으세요', '', DEFAULT_COLORS[0]],
      ['윤나래', '여기에 윤나래 주문 시트 주소를 붙여 넣으세요', '', DEFAULT_COLORS[1]]
    ]);
    settings.getRange(SOURCE_HEADER_ROW, 1, 1, 4).setFontWeight('bold');
    settings.setColumnWidth(2, 420);
  }
  ensureLogTab_(ss, COMPLETION_TAB, ['시각', '시트', '주문번호', '상태']);
  ensureLogTab_(ss, BONUS_TAB, ['시각', '손님 키', '손님', '상태']);
}

function ensureLogTab_(ss, name, header) {
  var sheet = ss.getSheetByName(name);
  if (!sheet) {
    sheet = ss.insertSheet(name);
    sheet.getRange(1, 1, 1, header.length).setValues([header]).setFontWeight('bold');
    sheet.setFrozenRows(1);
  }
  return sheet;
}

function adminSpreadsheet_() {
  var id = PropertiesService.getScriptProperties().getProperty('ADMIN_SHEET_ID');
  if (id) return SpreadsheetApp.openById(id);
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  if (!ss) throw new Error('관리용 시트를 찾지 못했어요. 시트 메뉴의 "주문 조회 > 초기 설정"을 먼저 실행해 주세요.');
  return ss;
}

// ---- 아이패드 화면이 부르는 함수 ------------------------------------------------

/** 화면을 열거나 새로고침할 때 모든 데이터를 한 번에 돌려준다. */
function getData() {
  var admin = adminSpreadsheet_();
  var settings = readSettings_(admin);
  var sources = settings.sources.map(function (src) {
    if (src.error) return { name: src.name, color: src.color, orders: [], error: src.error };
    try {
      var opened = openSource_(src);
      return {
        name: src.name, color: src.color,
        orders: extractOrders_(opened.sheet.getDataRange().getValues()),
        safePay: readSafePay_(opened.ss, opened.sheet.getSheetId())
      };
    } catch (err) {
      return { name: src.name, color: src.color, orders: [], error: String(err && err.message || err) };
    }
  });
  // 예전 방식(관리용 시트에 넣은 명단)도 계속 읽는다. 모든 판매자 주문과 대조한다.
  var adminSafePay = { entries: [], tabs: [], errors: [], looked: [] };
  scanSafePay_(admin.getSheets(), adminSafePay, '관리용 시트 "' + admin.getName() + '"', null);
  return {
    version: APP_VERSION,
    adminSafePay: adminSafePay,
    threshold: settings.threshold,
    sources: sources,
    completions: latestState_(readLog_(admin, COMPLETION_TAB), function (r) { return r[1] + '|' + r[2]; }, '완료'),
    bonuses: latestState_(readLog_(admin, BONUS_TAB), function (r) { return r[1]; }, '지급'),
    loadedAt: formatTime_(new Date())
  };
}

/** 주문 여러 건을 완료(done=true) 또는 완료 취소(done=false)로 기록한다. */
function setCompletion(sourceName, orderNos, done) {
  if (!sourceName || !orderNos || !orderNos.length) throw new Error('기록할 주문이 없어요.');
  var now = formatTime_(new Date());
  var rows = orderNos.map(function (no) { return [now, String(sourceName), String(no), done ? '완료' : '취소']; });
  appendRows_(COMPLETION_TAB, rows);
  return { ok: true, at: now };
}

/** 특전 지급(given=true) 또는 지급 취소(given=false)를 손님 기준으로 기록한다. */
function setBonus(customerKey, label, given) {
  if (!customerKey) throw new Error('손님 정보가 없어요.');
  var now = formatTime_(new Date());
  appendRows_(BONUS_TAB, [[now, String(customerKey), String(label || ''), given ? '지급' : '취소']]);
  return { ok: true, at: now };
}

// ---- 시트 읽기·쓰기 ---------------------------------------------------------------

function readSettings_(admin) {
  var sheet = admin.getSheetByName(SETTINGS_TAB);
  if (!sheet) throw new Error('"' + SETTINGS_TAB + '" 탭이 없어요. 시트 메뉴의 "주문 조회 > 초기 설정"을 먼저 실행해 주세요.');
  var threshold = toNumber_(sheet.getRange(THRESHOLD_CELL).getValue()) || DEFAULT_THRESHOLD;
  var last = sheet.getLastRow();
  var rows = last > SOURCE_HEADER_ROW
    ? sheet.getRange(SOURCE_HEADER_ROW + 1, 1, last - SOURCE_HEADER_ROW, 4).getValues()
    : [];
  return { threshold: threshold, sources: parseSourceRows_(rows) };
}

/**
 * 설정 탭의 시트 목록 행을 정리한다. 이름이나 주소가 비어 있는 행은 건너뛴다.
 * 완료 기록은 표시 이름으로 저장되므로, 같은 표시 이름이 두 번 나오면 오류로 표시한다.
 */
function parseSourceRows_(rows) {
  var sources = [];
  var seen = {};
  rows.forEach(function (r) {
    var name = String(r[0] || '').trim();
    var url = String(r[1] || '').trim();
    if (!name || !url) return;
    var color = String(r[3] || '').trim();
    if (!/^#[0-9a-fA-F]{6}$/.test(color)) color = DEFAULT_COLORS[sources.length % DEFAULT_COLORS.length];
    var src = { name: name, url: url, tab: String(r[2] || '').trim(), color: color };
    if (seen[name]) {
      src.name = name + ' (중복)';
      src.error = '설정 탭에 "' + name + '" 표시 이름이 두 번 있어요. 이름을 서로 다르게 바꿔 주세요.';
    }
    seen[name] = true;
    sources.push(src);
  });
  return sources;
}

function readSourceValues_(src) {
  return openSource_(src).sheet.getDataRange().getValues();
}

/** 주문 시트 파일과 읽을 탭을 연다. */
function openSource_(src) {
  if (!/^https:\/\/docs\.google\.com\/spreadsheets\//.test(src.url)) {
    throw new Error('시트 주소가 올바르지 않아요. 구글 시트 주소(https://docs.google.com/spreadsheets/...)를 넣어 주세요.');
  }
  var ss = SpreadsheetApp.openByUrl(src.url);
  var sheet = pickSheet_(ss.getSheets(), src.tab, src.url);
  if (!sheet) throw new Error(src.tab ? '"' + src.tab + '" 탭을 찾지 못했어요.' : '시트에 탭이 없어요.');
  return { ss: ss, sheet: sheet };
}

/**
 * 읽을 탭 고르기: 탭 이름이 있으면 그 탭, 없으면 주소의 gid(주소를 복사할 때 보고 있던 탭), 그것도 없으면 첫 탭.
 */
function pickSheet_(sheets, tabName, url) {
  if (tabName) return sheets.filter(function (s) { return s.getName() === tabName; })[0] || null;
  var m = /[#&?]gid=(\d+)/.exec(String(url || ''));
  if (m) {
    var byGid = sheets.filter(function (s) { return String(s.getSheetId()) === m[1]; })[0];
    if (byGid) return byGid;
  }
  return sheets[0] || null;
}

/**
 * 판매자 한 명의 안전결제 명단을 읽는다. 명단은 그 판매자의 주문 시트 파일 안에 탭으로 둔다.
 * (판매자마다 윗치폼 정산 파일이 따로 나오고, 그 판매자 주문과만 대조해야 하므로)
 * 이런 탭을 읽는다(주문 탭 자체는 뺀다).
 * - 이름에 "안전결제"가 들어가거나 "건별 세부 내역"으로 시작하는 탭
 * - 이름이 달라도(예: "시트2") 위쪽 10행 안에 "주문번호"와 "정산 상태" 머리글이 있는 탭
 * 아이패드로는 대조에 필요한 주문번호·주문자명·주문 금액만 보낸다.
 * 명단을 못 찾았을 때 원인을 알 수 있도록 살펴본 탭 이름도 돌려준다.
 */
function readSafePay_(ss, orderSheetId) {
  var result = { entries: [], tabs: [], errors: [], looked: [] };
  scanSafePay_(ss.getSheets(), result, '"' + ss.getName() + '"', orderSheetId);
  return result;
}

function scanSafePay_(sheets, result, where, skipSheetId) {
  var names = [];
  sheets.forEach(function (sheet) {
    var name = String(sheet.getName());
    names.push(name);
    if (name === SETTINGS_TAB || name === COMPLETION_TAB || name === BONUS_TAB) return;
    if (skipSheetId != null && sheet.getSheetId() === skipSheetId) return;
    try {
      if (!SAFEPAY_TAB.test(nfc_(name))) {
        var lastRow = sheet.getLastRow(), lastCol = sheet.getLastColumn();
        if (lastRow < 1 || lastCol < 1) return;
        if (!looksLikeSafePay_(sheet.getRange(1, 1, Math.min(10, lastRow), lastCol).getDisplayValues())) return;
      }
      var entries = extractSafePayEntries_(sheet.getDataRange().getDisplayValues());
      result.entries = result.entries.concat(entries);
      result.tabs.push(name + ' (' + entries.length + '건)');
    } catch (err) {
      result.errors.push(where + '의 "' + name + '" 탭: ' + String(err && err.message || err));
    }
  });
  result.looked.push(where + ': ' + names.join(', '));
}

/** 시트 메뉴 "주문 조회 > 안전결제 명단 확인": 웹앱을 다시 배포하지 않아도 판매자별 명단을 읽는지 바로 확인한다. */
function checkSafePay() {
  var admin = adminSpreadsheet_();
  var lines = readSettings_(admin).sources.map(function (src) {
    if (src.error) return '■ ' + src.name + ': ' + src.error;
    try {
      var opened = openSource_(src);
      var sp = readSafePay_(opened.ss, opened.sheet.getSheetId());
      var head = sp.entries.length
        ? '명단 ' + sp.entries.length + '건 (' + sp.tabs.join(', ') + ')'
        : '명단 없음';
      return '■ ' + src.name + ': ' + head + '\n   주문 탭: ' + opened.sheet.getName() + ' / 살펴본 탭: ' + sp.looked.join(', ') +
        (sp.errors.length ? '\n   오류: ' + sp.errors.join(' / ') : '');
    } catch (e) {
      return '■ ' + src.name + ': 주문 시트를 열지 못했어요. ' + String(e && e.message || e);
    }
  });
  var adm = { entries: [], tabs: [], errors: [], looked: [] };
  scanSafePay_(admin.getSheets(), adm, '관리용 시트', null);
  lines.push('■ 관리용 시트(모든 판매자 공통, 예전 방식): ' + (adm.entries.length ? '명단 ' + adm.entries.length + '건 (' + adm.tabs.join(', ') + ')' : '명단 없음') +
    (adm.errors.length ? '\n   오류: ' + adm.errors.join(' / ') : ''));
  SpreadsheetApp.getUi().alert('안전결제 명단 확인\n\n' + lines.join('\n\n') + '\n\n코드 버전: ' + APP_VERSION);
}

function nfc_(s) {
  s = String(s == null ? '' : s);
  return s.normalize ? s.normalize('NFC') : s;
}

function readLog_(admin, tabName) {
  var sheet = admin.getSheetByName(tabName);
  if (!sheet || sheet.getLastRow() < 2) return [];
  return sheet.getRange(2, 1, sheet.getLastRow() - 1, 4).getValues();
}

function appendRows_(tabName, rows) {
  var lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    var sheet = adminSpreadsheet_().getSheetByName(tabName);
    if (!sheet) throw new Error('"' + tabName + '" 탭이 없어요. "초기 설정"을 먼저 실행해 주세요.');
    var start = sheet.getLastRow() + 1;
    var lack = start + rows.length - 1 - sheet.getMaxRows();
    if (lack > 0) sheet.insertRowsAfter(sheet.getMaxRows(), lack);
    var range = sheet.getRange(start, 1, rows.length, rows[0].length);
    // 시트 이름·주문번호·손님 키가 숫자나 날짜로 바뀌지 않도록 B~C열은 글자 서식으로 쓴다.
    range.offset(0, 1, rows.length, 2).setNumberFormat('@');
    range.setValues(rows);
  } finally {
    lock.releaseLock();
  }
}

// ---- 순수 함수 (테스트 대상) ---------------------------------------------------------

/**
 * 윗치폼 내보내기 값(첫 행이 머리글)을 화면에 필요한 주문 목록으로 바꾼다.
 * 같은 주문번호가 여러 번 나오면 처음 것만 남긴다.
 */
function extractOrders_(values) {
  if (!values || values.length < 1) return [];
  var header = values[0].map(function (h) { return String(h == null ? '' : h).trim(); });
  var col = {};
  var missing = [];
  Object.keys(COLUMNS).forEach(function (key) {
    col[key] = header.indexOf(COLUMNS[key]);
    if (col[key] < 0 && key !== 'nickname') missing.push(COLUMNS[key]);
  });
  if (missing.length) throw new Error('시트에서 이 열을 찾지 못했어요: ' + missing.join(', '));

  var products = [];
  header.forEach(function (h, i) {
    var m = PRODUCT_HEADER.exec(h);
    if (m) products.push({ index: i, name: m[1].trim() });
  });

  var seen = {};
  var orders = [];
  for (var r = 1; r < values.length; r++) {
    var row = values[r];
    var orderNo = String(row[col.orderNo] == null ? '' : row[col.orderNo]).trim();
    if (!orderNo || seen[orderNo]) continue;
    seen[orderNo] = true;

    var name = String(row[col.name] == null ? '' : row[col.name]).trim();
    var items = [];
    products.forEach(function (p) {
      var qty = toNumber_(row[p.index]);
      if (qty > 0) items.push({ name: p.name, qty: qty });
    });
    orders.push({
      orderNo: orderNo,
      time: row[col.time] instanceof Date ? formatTime_(row[col.time]) : String(row[col.time] == null ? '' : row[col.time]).trim(),
      name: name,
      nickname: col.nickname >= 0 ? String(row[col.nickname] == null ? '' : row[col.nickname]).trim() : '',
      last4: lastFour_(row[col.phone], name),
      total: toNumber_(row[col.total]),
      status: String(row[col.status] == null ? '' : row[col.status]).trim(),
      items: items
    });
  }
  return orders;
}

/** 머리글 칸 비교용: 공백을 모두 뺀다. "정산 상태" → "정산상태" */
function headerKey_(v) {
  return nfc_(v).replace(/\s/g, '');
}

/** 위쪽 행들이 윗치폼 정산 "건별 세부 내역" 머리글처럼 보이는지. */
function looksLikeSafePay_(rows) {
  return (rows || []).some(function (r) {
    var h = r.map(headerKey_);
    // "정산 상태"는 정산 파일에만 있는 열이다. 주문 시트를 명단으로 잘못 읽지 않도록 꼭 요구한다.
    return h.indexOf('주문번호') >= 0 && h.indexOf('정산상태') >= 0;
  });
}

/**
 * 안전결제 명단(윗치폼 정산 "건별 세부 내역")에서 { orderNo, name, total } 목록을 뽑는다.
 * 머리글 행은 위에서 10행 안에 "주문번호" 칸이 있는 행으로 찾는다(붙여 넣을 때 위에 빈 줄이 있어도 되게).
 * "정산 상태"에 취소·환불이 들어간 건은 뺀다. 주문번호가 비어도 주문자명이 있으면 남긴다(이름으로 대조).
 */
function extractSafePayEntries_(values) {
  values = values || [];
  var headerRow = -1;
  for (var r = 0; r < Math.min(values.length, 10); r++) {
    if (values[r].map(headerKey_).indexOf('주문번호') >= 0) { headerRow = r; break; }
  }
  if (headerRow < 0) throw new Error('"주문번호" 열을 찾지 못했어요. 윗치폼 "건별 세부 내역" 파일을 머리글째 붙여 넣어 주세요.');
  var header = values[headerRow].map(headerKey_);
  var col = {
    orderNo: header.indexOf('주문번호'),
    name: header.indexOf('주문자명'),
    total: header.indexOf('주문금액'),
    status: header.indexOf('정산상태')
  };
  function cellAt(row, c) { return c < 0 ? '' : String(row[c] == null ? '' : row[c]).trim(); }
  var entries = [];
  for (var i = headerRow + 1; i < values.length; i++) {
    var row = values[i];
    var orderNo = cellAt(row, col.orderNo);
    var name = cellAt(row, col.name);
    if (!/\d/.test(orderNo)) orderNo = '';
    if (!orderNo && !name) continue;
    if (/취소|환불/.test(cellAt(row, col.status))) continue;
    entries.push({ orderNo: orderNo, name: name, total: toNumber_(cellAt(row, col.total)) });
  }
  return entries;
}

/**
 * 전화번호 뒤 4자리. 숫자만 골라 마지막 4개를 쓴다.
 * 연락처가 비어 있으면 이름 뒤에 붙은 숫자("박지원6254")를 쓴다.
 */
function lastFour_(phone, name) {
  var digits = String(phone == null ? '' : phone).replace(/\D/g, '');
  if (digits.length >= 4) return digits.slice(-4);
  var m = /(\d{4})\D*$/.exec(String(name == null ? '' : name));
  return m ? m[1] : '';
}

/** 추가 전용 기록에서 키별 마지막 상태만 남긴다. onWord와 같으면 true. */
function latestState_(rows, keyOf, onWord) {
  var state = {};
  rows.forEach(function (r) {
    var key = keyOf(r);
    if (!key || key === '|') return;
    state[key] = String(r[3]).trim() === onWord;
  });
  Object.keys(state).forEach(function (k) { if (!state[k]) delete state[k]; });
  return state;
}

function toNumber_(v) {
  if (typeof v === 'number') return isFinite(v) ? v : 0;
  var n = Number(String(v == null ? '' : v).replace(/[^\d.\-]/g, ''));
  return isFinite(n) ? n : 0;
}

function formatTime_(d) {
  if (typeof Utilities !== 'undefined') return Utilities.formatDate(d, 'Asia/Seoul', 'yyyy-MM-dd HH:mm:ss');
  return d.toISOString();
}
