exec(open('s_e2e2.py').read().split('async def run')[0])
async def st(pg): return await pg.evaluate("({ban:document.getElementById('banner').textContent.slice(0,40), sel:document.querySelectorAll('#hand .card.sel').length, actor:document.querySelectorAll('.unit.actor').length, float:document.getElementById('float').hidden?'hidden':document.getElementById('float').className})")
async def run(pg):
    for _ in range(40):
        if await pg.locator('#mullOk').is_visible(): await pg.click('#mullOk')
        if not await pg.locator('#end').is_disabled(): break
        await pg.wait_for_timeout(400)
    await pg.wait_for_timeout(1300)
    nos = await pg.evaluate("[...document.querySelectorAll('#hand .card.no')].map(c=>c.dataset.i)")
    print('unusable', nos)
    if nos:
        p = await pt(pg, f'#hand .card[data-i="{nos[0]}"]'); await pg.mouse.move(*p); await pg.mouse.down(); await pg.wait_for_timeout(150)
        print('holding', await st(pg)); await pg.mouse.up(); await pg.wait_for_timeout(150); print('released', await st(pg))
    await pg.click('#end'); await pg.wait_for_timeout(300)
    p = await pt(pg, '#hand .card'); await pg.mouse.move(*p); await pg.mouse.down(); await pg.wait_for_timeout(150)
    await pg.wait_for_timeout(2500); print('cpu-turn holding 2.5s', await st(pg)); await pg.mouse.up(); await pg.wait_for_timeout(150); print('released', await st(pg))
