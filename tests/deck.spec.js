// @ts-check
const { test, expect } = require('@playwright/test');
const fs = require('fs');
const path = require('path');

const REPO_ROOT = path.join(__dirname, '..');
const HTML = fs.readFileSync(path.join(REPO_ROOT, 'index.html'), 'utf8');

/** Index of the slide currently carrying the .active class (-1 if none). */
async function activeIndex(page) {
  return page.evaluate(() =>
    [...document.querySelectorAll('.slide')].findIndex(s => s.classList.contains('active'))
  );
}

test.describe('smoke', () => {
  test('deck loads without JS errors and shows the title slide', async ({ page }) => {
    const pageErrors = [];
    page.on('pageerror', e => pageErrors.push(e.message));

    await page.goto('/');
    await expect(page.locator('.slide.active')).toHaveCount(1);
    expect(await activeIndex(page)).toBe(0);
    await expect(page.locator('#nav')).toBeVisible();
    await expect(page.locator('.hint')).toBeVisible();
    expect(pageErrors).toEqual([]);
  });

  test('all same-origin resources resolve (no broken images)', async ({ page }) => {
    const failed = [];
    page.on('response', r => {
      if (new URL(r.url()).hostname === '127.0.0.1' && r.status() >= 400) failed.push(r.url());
    });
    await page.goto('/', { waitUntil: 'networkidle' });
    expect(failed).toEqual([]);
  });
});

test.describe('structural invariants', () => {
  test('every locally referenced asset exists on disk', () => {
    const refs = [...HTML.matchAll(/src="([^"]+)"/g)]
      .map(m => m[1])
      .filter(src => !/^(https?:)?\/\//.test(src) && !src.startsWith('data:'));
    const missing = refs.filter(src => !fs.existsSync(path.join(REPO_ROOT, src)));
    expect(missing).toEqual([]);
  });

  test('nav has exactly one dot per slide', async ({ page }) => {
    await page.goto('/');
    const slides = await page.locator('.slide').count();
    await expect(page.locator('#nav .dot')).toHaveCount(slides);
  });

  test('popIndices matches the slides that actually contain a POP QUIZ stamp', async ({ page }) => {
    // popIndices is hardcoded in index.html and must be re-synced whenever
    // slides are reordered — this derives the truth from the DOM instead.
    await page.goto('/');
    const expected = await page.evaluate(() =>
      [...document.querySelectorAll('.slide')]
        .map((s, i) => (s.querySelector('.pop-stamp') ? i : -1))
        .filter(i => i >= 0)
    );
    const popDots = await page.evaluate(() =>
      [...document.querySelectorAll('#nav .dot')]
        .map((d, i) => (d.classList.contains('pop') ? i : -1))
        .filter(i => i >= 0)
    );
    expect(popDots).toEqual(expected);
  });

  test('footer section numbers never decrease in deck order', async ({ page }) => {
    // Footers carry hand-maintained section numbers (01, 02, … with repeats
    // inside a section). A reorder that leaves them out of order is a mistake.
    await page.goto('/');
    const nums = await page.evaluate(() =>
      [...document.querySelectorAll('.slide .footer .pg b')].map(b => parseInt(b.textContent, 10))
    );
    expect(nums.length).toBeGreaterThan(0);
    for (let i = 1; i < nums.length; i++) {
      expect(nums[i], `footer #${i} (${nums[i]}) follows ${nums[i - 1]}`).toBeGreaterThanOrEqual(nums[i - 1]);
    }
  });
});

test.describe('keyboard navigation', () => {
  test('ArrowRight, Space and PageDown advance; ArrowLeft and PageUp go back', async ({ page }) => {
    await page.goto('/');
    await page.keyboard.press('ArrowRight');
    expect(await activeIndex(page)).toBe(1);
    await page.keyboard.press('Space');
    expect(await activeIndex(page)).toBe(2);
    await page.keyboard.press('PageDown');
    expect(await activeIndex(page)).toBe(3);
    await page.keyboard.press('ArrowLeft');
    expect(await activeIndex(page)).toBe(2);
    await page.keyboard.press('PageUp');
    expect(await activeIndex(page)).toBe(1);
  });

  test('Home and End jump to the first and last slide', async ({ page }) => {
    await page.goto('/');
    await page.keyboard.press('End');
    const last = (await page.locator('.slide').count()) - 1;
    expect(await activeIndex(page)).toBe(last);
    await page.keyboard.press('Home');
    expect(await activeIndex(page)).toBe(0);
  });

  test('navigation clamps at both ends instead of wrapping', async ({ page }) => {
    await page.goto('/');
    await page.keyboard.press('ArrowLeft');
    expect(await activeIndex(page)).toBe(0);
    await page.keyboard.press('End');
    await page.keyboard.press('ArrowRight');
    const last = (await page.locator('.slide').count()) - 1;
    expect(await activeIndex(page)).toBe(last);
  });

  test('exactly one slide stays active while navigating', async ({ page }) => {
    await page.goto('/');
    for (const key of ['ArrowRight', 'ArrowRight', 'End', 'ArrowLeft', 'Home']) {
      await page.keyboard.press(key);
      await expect(page.locator('.slide.active')).toHaveCount(1);
    }
  });
});

test.describe('dot navigation', () => {
  test('clicking a dot jumps to that slide and highlights the dot', async ({ page }) => {
    await page.goto('/');
    await page.locator('#nav .dot').nth(5).click();
    expect(await activeIndex(page)).toBe(5);
    await expect(page.locator('#nav .dot.on')).toHaveCount(1);
    await expect(page.locator('#nav .dot').nth(5)).toHaveClass(/\bon\b/);
  });
});

test.describe('touch navigation', () => {
  async function swipe(page, fromX, toX) {
    await page.evaluate(([sx, ex]) => {
      const touch = x =>
        new Touch({ identifier: 1, target: document.body, clientX: x, clientY: 300 });
      document.dispatchEvent(new TouchEvent('touchstart', { touches: [touch(sx)] }));
      document.dispatchEvent(new TouchEvent('touchend', { changedTouches: [touch(ex)] }));
    }, [fromX, toX]);
  }

  test('swipe left advances, swipe right goes back, small swipes are ignored', async ({ page }) => {
    await page.goto('/');
    await swipe(page, 400, 200); // left swipe → next
    expect(await activeIndex(page)).toBe(1);
    await swipe(page, 200, 400); // right swipe → previous
    expect(await activeIndex(page)).toBe(0);
    await swipe(page, 300, 270); // 30px < 50px threshold → no-op
    expect(await activeIndex(page)).toBe(0);
  });
});

test.describe('URL parameters', () => {
  test('?s=N deep-links to slide index N', async ({ page }) => {
    await page.goto('/?s=5');
    expect(await activeIndex(page)).toBe(5);
  });

  test('out-of-range ?s clamps to the deck bounds', async ({ page }) => {
    await page.goto('/?s=999');
    const last = (await page.locator('.slide').count()) - 1;
    expect(await activeIndex(page)).toBe(last);
    await page.goto('/?s=-3');
    expect(await activeIndex(page)).toBe(0);
  });

  test('non-numeric ?s must not blank the deck', async ({ page }) => {
    // KNOWN BUG: parseInt('abc') → NaN propagates through the Math.max/min
    // clamp in go(), so no slide gets .active and the deck renders blank.
    test.fixme(true, 'go(NaN) leaves no slide active — see index.html deep-link handling');
    await page.goto('/?s=abc');
    await expect(page.locator('.slide.active')).toHaveCount(1);
  });

  test('?clean hides the nav dots and the key hint', async ({ page }) => {
    await page.goto('/?clean');
    await expect(page.locator('#nav')).toBeHidden();
    await expect(page.locator('.hint')).toBeHidden();
    await expect(page.locator('.slide.active')).toHaveCount(1);
  });
});
