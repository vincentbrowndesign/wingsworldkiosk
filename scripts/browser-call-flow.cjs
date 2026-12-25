const { chromium } = require('playwright');
const assert = require('node:assert/strict');

(async () => {
  const executablePath = process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE || undefined;
  const browser = await chromium.launch({ executablePath, headless: true, args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'] });
  try {
    const context = await browser.newContext({ permissions: ['camera', 'microphone'] });
    const kiosk = await context.newPage();
    const staff = await context.newPage();
    const errors = [];
    for (const page of [kiosk, staff]) page.on('pageerror', error => errors.push(error.message));
    await kiosk.clock.setFixedTime(new Date('2026-12-25T18:00:00Z'));
    await staff.addInitScript(() => localStorage.setItem('staff', JSON.stringify({ name: 'Local test', code: '1234', device: 'local-test-device' })));
    await staff.goto('http://localhost:3300/answer.html');
    await staff.locator('#app[data-view="ready"]').waitFor();
    await kiosk.goto('http://localhost:3300/?key=dev-kiosk');
    await kiosk.getByText('Video calling available').waitFor();
    await kiosk.locator('#talk').click();
    await kiosk.locator('#call').click();
    await staff.locator('#app[data-view="incoming"]').waitFor();
    console.log('Incoming call displayed on staff page');
    await staff.locator('#answer').click();
    await Promise.all([
      kiosk.getByText('Connected to Wings World').waitFor({ timeout: 30000 }),
      staff.locator('#app[data-view="incall"] #remote').waitFor({ timeout: 30000 }),
    ]);
    for (const [label, page] of [['kiosk', kiosk], ['staff', staff]]) {
      const media = await page.locator('#remote').evaluate(video => ({
        audio: video.srcObject?.getAudioTracks().length || 0,
        video: video.srcObject?.getVideoTracks().length || 0,
      }));
      assert.ok(media.audio && media.video, `${label} missing remote tracks`);
      console.log(`${label} received remote audio and video tracks`);
      const packets = await page.waitForFunction(() => {
        const video = document.getElementById('remote');
        const stream = video.srcObject;
        if (!stream || video.readyState < 2) return false;
        return video.videoWidth > 0;
      }, null, { timeout: 15000 });
      assert.ok(await packets.jsonValue());
      console.log(`${label} rendered incoming video`);
    }
    await staff.locator('#hangup').click();
    await kiosk.getByText('Call ended', { exact: true }).waitFor();
    await staff.locator('#app[data-view="ready"]').waitFor({ state: 'attached' });
    console.log('Hangup returned staff to ready and ended kiosk call');
    assert.deepEqual(errors, []);
    await context.close();
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
