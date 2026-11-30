import { expect, test, type Page } from '@playwright/test';
import { STEPS } from '../src/guide/curriculum';
import { TOUR_DATASET, TOUR_PREVIEWS } from '../src/guide/tourPreviews.generated';
import {
  INITIAL_AP_INVOICES,
  INITIAL_AR_RECEIPTS,
  INITIAL_ITEMS,
  INITIAL_POS,
  INITIAL_RECEIPTS,
  INITIAL_SALES_ORDERS,
  INITIAL_SHIPMENTS,
  INITIAL_AR_TRANSACTIONS,
} from '../src/data/seedData';
import { signIn } from './helpers';

// ---------- data checks (no browser) ----------

test('every step has a complete preview, written from the single source of truth', () => {
  expect(STEPS.length).toBe(45);
  for (const s of STEPS) {
    const p = TOUR_PREVIEWS[s.id];
    expect(p, `preview for ${s.id}`).toBeTruthy();
    for (const f of ['do', 'short', 'full', 'ca'] as const) {
      expect(p[f].trim().length, `${s.id}.${f}`).toBeGreaterThan(10);
      expect(p[f], `${s.id}.${f} has an unresolved placeholder`).not.toMatch(/\{\{|\}\}|undefined/);
    }
    expect(p.full.length, `${s.id}: Full should be longer than Short`).toBeGreaterThan(p.short.length);
    expect(p.full, `${s.id}: Full must say what is posted (an entry, or no entry and why)`).toMatch(/\bDr\b|no (accounting |new )?entry|nothing (new )?is posted|nothing new is posted/i);
    expect(s.preview).toBe(p);
  }
});

test('the Submit preview carries the real requisition data', () => {
  const full = TOUR_PREVIEWS['p2p-submitreq'].full;
  for (const part of ['Priya Shah', 'Anjali Kulkarni', '10 Office Chairs', '5,000', '50,000', 'Incomplete -> Pending approval', 'segregation of duties', 'No accounting entry']) {
    expect(full, part).toContain(part);
  }
  expect(TOUR_PREVIEWS['p2p-submitreq'].do).toContain('REQ-101');
  expect(TOUR_PREVIEWS['p2p-submitreq'].ca).toMatch(/audit/i);
  expect(TOUR_PREVIEWS['p2p-grn'].full).toContain('Dr Receiving Inspection ₹50,000');
  expect(TOUR_PREVIEWS['p2p-invoice'].full).toContain('Cr Accounts Payable ₹59,000');
  expect(TOUR_PREVIEWS['p2p-pay'].full).toContain('PAY-501');
});

test('tour data agrees with the lab seed data (no stale numbers)', () => {
  const d = TOUR_DATASET;
  // audit case 9.1 documents exist in the seed under the same numbers
  expect(d.pap_po).toBe(INITIAL_POS[0].id);
  expect(d.pap_bill).toBe(INITIAL_AP_INVOICES[0].id);
  expect(d.pap_grn).toBe(INITIAL_RECEIPTS[0].id);
  expect(d.pap_supplier).toBe(INITIAL_POS[0].supplier);
  expect(d.o2c_unapplied).toBe(INITIAL_AR_RECEIPTS[0].id);
  // the next free numbers the lab will hand out are not already taken in the seed
  const taken = (ids: string[], id: string) => expect(ids, `${id} must be free in the seed`).not.toContain(id);
  taken(INITIAL_SALES_ORDERS.map((x) => x.id), d.o2c_so);
  taken(INITIAL_SHIPMENTS.map((x) => x.id), d.o2c_ship);
  taken(INITIAL_AR_TRANSACTIONS.map((x) => x.id), d.o2c_inv);
  taken(INITIAL_AR_RECEIPTS.map((x) => x.id), d.o2c_rcpt);
  // laptop cost used in the tour = item master standard cost
  const laptop = INITIAL_ITEMS.find((i) => i.code === 'Laptop')!;
  expect(Number(d.o2c_cost_unit.replace(/,/g, ''))).toBe(laptop.standardCost);
  expect(Number(d.o2c_price.replace(/,/g, ''))).toBe(laptop.unitPrice);
  const chair = INITIAL_ITEMS.find((i) => i.code === 'Office Chair')!;
  expect(chair.description).toBe(d.itemdesc);
});

// ---------- browser checks ----------

async function box(page: Page, sel: string) {
  return page.evaluate((s) => {
    const el = document.querySelector(s);
    if (!el) return null;
    const r = el.getBoundingClientRect();
    return { left: r.left, top: r.top, right: r.right, bottom: r.bottom };
  }, sel);
}
const hit = (a: { left: number; top: number; right: number; bottom: number }, b: { left: number; top: number; right: number; bottom: number }) =>
  Math.min(a.right, b.right) - Math.max(a.left, b.left) > 2 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 2;

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    if (!sessionStorage.getItem('__tour_init')) {
      localStorage.clear();
      sessionStorage.setItem('__tour_init', '1');
    }
  });
});

test('each step shows its preview before the click, never covers the control, in Full and Short', async ({ page }) => {
  test.setTimeout(420_000);
  await signIn(page, 'teacher');
  const ids = STEPS.map((s) => s.id);
  // two layouts: teacher with the notes panel open, and the student view (notes closed, settings row hidden)
  for (const layout of ['teacher-notes', 'student-view'] as const) {
    for (const mode of ['full', 'short'] as const) {
      if ((await page.getByTestId(`explain-${mode}`).count()) === 0) await page.getByTestId('settings-toggle').click();
      await page.getByTestId(`explain-${mode}`).click();
      if ((await page.getByTestId('settings-panel').count()) > 0) await page.getByTestId('settings-toggle').click();
      const sizes = layout === 'teacher-notes' ? [{ width: 1366, height: 768 }] : [{ width: 1366, height: 768 }, { width: 1280, height: 720 }];
      for (const size of sizes) {
        await page.setViewportSize(size);
        for (const id of ids) {
          if ((await page.getByTestId('teacher-jump').count()) === 0) {
            if ((await page.getByRole('button', { name: 'Presenter', exact: true }).count()) === 0) await page.getByTestId('settings-toggle').click();
            await page.getByRole('button', { name: 'Presenter', exact: true }).click();
            if ((await page.getByTestId('settings-panel').count()) > 0) await page.getByTestId('settings-toggle').click();
          }
          await page.getByTestId('teacher-jump').selectOption(id);
          if (layout === 'student-view') {
            await page.getByTestId('presenter-close').click();
            if ((await page.getByTestId('settings-panel').count()) > 0) await page.getByTestId('settings-toggle').click();
          }
          const p = TOUR_PREVIEWS[id];
          const callout = page.getByTestId('coach-callout');
          await expect(callout, `${id} ${mode}`).toContainText(p.do);
          await expect(callout).toContainText('Do this');
          await expect(page.getByTestId('coach-info-panel')).toHaveCount(0);
          await expect(page.getByText('What just happened')).toHaveCount(0);
          if (mode === 'full') {
            // Full = the bar is opened: What will happen + CA point, with this step's real data
            await expect(page.getByTestId('coach-will'), `${id} full`).toContainText(p.full);
            await expect(page.getByTestId('coach-ca')).toContainText(p.ca);
          } else {
            // Short = one line only
            await expect(page.getByTestId('coach-will')).toHaveCount(0);
            await expect(page.getByTestId('coach-ca')).toHaveCount(0);
          }
          // the bar is docked at the bottom of the window, above Previous/Next
          const dock = await box(page, '[data-testid="guide-dock"]');
          expect(dock!.bottom, `${id} dock sits at the bottom`).toBeGreaterThan(size.height - 2);
          await expect.poll(async () => {
            const c = await box(page, '[data-testid="coach-callout"]');
            const t = await page.evaluate(() => {
              const id2 = document.querySelector('[data-testid="assist-layer"]')?.getAttribute('data-target');
              const el = id2 ? document.querySelector(`[data-coach="${id2}"]`) : null;
              if (!el) return null;
              const r = el.getBoundingClientRect();
              return { left: r.left, top: r.top, right: r.right, bottom: r.bottom };
            });
            const next = await box(page, '[data-coach="guide-next"]');
            if (!c || !t) return 'missing';
            if (hit(c, t)) return `covers target ${JSON.stringify({ c, t })}`;
            if (next && hit(c, next)) return 'covers Next';
            if (c.left < 0 || c.right > size.width + 1 || c.bottom > size.height + 1 || c.top < 0) return `off screen ${JSON.stringify(c)}`;
            return 'ok';
          }, { message: `${id} (${layout}, ${mode}, ${size.width}x${size.height}) callout placement`, timeout: 6000 }).toBe('ok');
        }
      }
    }
  }
});

test('settings start closed so the lesson is first, and opening them is remembered', async ({ page }) => {
  await signIn(page, 'student');
  await expect(page.getByTestId('step-title')).toBeVisible();
  await expect(page.getByTestId('step-plain')).toBeVisible();
  await expect(page.getByTestId('classroom-toolbar')).toHaveCount(0);
  await expect(page.getByTestId('settings-panel')).toHaveCount(0);
  await page.getByTestId('settings-toggle').click();
  await expect(page.getByTestId('settings-panel')).toBeVisible();
  await expect(page.getByTestId('classroom-toolbar')).toBeVisible();
  await page.reload();
  await expect(page.getByTestId('settings-panel')).toBeVisible();
  await page.getByTestId('settings-toggle').click();
  await page.reload();
  await expect(page.getByTestId('settings-panel')).toHaveCount(0);
  await expect(page.getByTestId('step-title')).toBeVisible();
});

test('the (i) button holds the full explanation, and Short/Full is remembered', async ({ page }) => {
  await signIn(page, 'teacher');
  await page.getByTestId('teacher-jump').selectOption('p2p-submitreq');
  await expect(page.getByTestId('coach-info-panel')).toHaveCount(0);
  await page.getByTestId('coach-info').click();
  const panel = page.getByTestId('coach-info-panel');
  await expect(panel).toBeVisible();
  await expect(panel).toContainText('What you did');
  await expect(panel).toContainText('Why a business does it');
  await expect(panel).toContainText('The entry');
  await expect(panel).toContainText('The CA point');
  await page.getByTestId('coach-info').click();
  await expect(page.getByTestId('coach-info-panel')).toHaveCount(0);

  // default: one line, collapsed
  if ((await page.getByTestId('explain-short').count()) === 0) await page.getByTestId('settings-toggle').click();
  await expect(page.getByTestId('explain-short')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByTestId('coach-will')).toHaveCount(0);
  await page.getByTestId('coach-expand').click();
  await expect(page.getByTestId('coach-will')).toContainText(TOUR_PREVIEWS['p2p-submitreq'].short);
  await expect(page.getByTestId('coach-ca')).toContainText(TOUR_PREVIEWS['p2p-submitreq'].ca);
  expect(await page.evaluate(() => localStorage.getItem('oracle_fusion_guide_expanded'))).toBe('1');
  await page.reload();
  await page.getByTestId('teacher-jump').selectOption('p2p-submitreq');
  if ((await page.getByTestId('explain-full').count()) === 0) await page.getByTestId('settings-toggle').click();
  await expect(page.getByTestId('coach-callout')).toHaveAttribute('data-expanded', 'true');
  await page.getByTestId('coach-expand').click();
  await expect(page.getByTestId('coach-will')).toHaveCount(0);
  expect(await page.evaluate(() => localStorage.getItem('oracle_fusion_guide_expanded'))).toBe('0');
  // Full = opened with the full wording; Short = one line
  await page.getByTestId('explain-full').click();
  await expect(page.getByTestId('coach-will')).toContainText(TOUR_PREVIEWS['p2p-submitreq'].full);
  expect(await page.evaluate(() => localStorage.getItem('oracle_fusion_explain'))).toBe('full');
  await page.getByTestId('explain-short').click();
  await expect(page.getByTestId('coach-will')).toHaveCount(0);
  expect(await page.evaluate(() => localStorage.getItem('oracle_fusion_explain'))).toBe('short');
});

test('collapsed default is one slim line at the bottom, and page content is never hidden under it', async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 768 });
  await signIn(page, 'student');
  await expect(page.getByTestId('settings-panel')).toHaveCount(0);
  const callout = page.getByTestId('coach-callout');
  await expect(callout).toContainText('Do this:');
  const h = (await box(page, '[data-testid="coach-callout"]'))!;
  expect(h.bottom - h.top, 'collapsed bar is one line').toBeLessThan(80);
  const dock = (await box(page, '[data-testid="guide-dock"]'))!;
  expect(dock.bottom).toBeGreaterThan(767);
  // reserved padding: scrolled to the end, the last content ends above the dock
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  await page.waitForTimeout(300);
  const pad = await page.evaluate(() => parseFloat(getComputedStyle(document.querySelector('[data-testid="lesson-content"]')!).paddingBottom || '0'));
  expect(pad, 'bottom padding reserved for the dock').toBeGreaterThanOrEqual(dock.bottom - dock.top);
  // opening the bar grows the reserved space with it
  await page.getByTestId('coach-expand').click();
  await expect.poll(() => page.evaluate(() => parseFloat(getComputedStyle(document.querySelector('[data-testid="lesson-content"]')!).paddingBottom || '0'))).toBeGreaterThan(pad + 20);
});

test('H and the eye button hide and show the guide bar, and the choice is remembered', async ({ page }) => {
  await signIn(page, 'student');
  await expect(page.getByTestId('coach-callout')).toBeVisible();
  await expect(page.getByTestId('coach-hidden-pill')).toHaveCount(0);
  await page.keyboard.press('h');
  await expect(page.getByTestId('coach-callout')).toHaveCount(0);
  await expect(page.getByTestId('coach-hidden-pill')).toContainText('Guide hidden');
  await expect(page.getByTestId('coach-hidden-pill')).toContainText('press H');
  // Previous / Next stay
  await expect(page.locator('[data-coach="guide-next"]')).toBeVisible();
  expect(await page.evaluate(() => localStorage.getItem('oracle_fusion_guide_hidden'))).toBe('1');
  await page.reload();
  await expect(page.getByTestId('coach-callout')).toHaveCount(0);
  await expect(page.getByTestId('coach-hidden-pill')).toBeVisible();
  await page.keyboard.press('H');
  await expect(page.getByTestId('coach-callout')).toBeVisible();
  await page.getByTestId('coach-hide').click();
  await expect(page.getByTestId('coach-hidden-pill')).toBeVisible();
  await page.getByTestId('coach-hidden-pill').click();
  await expect(page.getByTestId('coach-callout')).toBeVisible();
  // typing H in the search box must not hide the bar
  await page.getByPlaceholder(/Search modules/i).click();
  await page.keyboard.type('hh');
  await expect(page.getByTestId('coach-callout')).toBeVisible();
});

test('after the click there is no modal: the guide moves to the next Do this by itself', async ({ page }) => {
  await signIn(page, 'student');
  // walk to the first action step by pressing Next on the reading steps
  for (let i = 0; i < 6; i++) await page.locator('[data-coach="guide-next"]').click();
  await expect(page.getByTestId('step-title')).toHaveText('The Navigator');
  await page.locator('[data-coach="navigator-btn"]').evaluate((el) => (el as HTMLElement).click());
  await expect(page.getByText('What just happened')).toHaveCount(0);
  await expect(page.getByRole('button', { name: /Got it/ })).toHaveCount(0);
  await expect(page.getByTestId('step-title')).toHaveText('Search', { timeout: 5000 });
  await expect(page.getByTestId('coach-do')).toContainText('Chair');
});
