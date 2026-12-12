/**
 * Export the rendered tree as a standalone SVG or PNG.
 * The on-screen SVG is styled with CSS variables, so we copy computed styles onto a clone,
 * drop UI-only elements (hover buttons, focus rings) and reset the pan/zoom transform.
 */

const STYLE_PROPS = [
  'fill',
  'fill-opacity',
  'stroke',
  'stroke-width',
  'stroke-dasharray',
  'stroke-linecap',
  'opacity',
  'font-family',
  'font-size',
  'font-weight',
  'letter-spacing',
  'text-anchor',
  'dominant-baseline',
  'visibility',
  'display',
] as const;

export function buildStandaloneSvg(
  svg: SVGSVGElement,
  bounds: { x: number; y: number; width: number; height: number },
  padding = 40,
): string {
  const clone = svg.cloneNode(true) as SVGSVGElement;
  const srcEls = svg.querySelectorAll<SVGElement>('*');
  const dstEls = clone.querySelectorAll<SVGElement>('*');
  srcEls.forEach((src, i) => {
    const dst = dstEls[i];
    const cs = getComputedStyle(src);
    const style = STYLE_PROPS.map((p) => `${p}:${cs.getPropertyValue(p)}`).join(';');
    dst.setAttribute('style', style);
    dst.removeAttribute('class');
    dst.removeAttribute('tabindex');
  });
  clone.querySelectorAll('[data-export="skip"]').forEach((el) => el.remove());
  const viewport = clone.querySelector('[data-viewport]');
  viewport?.removeAttribute('transform');

  const x = bounds.x - padding;
  const y = bounds.y - padding;
  const w = bounds.width + padding * 2;
  const h = bounds.height + padding * 2;
  clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
  clone.setAttribute('xmlns:xlink', 'http://www.w3.org/1999/xlink');
  clone.setAttribute('viewBox', `${x} ${y} ${w} ${h}`);
  clone.setAttribute('width', String(Math.ceil(w)));
  clone.setAttribute('height', String(Math.ceil(h)));
  clone.removeAttribute('style');

  const bg = document.createElementNS('http://www.w3.org/2000/svg', 'rect');
  bg.setAttribute('x', String(x));
  bg.setAttribute('y', String(y));
  bg.setAttribute('width', String(w));
  bg.setAttribute('height', String(h));
  bg.setAttribute('fill', getComputedStyle(svg).getPropertyValue('--canvas').trim() || '#ffffff');
  clone.insertBefore(bg, clone.firstChild);

  return '<?xml version="1.0" encoding="UTF-8"?>\n' + new XMLSerializer().serializeToString(clone);
}

export function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

export function downloadText(text: string, filename: string, type: string) {
  downloadBlob(new Blob([text], { type }), filename);
}

export async function svgToPngBlob(svgText: string, scale = 2): Promise<Blob> {
  const url = URL.createObjectURL(new Blob([svgText], { type: 'image/svg+xml;charset=utf-8' }));
  try {
    const img = new Image();
    img.decoding = 'async';
    await new Promise<void>((resolve, reject) => {
      img.onload = () => resolve();
      img.onerror = () => reject(new Error('Could not render the tree image.'));
      img.src = url;
    });
    const maxSide = 16000;
    const s = Math.min(scale, maxSide / img.width, maxSide / img.height);
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(img.width * s);
    canvas.height = Math.round(img.height * s);
    const ctx = canvas.getContext('2d')!;
    ctx.scale(s, s);
    ctx.drawImage(img, 0, 0);
    return await new Promise<Blob>((resolve, reject) =>
      canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('PNG encoding failed.'))), 'image/png'),
    );
  } finally {
    URL.revokeObjectURL(url);
  }
}
