const test = require('node:test');
const assert = require('node:assert/strict');
const { loadCode, loadLogic, fixture, plain } = require('./load');

const code = loadCode();
const Logic = loadLogic();

function sources() {
  return [
    { name: '서가람', color: '#2563eb', orders: code.extractOrders_(fixture('garam')) },
    { name: '윤나래', color: '#db2777', orders: code.extractOrders_(fixture('narae')) }
  ];
}

test('안전결제 명단에서 주문번호만 뽑고, 정산 상태가 취소인 건은 뺀다', () => {
  assert.deepEqual(plain(code.extractSafePayOrderNos_(fixture('safepay'))),
    ['5518295-67978201', '9352554-75319216', '9352554-79999999']);
});

test('머리글 위에 빈 줄이나 제목 줄이 있어도 주문번호 열을 찾는다', () => {
  const values = [['건별 세부 내역'], []].concat(fixture('safepay'));
  assert.equal(code.extractSafePayOrderNos_(values).length, 3);
});

test('주문번호 열이 없으면 알려 준다', () => {
  assert.throws(() => code.extractSafePayOrderNos_([['번호', '주문자명'], [1, '김철수']]), /주문번호/);
});

test('정산 파일(하이픈)과 주문 시트(밑줄)의 주문번호를 같은 주문으로 본다', () => {
  const set = Logic.safePaySet(['5518295-67978201']);
  assert.equal(Logic.isSafePay(set, '5518295_67978201'), true);
  assert.equal(Logic.isSafePay(set, '67978201'), true);          // 일련번호만 있는 경우
  assert.equal(Logic.isSafePay(set, '5518295_67779596'), false);
  assert.equal(Logic.isSafePay({}, '5518295_67978201'), false);
});

test('손님 화면: 안전결제 주문에 표시가 붙고 QR 인증 건수를 센다', () => {
  const srcs = sources();
  const set = Logic.safePaySet(code.extractSafePayOrderNos_(fixture('safepay')));
  const customers = Logic.groupCustomers(srcs);
  const kim = Logic.search(customers, '김철수')[0];
  const sum = Logic.summarize(kim, srcs, {}, {}, 30000, set);
  assert.equal(sum.qrCount, 1);
  assert.equal(sum.qrOpen, 1);
  const flagged = sum.sources.flatMap(s => s.orders).filter(x => x.safePay).map(x => x.order.orderNo);
  assert.deepEqual(flagged, ['5518295_67978201']);
  assert.equal(Logic.safePayCount(kim, set), 1);

  const done = Logic.summarize(kim, srcs, { '서가람|5518295_67978201': true }, {}, 30000, set);
  assert.equal(done.qrCount, 1);
  assert.equal(done.qrOpen, 0);

  const geum = Logic.search(customers, '금수강')[0];
  assert.equal(Logic.summarize(geum, srcs, {}, {}, 30000, set).qrCount, 0);
  // 명단이 없으면(예전 방식) 아무 표시도 없다
  assert.equal(Logic.summarize(kim, srcs, {}, {}, 30000).qrCount, 0);
});

test('명단에 있지만 주문 시트에 없는 주문번호를 알려 준다', () => {
  const nos = code.extractSafePayOrderNos_(fixture('safepay'));
  assert.deepEqual(plain(Logic.unmatchedSafePay(nos, sources())), ['9352554-79999999']);
});
