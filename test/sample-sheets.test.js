// sample-sheets/의 CSV가 test/fixtures/의 가짜 데이터와 같은지 확인한다.
// 다르면: node tools/export-test-sheets.js 를 실행해 CSV를 다시 만든다.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { buildCsvs, outDir } = require('../tools/export-test-sheets');

for (const { file, csv } of buildCsvs()) {
  test(`sample-sheets/${file}가 가짜 데이터와 같다`, () => {
    assert.equal(fs.readFileSync(path.join(outDir, file), 'utf8'), csv);
  });
}
