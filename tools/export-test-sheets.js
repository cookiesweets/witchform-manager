// 테스트용 가짜 주문 데이터를 CSV로 내보낸다. 구글 시트로 가져와 실제 배포 테스트에 쓴다.
// 사용법: node tools/export-test-sheets.js  → sample-sheets/*.csv
// 결과 CSV는 저장소에 같이 올린다(비개발자가 GitHub에서 바로 받을 수 있게).
// test/fixtures/*.json을 고치면 이 스크립트를 다시 실행해 CSV도 맞춘다(테스트가 확인함).
const fs = require('node:fs');
const path = require('node:path');
const { fixture } = require('../test/load');

const root = path.join(__dirname, '..');
const outDir = path.join(root, 'sample-sheets');
const SHEETS = [['garam', '테스트_서가람_주문.csv'], ['narae', '테스트_윤나래_주문.csv'], ['safepay-garam', '테스트_서가람_건별세부내역.csv'], ['safepay-narae', '테스트_윤나래_건별세부내역.csv']];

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

function buildCsvs() {
  return SHEETS.map(([name, file]) => ({ file, csv: toCsv(fixture(name)) }));
}

module.exports = { buildCsvs, outDir };

if (require.main === module) {
  fs.mkdirSync(outDir, { recursive: true });
  for (const { file, csv } of buildCsvs()) {
    fs.writeFileSync(path.join(outDir, file), csv);
    console.log(path.join('sample-sheets', file));
  }
}
