const {chromium} = require('playwright-core');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const {pathToFileURL} = require('node:url');

(async () => {
  const browser = await chromium.launch({channel:'chrome',headless:true});
  try {
    const errors = [];
    const page = await browser.newPage();
    page.setDefaultTimeout(12000);
    page.on('pageerror', e => errors.push(e.message));
    const button = name => page.getByRole('button',{name,exact:true});
    const fits = async () => assert.ok(await page.evaluate(() =>
      document.documentElement.scrollWidth <= innerWidth), 'Report must fit the viewport');
    const shot = async (name) => {
      if (process.env.SHOTS) await page.locator('.roadmap').screenshot({path:process.env.SHOTS+'/'+name+'.png'});
    };
    for (const width of [390,1280]) {
      await page.setViewportSize({width, height:844});
      await page.goto(pathToFileURL(process.cwd()+'/web/index.html').href);
      await button('Architecture').click();
      await page.locator('.map-focus').getByText('RetailDesk.Core',{exact:true}).waitFor();
      assert.equal(await page.locator('.map-link').count(),3);
      await fits();
      await shot('project-map-'+width);
      await page.locator('.map-link').filter({hasText:'RetailDesk.Web'}).click();
      await page.locator('.map-focus').getByText('RetailDesk.Web',{exact:true}).waitFor();
      await page.locator('.map-link').filter({hasText:'RetailDesk.Core'}).click();
      await button('View project plan').click();
      await page.getByText('1–3 person-hours',{exact:true}).waitFor();
      assert.equal(await page.locator('.plan article').count(),1);
      await page.getByText('Adjust effort assumptions').click();
      await fits();
      await shot('effort-'+width);
      await page.getByLabel('Task minimum (h)').fill('4');
      await page.getByRole('alert').waitFor();
      await page.getByLabel('Task minimum (h)').fill('2');
      await page.getByText('2–3 person-hours',{exact:true}).waitFor();
      const [download] = await Promise.all([page.waitForEvent('download'), button('Export report ↓').click()]);
      const exported = JSON.parse(await fs.readFile(await download.path(),'utf8'));
      assert.equal(exported.illustrativeEffort.minHours,82.25);
      assert.equal(exported.plan.phases.length,39);
      assert.equal(exported.architecture.references.length,3);
      await button('Show all tasks').click();
      await page.getByText('82.25–134 person-hours',{exact:true}).waitFor();
      await button('F003').click();
      await page.locator('#evidence').getByText('F003',{exact:true}).waitFor();
      await fits();
    }
    // The live test targets a disposable local service with no model configured.
    if (process.env.SITE) {
      const site = new URL(process.env.SITE);
      assert.ok(['localhost','127.0.0.1'].includes(site.hostname));
      await page.goto(site.href);
      await button('Scan sample ZIP').click();
      await page.getByRole('status').filter({hasText:'Scanned RetailDesk.zip'}).waitFor();
      await button('Migration plan').click();
      const count = await page.locator('.plan article').count();
      assert.ok(count>0);
      await button('Generate migration plan').click();
      await page.getByRole('alert').filter({hasText:'Your draft remains available'}).waitFor();
      assert.equal(await page.locator('.plan article').count(),count);
    }
    assert.deepEqual(errors,[]);
    console.log('Desktop and mobile map navigation, effort editor, export and evidence links passed.');
  } finally {
    await browser.close();
  }
})().catch(e=>{console.error(e);process.exitCode=1;});
