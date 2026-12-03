// 테스트용 가짜 주문 데이터를 CSV로 내보낸다. 구글 시트로 가져와 실제 배포 테스트에 쓴다.
// 사용법: node tools/export-test-sheets.js  → preview/test-sheets/*.csv
const fs = require('node:fs');
const path = require('node:path');
const { fixture } = require('../test/load');

const root = path.join(__dirname, '..');
const outDir = path.join(root, 'preview', 'test-sheets');

function cell(v) {
  if (v == null) return '';
  const s = String(v);
  return /[",\r\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
}

function toCsv(rows) {
  // 마지막 빈 머리글 열(윗치폼 내보내기 끝의 빈 칸)은 뺀다.
  let width = rows[0].length;
  while (width > 0 && (rows[0][width - 1] == null || rows[0][width - 1] === '')) width--;
  return rows.map(r => r.slice(0, width).map(cell).join(',')).join('\n') + '\n';
}

fs.mkdirSync(outDir, { recursive: true });
for (const [name, file] of [['garam', '테스트_서가람_주문.csv'], ['narae', '테스트_윤나래_주문.csv']]) {
  fs.writeFileSync(path.join(outDir, file), toCsv(fixture(name)));
  console.log(path.join('preview', 'test-sheets', file));
}
