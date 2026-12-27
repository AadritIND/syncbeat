// Run with website/server.mjs on port 4173 and playwright-core on NODE_PATH.
const assert = require('node:assert/strict');
const { chromium } = require('playwright-core');

async function run() {
  const browser = await chromium.launch({ channel: 'chrome' });
  try {
    const page = await browser.newPage({ reducedMotion: 'reduce' });
    page.setDefaultTimeout(8000);
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    const origin = 'http://127.0.0.1:4173';
    await page.route('**/*', route => route.request().url().startsWith(origin + '/') ? route.continue() : route.abort());
    await page.goto(origin + '/app/');
    const button = name => page.getByRole('button', { name, exact: true });
    const pressed = name => button(name).getAttribute('aria-pressed');
    const weather = page.locator('.frost-air');
    await weather.waitFor();
    for (const width of [1440, 850, 390, 320]) {
      await page.setViewportSize({ width, height: 820 });
      await page.evaluate(() => document.fonts.ready);
      const fits = await page.evaluate(() => {
        const rect = selector => document.querySelector(selector).getBoundingClientRect();
        return rect('.profile-btn').right <= innerWidth &&
          rect('.brand').right <= rect('.frost-controls').left + 1 &&
          rect('.frost-friend').bottom <= rect('.playerbar').top;
      });
      assert.ok(fits, 'Control overlap at ' + width);
      await page.screenshot({ path: 'winter-' + width + '.png' });
    }
    await page.setViewportSize({width: 1366, height: 860});
    await button('Play with the snowman').click();
    // With reduced motion, the cleared path stays visible until the next resize.
    const readSnow = () => page.evaluate(() => {
      const el = document.querySelector('.frost-air');
      const y = document.getElementById('playerbar').getBoundingClientRect().top - 4;
      return el.getContext('2d').getImageData(500, y, 1, 1).data[3];
    });
    const y = await page.locator('#playerbar').evaluate(el => el.getBoundingClientRect().top - 5);
    assert.ok(await readSnow() > 0);
    await page.mouse.move(480,y);
    await page.mouse.move(520,y,{steps:8});
    assert.equal(await readSnow(),0);
    for (const name of ['Dark mode', 'Christmas lights', 'Snowfall', 'Launch fireworks']) await button(name).click();
    await page.locator('.frost-pop').first().waitFor();
    assert.equal(await page.locator('.winter-snow:visible').count(), 0);
    await page.reload();
    await weather.waitFor();
    assert.equal(await pressed('Dark mode'), 'true');
    assert.equal(await pressed('Christmas lights'), 'false');
    assert.equal(await pressed('Snowfall'), 'false');
    await button('Snowfall').click();
    await button('Christmas lights').click();
    assert.equal(await page.locator('.winter-snow').first().evaluate(el => getComputedStyle(el).animationName), 'none');
    await page.setViewportSize({width: 1366, height: 860});
    await page.emulateMedia({reducedMotion:'no-preference'});
    await page.screenshot({path:'winter-dark.png'});
    for (const view of ['library', 'liked', 'playlists', 'search', 'listening', 'room', 'chat', 'friends', 'friend', 'home']) {
      await page.evaluate(view => window.__syncbeat.navigate(view), view);
      await page.waitForFunction(view => window.__syncbeat.view === view, view);
      await page.waitForTimeout(550); // Wait for the outgoing page to unmount.
      assert.equal(await weather.count(), 1, view);
      assert.equal(await page.locator('.frost-friend').count(), 1);
      assert.equal(await page.locator('html').getAttribute('data-mode'), 'dark');
    }
    await button('Winter theme').click();
    assert.equal(await weather.count(), 0);
    assert.equal(await pressed('Dark mode'), 'true');
    await button('Dark mode').click();
    await page.reload();
    assert.equal(await pressed('Winter theme'), 'false');
    assert.equal(await pressed('Dark mode'), 'false');
    assert.deepEqual(errors, []);
    console.log('Theme controls, persistence, page coverage and layout checks passed.');
  } finally {
    await browser.close();
  }
}
run().catch(error => { console.error(error); process.exitCode = 1; });
