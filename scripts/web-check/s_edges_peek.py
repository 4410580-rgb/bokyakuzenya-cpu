exec(open('s_edges.py').read().split('\nasync def run(pg)')[0])
async def run(pg):
    land = await pg.evaluate("innerWidth>innerHeight")
    bg = (400, 5) if land else (385, 380)
    for game in range(6):
        await ready(pg); await pg.wait_for_timeout(1200)
        for _ in range(8):
            nos = await pg.evaluate("[...document.querySelectorAll('#hand .card.no')].map(c=>c.dataset.i)")
            i = await arm(pg, land)
            if i is None: break
            if nos:
                p = await pt(pg, f'#hand .card[data-i="{nos[0]}"]')
                await pg.mouse.move(*p); await pg.mouse.down(); await pg.wait_for_timeout(300)
                d = await st(pg); await pg.mouse.up(); await pg.wait_for_timeout(200)
                s = await st(pg); check('peek の後に戻る', d['float'].startswith('big') and s['float'] == 'drag fixed' and s['sel'] == 1 and s['tgt'] > 0, (d, s))
                return
            await tap(pg, '.unit.tgt .fig'); await pg.wait_for_timeout(500)  # 使って行動力を減らす
            if await pg.locator('#end').is_disabled(): break
        await pg.click('#gear'); await pg.click('#new'); await pg.wait_for_timeout(500)
    print('SKIP peek')
