exec(open('s_e2e2.py').read().split('async def run')[0])
async def run(pg):
    land = await pg.evaluate("innerWidth>innerHeight")
    above = (400, 150) if land else (150, 380)
    for _ in range(40):
        if await pg.locator('#mullOk').is_visible(): await pg.click('#mullOk')
        if not await pg.locator('#end').is_disabled(): break
        await pg.wait_for_timeout(400)
    await pg.wait_for_timeout(1300)
    ids = await pg.evaluate("[...document.querySelectorAll('#hand .card:not(.no)')].map(c=>c.dataset.i)")
    for i in ids:
        sel=f'#hand .card[data-i="{i}"]'
        await tap(pg, sel); await pg.wait_for_timeout(120)
        has = await pg.locator('.unit.tgt').count()
        await pg.mouse.click(*( (400,5) if land else (385,380))); await pg.wait_for_timeout(120)
        if has: break
    p = await pt(pg, sel); await drag(pg, p, above); await pg.wait_for_timeout(300)
    await pg.screenshot(path='arm.png')
    print(await pg.evaluate("[document.getElementById('float').className, document.querySelectorAll('.unit.tgt').length, document.querySelector('#hand .card.sel')?.className]"))
    await tap(pg, '.unit.tgt .fig'); await pg.wait_for_timeout(400); await pg.screenshot(path='arm2.png')
    print(await pg.evaluate("[document.getElementById('float').hidden, document.querySelectorAll('#log li')[1].textContent]"))
