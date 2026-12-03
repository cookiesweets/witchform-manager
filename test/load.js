// src/ 의 Apps Script 파일을 Node에서 읽어 순수 함수만 검사할 수 있게 한다.
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const SRC = path.join(__dirname, '..', 'src');

function loadCode() {
  const ctx = vm.createContext({});
  vm.runInContext(fs.readFileSync(path.join(SRC, 'Code.gs'), 'utf8'), ctx, { filename: 'Code.gs' });
  return ctx;
}

function loadLogic() {
  const html = fs.readFileSync(path.join(SRC, 'logic.html'), 'utf8');
  const m = /<script>([\s\S]*)<\/script>/.exec(html);
  if (!m) throw new Error('logic.html 에 <script> 블록이 없어요');
  const ctx = vm.createContext({});
  vm.runInContext(m[1], ctx, { filename: 'logic.html' });
  return ctx.Logic;
}

function fixture(name) {
  return JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', name + '.json'), 'utf8'));
}

// vm 컨텍스트에서 만든 객체를 일반 객체로 바꿔 deepStrictEqual 비교가 되게 한다.
function plain(v) {
  return JSON.parse(JSON.stringify(v));
}

module.exports = { loadCode, loadLogic, fixture, plain };
