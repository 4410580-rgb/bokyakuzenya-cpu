import sys, asyncio
from playwright.async_api import async_playwright
async def main(path, out, w, h, script=None):
    async with async_playwright() as p:
        b = await p.chromium.launch()
        pg = await b.new_page(viewport={'width':w,'height':h}, has_touch=True)
        errs=[]
        pg.on('pageerror', lambda e: errs.append(str(e)))
        pg.on('console', lambda m: errs.append(m.text) if m.type=='error' else None)
        await pg.route('**/fonts.googleapis.com/**', lambda r: r.abort())
        await pg.goto('file://'+path)
        await pg.wait_for_timeout(500)
        if script:
            exec(open(script).read(), globals())
            await run(pg)
        await pg.screenshot(path=out)
        print('errors:', errs)
        await b.close()
a=sys.argv
asyncio.run(main(a[1],a[2],int(a[3]),int(a[4]), a[5] if len(a)>5 else None))
