PT = """(sel) => { const el=document.querySelector(sel); if(!el) return null; const r=el.getBoundingClientRect();
 for(let fy=0.15;fy<0.95;fy+=0.1) for(let fx=0.1;fx<0.95;fx+=0.1){const x=r.left+r.width*fx,y=r.top+r.height*fy; const h=document.elementFromPoint(x,y); if(h&&el.contains(h)) return [x,y];} return null; }"""
async def pt(pg, sel): return await pg.evaluate(PT, sel)
async def tap(pg, sel):
    p = await pt(pg, sel)
    if p: await pg.mouse.click(p[0], p[1])
    return p
async def drag(pg, frm, to):
    if not frm or not to: print('NOPT', frm, to); return 'nopt'
    await pg.mouse.move(*frm); await pg.mouse.down()
    for k in range(1, 11):
        await pg.mouse.move(frm[0]+(to[0]-frm[0])*k/10, frm[1]+(to[1]-frm[1])*k/10); await pg.wait_for_timeout(15)
    await pg.mouse.up()
async def lastlog(pg): return await pg.evaluate("(window.__n=(window.__n||0), document.querySelectorAll('#log li').length + '|' + document.querySelectorAll('#log li')[1]?.textContent + '|' + document.getElementById('ap').textContent + '|' + document.querySelectorAll('#hand .card').length)")
async def run(pg):
    land = (await pg.evaluate("innerWidth>innerHeight"))
    above = (400, 150) if land else (150, 380)  # stage 上側(回転時は画面の右側)
    stats = {'tap':0,'drag':0,'cancel':0}
    for turn in range(30):
        for _ in range(80):
            if await pg.locator('#mullOk').is_visible(): await pg.click('#mullOk'); continue
            if await pg.locator('#pick:not([hidden]) .card[data-a], #pick:not([hidden]) .optc').count(): await pg.locator('#pick .card[data-a], #pick .optc').first.click(); await pg.wait_for_timeout(100); (await pg.locator('#pickOk').count() and await pg.click('#pickOk')); await pg.wait_for_timeout(400); continue
            if await pg.evaluate("/勝ち|引き分け/.test(document.getElementById('banner').textContent)"):
                print('END', await pg.evaluate("document.getElementById('banner').textContent"), stats); return
            if not await pg.locator('#end').is_disabled(): break
            await pg.wait_for_timeout(300)
        for k in range(8):
            cards = await pg.evaluate("[...document.querySelectorAll('#hand .card:not(.no)')].map(c=>c.dataset.i)")
            if not cards: break
            i = cards[0]; sel = f'#hand .card[data-i="{i}"]'
            before = await lastlog(pg)
            mode = (turn + k) % 3
            if mode == 0:  # tap → target / tap again
                await tap(pg, sel); await pg.wait_for_timeout(120)
                if await pg.locator('#pick:not([hidden]) .card[data-a], #pick:not([hidden]) .optc').count(): await pg.locator('#pick .card[data-a], #pick .optc').first.click(); await pg.wait_for_timeout(100); (await pg.locator('#pickOk').count() and await pg.click('#pickOk')); await pg.wait_for_timeout(400)
                if await pg.locator('.unit.tgt').count(): await tap(pg, '.unit.tgt .fig')
                elif await pg.locator('#hand .card.sel').count(): await tap(pg, sel)
                stats['tap'] += 1
            else:
                p = await pt(pg, sel)
                await tap(pg, sel); await pg.wait_for_timeout(100)  # 対象を知るため選ぶ
                tg = await pg.evaluate("(()=>{const e=document.querySelector('.unit.tgt .fig'); if(!e) return null; const r=e.getBoundingClientRect(); return [r.left+r.width/2, r.top+r.height/2]})()")
                await tap(pg, '#banner'); await pg.wait_for_timeout(100)  # 空いている所でキャンセル
                if mode == 2 and k == 0:  # 手札に戻してキャンセル
                    await drag(pg, p, (p[0]+5, p[1]+5) if False else (p[0], p[1]))
                    q = await pt(pg, sel); await drag(pg, q, (q[0]+ (0 if land else 30), q[1] + (30 if land else 0)))
                    stats['cancel'] += (await lastlog(pg)) == before and not await pg.locator('#hand .card.sel').count()
                    continue
                if tg and k % 2:
                    sc = await pg.evaluate("(()=>{const r=document.getElementById('stage').getBoundingClientRect();return innerWidth>innerHeight? r.width/1920 : r.height/1920})()")
                    tg = (tg[0], tg[1] + 160*sc) if land else (tg[0] - 160*sc, tg[1])
                p = await pt(pg, sel)
                if tg:  # 実機:上げて離すと真ん中で止まり、キャラをタップ
                    await drag(pg, p, above); await pg.wait_for_timeout(200)
                    fx = await pg.evaluate("document.getElementById('float').className")
                    if 'fixed' not in fx: print('NOT-FIXED', fx)
                    await tap(pg, '.unit.tgt .fig'); stats['drag'] += 1; await pg.wait_for_timeout(500); continue
                if (await drag(pg, p, tg if tg else above)) == 'nopt':
                    print(await pg.evaluate("(s)=>{const e=document.querySelector(s);const r=e?.getBoundingClientRect();return {exists:!!e, r:r&&[r.left,r.top,r.width,r.height], pick:!document.getElementById('pick').hidden, mull:!document.getElementById('mull').hidden, menu:!document.getElementById('menu').hidden, n:document.querySelectorAll('#hand .card').length, top:r&&document.elementFromPoint(r.left+r.width/2,r.top+r.height*0.3)?.outerHTML.slice(0,80)}}", sel)); await pg.screenshot(path='nopt.png')
                await pg.wait_for_timeout(500)
                if await pg.locator('#pick:not([hidden]) .card[data-a], #pick:not([hidden]) .optc').count(): await pg.locator('#pick .card[data-a], #pick .optc').first.click(); await pg.wait_for_timeout(100); (await pg.locator('#pickOk').count() and await pg.click('#pickOk')); await pg.wait_for_timeout(400)
                stats['drag'] += 1
            await pg.wait_for_timeout(500)
            if await lastlog(pg) == before: print('NO-ACT', mode, await pg.evaluate("({b:document.getElementById('banner').textContent.slice(0,50), s:[...document.querySelectorAll('#hand .card.sel')].length, pick:!document.getElementById('pick').hidden, ap:document.getElementById('ap').textContent})"), await pg.evaluate(f"document.querySelector('{sel}')?.textContent.trim().slice(0,20)"))
        if not await pg.locator('#end').is_disabled(): await pg.click('#end'); await pg.wait_for_timeout(300)
    print('stats', stats)
