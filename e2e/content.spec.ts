import { expect, test } from '@playwright/test';
import { STEPS } from '../src/guide/curriculum';
import { goHash, signIn } from './helpers';

/** Facts the open screen must show. These are not read from the lesson bar, so a wrong record fails. */
const ON_SCREEN: Record<string, string[]> = {
  'ori-erp': ['Enterprise Resource Planning', 'office chairs'],
  'ori-fusion': ['E-Business Suite'],
  'ori-ca': ['financial statements'],
  'ori-sim': ['24AABCA1234A1Z5', 'ABC Ltd'],
  'ori-modules': ['HCM'],
  'ori-spring': ['Procurement', 'Springboard'],
  'ori-nav': ['ORACLE'],
  'ori-search': ['Office Chair'],
  'ori-todo': ['Things to Finish'],
  'ori-done': ['Procurement'],
  'p2p-cart': ['Office Chair', '10', '5000', 'Sharma Traders'],
  'p2p-review': ['Office Chair', 'Sharma Traders'],
  'p2p-submitreq': ['Submit'],
  'p2p-role-approver': ['Approver'],
  'p2p-approve-req': ['Approve'],
  'p2p-role-buyer': ['Buyer'],
  'p2p-po': ['Document Builder'],
  'p2p-submit-po': ['Submit'],
  'p2p-role-approver-2': ['Approver'],
  'p2p-approve-po': ['Approve'],
  'p2p-role-receiver': ['Warehouse Receiver'],
  'p2p-grn': ['Receive the chairs', 'PO-10'],
  'p2p-role-ap': ['AP Accountant'],
  'p2p-invoice': ['Create the matching bill'],
  'p2p-role-cashier': ['Cashier'],
  'p2p-pay': ['Pay the matched bill'],
  'p2p-done': ['Pay the matched bill'],
  'o2c-so': ['Mehta Stores', 'Laptop', '50000'],
  'o2c-pick': ['Pick Wave'],
  'o2c-ship': ['Ship Confirm'],
  'o2c-look': ['Billing'],
  'o2c-cash': ['Apply receipt to my invoice'],
  'o2c-unapplied': ['Unapplied'],
  'o2c-bank': ['Match'],
  'o2c-done': ['Match'],
  'gl-balances': ['Inventory'],
  'gl-journals': ['Journal'],
  'gl-tb': ['Trial Balance'],
  'gl-age': ['Supplier Balance Aging'],
  'gl-done': ['Trial Balance'],
  'aud-trail': ['Audit'],
  'aud-91': ['A4 Paper'],
  'aud-92': ['packing slip'],
  'aud-lmn': ['LMN'],
  'aud-done': ['Case 9.1'],
};

async function screenText(page: import('@playwright/test').Page) {
  return page.evaluate(() => {
    const parts = ['[data-testid="lesson-content"]', 'header', '[data-testid="guide-bar"]', '[data-testid="search-screen-result"]']
      .map((sel) => document.querySelector(sel)?.textContent || '');
    const fields = [...document.querySelectorAll<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>(
      '[data-testid="lesson-content"] input, [data-testid="lesson-content"] textarea, [data-testid="lesson-content"] select',
    )].map((el) => el.value || '');
    return `${parts.join('\n')}\n${fields.join('\n')}`;
  });
}

test('every step’s screen agrees with the instruction', async ({ page }, info) => {
  test.setTimeout(180_000);
  await page.addInitScript(() => localStorage.clear());
  await signIn(page, 'student');
  for (const step of STEPS) {
    await goHash(page, `${step.route}|step=${step.id}`);
    await expect(page.getByTestId('step-title')).toHaveText(step.title);
    await page.evaluate(() => {
      window.dispatchEvent(new CustomEvent('fusion-test-toast', { detail: { type: 'info', title: 'Note', message: 'Placement check' } }));
    });
    await expect(page.getByTestId('app-toast')).toBeVisible();
    const covered = await page.evaluate(() => {
      const toast = document.querySelector('[data-testid="app-toast"]')?.getBoundingClientRect();
      if (!toast) return 'no toast';
      const hits = (sel: string) => {
        const box = document.querySelector(sel)?.getBoundingClientRect();
        if (!box || box.width < 2 || box.height < 2) return false;
        return toast.left < box.right - 1 && toast.right > box.left + 1 && toast.top < box.bottom - 1 && toast.bottom > box.top + 1;
      };
      const blocked = ['[data-testid="search-screen-result"]', '[data-testid="step-title"]', '[data-testid="step-plain"]', '[data-testid="assist-layer"]', '[data-coach="global-search"]'].filter(hits);
      return blocked.join(', ');
    });
    expect(covered, `${step.id} toast covers ${covered}`).toBe('');
    while ((await page.getByTestId('app-toast').count()) > 0) {
      await page.getByTestId('app-toast').getByRole('button', { name: 'Close' }).first().click();
    }
    if (step.coach.some((id) => id.startsWith('role-'))) {
      if ((await page.locator('[data-coach^="role-"]').count()) === 0) {
        await page.locator('[data-coach="user-menu"]').evaluate((el) => (el as HTMLElement).click());
      }
      await expect(page.locator('[data-coach^="role-"]').first()).toBeVisible();
    }
    if (step.id === 'ori-search') {
      const box = page.locator('[data-coach="global-search"]');
      await box.fill('Chair');
      const panel = page.getByTestId('search-screen-result');
      await expect(panel).toBeVisible();
      await expect(panel).toContainText('Office Chair');
      await expect(panel).toContainText('10 × ₹5,000');
      await expect(panel).toContainText('Sharma Traders');
      await expect(panel).toContainText('REQ-101');
      await expect(panel).toContainText('PO-201');
      await expect(panel).toContainText('24AABCA1234A1Z5');
      await expect(panel).not.toContainText('Printer');
      if (info.project.name === 'chromium') {
        await page.screenshot({ path: 'test-results/ori-search-chair-zoom1.png' });
        await page.evaluate(() => { document.documentElement.style.zoom = '0.5'; });
        await page.screenshot({ path: 'test-results/ori-search-chair-zoom0.5.png' });
        await page.evaluate(() => { document.documentElement.style.zoom = '1'; });
      }
      await box.fill('');
      continue;
    }
    const blob = await screenText(page);
    for (const word of ON_SCREEN[step.id] || []) {
      expect(blob, `${step.id} should show “${word}”`).toContain(word);
    }
    if (step.id === 'aud-91') expect(blob).not.toContain('Office Chair');
  }
  expect(Object.keys(ON_SCREEN)).toHaveLength(STEPS.length);
});

function contrastRatio(foreground: string, background: string) {
  const channel = (value: number) => {
    const v = value / 255;
    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  };
  const lum = (color: string) => {
    const parts = color.match(/[\d.]+/g)?.map(Number) || [0, 0, 0];
    return 0.2126 * channel(parts[0]) + 0.7152 * channel(parts[1]) + 0.0722 * channel(parts[2]);
  };
  const lighter = Math.max(lum(foreground), lum(background));
  const darker = Math.min(lum(foreground), lum(background));
  return (lighter + 0.05) / (darker + 0.05);
}

test('search text stays dark on white in dark and light themes', async ({ page }) => {
  await page.addInitScript(() => localStorage.clear());
  await signIn(page, 'student');
  const read = () => page.locator('[data-coach="global-search"]').evaluate((el) => {
    const box = getComputedStyle(el);
    const placeholder = getComputedStyle(el, '::placeholder');
    return { color: box.color, fill: (box as CSSStyleDeclaration & { webkitTextFillColor?: string }).webkitTextFillColor || '', bg: box.backgroundColor, placeholder: placeholder.color };
  });
  for (const theme of ['dark', 'light'] as const) {
    if (theme === 'light') {
      await page.getByTestId('settings-toggle').click();
      await page.getByTestId('theme-toggle').click();
      await page.getByTestId('settings-toggle').click();
    }
    const colors = await read();
    const ink = colors.fill && colors.fill !== 'rgba(0, 0, 0, 0)' ? colors.fill : colors.color;
    expect(contrastRatio(ink, colors.bg), `${theme} typed text`).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(colors.placeholder, colors.bg), `${theme} placeholder`).toBeGreaterThanOrEqual(4.5);
  }
});
