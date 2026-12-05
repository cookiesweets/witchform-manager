"""미리보기 화면(preview/index.html)을 헤드리스 브라우저로 눌러 보며 동작을 확인한다.

사용법:
    node tools/build-preview.js
    python3 tools/ui-check.py            # Python Playwright 필요 (pip install playwright && playwright install chromium)
    python3 tools/ui-check.py --shots    # preview/shots/ 에 화면 사진도 남김
"""
import pathlib
import sys

from playwright.sync_api import sync_playwright, expect

ROOT = pathlib.Path(__file__).resolve().parent.parent
URL = (ROOT / 'preview' / 'index.html').as_uri()
SHOTS = ROOT / 'preview' / 'shots'
TAKE_SHOTS = '--shots' in sys.argv
IPAD = {'width': 820, 'height': 1180}


def shot(page, name):
    if TAKE_SHOTS:
        SHOTS.mkdir(parents=True, exist_ok=True)
        page.screenshot(path=str(SHOTS / f'{name}.png'), full_page=True)


def open_page(browser, hash_=''):
    page = browser.new_page(viewport=IPAD)
    errors = []
    page.on('pageerror', lambda e: errors.append(str(e)))
    page.on('console', lambda m: errors.append(m.text) if m.type == 'error' else None)
    page.goto(URL + hash_)
    expect(page.locator('.tab')).to_have_count(3) if not hash_ == '#no-sources' else None
    return page, errors


def search(page, text):
    page.fill('#q', text)


def tab(page, i):
    """0: 전체 보기, 1: 서가람, 2: 윤나래"""
    return page.locator('.tab').nth(i)


def run():
    with sync_playwright() as p:
        browser = p.chromium.launch()

        # 1. 처음 화면은 전체 보기
        page, errors = open_page(browser)
        expect(page.locator('#banner')).to_have_text('전체 보기 · 판매자 2명')
        expect(tab(page, 0)).to_contain_text('미수령 10 / 10건')
        expect(tab(page, 1)).to_contain_text('미수령 6 / 6건')
        expect(tab(page, 2)).to_contain_text('미수령 4 / 4건')
        expect(page.locator('.start')).to_contain_text('손님 8명 · 주문 10건 · 미수령 10건')
        expect(page.locator('.ini')).to_have_count(15)
        expect(page.locator('.candidate')).to_have_count(0)
        shot(page, '01-start')

        # 1-1. 검색어 없이 첫 글자 버튼으로 찾기 (판매자 색 칩으로 누구 손님인지 구분)
        expect(page.locator('.ini', has_text='ㄴ')).to_be_disabled()  # ㄴ으로 시작하는 손님 없음
        page.click('.ini >> text=ㅂ')
        expect(page.locator('.ini.active')).to_contain_text('3명')
        expect(page.locator('.candidate')).to_have_count(3)
        expect(page.locator('.candidate', has_text='보우하').locator('.chip')).to_have_count(2)
        expect(page.locator('.candidate', has_text='6254').locator('.chip')).to_have_text('윤나래 1건')
        shot(page, '01b-initial-list')
        page.click('.candidate >> text=보우하')
        expect(page.locator('.who')).to_have_text('보우하 · 4949')
        expect(page.locator('.initials')).to_have_count(0)
        page.click('.back')
        expect(page.locator('.candidate')).to_have_count(3)
        page.click('.ini >> text=A')
        expect(page.locator('.candidate')).to_have_count(1)
        expect(page.locator('.candidate')).to_contain_text('XYZ')
        page.click('.ini.active')  # 다시 누르면 접힌다
        expect(page.locator('.candidate')).to_have_count(0)

        # 1-2. 판매자 탭에는 그 판매자 손님만
        tab(page, 1).click()
        expect(page.locator('#banner')).to_have_text('서가람 시트')
        expect(page.locator('.start')).to_contain_text('손님 6명')
        page.click('.ini >> text=ㅂ')
        expect(page.locator('.candidate')).to_have_count(1)  # 박지원 두 명은 윤나래 손님
        tab(page, 2).click()
        expect(page.locator('.start')).to_contain_text('손님 4명')
        expect(page.locator('.candidate')).to_have_count(3)
        expect(page.locator('.ini', has_text='A')).to_be_disabled()
        tab(page, 0).click()
        page.click('.ini >> text=ㄱ')
        search(page, '보우하')  # 입력하면 버튼 대신 검색 결과
        expect(page.locator('.initials')).to_have_count(0)

        # 2. 전체 보기: 두 판매자 주문을 색으로 나눠 모두 보여 주고, 합계로 특전 대상
        search(page, '보우하 4949')
        expect(page.locator('.who')).to_have_text('보우하 · 4949')
        expect(page.locator('.back')).to_have_count(0)  # 한 명만 찾으면 돌아갈 목록이 없다
        expect(page.locator('.total-row')).to_contain_text('부스 합계 34,000원')
        expect(page.locator('.badge.good')).to_have_text('특전 대상')
        expect(page.locator('.order')).to_have_count(2)
        expect(page.locator('.order .chip')).to_have_text(['서가람', '윤나래'])
        expect(page.locator('.other')).to_have_count(0)
        shot(page, '02-all-view')

        # 3. 특전 지급 기록은 손님 기준: 판매자 탭에서도 지급함으로 보인다
        page.click('.bonus')
        expect(page.locator('.bonus')).to_contain_text('특전 지급함')
        tab(page, 1).click()
        expect(page.locator('.order')).to_have_count(1)
        expect(page.locator('.other')).to_contain_text('윤나래 시트에도 1건 · 미수령 1건')
        page.click('.other')
        expect(page.locator('#banner')).to_have_text('윤나래 시트')
        expect(page.locator('.bonus')).to_contain_text('특전 지급함')

        # 4. 한 건 완료 → 숨김, 탭 미수령 수 감소 → 되돌리기
        page.click('text=이 구매만 완료')
        expect(page.locator('.alldone')).to_be_visible()
        expect(tab(page, 2)).to_contain_text('미수령 3 / 4건')
        expect(tab(page, 0)).to_contain_text('미수령 9 / 10건')
        expect(page.locator('#toast')).to_contain_text('수령 완료 1건')
        shot(page, '03-after-complete')
        page.click('#toast button')
        expect(page.locator('.order')).to_have_count(1)
        expect(tab(page, 2)).to_contain_text('미수령 4 / 4건')

        # 4-1. 전체 보기의 일괄 완료는 두 판매자 주문을 한 번에 → 되돌리기
        tab(page, 0).click()
        search(page, '김철수')
        expect(page.locator('.bulk')).to_have_text('전체 · 이 사람 모두 완료 (2건)')
        page.click('.bulk')
        expect(page.locator('.alldone')).to_be_visible()
        expect(tab(page, 1)).to_contain_text('미수령 5 / 6건')
        expect(tab(page, 2)).to_contain_text('미수령 3 / 4건')
        expect(page.locator('#toast')).to_contain_text('수령 완료 2건')
        page.click('#toast button')
        expect(page.locator('.order')).to_have_count(2)
        expect(tab(page, 0)).to_contain_text('미수령 10 / 10건')

        # 5. 판매자 탭 일괄 완료 → 새로고침해도 유지 → 완료 보기로 다시 보이고 완료 취소 가능
        tab(page, 1).click()
        page.click('.bulk')
        expect(page.locator('.alldone')).to_be_visible()
        page.click('#reload')
        expect(page.locator('#loadedAt')).to_contain_text('불러온 시각')
        expect(page.locator('.alldone')).to_be_visible()
        page.check('#showDone')
        expect(page.locator('.order.done')).to_have_count(1)
        expect(page.locator('.btn-undo')).to_be_visible()
        page.click('.btn-undo')
        expect(page.locator('.order.done')).to_have_count(0)
        page.uncheck('#showDone')

        # 6. 이 판매자 손님이 아니면 전체 보기로 안내
        search(page, '박지원')
        expect(page.locator('.hint')).to_contain_text('서가람 손님 중에는 없어요')
        page.click('text=전체 보기에서 2명 찾음')
        expect(page.locator('#banner')).to_have_text('전체 보기 · 판매자 2명')

        # 6-1. 동명이인 후보 → 고르기 → 잘못 골랐으면 목록으로 돌아가서 다른 손님 (검색어 유지)
        expect(page.locator('.candidate')).to_have_count(2)
        expect(page.locator('.back')).to_have_count(0)
        page.click('.candidate >> nth=0')
        expect(page.locator('.who')).to_contain_text('박지원 · ')
        first = page.locator('.who').inner_text()
        shot(page, '06-picked-from-list')
        expect(page.locator('.back')).to_contain_text('손님 목록으로 돌아가기 (2명)')
        page.click('.back')
        expect(page.locator('.candidate')).to_have_count(2)
        expect(page.locator('#q')).to_have_value('박지원')
        page.click('.candidate >> nth=1')
        expect(page.locator('.who')).not_to_have_text(first)
        expect(page.locator('.who')).to_contain_text('박지원 · ')

        # 7. 입금 미확인 주문: 일괄 완료에서 빠지고 개별 완료 버튼만
        tab(page, 2).click()
        search(page, '박지원 1234')
        expect(page.locator('.badge.warn')).to_contain_text('입금 미확인')
        expect(page.locator('.btn-pending')).to_have_text('그래도 이 구매 완료')
        expect(page.locator('.bulk')).to_have_count(0)
        shot(page, '04-pending')

        # 8. 취소 주문은 건수만, 9. 없는 손님
        tab(page, 1).click()
        search(page, '대한민')
        expect(page.locator('.card .note')).to_contain_text('취소된 주문 2건')
        search(page, '없는사람')
        expect(page.locator('.hint')).to_contain_text('찾는 손님이 없어요')

        # 10. 시트 내용은 글자로만 표시된다 (스크립트가 실행되지 않음)
        page.evaluate("""() => {
            __DATA__.sources[0].orders.push({ orderNo: 'X1', time: '2026-12-03 10:00:00',
              name: '<img src=x onerror="window.__pwned=1">', nickname: '<b>n</b>', last4: '9999',
              total: 1000, status: '입금확인', items: [{ name: '<script>window.__pwned=1</script>', qty: 1 }] });
        }""")
        page.click('#reload')
        expect(page.locator('#loadedAt')).to_contain_text('불러온 시각')
        search(page, '9999')
        expect(page.locator('.items li')).to_contain_text('<script>')
        assert page.evaluate('() => window.__pwned') is None, '시트 내용이 HTML로 실행됨'

        assert not errors, errors
        page.close()

        # 11. 저장 실패 → 화면이 원래대로 돌아가고 빨간 알림
        page, errors = open_page(browser, '#fail-save')
        search(page, '보우하')
        page.click('text=이 구매만 완료 >> nth=0')
        expect(page.locator('#toast.bad')).to_contain_text('저장하지 못했어요')
        expect(page.locator('.btn-done')).to_have_count(2)
        expect(tab(page, 0)).to_contain_text('미수령 10 / 10건')
        shot(page, '05-save-failed')
        assert not errors, errors
        page.close()

        # 12. 설정 탭에 시트가 없을 때
        page, errors = open_page(browser, '#no-sources')
        expect(page.locator('#banner')).to_have_text('설정이 필요해요')
        expect(page.locator('.card.error')).to_contain_text('설정')
        search(page, '김철수')  # 입력해도 오류가 나지 않아야 함
        assert not errors, errors
        page.close()

        # 13. 한 시트만 읽기 실패: 그 탭은 오류, 전체 보기는 안내 후 나머지로 동작
        page, errors = open_page(browser, '#source-error')
        expect(tab(page, 2)).to_contain_text('불러오기 실패')
        expect(tab(page, 0)).to_contain_text('실패 1')
        expect(page.locator('.card.error')).to_contain_text('윤나래 시트를 읽지 못했어요')
        tab(page, 2).click()
        expect(page.locator('.card.error')).to_contain_text('읽지 못했어요')
        tab(page, 1).click()
        search(page, '김철수')
        expect(page.locator('.who')).to_contain_text('김철수')
        assert not errors, errors
        page.close()

        browser.close()
    print('UI 점검 통과')


if __name__ == '__main__':
    run()
