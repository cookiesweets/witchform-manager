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
function index() {
  return Logic.safePayIndex(code.extractSafePayEntries_(fixture('safepay')), sources());
}
function customer(query) {
  return Logic.search(Logic.groupCustomers(sources()), query)[0];
}

test('안전결제 명단에서 주문번호·이름·금액을 뽑고, 정산 상태가 취소인 건은 뺀다', () => {
  const entries = plain(code.extractSafePayEntries_(fixture('safepay')));
  assert.deepEqual(entries.map(e => e.orderNo || e.name),
    ['5518295-67978201', '9352554-75319216', '9352554-79999999', '77777777', '금수강']);
  assert.deepEqual(entries[0], { orderNo: '5518295-67978201', name: '김철수', total: 31000 });
});

test('머리글 위에 빈 줄이나 제목 줄이 있어도 주문번호 열을 찾는다', () => {
  const values = [['건별 세부 내역'], []].concat(fixture('safepay'));
  assert.equal(code.extractSafePayEntries_(values).length, 5);
});

test('주문번호 열이 없으면 알려 준다', () => {
  assert.throws(() => code.extractSafePayEntries_([['번호', '주문자명'], [1, '김철수']]), /주문번호/);
});

test('탭 이름이 달라도 머리글로 안전결제 명단인지 알아본다', () => {
  assert.equal(code.looksLikeSafePay_(fixture('safepay').slice(0, 1)), true);
  assert.equal(code.looksLikeSafePay_([[], ['번호', '주문 번호', '정산 상태']]), true);
  // 결제 방식만 있고 정산 상태가 없으면(주문 시트일 수 있음) 명단으로 보지 않는다
  assert.equal(code.looksLikeSafePay_([['주문번호', '결제방식', '주문자명']]), false);
  // 맥에서 만든 파일처럼 한글 자모가 풀어진(NFD) 머리글도 알아본다
  assert.equal(code.looksLikeSafePay_([['주문번호'.normalize('NFD'), '정산 상태'.normalize('NFD')]]), true);
  assert.equal(code.looksLikeSafePay_(fixture('garam').slice(0, 1)), false); // 주문 시트는 아님
});

test('정산 파일(하이픈)과 주문 시트(밑줄)의 주문번호를 같은 주문으로 본다', () => {
  const idx = Logic.safePayIndex([{ orderNo: '5518295-67978201', name: '', total: 0 }]);
  assert.equal(Logic.safePayMatch(idx, { orderNo: '5518295_67978201', name: '아무개' }), 'order');
  assert.equal(Logic.safePayMatch(idx, { orderNo: '67978201', name: '아무개' }), 'order');
  assert.equal(Logic.safePayMatch(idx, { orderNo: '5518295_67779596', name: '아무개' }), '');
  // 예전 형식(주문번호 글자 목록)도 받는다
  assert.equal(Logic.isSafePay(Logic.safePayIndex(['5518295-67978201']), { orderNo: '5518295_67978201' }), true);
});

test('주문번호가 안 맞으면 이름(뒤 숫자·공백 무시) + 금액으로 맞춘다', () => {
  const idx = index();
  // 명단 "박지원 6254" 8000원 ↔ 주문 시트 "박지원6254" 8000원
  assert.equal(Logic.safePayMatch(idx, { orderNo: '9352554_75971008', name: '박지원6254', total: 8000 }), 'name');
  // 같은 이름, 다른 금액 → 확인 필요만
  assert.equal(Logic.safePayMatch(idx, { orderNo: '9352554_76091160', name: '박지원', total: 6000 }), 'maybe');
  assert.equal(Logic.isSafePay(idx, { orderNo: '9352554_76091160', name: '박지원', total: 6000 }), false);
});

test('손님 화면: 안전결제 주문에 표시가 붙고 QR 인증 건수를 센다', () => {
  const srcs = sources();
  const idx = index();
  const kim = customer('김철수');
  const sum = Logic.summarize(kim, srcs, {}, {}, 30000, idx);
  assert.equal(sum.qrCount, 1);
  assert.equal(sum.qrOpen, 1);
  const flagged = sum.sources.flatMap(s => s.orders).filter(x => x.safePay).map(x => x.order.orderNo);
  assert.deepEqual(flagged, ['5518295_67978201']);
  assert.deepEqual(plain(Logic.safePayCount(kim, idx)), { sure: 1, maybe: 0 });

  const done = Logic.summarize(kim, srcs, { '서가람|5518295_67978201': true }, {}, 30000, idx);
  assert.equal(done.qrCount, 1);
  assert.equal(done.qrOpen, 0);

  const park = customer('박지원 6254');
  assert.equal(Logic.summarize(park, srcs, {}, {}, 30000, idx).qrCount, 1);

  const geum = customer('금수강');
  const g = Logic.summarize(geum, srcs, {}, {}, 30000, idx);
  assert.equal(g.qrCount, 0);
  assert.equal(g.qrMaybe, 1);

  const dong = customer('동해물');
  assert.deepEqual(plain(Logic.safePayCount(dong, idx)), { sure: 0, maybe: 0 });
  // 명단이 없으면 아무 표시도 없다
  assert.equal(Logic.summarize(kim, srcs, {}, {}, 30000).qrCount, 0);
});

test('명단에 있지만 주문 시트에 주문번호도 이름도 없는 줄을 알려 준다', () => {
  assert.deepEqual(plain(Logic.unmatchedSafePay(index(), sources())), ['9352554-79999999']);
});

test('명단 탭 찾기: 이름·머리글로 찾고, 주문 탭과 기록 탭은 건너뛰며, 살펴본 탭을 남긴다', () => {
  function fakeSheet(id, name, values) {
    return {
      getName: () => name, getSheetId: () => id,
      getLastRow: () => values.length, getLastColumn: () => (values[0] || []).length,
      getRange: (r, c, nr) => ({ getDisplayValues: () => values.slice(r - 1, r - 1 + nr) }),
      getDataRange: () => ({ getDisplayValues: () => values })
    };
  }
  const list = fixture('safepay');
  const result = { entries: [], tabs: [], errors: [], looked: [] };
  code.scanSafePay_([
    fakeSheet(1, '설정', [['특전 기준 금액', 30000]]),
    fakeSheet(2, '건별 세부 내역'.normalize('NFD'), list),   // 이름으로 찾음
    fakeSheet(3, '시트2', list),                              // 머리글로 찾음
    fakeSheet(4, '시트3', fixture('garam')),                  // 주문 시트 → 아님
    fakeSheet(5, '주문', list)                                 // 건너뛸 탭
  ], result, '관리용 시트', 5);
  assert.equal(result.entries.length, 10);
  assert.equal(result.tabs.length, 2);
  assert.deepEqual(plain(result.errors), []);
  assert.match(result.looked[0], /관리용 시트: 설정, .*시트2, 시트3, 주문/);
});
