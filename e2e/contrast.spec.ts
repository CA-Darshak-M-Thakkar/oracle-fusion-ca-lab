import fs from 'fs';
import { expect, test, type Page } from '@playwright/test';
import { STEPS } from '../src/guide/curriculum';
import { goHash, signIn } from './helpers';

type Hit = { text: string; ratio: number; need: number; fg: string; bg: string; where: string };

/** WCAG contrast of rendered text, including opacity and simple linear gradients. */
function scanContrast(): Hit[] {
  const parse = (input: string) => {
    const m = input.match(/rgba?\(([^)]+)\)/);
    if (!m) return null;
    const p = m[1].split(',').map((part) => parseFloat(part));
    return { r: p[0], g: p[1], b: p[2], a: p.length > 3 ? p[3] : 1 };
  };
  const channel = (value: number) => {
    const v = value / 255;
    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  };
  const lum = (c: { r: number; g: number; b: number }) => 0.2126 * channel(c.r) + 0.7152 * channel(c.g) + 0.0722 * channel(c.b);
  const ratioOf = (a: { r: number; g: number; b: number }, b: { r: number; g: number; b: number }) => {
    const lighter = Math.max(lum(a), lum(b));
    const darker = Math.min(lum(a), lum(b));
    return (lighter + 0.05) / (darker + 0.05);
  };
  const over = (
    fg: { r: number; g: number; b: number; a: number },
    bg: { r: number; g: number; b: number; a: number },
  ) => {
    const a = fg.a + bg.a * (1 - fg.a);
    const mix = (fc: number, bc: number) => (a === 0 ? 0 : (fc * fg.a + bc * bg.a * (1 - fg.a)) / a);
    return { r: mix(fg.r, bg.r), g: mix(fg.g, bg.g), b: mix(fg.b, bg.b), a };
  };
  const splitTop = (input: string) => {
    const parts: string[] = [];
    let depth = 0;
    let start = 0;
    for (let i = 0; i < input.length; i++) {
      const ch = input[i];
      if (ch === '(') depth += 1;
      else if (ch === ')') depth -= 1;
      else if (ch === ',' && depth === 0) {
        parts.push(input.slice(start, i).trim());
        start = i + 1;
      }
    }
    parts.push(input.slice(start).trim());
    return parts;
  };
  const gradientAt = (image: string, rect: DOMRect, x: number, y: number) => {
    if (!image.startsWith('linear-gradient(')) return null;
    const parts = splitTop(image.slice('linear-gradient('.length, -1));
    let angle = 180;
    let stops = parts;
    if (parts[0].endsWith('deg')) {
      angle = parseFloat(parts[0]);
      stops = parts.slice(1);
    } else if (parts[0].startsWith('to ')) {
      const map: Record<string, number> = { 'to bottom': 180, 'to top': 0, 'to right': 90, 'to left': 270 };
      angle = map[parts[0]] ?? 180;
      stops = parts.slice(1);
    }
    const parsed = stops
      .map((stop) => {
        const color = stop.match(/rgba?\([^)]+\)/);
        const pct = stop.match(/([\d.]+)%/);
        return color ? { color: parse(color[0]), at: pct ? parseFloat(pct[1]) / 100 : null } : null;
      })
      .filter((stop): stop is { color: { r: number; g: number; b: number; a: number }; at: number | null } => !!stop && !!stop.color);
    if (parsed.length < 2) return null;
    if (parsed[0].at == null) parsed[0].at = 0;
    if (parsed[parsed.length - 1].at == null) parsed[parsed.length - 1].at = 1;
    for (let i = 0; i < parsed.length; i++) {
      if (parsed[i].at != null) continue;
      let j = i;
      while (j < parsed.length && parsed[j].at == null) j += 1;
      const prev = parsed[i - 1].at ?? 0;
      const next = parsed[j].at ?? 1;
      for (let k = i; k < j; k++) parsed[k].at = prev + ((next - prev) * (k - (i - 1))) / (j - (i - 1));
      i = j;
    }
    const height = rect.height || 1;
    const width = rect.width || 1;
    let t = 0.5;
    if (angle === 180) t = (y - rect.top) / height;
    else if (angle === 0) t = 1 - (y - rect.top) / height;
    else if (angle === 90) t = (x - rect.left) / width;
    else if (angle === 270) t = 1 - (x - rect.left) / width;
    t = Math.min(1, Math.max(0, t));
    let a = parsed[0];
    let b = parsed[parsed.length - 1];
    for (let i = 0; i < parsed.length - 1; i++) {
      if (t >= (parsed[i].at ?? 0) && t <= (parsed[i + 1].at ?? 1)) {
        a = parsed[i];
        b = parsed[i + 1];
        break;
      }
    }
    const span = (b.at ?? 1) - (a.at ?? 0) || 1;
    const u = (t - (a.at ?? 0)) / span;
    return {
      r: a.color.r + (b.color.r - a.color.r) * u,
      g: a.color.g + (b.color.g - a.color.g) * u,
      b: a.color.b + (b.color.b - a.color.b) * u,
      a: a.color.a + (b.color.a - a.color.a) * u,
    };
  };
  const hidden = (el: Element) => {
    let node: Element | null = el;
    while (node) {
      const cs = getComputedStyle(node);
      if (cs.display === 'none' || cs.visibility === 'hidden' || Number(cs.opacity) === 0) return true;
      if (node.hasAttribute('hidden') || node.getAttribute('aria-hidden') === 'true') return true;
      node = node.parentElement;
    }
    return false;
  };
  const disabled = (el: Element) => !!el.closest(':disabled, [aria-disabled="true"]');
  const whereOf = (el: Element) => {
    const id = el.getAttribute('data-testid') || el.getAttribute('data-coach') || '';
    const cls = typeof (el as HTMLElement).className === 'string' ? (el as HTMLElement).className.split(/\s+/).slice(0, 4).join('.') : '';
    return `${el.tagName.toLowerCase()}${id ? `[${id}]` : ''}${cls ? `.${cls}` : ''}`;
  };
  const backgroundAt = (el: Element, x: number, y: number) => {
    const chain: Element[] = [];
    let node: Element | null = el;
    while (node) {
      chain.push(node);
      node = node.parentElement;
    }
    let acc = { r: 11, g: 17, b: 32, a: 1 };
    for (const layer of chain.reverse()) {
      const cs = getComputedStyle(layer);
      const bg = parse(cs.backgroundColor);
      if (bg && bg.a > 0) acc = over(bg, acc);
      const image = cs.backgroundImage;
      if (image && image !== 'none') {
        const painted = gradientAt(image, layer.getBoundingClientRect(), x, y);
        if (painted && painted.a > 0) acc = over(painted, acc);
      }
    }
    return acc;
  };
  const check = (el: Element, text: string, color: string, x: number, y: number, size: number, weight: number) => {
    const fg = parse(color);
    if (!fg) return;
    let alpha = fg.a;
    let node: Element | null = el;
    while (node) {
      alpha *= Number(getComputedStyle(node).opacity || '1');
      node = node.parentElement;
    }
    const bg = backgroundAt(el, x, y);
    const ink = over({ ...fg, a: alpha }, bg);
    const need = size >= 24 || (size >= 18.66 && weight >= 700) ? 3 : 4.5;
    const ratio = ratioOf(ink, bg);
    if (ratio + 0.02 < need) {
      hits.push({
        text: text.replace(/\s+/g, ' ').slice(0, 80),
        ratio: Math.round(ratio * 100) / 100,
        need,
        fg: color,
        bg: `rgb(${Math.round(bg.r)}, ${Math.round(bg.g)}, ${Math.round(bg.b)})`,
        where: whereOf(el),
      });
    }
  };
  const hits: Hit[] = [];
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  let node = walker.nextNode();
  while (node) {
    const text = node.textContent || '';
    const el = node.parentElement;
    if (el && text.trim() && !hidden(el) && !disabled(el) && el.tagName !== 'OPTION' && el.tagName !== 'SCRIPT') {
      const range = document.createRange();
      range.selectNodeContents(node);
      const rects = [...range.getClientRects()].slice(0, 3);
      const cs = getComputedStyle(el);
      const size = parseFloat(cs.fontSize) || 16;
      const weight = parseInt(cs.fontWeight, 10) || 400;
      for (const rect of rects) {
        if (rect.width < 2 || rect.height < 2) continue;
        check(el, text.trim(), cs.color, rect.left + Math.min(6, rect.width / 2), rect.top + rect.height / 2, size, weight);
      }
    }
    node = walker.nextNode();
  }
  document.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>('input, textarea').forEach((el) => {
    if (!el.placeholder || hidden(el) || disabled(el)) return;
    const rect = el.getBoundingClientRect();
    if (rect.width < 2 || rect.height < 2) return;
    const ph = getComputedStyle(el, '::placeholder');
    const fill = (ph as CSSStyleDeclaration & { webkitTextFillColor?: string }).webkitTextFillColor;
    check(el, el.placeholder, fill && fill !== 'rgba(0, 0, 0, 0)' ? fill : ph.color, rect.left + 12, rect.top + rect.height / 2, parseFloat(ph.fontSize) || 16, parseInt(ph.fontWeight, 10) || 400);
  });
  return hits;
}

async function setTheme(page: Page, theme: 'dark' | 'light') {
  const dark = await page.evaluate(() => document.documentElement.classList.contains('dark-theme'));
  if ((theme === 'dark') === dark) return;
  await page.getByTestId('settings-toggle').click();
  await page.getByTestId('theme-toggle').click();
  await page.getByTestId('settings-toggle').click();
}

test('visible text meets 4.5:1 on every step in dark and light', async ({ page }, info) => {
  test.setTimeout(300_000);
  await page.addInitScript(() => localStorage.clear());
  await signIn(page, 'student');
  const failures: string[] = [];
  for (const theme of ['dark', 'light'] as const) {
    await setTheme(page, theme);
    for (const step of STEPS) {
      await goHash(page, `${step.route}|step=${step.id}`);
      await expect(page.getByTestId('step-title')).toHaveText(step.title);
      if (step.id === 'ori-search') {
        const box = page.locator('[data-coach="global-search"]');
        await box.fill('Chair');
        await expect(page.getByTestId('search-screen-result')).toBeVisible();
        if (theme === 'dark' && info.project.name === 'chromium') {
          while ((await page.getByTestId('app-toast').count()) > 0) {
            await page.getByTestId('app-toast').getByRole('button', { name: 'Close' }).first().click();
          }
          await page.screenshot({ path: 'test-results/ori-search-chair-zoom1.png' });
        }
      }
      const hits = await page.evaluate(scanContrast);
      for (const hit of hits) {
        failures.push(`${theme} ${step.id} ${hit.ratio}:1 (need ${hit.need}) “${hit.text}” ${hit.fg} on ${hit.bg} @ ${hit.where}`);
      }
      if (step.id === 'ori-search') await page.locator('[data-coach="global-search"]').fill('');
    }
  }
  const unique = [...new Set(failures)];
  fs.mkdirSync('test-results', { recursive: true });
  fs.writeFileSync('test-results/contrast-failures.txt', unique.join('\n'));
  const brief = [...new Set(unique.map((line) => line.replace(/^(dark|light) [\w-]+ /, '$1 ')))];
  expect(brief, brief.join('\n')).toEqual([]);
});
