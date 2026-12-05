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

// ---- 서버: 시트 → 주문 목록 ----------------------------------------------------

test('같은 주문번호가 두 번 나오면 하나만 남긴다', () => {
  const orders = code.extractOrders_(fixture('garam'));
  assert.equal(orders.length, 10); // 12행 중 중복 2행 제거
  const nos = orders.map(o => o.orderNo);
  assert.equal(new Set(nos).size, nos.length);
});

test('필요한 열만 남기고 계좌·이메일 같은 열은 보내지 않는다', () => {
  const o = code.extractOrders_(fixture('garam'))[0];
  assert.deepEqual(Object.keys(o).sort(), ['items', 'last4', 'name', 'nickname', 'orderNo', 'status', 'time', 'total']);
  assert.deepEqual(plain(o), {
    orderNo: '5518295_67978201',
    time: '2026-12-02 15:59:10',
    name: '김철수',
    nickname: '백두산이마르고',
    last4: '2222',
    total: 31000,
    status: '입금확인',
    items: [
      { name: '고양이 유사코롯토_아쿠아글리터', qty: 1 },
      { name: '토끼_별빛 포카 set', qty: 1 },
      { name: '토끼_회전 아크릴 스탠드_20CM', qty: 1 }
    ]
  });
});

test('뒤 4자리: 자릿수가 틀린 번호, 빈 번호, 이름 뒤 숫자', () => {
  assert.equal(code.lastFour_('010-2222-22222', '금수강'), '2222');
  assert.equal(code.lastFour_(null, '동해물'), '');
  assert.equal(code.lastFour_('', '박지원6254'), '6254');
  assert.equal(code.lastFour_(null, '박지원 6254'), '6254');
  assert.equal(code.lastFour_('010-1234-5678', '박지원6254'), '5678'); // 연락처가 있으면 연락처 우선
});

test('필수 열이 없으면 어떤 열인지 알려 준다', () => {
  assert.throws(() => code.extractOrders_([['번호', '주문자명']]), /주문번호/);
});

test('숫자 칸이 글자로 와도 금액·수량을 읽는다', () => {
  const values = fixture('garam').slice(0, 2);
  const header = values[0];
  values[1] = values[1].slice();
  values[1][header.indexOf('총 주문금액')] = '31,000';
  values[1][header.indexOf('[상품4] 토끼_별빛 포카 set')] = '2';
  const o = code.extractOrders_(values)[0];
  assert.equal(o.total, 31000);
  assert.equal(o.items.find(i => i.name === '토끼_별빛 포카 set').qty, 2);
});

test('추가 전용 기록에서 마지막 상태만 남긴다', () => {
  const rows = [
    ['t1', '서가람', 'A', '완료'],
    ['t2', '서가람', 'B', '완료'],
    ['t3', '서가람', 'A', '취소'],
    ['t4', '윤나래', 'A', '완료']
  ];
  const state = code.latestState_(rows, r => r[1] + '|' + r[2], '완료');
  assert.deepEqual(plain(state), { '서가람|B': true, '윤나래|A': true });
});

test('설정 탭: 빈 행은 건너뛰고 잘못된 색은 기본색으로', () => {
  const s = code.parseSourceRows_([
    ['서가람', 'https://docs.google.com/spreadsheets/d/a', '', '#123456'],
    ['', '', '', ''],
    ['윤나래', 'https://docs.google.com/spreadsheets/d/b', 'Sheet1', 'red']
  ]);
  assert.equal(s.length, 2);
  assert.equal(s[0].color, '#123456');
  assert.match(s[1].color, /^#[0-9a-f]{6}$/i);
  assert.equal(s[1].tab, 'Sheet1');
});

test('설정 탭: 같은 표시 이름이 두 번 나오면 두 번째를 오류로 표시', () => {
  const s = code.parseSourceRows_([
    ['서가람', 'https://docs.google.com/spreadsheets/d/a', '', ''],
    ['서가람', 'https://docs.google.com/spreadsheets/d/b', '', '']
  ]);
  assert.equal(s[0].error, undefined);
  assert.equal(s[1].name, '서가람 (중복)');
  assert.match(s[1].error, /두 번/);
});

test('읽을 탭 고르기: 탭 이름 > 주소의 gid > 첫 탭', () => {
  const tab = (name, id) => ({ getName: () => name, getSheetId: () => id });
  const sheets = [tab('주문', 0), tab('정리', 777)];
  const url = 'https://docs.google.com/spreadsheets/d/x/edit#gid=777';
  assert.equal(code.pickSheet_(sheets, '주문', url).getName(), '주문');
  assert.equal(code.pickSheet_(sheets, '', url).getName(), '정리');
  assert.equal(code.pickSheet_(sheets, '', 'https://docs.google.com/spreadsheets/d/x/edit').getName(), '주문');
  assert.equal(code.pickSheet_(sheets, '', 'https://docs.google.com/spreadsheets/d/x/edit#gid=5').getName(), '주문');
  assert.equal(code.pickSheet_(sheets, '없는탭', url), null);
});

// ---- 화면 로직: 검색 ------------------------------------------------------------

test('진행상태 분류', () => {
  assert.equal(Logic.statusKind('입금확인'), 'valid');
  assert.equal(Logic.statusKind('결제완료'), 'valid');
  assert.equal(Logic.statusKind('입금전주문취소'), 'cancelled');
  assert.equal(Logic.statusKind('자동주문취소'), 'cancelled');
  assert.equal(Logic.statusKind('입금대기'), 'pending');
});

test('검색어 해석: 띄어쓰기 유무, 전체 번호', () => {
  assert.deepEqual(plain(Logic.parseQuery('박지원 6254')), { name: '박지원', digits: '6254' });
  assert.deepEqual(plain(Logic.parseQuery('박지원6254')), { name: '박지원', digits: '6254' });
  assert.deepEqual(plain(Logic.parseQuery('박지원 010-9999-1234')), { name: '박지원', digits: '1234' });
});

test('"박지원6254"로 적힌 주문을 "박지원 6254"로 찾는다', () => {
  const customers = Logic.groupCustomers(sources());
  const r = Logic.search(customers, '박지원 6254');
  assert.equal(r.length, 1);
  assert.equal(r[0].name, '박지원');
  assert.equal(r[0].last4, '6254');
});

test('이름만 치면 동명이인이 후보로 나온다', () => {
  const customers = Logic.groupCustomers(sources());
  assert.deepEqual(plain(Logic.search(customers, '박지원').map(c => c.last4).sort()), ['1234', '6254']);
});

test('뒤 4자리만 쳐도 찾는다 (같은 번호면 후보 여러 명)', () => {
  const customers = Logic.groupCustomers(sources());
  assert.deepEqual(plain(Logic.search(customers, '2222').map(c => c.name).sort()), ['금수강', '김철수']);
  assert.equal(Logic.search(customers, '4949')[0].name, '보우하');
});

test('입력 중인 숫자도 앞에서부터 맞춰 본다', () => {
  const customers = Logic.groupCustomers(sources());
  assert.equal(Logic.search(customers, '보우하 49').length, 1);
  assert.equal(Logic.search(customers, '보우하 94').length, 0);
});

test('영문 이름은 대소문자를 가리지 않는다', () => {
  const customers = Logic.groupCustomers(sources());
  assert.equal(Logic.search(customers, 'xyz 4321').length, 1);
});

test('정확히 같은 이름이 있으면 부분 일치는 뺀다', () => {
  const customers = Logic.groupCustomers([{ name: 'A', orders: [
    { orderNo: '1', name: '서가', last4: '1111', total: 1, status: '입금확인', items: [], time: '' },
    { orderNo: '2', name: '서가람', last4: '2222', total: 1, status: '입금확인', items: [], time: '' }
  ] }]);
  assert.deepEqual(plain(Logic.search(customers, '서가').map(c => c.name)), ['서가']);
  assert.deepEqual(plain(Logic.search(customers, '서').map(c => c.name).sort()), ['서가', '서가람']);
});

// ---- 첫 글자 버튼 (검색어가 비었을 때) ------------------------------------------------

test('첫 글자 버튼: 첫소리, 쌍자음은 예사소리 버튼, 한글이 아니면 A', () => {
  const cases = { '가람': 'ㄱ', '꼬마': 'ㄱ', '나래': 'ㄴ', '또치': 'ㄷ', '빵빵': 'ㅂ', '쌀': 'ㅅ', '짱구': 'ㅈ',
    '힣': 'ㅎ', '윤나래': 'ㅇ', ' 박지원': 'ㅂ', 'ㅎㅎ': 'ㅎ', 'ㄲ': 'ㄱ', 'XYZ': 'A', 'abc': 'A', '7번': 'A', '': 'A', '\u1100\u1161': 'ㄱ' };
  Object.keys(cases).forEach(name => assert.equal(Logic.initialOf(name), cases[name], name));
});

test('첫 글자 버튼으로 손님을 고르고 버튼마다 수를 센다', () => {
  const customers = Logic.groupCustomers(sources());
  assert.deepEqual(plain(Logic.byInitial(customers, 'ㅂ').map(c => c.name + c.last4)), ['박지원6254', '박지원1234', '보우하4949']);
  assert.deepEqual(plain(Logic.byInitial(customers, 'A').map(c => c.name)), ['XYZ']);
  const counts = plain(Logic.initialCounts(customers));
  assert.equal(Object.keys(counts).join(''), 'ㄱㄴㄷㄹㅁㅂㅅㅇㅈㅊㅋㅌㅍㅎA');
  assert.equal(counts['ㄱ'], 2);
  assert.equal(counts['ㄷ'], 2);
  assert.equal(counts['ㄴ'], 0);
  assert.equal(Object.values(counts).reduce((a, b) => a + b, 0), customers.length);
});

test('판매자 탭에는 그 판매자에게 주문한 손님만', () => {
  const customers = Logic.groupCustomers(sources());
  const names = src => plain(Logic.customersOf(customers, src).map(c => c.name + c.last4));
  assert.deepEqual(names('서가람'), ['XYZ4321', '금수강2222', '김철수2222', '대한민2345', '동해물3333', '보우하4949']);
  assert.deepEqual(names('윤나래'), ['김철수2222', '박지원6254', '박지원1234', '보우하4949']);
  const union = new Set([...names('서가람'), ...names('윤나래')]);
  assert.equal(union.size, customers.length);
  assert.deepEqual(names('없는 판매자'), []);
});

// ---- 화면 로직: 합계와 특전 --------------------------------------------------------

function find(customers, q) {
  const r = Logic.search(customers, q);
  assert.equal(r.length, 1, q + ' 검색 결과가 한 명이 아니에요');
  return r[0];
}

test('두 시트 금액을 합쳐 특전 대상을 정한다', () => {
  const src = sources();
  const customers = Logic.groupCustomers(src);
  const s = Logic.summarize(find(customers, '보우하 4949'), src, {}, {}, 30000);
  assert.deepEqual(plain(s.sources.map(x => x.validTotal)), [9000, 25000]);
  assert.equal(s.boothTotal, 34000);
  assert.equal(s.eligible, true); // 각자로는 미달, 합치면 대상

  const k = Logic.summarize(find(customers, '김철수 2222'), src, {}, {}, 30000);
  assert.equal(k.boothTotal, 43000);
});

test('취소 주문은 합계에서 빼고 건수만 붙인다', () => {
  const src = sources();
  const customers = Logic.groupCustomers(src);
  const d = Logic.summarize(find(customers, '대한민'), src, {}, {}, 30000);
  assert.equal(d.boothTotal, 37000);
  assert.equal(d.cancelledCount, 2); // 서가람 39,000원(번호 없음) + 윤나래 16,000원
  const x = Logic.summarize(find(customers, 'XYZ'), src, {}, {}, 30000);
  assert.equal(x.boothTotal, 30000);
  assert.equal(x.eligible, true); // 기준과 같으면 대상
  assert.equal(x.cancelledCount, 2); // 중복 제거 후 취소 2건
});

test('입금 미확인 주문은 목록에는 보이지만 합계에서 빠진다', () => {
  const src = sources();
  const customers = Logic.groupCustomers(src);
  const s = Logic.summarize(find(customers, '박지원 1234'), src, {}, {}, 30000);
  assert.equal(s.boothTotal, 0);
  assert.equal(s.sources[1].orders.length, 1);
  assert.equal(s.sources[1].openPending, 1);
  assert.equal(s.sources[1].openValid, 0);
});

test('수령 완료해도 특전 합계는 그대로, 완료 건은 뒤로', () => {
  const src = sources();
  const customers = Logic.groupCustomers(src);
  const c = find(customers, '김철수');
  const done = { [Logic.completionKey('서가람', '5518295_67978201')]: true };
  const s = Logic.summarize(c, src, done, {}, 30000);
  assert.equal(s.boothTotal, 43000);
  assert.equal(s.sources[0].doneCount, 1);
  assert.equal(s.sources[0].openValid, 0);
  assert.equal(s.sources[1].openValid, 1);
});

test('특전 지급 기록은 손님 기준이라 어느 탭에서나 같다', () => {
  const src = sources();
  const customers = Logic.groupCustomers(src);
  const c = find(customers, '보우하');
  const s = Logic.summarize(c, src, {}, { [c.key]: true }, 30000);
  assert.equal(s.bonusGiven, true);
});

test('탭 현황: 취소 제외 주문 수와 미수령 수', () => {
  const src = sources();
  assert.deepEqual(plain(Logic.sourceStats(src[0], {})), { total: 6, open: 6 });
  assert.deepEqual(plain(Logic.sourceStats(src[1], { '윤나래|9352554_74368801': true })), { total: 4, open: 3 });
});

test('금액 표시', () => {
  assert.equal(Logic.formatWon(37000), '37,000원');
  assert.equal(Logic.formatWon(0), '0원');
  assert.equal(Logic.formatWon(1234567), '1,234,567원');
});
