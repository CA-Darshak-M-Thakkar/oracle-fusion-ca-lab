import { expect, test } from '@playwright/test';
import { STEPS } from '../src/guide/curriculum';
import { goHash, signIn } from './helpers';

const SHOTS = new Set(['ori-search', 'ori-spring', 'p2p-cart', 'o2c-so', 'gl-tb']);

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => localStorage.clear());
});

test('every step stays readable at 100% and 50% zoom', async ({ page }, info) => {
  test.setTimeout(420_000);
  await page.setViewportSize({ width: 1366, height: 768 });
  await signIn(page, 'student');
  await page.getByTestId('settings-toggle').click();
  await page.getByTestId('font-size').selectOption('125');
  await page.getByTestId('assist-style').selectOption('off');
  await page.getByTestId('assist-style').selectOption('all');
  await expect(page.getByTestId('assist-dim')).toHaveCount(0);
  await expect(page.getByTestId('assist-spotlight')).toHaveCount(0);
  await expect(page.getByTestId('assist-long-arrow')).toHaveCount(0);
  await page.getByTestId('settings-toggle').click();

  for (const zoom of ['1', '0.5']) {
    // WebKit's CSS zoom leaves position:fixed at the layout bottom, off the visible window.
    // A 2732×1536 viewport shows the same amount of the page as 50% zoom on 1366×768.
    if (info.project.name === 'webkit' && zoom === '0.5') {
      await page.setViewportSize({ width: 2732, height: 1536 });
      await page.evaluate(() => {
        document.documentElement.style.zoom = '1';
      });
    } else {
      await page.setViewportSize({ width: 1366, height: 768 });
      await page.evaluate((value) => {
        document.documentElement.style.zoom = value;
      }, zoom);
    }
    for (const step of STEPS) {
      await goHash(page, `${step.route}|step=${step.id}`);
      await expect(page.getByTestId('step-title'), step.id).toHaveText(step.title);
      await expect(page.getByTestId('step-plain')).toContainText(step.plain.slice(0, 24));
      await expect(page.getByTestId('coach-do')).toBeVisible();
      await expect(page.getByTestId('settings-panel')).toHaveCount(0);
      await expect(page.getByTestId('assist-dim')).toHaveCount(0);
      await expect(page.getByTestId('assist-long-arrow')).toHaveCount(0);
      await expect(page.getByTestId('assist-hand')).toHaveCount(0);
      await expect(page.getByTestId('assist-magnifier')).toHaveCount(0);
      await expect(page.getByTestId('assist-arrow')).toBeVisible();
      await expect(page.getByTestId('assist-highlighter')).toBeVisible();
      await expect(page.getByRole('button', { name: 'Switch to Oracle Fusion Cloud UI' })).toHaveCount(0);

      await expect.poll(() => page.evaluate(() => {
        const sample = (sel: string) => {
          const el = document.querySelector(sel);
          if (!el) return `${sel} missing`;
          const r = el.getBoundingClientRect();
          if (r.width < 2 || r.height < 2) return `${sel} empty`;
          const x = Math.min(Math.max(r.left + 8, 1), window.innerWidth - 2);
          const y = Math.min(Math.max(r.top + r.height / 2, 1), window.innerHeight - 2);
          const hit = document.elementFromPoint(x, y);
          if (!hit) return `${sel} no hit`;
          if (hit !== el && !el.contains(hit) && !hit.contains(el)) return `${sel} covered by ${hit.tagName}.${(hit as HTMLElement).className}`;
          return 'ok';
        };
        const title = sample('[data-testid="step-title"]');
        const plain = sample('[data-testid="step-plain"]');
        const note = sample('[data-testid="coach-do"]');
        const layer = document.querySelector('[data-testid="assist-layer"]');
        const id = layer?.getAttribute('data-target');
        const target = id ? document.querySelector(`[data-coach="${id}"]`) : null;
        if (!target) return `no target ${id}`;
        const tr = target.getBoundingClientRect();
        const tx = tr.left + tr.width / 2;
        const ty = tr.top + tr.height / 2;
        if (tx < 0 || ty < 0 || tx > window.innerWidth || ty > window.innerHeight) return `target offscreen ${id}`;
        const hit = document.elementFromPoint(tx, ty);
        const targetOk = !!hit && (hit === target || target.contains(hit) || hit.contains(target));
        const arrow = document.querySelector('[data-testid="assist-arrow"]')?.getBoundingClientRect();
        const arrowHits = !!arrow && tx >= arrow.left && tx <= arrow.right && ty >= arrow.top && ty <= arrow.bottom;
        const mag = document.querySelector('[data-testid="assist-magnifier"]');
        const iouOf = () => {
          const mark = document.querySelector('[data-testid="assist-highlighter"]')?.getBoundingClientRect();
          const id = document.querySelector('[data-testid="assist-layer"]')?.getAttribute('data-target');
          const target = id ? document.querySelector(`[data-coach="${id}"]`)?.getBoundingClientRect() : null;
          if (!mark || !target || mark.width < 2 || target.width < 2) return 0;
          const width = Math.max(0, Math.min(mark.right, target.right) - Math.max(mark.left, target.left));
          const height = Math.max(0, Math.min(mark.bottom, target.bottom) - Math.max(mark.top, target.top));
          const inter = width * height;
          const union = mark.width * mark.height + target.width * target.height - inter;
          return union > 0 ? inter / union : 0;
        };
        const iou = iouOf();
        const veil = [...document.querySelectorAll('body *')].filter((el) => {
          const style = getComputedStyle(el);
          if (/9999px/.test(style.boxShadow)) return true;
          if (style.position !== 'fixed' && style.position !== 'absolute') return false;
          const box = el.getBoundingClientRect();
          if (box.width < window.innerWidth * 0.9 || box.height < window.innerHeight * 0.85) return false;
          const bg = style.backgroundColor;
          if (bg === 'transparent' || bg === 'rgba(0, 0, 0, 0)') return false;
          const parts = bg.replace(/rgba?\(|\)/g, '').split(',').map((part) => part.trim());
          const alpha = parts.length === 4 ? Number(parts[3]) : 1;
          return alpha > 0.45;
        });
        return [title, plain, note, targetOk ? 'ok' : `target covered ${id}`, arrowHits ? 'arrow on target' : 'ok', mag ? 'magnifier' : 'ok', veil.length ? `full-screen veil ${veil.length}` : 'ok', iou >= 0.8 ? 'ok' : `iou ${iou.toFixed(2)}`].filter((item) => item !== 'ok').join('; ');
      }), { message: `${step.id} zoom ${zoom}` }).toBe('');
      if (step.route === 'home') {
        await page.evaluate(() => window.scrollTo(0, 0));
        const tab = page.locator('[data-coach="springboard"] button', { hasText: 'Procurement' });
        const app = page.getByRole('button', { name: 'Purchase Requisitions' }).first();
        await expect(tab, `${step.id} springboard tab`).toBeVisible();
        const tabHit = await page.evaluate(() => {
          const el = [...document.querySelectorAll('[data-coach="springboard"] button')].find((button) => button.textContent?.includes('Procurement'));
          if (!el) return 'missing';
          const box = el.getBoundingClientRect();
          const node = document.elementFromPoint(box.left + 8, box.top + box.height / 2);
          return node && (node === el || el.contains(node)) ? 'ok' : `tab covered by ${(node as HTMLElement | null)?.className || 'nothing'}`;
        });
        expect(tabHit, `${step.id} zoom ${zoom} tab`).toBe('ok');
        await app.evaluate((el) => {
          const lesson = document.querySelector('[data-testid="lesson-bar"]')?.getBoundingClientRect().bottom ?? 0;
          const dock = document.querySelector('[data-testid="guide-dock"]')?.getBoundingClientRect().top ?? window.innerHeight;
          const box = el.getBoundingClientRect();
          const center = box.top + box.height / 2;
          if (center < lesson + 8 || center > dock - 8) window.scrollBy({ top: box.top - (lesson + 24) });
        });
        await expect(app, `${step.id} springboard app`).toBeVisible();
        const appHit = await page.evaluate(() => {
          const el = [...document.querySelectorAll('button')].find((button) => button.textContent?.includes('Purchase Requisitions'));
          if (!el) return 'missing';
          const box = el.getBoundingClientRect();
          const node = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2);
          return node && (node === el || el.contains(node)) ? 'ok' : `app covered by ${(node as HTMLElement | null)?.className || 'nothing'}`;
        });
        expect(appHit, `${step.id} zoom ${zoom} app`).toBe('ok');
      }
      if (step.id === 'ori-search' && zoom === '1') {
        const fits = await page.evaluate(() => {
          const input = document.querySelector('[data-coach="global-search"]') as HTMLInputElement | null;
          if (!input) return false;
          const style = getComputedStyle(input);
          const probe = document.createElement('span');
          probe.textContent = input.placeholder;
          probe.style.font = style.font;
          probe.style.position = 'absolute';
          probe.style.visibility = 'hidden';
          probe.style.whiteSpace = 'nowrap';
          document.body.appendChild(probe);
          const needed = probe.getBoundingClientRect().width;
          probe.remove();
          const pad = parseFloat(style.paddingLeft) + parseFloat(style.paddingRight);
          return input.getBoundingClientRect().width + 1 >= needed + pad;
        });
        expect(fits, 'search placeholder fits in the box').toBeTruthy();
      }
      if (SHOTS.has(step.id) && info.project.name === 'chromium') {
        await page.screenshot({ path: `test-results/clarity-${step.id}-zoom${zoom}.png` });
      }
    }
  }

  await page.setViewportSize({ width: 1366, height: 768 });
  await page.evaluate(() => {
    document.documentElement.style.zoom = '1';
  });
  await page.getByRole('button', { name: /EBS R12/ }).click();
  await expect(page.getByRole('button', { name: 'Switch to Oracle Fusion Cloud UI' })).toBeVisible();
  await goHash(page, 'home|step=ori-search');
  await expect(page.getByTestId('step-title')).toHaveText('Search');
  await expect(page.getByRole('button', { name: 'Switch to Oracle Fusion Cloud UI' })).toHaveCount(0);
  await expect(page.locator('[data-coach="global-search"]')).toBeVisible();

  await page.getByTestId('settings-toggle').click();
  await page.getByText('More guides').click();
  await page.getByTestId('assist-opt-dim').check();
  await expect(page.getByTestId('assist-dim')).toBeVisible();
  const dimCoversLesson = await page.evaluate(() => {
    const shades = [...document.querySelectorAll('[data-testid="assist-shade"], [data-testid="assist-dim"]')].map((el) => el.getBoundingClientRect());
    const title = document.querySelector('[data-testid="step-title"]')!.getBoundingClientRect();
    const note = document.querySelector('[data-testid="coach-do"]')!.getBoundingClientRect();
    const hits = (a: DOMRect, b: DOMRect) => a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
    const bg = getComputedStyle(document.querySelector('[data-testid="assist-dim"]')!).backgroundColor;
    const huge = [...document.querySelectorAll('*')].some((el) => /9999px/.test(getComputedStyle(el).boxShadow));
    return { title: shades.some((shade) => hits(shade, title)), note: shades.some((shade) => hits(shade, note)), bg, huge };
  });
  expect(dimCoversLesson.title).toBeFalsy();
  expect(dimCoversLesson.note).toBeFalsy();
  expect(dimCoversLesson.bg).toContain('0.35');
  expect(dimCoversLesson.huge).toBeFalsy();
});

test('an old All combined save does not black out the lesson', async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('oracle_fusion_assist', 'all');
    localStorage.setItem('oracle_fusion_assist_features', JSON.stringify({
      longArrow: true, hand: true, feedback: true, dim: true, counter: true, magnifier: true, voice: false, voiceLang: 'en',
    }));
    localStorage.setItem('oracle_fusion_ui_version', '1');
  });
  await page.setViewportSize({ width: 1366, height: 768 });
  await signIn(page, 'student');
  await expect(page.getByTestId('step-title')).toBeVisible();
  await expect(page.getByTestId('coach-do')).toBeVisible();
  await expect(page.getByTestId('assist-dim')).toHaveCount(0);
  await expect(page.getByTestId('assist-spotlight')).toHaveCount(0);
  await expect(page.getByTestId('assist-long-arrow')).toHaveCount(0);
  await expect(page.getByTestId('assist-hand')).toHaveCount(0);
  await expect(page.getByTestId('assist-magnifier')).toHaveCount(0);
  await goHash(page, 'home|step=ori-spring');
  await expect(page.getByTestId('step-title')).toHaveText('The home page is the Springboard');
  await expect(page.locator('[data-coach="springboard"] button', { hasText: 'Procurement' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Purchase Requisitions' }).first()).toBeVisible();
});
