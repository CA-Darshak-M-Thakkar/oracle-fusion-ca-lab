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
  for (const part of ['Priya Shah', 'Anjali Kulkarni', '10 Office Chairs', '5,000', '50,000', 'Incomplete -> Pending Approval', 'segregation of duties', 'No accounting entry']) {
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
      await page.getByTestId(`explain-${mode}`).click();
      const sizes = layout === 'teacher-notes' ? [{ width: 1366, height: 768 }, { width: 1280, height: 720 }] : [{ width: 1366, height: 768 }];
      for (const size of sizes) {
        await page.setViewportSize(size);
        for (const id of ids) {
          if (layout === 'student-view') {
            if ((await page.getByTestId('teacher-jump').count()) === 0) await page.getByRole('button', { name: 'Presenter', exact: true }).click();
            await page.getByTestId('teacher-jump').selectOption(id);
            await page.getByTestId('presenter-close').click();
            if ((await page.getByTestId('settings-toggle').textContent())?.includes('Hide')) await page.getByTestId('settings-toggle').click();
          } else {
            if ((await page.getByTestId('teacher-jump').count()) === 0) await page.getByRole('button', { name: 'Presenter', exact: true }).click();
            await page.getByTestId('teacher-jump').selectOption(id);
          }
          const p = TOUR_PREVIEWS[id];
          const callout = page.getByTestId('coach-callout');
          await expect(callout, `${id} ${mode}`).toContainText(p.do);
          await expect(page.getByTestId('coach-will'), `${id} ${mode}`).toContainText(mode === 'full' ? p.full : p.short);
          await expect(page.getByTestId('coach-ca')).toContainText(p.ca);
          await expect(page.getByTestId('coach-info-panel')).toHaveCount(0);
          await expect(page.getByText('What just happened')).toHaveCount(0);
          if (layout === 'student-view' && mode === 'full') {
            // A long Full preview in a short window may not fit beside the control: it must then scroll, never overflow the card.
            const overflow = await page.getByTestId('coach-callout').evaluate((el) => getComputedStyle(el).overflowY);
            expect(overflow, `${id}: callout must scroll when the text is longer than the room`).toBe('auto');
          }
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

test('the settings row can be hidden to give the lab more room, and that is remembered', async ({ page }) => {
  await signIn(page, 'student');
  await expect(page.getByTestId('classroom-toolbar')).toBeVisible();
  const before = (await page.getByTestId('step-title').evaluate((el) => el.closest('.sticky')!.getBoundingClientRect().bottom));
  await page.getByTestId('settings-toggle').click();
  await expect(page.getByTestId('classroom-toolbar')).toHaveCount(0);
  const after = (await page.getByTestId('step-title').evaluate((el) => el.closest('.sticky')!.getBoundingClientRect().bottom));
  expect(after).toBeLessThan(before - 60);
  await page.reload();
  await expect(page.getByTestId('classroom-toolbar')).toHaveCount(0);
  await page.getByTestId('settings-toggle').click();
  await expect(page.getByTestId('classroom-toolbar')).toBeVisible();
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

  await expect(page.getByTestId('explain-full')).toHaveAttribute('aria-pressed', 'true');
  await page.getByTestId('explain-short').click();
  await expect(page.getByTestId('coach-will')).toContainText(TOUR_PREVIEWS['p2p-submitreq'].short);
  expect(await page.evaluate(() => localStorage.getItem('oracle_fusion_explain'))).toBe('short');
  await page.reload();
  await expect(page.getByTestId('explain-short')).toHaveAttribute('aria-pressed', 'true');
  await page.getByTestId('teacher-jump').selectOption('p2p-submitreq');
  await expect(page.getByTestId('coach-callout')).toHaveAttribute('data-explain', 'short');
  await page.getByTestId('explain-full').click();
  expect(await page.evaluate(() => localStorage.getItem('oracle_fusion_explain'))).toBe('full');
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
