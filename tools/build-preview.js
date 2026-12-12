// 가짜 데이터로 화면을 미리 볼 수 있는 HTML 파일을 만든다 (Apps Script 없이 브라우저에서 열림).
// 사용법: node tools/build-preview.js  → preview/index.html
//
// 주소 끝에 붙여 상황을 흉내 낼 수 있다.
//   #fail-save     완료·특전 저장이 실패하는 경우
//   #no-sources    설정 탭에 시트가 하나도 없는 경우
//   #source-error  윤나래 시트를 읽지 못한 경우
const fs = require('node:fs');
const path = require('node:path');
const { loadCode, fixture } = require('../test/load');

const root = path.join(__dirname, '..');
const code = loadCode();

const data = {
  threshold: 30000,
  sources: [
    { name: '서가람', color: '#2563eb', orders: code.extractOrders_(fixture('garam')),
      safePay: { entries: code.extractSafePayEntries_(fixture('safepay-garam')), tabs: ['건별 세부 내역 (2건)'], errors: [], looked: ['"테스트 서가람 주문": 시트1, 건별 세부 내역'] } },
    { name: '윤나래', color: '#db2777', orders: code.extractOrders_(fixture('narae')),
      safePay: { entries: code.extractSafePayEntries_(fixture('safepay-narae')), tabs: ['건별 세부 내역 (3건)'], errors: [], looked: ['"테스트 윤나래 주문": 시트1, 건별 세부 내역'] } }
  ],
  completions: {},
  bonuses: {},
  loadedAt: '2026-12-03 21:40:00'
};

// google.script.run 흉내: 서버 대신 이 페이지의 메모리에 기록한다(새로 열면 처음 상태로 돌아감).
const mock = `<script>
var __DATA__ = ${JSON.stringify(data)};
var google = { script: { run: (function () {
  function scenario(name) { return location.hash.indexOf(name) >= 0; }
  function later(f) { setTimeout(f, 120); }
  function now() { var d = new Date(); var p = function (n) { return (n < 10 ? '0' : '') + n; };
    return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()) + ' ' + p(d.getHours()) + ':' + p(d.getMinutes()) + ':' + p(d.getSeconds()); }
  function runner(ok, fail) {
    return {
      withSuccessHandler: function (f) { return runner(f, fail); },
      withFailureHandler: function (f) { return runner(ok, f); },
      getData: function () { later(function () {
        var d = JSON.parse(JSON.stringify(__DATA__));
        d.loadedAt = now();
        if (scenario('no-sources')) d.sources = [];
        if (scenario('source-error')) { d.sources[1].orders = []; d.sources[1].error = '시트에 접근할 권한이 없어요. (미리보기 오류 예시)'; }
        ok(d);
      }); },
      setCompletion: function (src, nos, done) { later(function () {
        if (scenario('fail-save')) return fail(new Error('미리보기: 저장 실패 예시'));
        nos.forEach(function (no) { var k = src + '|' + no; if (done) __DATA__.completions[k] = true; else delete __DATA__.completions[k]; });
        ok({ ok: true });
      }); },
      setBonus: function (key, label, given) { later(function () {
        if (scenario('fail-save')) return fail(new Error('미리보기: 저장 실패 예시'));
        if (given) __DATA__.bonuses[key] = true; else delete __DATA__.bonuses[key];
        ok({ ok: true });
      }); }
    };
  }
  return runner(function () {}, function () {});
})() } };
</script>`;

const notice = '<div style="background:#fef3c7;color:#92400e;font-size:15px;padding:8px 12px;text-align:center">' +
  '미리보기 · 가짜 주문 데이터예요. 완료 기록은 이 화면에만 남고, 페이지를 새로 열면 사라져요.</div>';

let html = fs.readFileSync(path.join(root, 'src', 'index.html'), 'utf8');
const logic = fs.readFileSync(path.join(root, 'src', 'logic.html'), 'utf8');
html = html.replace("<?!= include('logic'); ?>", () => mock + '\n' + logic);
html = html.replace('<body>', () => '<body>\n  ' + notice);
// Apps Script의 doGet이 넣어 주는 viewport를 미리보기에서는 직접 넣는다.
html = html.replace('<meta charset="utf-8">', () => '<meta charset="utf-8">\n  <meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=1">');
if (html.includes('<?')) throw new Error('처리하지 못한 템플릿 태그가 남아 있어요');

fs.mkdirSync(path.join(root, 'preview'), { recursive: true });
fs.writeFileSync(path.join(root, 'preview', 'index.html'), html);
console.log('preview/index.html');
