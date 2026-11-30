export type CssBox = { left: number; top: number; right: number; bottom: number; width: number; height: number };

/**
 * How many viewport pixels one CSS pixel becomes for a position:fixed overlay.
 * CSS zoom on the page scales the overlay a second time, so a measurement from
 * getBoundingClientRect has to be divided by this before it is used as top/left.
 * Real browser zoom (Ctrl+minus) leaves this at 1: both the target and the overlay
 * are already in the same CSS-pixel space.
 */
export function fixedScale(): number {
  const probe = document.createElement('div');
  probe.style.cssText = 'position:fixed;left:0;top:0;width:100px;height:100px;margin:0;padding:0;border:0;pointer-events:none;visibility:hidden';
  document.body.appendChild(probe);
  const width = probe.getBoundingClientRect().width;
  probe.remove();
  if (!Number.isFinite(width) || width <= 0) return 1;
  return width / 100;
}

export function toCssBox(
  rect: { left: number; top: number; right: number; bottom: number; width: number; height: number },
  scale = fixedScale(),
): CssBox {
  return {
    left: rect.left / scale,
    top: rect.top / scale,
    right: rect.right / scale,
    bottom: rect.bottom / scale,
    width: rect.width / scale,
    height: rect.height / scale,
  };
}
