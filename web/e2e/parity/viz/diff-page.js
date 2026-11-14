// SPDX-License-Identifier: AGPL-3.0-only
// Injected into a blank page by the spec: decodes two PNGs (data URLs) onto canvases and counts the pixels that differ.
window.__diff = async (aUrl, bUrl, tolerance, region) => {
  const load = (u) =>
    new Promise((ok, no) => {
      const i = new Image();
      i.onload = () => ok(i);
      i.onerror = no;
      i.src = u;
    });
  const [a, b] = await Promise.all([load(aUrl), load(bUrl)]);
  const w = Math.max(a.width, b.width);
  const h = Math.max(a.height, b.height);
  const px = (img) => {
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    const x = c.getContext('2d', { willReadFrequently: true });
    x.drawImage(img, 0, 0);
    return x.getImageData(0, 0, w, h);
  };
  const da = px(a);
  const db = px(b);
  const out = document.createElement('canvas');
  out.width = w * 3;
  out.height = h;
  const ox = out.getContext('2d');
  const diff = ox.createImageData(w, h);
  // The background is the colour of the page corner; a pixel "has content" if either image differs from it there.
  const bg = [da.data[0], da.data[1], da.data[2]];
  let exact = 0;
  let over = 0;
  let content = 0;
  let maxDelta = 0;
  let inRegion = 0;
  for (let y = 0; y < h; y += 1) {
    for (let x = 0; x < w; x += 1) {
      const i = (y * w + x) * 4;
      let d = 0;
      let ca = 0;
      let cb = 0;
      for (let c = 0; c < 3; c += 1) {
        d = Math.max(d, Math.abs(da.data[i + c] - db.data[i + c]));
        ca = Math.max(ca, Math.abs(da.data[i + c] - bg[c]));
        cb = Math.max(cb, Math.abs(db.data[i + c] - bg[c]));
      }
      const inside =
        !region || (x >= region.x && x < region.x + region.w && y >= region.y && y < region.y + region.h);
      if (inside) inRegion += 1;
      if (ca > 2 || cb > 2) content += 1;
      if (d > 0 && inside) exact += 1;
      if (d > maxDelta) maxDelta = d;
      const bad = d > tolerance;
      if (bad && inside) over += 1;
      diff.data[i] = bad ? 255 : da.data[i] >> 2;
      diff.data[i + 1] = bad ? 40 : da.data[i + 1] >> 2;
      diff.data[i + 2] = bad ? 40 : da.data[i + 2] >> 2;
      diff.data[i + 3] = 255;
    }
  }
  ox.drawImage(a, 0, 0);
  ox.drawImage(b, w, 0);
  ox.putImageData(diff, w * 2, 0);
  return {
    width: w,
    height: h,
    area: inRegion,
    content,
    exact,
    over,
    maxDelta,
    sheet: out.toDataURL('image/png'),
  };
};
