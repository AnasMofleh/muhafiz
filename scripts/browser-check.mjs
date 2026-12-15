// Browser smoke check for the deployed Muhafiz web app.
// Run: node scripts/browser-check.mjs
// Verifies: Today + onboarding + plan creation, mushaf + real audio playback,
// practice/recite/social/profile/settings screens, deep links, not-found
// state, and collects console errors. Screenshots in scripts/.browser-check/.

import { chromium } from 'playwright';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const OUT = path.join(__dirname, '.browser-check');
fs.mkdirSync(OUT, { recursive: true });

const BASE = process.env.MUHAFIZ_URL ?? 'https://anasmofleh.github.io/muhafiz/';
const errors = [];

const browser = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });
const page = await browser.newPage({ viewport: { width: 390, height: 844 } }); // phone viewport
// Track REAL failures: non-document 4xx responses carry their URL, which the
// browser's generic console noise does not. Document 404s on deep links are
// the normal SPA-on-GitHub-Pages behavior (404.html serves the app shell).
page.on('response', (r) => {
  if (r.status() >= 400 && r.request().resourceType() !== 'document') {
    errors.push(`HTTP ${r.status()}: ${r.url()}`);
  }
});
page.on('console', (msg) => {
  if (msg.type() === 'error' && !msg.text().startsWith('Failed to load resource')) {
    errors.push(msg.text());
  }
});
page.on('pageerror', (err) => errors.push(`PAGEERROR: ${err.message}`));

async function fail(label) {
  await page.screenshot({ path: path.join(OUT, `FAIL-${label}.png`) });
  const body = await page.evaluate(() => document.body.innerText.slice(0, 300));
  console.log(`   FAIL at ${label}; body text:`, JSON.stringify(body));
  console.log('\nconsole/page errors:', errors.length === 0 ? 'none' : errors.join('\n  '));
  await browser.close();
  process.exit(1);
}

// 1. Home — six cards + profile; with no plan the Practice card starts onboarding
console.log('1. Home cards (no plan)');
await page.goto(BASE, { waitUntil: 'networkidle', timeout: 60000 });
try {
  await page.waitForSelector('[data-testid="today-create-plan"]', { timeout: 30000 });
} catch {
  await fail('today-welcome');
}
await page.waitForTimeout(1000);
await page.screenshot({ path: path.join(OUT, '1-today-welcome.png') });
console.log('   home cards rendered, Practice card offers plan creation');

// 2. Onboarding wizard -> plan creation
console.log('2. onboarding + plan creation');
await page.click('[data-testid="today-create-plan"]');
try {
  await page.waitForSelector('[data-testid="onboarding-next"]', { timeout: 30000 });
  // Step 1: pick the whole Quran, confirm on the goal-details page.
  await page.click('[data-testid="goal-quran"]');
  await page.waitForTimeout(500);
  await page.click('text=Continue');
  await page.waitForTimeout(500);
  // Step 2 (capacity) -> next; Step 3 has the doomscroll times list.
  let next = page.locator('[data-testid="onboarding-next"]');
  if (await next.isVisible()) await next.click();
  await page.waitForTimeout(400);
  await page.fill('[data-testid="onboarding-doomscroll"]', 'after Isha');
  await page.click('[data-testid="onboarding-doomscroll-add"]');
  await page.fill('[data-testid="onboarding-doomscroll"]', 'on the bus');
  await page.click('[data-testid="onboarding-doomscroll-add"]');
  await page.waitForSelector('[data-testid="onboarding-doomscroll-remove-1"]', { timeout: 10000 });
  next = page.locator('[data-testid="onboarding-next"]');
  if (await next.isVisible()) await next.click();
  await page.waitForTimeout(400);
  const finish = page.locator('[data-testid="onboarding-finish"]');
  if (await finish.isVisible()) await finish.click();
  await page.waitForSelector('[data-testid="nav-practice"]', { timeout: 30000 });
} catch {
  await fail('onboarding');
}
await page.waitForTimeout(800);
await page.screenshot({ path: path.join(OUT, '2-today.png') });
console.log('   plan created, home shows the six cards');

// 3. Mushaf: surah list -> Al-Faatiha -> tap ayah -> REAL audio playback
console.log('3. mushaf + audio playback');
await page.goto(`${BASE}mushaf`, { waitUntil: 'networkidle', timeout: 60000 });
try {
  await page.waitForSelector('[data-testid="surah-1"]', { timeout: 30000 });
} catch {
  await fail('mushaf-list');
}
await page.click('[data-testid="surah-1"]');
try {
  await page.waitForSelector('[data-testid="verse-1"]', { timeout: 30000 });
} catch {
  await fail('mushaf');
}
await page.evaluate(() => {
  window.__muhafizAudios = [];
  const Orig = window.Audio;
  window.Audio = function (...args) {
    const el = new Orig(...args);
    window.__muhafizAudios.push(el);
    return el;
  };
  window.Audio.prototype = Orig.prototype;
});
await page.click('[data-testid="verse-play-1"]');
try {
  await page.waitForSelector('text=Mahmoud Khalil Al-Husary', { timeout: 15000 });
  await page.waitForFunction(
    () => {
      const a = (window.__muhafizAudios ?? []).find((x) => x.src.includes('001001'));
      return a && !a.paused && a.currentTime > 0;
    },
    { timeout: 25000 }
  );
  const t0 = await page.evaluate(
    () => (window.__muhafizAudios.find((x) => x.src.includes('001001')) ?? {}).currentTime ?? 0
  );
  await page.waitForTimeout(1200);
  const t1 = await page.evaluate(
    () => (window.__muhafizAudios.find((x) => x.src.includes('001001')) ?? {}).currentTime ?? 0
  );
  if (!(t1 > t0)) throw new Error(`audio not advancing: ${t0} -> ${t1}`);
  console.log(`   mushaf rendered, audio playing (${t0.toFixed(2)}s -> ${t1.toFixed(2)}s)`);
} catch (e) {
  errors.push('AUDIO ASSERT: ' + e.message);
  await fail('audio-playback');
}
await page.screenshot({ path: path.join(OUT, '3-mushaf-audio.png') });

// 4. Deep link: full page reload at a surah route
console.log('4. deep-link reload at /surah/2');
await page.goto(`${BASE}surah/2`, { waitUntil: 'networkidle', timeout: 60000 });
try {
  await page.waitForSelector('[data-testid="verse-1"]', { timeout: 30000 });
} catch {
  await fail('deep-link');
}
console.log('   deep link rendered (Al-Baqarah)');

// 5. Invalid surah -> not-found state
console.log('5. invalid surah deep link');
await page.goto(`${BASE}surah/999`, { waitUntil: 'networkidle', timeout: 60000 });
try {
  await page.waitForSelector('text=Surah not found', { timeout: 30000 });
} catch {
  await fail('invalid-surah');
}
console.log('   not-found state rendered');

// 6. Practice — a new session defaults to the plan + Hide & Recite
await page.goto(`${BASE}practice`, { waitUntil: 'networkidle', timeout: 60000 });
const isChecked = (id) =>
  page.evaluate((testId) => document.querySelector(`[data-testid="${testId}"]`)?.getAttribute('aria-checked') === 'true', id);
const textOf = (id) =>
  page.evaluate((testId) => document.querySelector(`[data-testid="${testId}"]`)?.textContent ?? '', id);
try {
  await page.waitForSelector('[data-testid="practice-range"]', { timeout: 30000 });
  if (!(await isChecked('practice-source-plan'))) throw new Error('plan is not the default source');
  if (!(await isChecked('practice-mode-hide-ayah'))) throw new Error('Hide & Recite is not the default mode');
  const lesson = await textOf('practice-range');
  if (!lesson.includes('Al-Faatiha 1–5')) throw new Error(`unexpected plan position: ${lesson}`);
} catch (e) {
  errors.push('PRACTICE ASSERT: ' + e.message);
  await fail('practice');
}
await page.screenshot({ path: path.join(OUT, '6-practice.png') });
console.log('   practice setup rendered: plan + Hide & Recite by default');

// 7. Recite screen — opens on the plan's mushaf page, ready to listen
await page.goto(`${BASE}recite`, { waitUntil: 'networkidle', timeout: 60000 });
try {
  await page.waitForSelector('[data-testid="recite-source-plan"]', { timeout: 30000 });
  await page.waitForSelector('[data-testid^="recite-word-"]', { timeout: 15000 });
  await page.waitForSelector('[data-testid="recite-record"]:not([disabled])', { timeout: 15000 });
} catch {
  await fail('recite');
}
console.log("   recite rendered the plan's page");

// 8. Social screen
await page.goto(`${BASE}social`, { waitUntil: 'networkidle', timeout: 60000 });
try {
  await page.waitForSelector('[data-testid="social-title-input"]', { timeout: 30000 });
} catch {
  await fail('social');
}
console.log('   social screen rendered');

// 9. Profile with badge catalog
await page.goto(`${BASE}profile`, { waitUntil: 'networkidle', timeout: 60000 });
try {
  await page.waitForSelector('text=Seven-Day Flame', { timeout: 30000 });
} catch {
  await fail('profile-badges');
}
console.log('   profile badges rendered');

// 10. Settings with reminders section (accordion: reminders starts collapsed)
await page.goto(`${BASE}settings`, { waitUntil: 'networkidle', timeout: 60000 });
try {
  await page.waitForSelector('[data-testid="settings-section-reminders"]', { timeout: 30000 });
  await page.click('[data-testid="settings-section-reminders"]');
  await page.waitForSelector('[data-testid="remind-enable"]', { timeout: 15000 });
} catch {
  await fail('settings-reminders');
}
console.log('   settings reminders rendered (accordion expands)');

// 11. Language switch (Swedish + Arabic RTL) and theme override
console.log('11. language + theme settings');
await page.goto(`${BASE}settings`, { waitUntil: 'networkidle', timeout: 60000 });
try {
  await page.waitForSelector('[data-testid="settings-language-sv"]', { timeout: 30000 });
  await page.click('[data-testid="settings-language-sv"]');
  await page.waitForFunction(() => document.body.innerText.includes('Inställningar'), { timeout: 10000 });
  await page.click('[data-testid="settings-language-ar"]');
  await page.waitForFunction(
    () => document.documentElement.dir === 'rtl' && document.body.innerText.includes('الإعدادات'),
    { timeout: 10000 }
  );
  await page.click('[data-testid="settings-language-en"]');
  await page.waitForTimeout(300);
  await page.click('[data-testid="settings-theme-light"]');
  console.log('   sv + ar(RTL) + light theme applied');
} catch (e) {
  errors.push('I18N ASSERT: ' + e.message);
  await fail('i18n');
}

// 12. Path — horizontal juz map (30 levels) + started-surahs list
await page.goto(`${BASE}path`, { waitUntil: 'networkidle', timeout: 60000 });
try {
  await page.waitForSelector('[data-testid="path-juz-30"]', { timeout: 30000 });
  const levels = await page.evaluate(() => document.querySelectorAll('[data-testid^="path-juz-"]').length);
  if (levels !== 30) throw new Error(`expected 30 juz levels, got ${levels}`);
  await page.waitForSelector('text=STARTED SURAHS', { timeout: 10000 });
  await page.click('[data-testid="path-juz-30"]');
  await page.waitForSelector('text=STARTED IN JUZ 30', { timeout: 10000 });
  await page.click('[data-testid="path-show-all"]');
} catch (e) {
  errors.push('PATH ASSERT: ' + e.message);
  await fail('path-map');
}
await page.screenshot({ path: path.join(OUT, '12-path.png') });
console.log('   path: juz map with 30 levels, juz filter toggles the started list');

// 13. Mushaf flow layout + gold preset + pages mode
await page.goto(`${BASE}surah/1`, { waitUntil: 'networkidle', timeout: 60000 });
try {
  await page.waitForSelector('[data-testid="verse-1"]', { timeout: 30000 });
  await page.click('[data-testid="mushaf-layout-flow"]', { force: true });
  await page.waitForSelector('[data-testid="ayah-flow"]', { timeout: 15000 });
  await page.click('[data-testid="mushaf-options"]', { force: true });
  await page.waitForTimeout(400);
  await page.evaluate(() => {
    const el = [...document.querySelectorAll('button')].find(
      (b) => b.getAttribute('aria-label') === 'Gold'
    );
    el?.click();
  });
  await page.waitForTimeout(400);
  // Close the palette by clicking the backdrop ABOVE the sheet.
  await page.click('[data-testid="mushaf-options-backdrop"]', { force: true, position: { x: 20, y: 20 } });
  await page.waitForTimeout(400);
  const goldVisible = await page.evaluate(() => {
    const el = [...document.querySelectorAll('span,div')].find(
      (d) => d.textContent.includes('بِسْمِ') && d.textContent.length < 60 && getComputedStyle(d).color === 'rgb(138, 106, 18)'
    );
    return Boolean(el);
  });
  if (!goldVisible) throw new Error('gold text preset not applied');
  // Pages mode. Al-Fatiha sits on page 1.
  await page.click('[data-testid="mushaf-layout-pages"]', { force: true });
  await page.waitForSelector('[data-testid^="ayah-page-"]', { timeout: 15000 });
} catch (e) {
  errors.push('MUSHAF MODES ASSERT: ' + e.message);
  await fail('mushaf-modes');
}
console.log('   flow + gold preset + pages mode applied');

// 14. Train a chosen page, span of juz and span of surahs
const openPractice = async () => {
  await page.goto(`${BASE}practice`, { waitUntil: 'networkidle', timeout: 60000 });
  await page.waitForSelector('[data-testid="practice-start"]', { timeout: 30000 });
};
const expectRange = async (expected) => {
  const actual = await textOf('practice-range');
  if (actual !== expected) throw new Error(`expected range "${expected}", got "${actual}"`);
};
try {
  await openPractice();
  await page.click('[data-testid="practice-source-page"]');
  await page.fill('[data-testid="practice-page"]', '604');
  await expectRange('Al-Ikhlaas 1 – An-Naas 6 · 15 ayahs');

  await page.click('[data-testid="practice-source-juz"]');
  await page.fill('[data-testid="practice-from-juz"]', '29');
  await page.fill('[data-testid="practice-to-juz"]', '30');
  await expectRange('Al-Mulk 1 – An-Naas 6 · 995 ayahs');

  await page.click('[data-testid="practice-source-surah"]');
  await page.click('[data-testid="practice-from-surah"]');
  await page.click('[data-testid="practice-from-surah-option-2"]');
  await expectRange('Al-Baqara 1–286 · 286 ayahs');
  await page.fill('[data-testid="practice-from-ayah"]', '255');
  await page.fill('[data-testid="practice-to-ayah"]', '257');
  await expectRange('Al-Baqara 255–257 · 3 ayahs');
  await page.screenshot({ path: path.join(OUT, '14-practice-surah.png') });

  // Flashcards must train exactly that span.
  await page.click('[data-testid="practice-mode-flashcards"]');
  await page.click('[data-testid="practice-start"]');
  await page.waitForSelector('[data-testid="fc-random-toggle"]', { timeout: 30000 });
  await page.waitForFunction(() => document.body.innerText.includes('Ayahs 255–257'), { timeout: 15000 });

  // Self-graded training earns no XP (only voice recitation does).
  await page.click('[data-testid="fc-reveal"]');
  await page.click('[data-testid="fc-grade-4"]');
  await page.waitForSelector('[data-testid="fc-done"]', { timeout: 15000 });
  if (/XP/.test(await page.evaluate(() => document.body.innerText))) throw new Error('flashcards still promise XP');

  // Back on the practice screen the next session starts from the defaults.
  await page.click('[data-testid="fc-back"]');
  await page.waitForFunction(
    () => document.querySelector('[data-testid="practice-source-plan"]')?.getAttribute('aria-checked') === 'true',
    { timeout: 15000 }
  );
  if (!(await isChecked('practice-mode-hide-ayah'))) throw new Error('mode was not reset for the new session');
} catch (e) {
  errors.push('SESSION SETUP ASSERT: ' + e.message);
  await fail('session-setup');
}
console.log('   page / juz / surah spans selectable, flashcards follow them, next session is new');

// 14b. Quiz asks only about the chosen span
await page.goto(`${BASE}practice/quiz?from=262&to=270`, { waitUntil: 'networkidle', timeout: 60000 });
try {
  await page.waitForSelector('[data-testid="quiz-option-0"]', { timeout: 30000 });
  const source = await page.evaluate(() => document.body.innerText.match(/\b(\d+):(\d+)\b/)?.slice(1).map(Number));
  if (!source || source[0] !== 2 || source[1] < 255 || source[1] > 263) {
    throw new Error(`question outside the chosen span: ${source}`);
  }
} catch (e) {
  errors.push('QUIZ ASSERT: ' + e.message);
  await fail('quiz-range');
}
console.log('   quiz stays inside the chosen span');

// 15. Hide & Recite from the plan — everything after the current ayah fully
// hidden, no grading; finishing the lesson moves the plan on
const markerOpacity = (ayah) =>
  page.evaluate((n) => {
    const marker = document.querySelector(`[data-testid="hide-ayah-${n}"]`);
    return marker ? getComputedStyle(marker.parentElement ?? marker).opacity : 'no-marker';
  }, ayah);
try {
  await openPractice();
  await page.waitForSelector('[data-testid="practice-range"]', { timeout: 30000 });
  await page.click('[data-testid="practice-start"]');
  await page.waitForSelector('[data-testid="hide-reveal"]', { timeout: 30000 });
  if ((await markerOpacity(2)) !== '0') throw new Error(`ayah 2 not fully hidden (${await markerOpacity(2)})`);
  const hasGrades = await page.evaluate(() => document.body.innerText.includes('Again') && document.body.innerText.includes('Easy'));
  if (hasGrades) throw new Error('grade buttons present in hide-ayah');
  // Reveal shows only the next ayah.
  await page.click('[data-testid="hide-reveal"]');
  await page.waitForTimeout(300);
  if ((await markerOpacity(2)) !== '1') throw new Error('ayah 2 not revealed');
  if ((await markerOpacity(3)) !== '0') throw new Error('ayah 3 should still be hidden after one reveal');
  await page.screenshot({ path: path.join(OUT, '15-hide-ayah.png') });

  // Leaving halfway keeps the plan where it stopped.
  await page.click('[data-testid="hide-back"]');
  await page.waitForTimeout(800);
  if (!(await textOf('practice-range')).includes('Al-Faatiha 1–5')) throw new Error('plan moved past an unfinished lesson');
  if ((await page.evaluate(() => document.body.innerText)).includes('Done for today')) throw new Error('unfinished lesson counted as done');

  // Reciting to the end completes it.
  await page.click('[data-testid="practice-start"]');
  for (let i = 0; i < 4; i += 1) {
    await page.waitForSelector('[data-testid="hide-reveal"]', { timeout: 15000 });
    await page.click('[data-testid="hide-reveal"]');
    await page.waitForTimeout(150);
  }
  await page.click('[data-testid="hide-finish"], [data-testid="hide-next"]');
  await page.waitForFunction(() => document.body.innerText.includes('Done for today'), { timeout: 15000 });
} catch (e) {
  errors.push('HIDE-AYAH ASSERT: ' + e.message);
  await fail('hide-ayah');
}
console.log('   hide-ayah: one-at-a-time reveal, no grading, plan resumes where it stopped');

// 17. Recite: turn the page, start from an ayah, options, and an evaluation
// by someone else going out and back over WhatsApp links
await page.goto(`${BASE}recite`, { waitUntil: 'networkidle', timeout: 60000 });
try {
  await page.click('[data-testid="recite-source-page"]', { timeout: 30000 });
  await page.click('[data-testid="recite-settings"]');
  await page.waitForSelector('[data-testid="recite-hide-text"]', { timeout: 15000 });
  await page.waitForSelector('[data-testid="recite-engine-groq"]', { timeout: 15000 });
  await page.click('[data-testid="recite-options-close"]');
  await page.click('[data-testid="recite-next-page"]');
  await page.click('[data-testid^="recite-ayah-"]', { timeout: 15000 });
  await page.click('[data-testid="recite-start-here"]', { timeout: 15000 });
} catch {
  await fail('recite-page');
}
await page.context().route('https://wa.me/**', (route) =>
  route.fulfill({ contentType: 'text/html', body: 'WhatsApp' })
);
await page.goto(`${BASE}grade?p=GR:1:1-3:TEST22`, { waitUntil: 'networkidle', timeout: 60000 });
try {
  await page.waitForSelector('[data-testid="grade-ayah-1-3"]', { timeout: 30000 });
  await page.click('[data-testid="grade-ayah-1-3"]');
  await page.click('[data-testid="grade-ayah-2-4"]');
  await page.click('[data-testid="grade-ayah-3-2"]');
  const [chat] = await Promise.all([
    page.context().waitForEvent('page', { timeout: 15000 }),
    page.click('[data-testid="grade-share-wa"]'),
  ]);
  const link = /recite\?result=GRR:\S+/.exec(decodeURIComponent(chat.url()))?.[0];
  await chat.close();
  if (link !== 'recite?result=GRR:1:1-3:3,4,2:TEST22') throw new Error(`result link mismatch: ${link}`);
  await page.goto(`${BASE}${link}`, { waitUntil: 'networkidle', timeout: 60000 });
  await page.click('[data-testid="recite-save-evaluation"]', { timeout: 30000 });
  const saved = page.locator('[data-testid="recite-evaluation-saved"]');
  await saved.waitFor({ timeout: 15000 });
  if (!/\+[1-9]\d* XP/.test(await saved.innerText())) throw new Error('evaluation earned no XP');
  // Opening the same link again must not count twice.
  await page.goto(`${BASE}${link}`, { waitUntil: 'networkidle', timeout: 60000 });
  await saved.waitFor({ timeout: 30000 });
  if (await page.locator('[data-testid="recite-save-evaluation"]').count()) {
    throw new Error('the same evaluation can be saved twice');
  }
} catch (e) {
  errors.push('EVALUATION ASSERT: ' + e.message);
  await fail('evaluation-roundtrip');
}
console.log('   recite page + evaluation sent and returned');

console.log('\nconsole/page errors:', errors.length === 0 ? 'none' : errors.join('\n  '));
await browser.close();
process.exit(errors.length === 0 ? 0 : 1);
