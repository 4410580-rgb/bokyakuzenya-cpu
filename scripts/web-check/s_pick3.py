exec(open('s_e2e2.py').read().split('async def run')[0])
async def run(pg):
    await pg.click('#gear'); await pg.select_option('#teamA', '0'); await pg.select_option('#teamB', '0'); await pg.select_option('#first', '0'); await pg.click('#new')
    await pg.wait_for_timeout(300)
    for turn in range(12):
        for _ in range(60):
            if await pg.locator('#mullOk').is_visible(): await pg.click('#mullOk'); continue
            if not await pg.locator('#end').is_disabled(): break
            await pg.wait_for_timeout(300)
        await pg.wait_for_timeout(1300)
        i = await pg.evaluate("[...document.querySelectorAll('#hand .card:not(.no)')].find(c=>/不平等な交換|現実模倣/.test(c.querySelector('.nm').textContent))?.dataset.i")
        if i is None:
            for k in range(4):
                ids = await pg.evaluate("[...document.querySelectorAll('#hand .card:not(.no)')].map(c=>c.dataset.i)")
                if not ids: break
                s2=f'#hand .card[data-i="{ids[0]}"]'
                await tap(pg, s2); await pg.wait_for_timeout(120)
                if await pg.locator('.unit.tgt').count(): await tap(pg, '.unit.tgt .fig')
                else: await tap(pg, s2)
                await pg.wait_for_timeout(300)
                if await pg.locator('#pick:not([hidden]) .card[data-a], #pick:not([hidden]) .optc').count(): await pg.locator('#pick .card[data-a], #pick .optc').first.click(); await pg.click('#pickOk') if await pg.locator('#pickOk').count() else None
                if await pg.locator('#pick:not([hidden]) #cancel').count(): await pg.click('#cancel')
        if i is not None:
            sel=f'#hand .card[data-i="{i}"]'
            await tap(pg, sel); await pg.wait_for_timeout(150); await tap(pg, sel); await pg.wait_for_timeout(600)
            await pg.screenshot(path='pk1.png')
            print('modal', await pg.evaluate("[!document.getElementById('pick').hidden, document.getElementById('pick').className, document.getElementById('pickOk').disabled]"))
            await tap(pg, '#pick .card[data-a]:nth-child(3)'); await pg.wait_for_timeout(200)
            print('selected', await pg.evaluate("[document.querySelectorAll('#pick .optc.on').length, document.getElementById('pickOk').disabled, !document.getElementById('tip').hidden]"))
            await pg.screenshot(path='pk3c.png')
            await pg.click('#pickHide'); await pg.wait_for_timeout(200)
            p = await pt(pg, '#hand .card'); await pg.mouse.move(*p); await pg.mouse.down(); await pg.wait_for_timeout(200)
            print('peek while hidden', await pg.evaluate("[document.getElementById('float').className, document.getElementById('banner').textContent.slice(-14)]"))
            await pg.screenshot(path='pk4.png'); await pg.mouse.up(); await pg.wait_for_timeout(400)
            await pg.click('#pickHide'); await pg.wait_for_timeout(200)
            n0 = await pg.evaluate("document.querySelectorAll('#hand .card').length")
            await pg.click('#pickOk'); await pg.wait_for_timeout(250); await pg.screenshot(path='pk5.png')
            print('done', await pg.evaluate("[document.getElementById('pick').hidden, document.querySelectorAll('#hand .card').length, document.querySelectorAll('#hand .card.new').length, document.querySelectorAll('#log li')[1].textContent]"), n0)
            # lock visual
            await pg.evaluate("document.querySelector('#hand .card').classList.add('lock','no')"); await pg.wait_for_timeout(100); await pg.screenshot(path='pk6.png')
            return
        if await pg.locator('#end').is_disabled(): print('state', await pg.evaluate("[document.getElementById('banner').textContent, document.getElementById('pick').hidden, document.getElementById('mull').hidden]")); continue
        await pg.click('#end'); await pg.wait_for_timeout(300)
    print('no card found')
