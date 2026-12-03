// 가짜 데이터로 화면을 미리 볼 수 있는 HTML 파일을 만든다 (Apps Script 없이 브라우저에서 열림).
// 사용법: node tools/build-preview.js  → preview/index.html
const fs = require('node:fs');
const path = require('node:path');
const { loadCode, fixture } = require('../test/load');

const root = path.join(__dirname, '..');
const code = loadCode();

const data = {
  threshold: 30000,
  sources: [
    { name: '서가람', color: '#2563eb', orders: code.extractOrders_(fixture('garam')) },
    { name: '윤나래', color: '#db2777', orders: code.extractOrders_(fixture('narae')) }
  ],
  completions: {},
  bonuses: {},
  loadedAt: '2026-12-03 21:40:00'
};

// google.script.run 흉내: 서버 대신 메모리에서 응답한다.
const mock = `<script>
var __DATA__ = ${JSON.stringify(data)};
var google = { script: { run: (function () {
  function runner(ok, fail) {
    var api = {
      withSuccessHandler: function (f) { return runner(f, fail); },
      withFailureHandler: function (f) { return runner(ok, f); },
      getData: function () { setTimeout(function () { ok(JSON.parse(JSON.stringify(__DATA__))); }, 50); },
      setCompletion: function () { setTimeout(function () { ok({ ok: true }); }, 50); },
      setBonus: function () { setTimeout(function () { ok({ ok: true }); }, 50); }
    };
    return api;
  }
  return runner(function () {}, function () {});
})() } };
</script>`;

let html = fs.readFileSync(path.join(root, 'src', 'index.html'), 'utf8');
const logic = fs.readFileSync(path.join(root, 'src', 'logic.html'), 'utf8');
html = html.replace("<?!= include('logic'); ?>", () => mock + '\n' + logic);
if (html.includes('<?')) throw new Error('처리하지 못한 템플릿 태그가 남아 있어요');

fs.mkdirSync(path.join(root, 'preview'), { recursive: true });
fs.writeFileSync(path.join(root, 'preview', 'index.html'), html);
console.log('preview/index.html');
