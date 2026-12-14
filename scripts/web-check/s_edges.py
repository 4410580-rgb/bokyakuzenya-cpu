exec(open('s_e2e2.py').read().split('async def run')[0])
# Neon B0 2通目の armed の端の場合:真ん中で止めた後に peek・キーボード・元のカードのタップ・解放(.bst)・CPU へ切り替え
ST = "(()=>{const f=document.getElementById('float');return {float: f.hidden?'hidden':f.className, sel: document.querySelectorAll('#hand .card.sel').length, thin: document.querySelectorAll('#hand .card.drag').length, tgt: document.querySelectorAll('.unit.tgt').length, hint: document.querySelector('#banner em')?.textContent||''}})()"
async def st(pg): return await pg.evaluate(ST)
async def ready(pg):
    for _ in range(60):
        if await pg.locator('#mullOk').is_visible(): await pg.click('#mullOk')
        if not await pg.locator('#end').is_disabled(): return True
        await pg.wait_for_timeout(400)
    return False
async def arm(pg, land):
    above = (400, 150) if land else (150, 380)
    ids = await pg.evaluate("[...document.querySelectorAll('#hand .card:not(.no)')].map(c=>c.dataset.i)")
    for i in ids:
        sel = f'#hand .card[data-i="{i}"]'
        await tap(pg, sel); await pg.wait_for_timeout(100)
        has = await pg.locator('.unit.tgt').count()
        await pg.mouse.click(*((400, 5) if land else (385, 380))); await pg.wait_for_timeout(100)
        if has:
            p = await pt(pg, sel); await drag(pg, p, above); await pg.wait_for_timeout(250)
            return i
    return None
def check(name, ok, s): print(('OK  ' if ok else 'FAIL'), name, s)
async def run(pg):
    land = await pg.evaluate("innerWidth>innerHeight")
    await ready(pg); await pg.wait_for_timeout(1200)
    i = await arm(pg, land)
    if i is None: print('SKIP 対象ありのカードが無い'); return
    s = await st(pg); check('止める', s['float'] == 'drag fixed' and s['thin'] == 1 and '他をタップでやめる' in s['hint'], s)
    # バナーと止めたカードが重ならない
    ov = await pg.evaluate("(()=>{const b=document.getElementById('banner').getBoundingClientRect(),c=document.querySelector('#float .card').getBoundingClientRect();return [b.bottom,b.right,c.top,c.left]})()")
    print('banner/card rect', ov)
    # 1. 使えないカードを押して読む → 離すと真ん中に戻る
    nos = await pg.evaluate("[...document.querySelectorAll('#hand .card.no')].map(c=>c.dataset.i)")
    if nos:
        p = await pt(pg, f'#hand .card[data-i="{nos[0]}"]')
        await pg.mouse.move(*p); await pg.mouse.down(); await pg.wait_for_timeout(300)
        d = await st(pg); await pg.mouse.up(); await pg.wait_for_timeout(200)
        s = await st(pg); check('peek の後に戻る', d['float'].startswith('big') and s['float'] == 'drag fixed' and s['sel'] == 1 and s['tgt'] > 0, (d, s))
    else: print('SKIP peek(使えないカードが無い)')
    # 2. 元の薄いカードを押す:大きいカードを出さない → 離すとやめる
    p = await pt(pg, f'#hand .card[data-i="{i}"]')
    await pg.mouse.move(*p); await pg.mouse.down(); await pg.wait_for_timeout(150)
    d = await st(pg); await pg.mouse.up(); await pg.wait_for_timeout(200)
    s = await st(pg); check('元のカードのタップでやめる(ちらつかない)', d['float'] == 'drag fixed' and s['float'] == 'hidden' and s['sel'] == 0, (d, s))
    # 3. キーボードで別のカード
    await arm(pg, land)
    others = await pg.evaluate("[...document.querySelectorAll('#hand .card:not(.no):not(.sel)')].map(c=>c.dataset.i)")
    if others:
        await pg.focus(f'#hand .card[data-i="{others[0]}"]'); await pg.keyboard.press('Enter'); await pg.wait_for_timeout(200)
        s = await st(pg); check('キーボードで別のカード', s['float'] == 'hidden' and s['thin'] == 0 and s['sel'] == 1, s)
        await pg.mouse.click(*((400, 5) if land else (385, 380))); await pg.wait_for_timeout(100)
    else: print('SKIP キーボード(他に使えるカードが無い)')
    # 4. 解放が光るキャラ(.bst を DOM で付けて押す)
    await arm(pg, land)
    await pg.evaluate("document.querySelector('.unit:not(.en):not(.dead)').classList.add('bst')")
    await tap(pg, '.unit.bst .fig'); await pg.wait_for_timeout(200)
    s = await st(pg); check('解放のキャラを押す', s['float'] == 'hidden' and s['thin'] == 0, s)
    await pg.mouse.click(*((400, 5) if land else (385, 380))); await pg.wait_for_timeout(100)
    # 5. 設定で自分を CPU にして閉じる
    await arm(pg, land)
    await pg.click('#gear'); await pg.select_option('#ctlA', 'c'); await pg.click('#close'); await pg.wait_for_timeout(150)
    s = await st(pg); check('CPU に切り替え', s['float'] == 'hidden' and s['thin'] == 0, s)
    # 6. 戻して、B を人・A を CPU に:左が B になって操作できる
    await pg.click('#gear'); await pg.select_option('#ctlB', 'h'); await pg.click('#close'); await pg.wait_for_timeout(300)
    nm = await pg.evaluate("document.getElementById('meName').textContent")
    check('設定を閉じると左が人の側', nm.startswith('B'), nm)
