const test = require('node:test');
const assert = require('node:assert/strict');
const { loadCode, loadLogic, fixture, plain } = require('./load');

const code = loadCode();
const Logic = loadLogic();

// 판매자마다 자기 주문 시트 파일 안에 명단 탭이 있다.
function sources() {
  return [
    { name: '서가람', color: '#2563eb', orders: code.extractOrders_(fixture('garam')),
      safePay: { entries: code.extractSafePayEntries_(fixture('safepay-garam')) } },
    { name: '윤나래', color: '#db2777', orders: code.extractOrders_(fixture('narae')),
      safePay: { entries: code.extractSafePayEntries_(fixture('safepay-narae')) } }
  ];
}
function allEntries() {
  return code.extractSafePayEntries_(fixture('safepay-garam')).concat(code.extractSafePayEntries_(fixture('safepay-narae')));
}
// 한 판매자 색인 (이름 대조 테스트용: 그 판매자 주문만 넣는다)
function index(sellerIdx) {
  const src = sources()[sellerIdx];
  return Logic.safePayIndex(src.safePay.entries, [src]);
}
function customer(query) {
  return Logic.search(Logic.groupCustomers(sources()), query)[0];
}

test('안전결제 명단에서 주문번호·이름·금액을 뽑고, 정산 상태가 취소인 건은 뺀다', () => {
  const entries = plain(code.extractSafePayEntries_(fixture('safepay-garam')));
  assert.deepEqual(entries.map(e => e.orderNo || e.name), ['5518295-67978201', '금수강']); // 대한민(거래 취소)은 빠짐
  assert.deepEqual(entries[0], { orderNo: '5518295-67978201', name: '김철수', total: 31000 });
});

test('머리글 위에 빈 줄이나 제목 줄이 있어도 주문번호 열을 찾는다', () => {
  const values = [['건별 세부 내역'], []].concat(fixture('safepay-narae'));
  assert.equal(code.extractSafePayEntries_(values).length, 3);
});

test('주문번호 열이 없으면 알려 준다', () => {
  assert.throws(() => code.extractSafePayEntries_([['번호', '주문자명'], [1, '김철수']]), /주문번호/);
});

test('탭 이름이 달라도 머리글로 안전결제 명단인지 알아본다', () => {
  assert.equal(code.looksLikeSafePay_(fixture('safepay-garam').slice(0, 1)), true);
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
  const idx = index(1);
  // 명단 "박지원 6254" 8000원 ↔ 주문 시트 "박지원6254" 8000원
  assert.equal(Logic.safePayMatch(idx, { orderNo: '9352554_75971008', name: '박지원6254', total: 8000 }), 'name');
  // 같은 이름, 다른 금액 → 확인 필요만
  assert.equal(Logic.safePayMatch(idx, { orderNo: '9352554_76091160', name: '박지원', total: 6000 }), 'maybe');
  assert.equal(Logic.isSafePay(idx, { orderNo: '9352554_76091160', name: '박지원', total: 6000 }), false);
});

test('손님 화면: 안전결제 주문에 표시가 붙고 QR 인증 건수를 센다', () => {
  const srcs = sources();
  const idx = Logic.safePayBySource(srcs);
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

test('명단에 있지만 그 판매자 주문에 주문번호도 이름도 없는 줄을 알려 준다', () => {
  const srcs = sources();
  assert.deepEqual(plain(Logic.unmatchedSafePay(index(1), [srcs[1]])), ['9352554-79999999']);
  assert.deepEqual(plain(Logic.unmatchedSafePay(index(0), [srcs[0]])), []);
});

test('판매자별 명단은 그 판매자 주문과만 대조한다', () => {
  const srcs = sources();
  const kim = Logic.search(Logic.groupCustomers(srcs), '김철수')[0];
  // 김철수는 두 판매자에게 샀지만, 안전결제 명단은 서가람 쪽에만 있다
  const sum = Logic.summarize(kim, srcs, {}, {}, 30000, Logic.safePayBySource(srcs));
  const bySeller = Object.fromEntries(sum.sources.map(s => [s.name, s.orders.map(x => x.safePay)]));
  assert.deepEqual(plain(bySeller), { '서가람': ['order'], '윤나래': [''] });

  // 같은 명단을 윤나래 쪽에 넣으면 서가람 주문번호는 윤나래 주문과 맞지 않는다
  const wrong = srcs.map(s => Object.assign({}, s, { safePay: { entries: s.name === '윤나래' ? code.extractSafePayEntries_(fixture('safepay-garam')) : [] } }));
  const sum2 = Logic.summarize(kim, wrong, {}, {}, 30000, Logic.safePayBySource(wrong));
  assert.equal(sum2.qrCount, 0);
  assert.equal(sum2.qrMaybe, 0); // 서가람 주문번호와 맞는 줄이라 이름 대조에도 쓰지 않는다
  // 대신 시작 화면에 "이 판매자 주문에서 찾지 못했어요"로 드러난다
  assert.equal(Logic.unmatchedSafePay(Logic.safePayIndex(wrong[1].safePay.entries, [wrong[1]]), [wrong[1]]).length, 1); // 금수강 (김철수는 같은 이름이 있어 빠짐)
});

test('명단이 없는 판매자가 있어도 다른 판매자 대조에는 영향이 없다', () => {
  const srcs = sources();
  srcs[1].safePay = undefined;
  const map = Logic.safePayBySource(srcs);
  assert.equal(map['윤나래'].entries.length, 0);
  const kim = Logic.search(Logic.groupCustomers(srcs), '김철수')[0];
  assert.equal(Logic.summarize(kim, srcs, {}, {}, 30000, map).qrCount, 1);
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
  const list = fixture('safepay-garam');
  const result = { entries: [], tabs: [], errors: [], looked: [] };
  code.scanSafePay_([
    fakeSheet(1, '설정', [['특전 기준 금액', 30000]]),
    fakeSheet(2, '건별 세부 내역'.normalize('NFD'), list),   // 이름으로 찾음
    fakeSheet(3, '시트2', list),                              // 머리글로 찾음
    fakeSheet(4, '시트3', fixture('garam')),                  // 주문 시트 → 아님
    fakeSheet(5, '주문', list)                                 // 건너뛸 탭
  ], result, '관리용 시트', 5);
  assert.equal(result.entries.length, 4);
  assert.equal(result.tabs.length, 2);
  assert.deepEqual(plain(result.errors), []);
  assert.match(result.looked[0], /관리용 시트: 설정, .*시트2, 시트3, 주문/);
});

test('관리용 시트에 넣은 명단(예전 방식)도 모든 판매자 주문과 계속 대조한다', () => {
  const srcs = sources().map(s => Object.assign({}, s, { safePay: undefined }));
  const shared = allEntries();
  const map = Logic.safePayBySource(srcs, shared);
  const groups = Logic.groupCustomers(srcs);
  const kim = Logic.search(groups, '김철수')[0];
  assert.equal(Logic.summarize(kim, srcs, {}, {}, 30000, map).qrCount, 1);
  const bo = Logic.search(groups, '보우하')[0];
  assert.equal(Logic.summarize(bo, srcs, {}, {}, 30000, map).qrCount, 1);
  // 판매자 명단과 관리용 명단이 겹쳐도 한 번만 센다
  const both = Logic.safePayBySource(sources(), shared);
  assert.equal(Logic.summarize(kim, sources(), {}, {}, 30000, both).qrCount, 1);
  // 주문번호로 이미 맞은 줄 때문에 다른 판매자 주문에 "이름만 일치"가 붙지 않는다
  assert.equal(Logic.summarize(kim, srcs, {}, {}, 30000, map).qrMaybe, 0);
});
