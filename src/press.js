// Press kit page: bio tabs and copy, rider printing, photo zip.
{
  // Press bio: short/long tabs, word count, copy.
  const tabs = [...document.querySelectorAll('#bio [role=tab]')];
  const meta = document.querySelector('#bio .meta');
  const current = () => document.getElementById(tabs.find((t) => t.ariaSelected === 'true').getAttribute('aria-controls'));
  const count = () => {
    const words = current().innerText.trim().split(/\s+/).length;
    meta.textContent = `${words} words`;
  };
  for (const t of tabs) t.addEventListener('click', () => {
    for (const u of tabs) {
      u.setAttribute('aria-selected', String(u === t));
      document.getElementById(u.getAttribute('aria-controls')).hidden = u !== t;
    }
    count();
  });
  count();
  const flash = (b, text) => {
    const was = b.textContent; b.textContent = text; b.dataset.done = '';
    setTimeout(() => { b.textContent = was; delete b.dataset.done; }, 1600);
  };
  document.querySelector('[data-copy]').addEventListener('click', async (e) => {
    const text = [...current().querySelectorAll('p')].map((p) => p.innerText.trim()).join('\n\n');
    try { await navigator.clipboard.writeText(text); flash(e.currentTarget, 'Copied'); }
    catch { flash(e.currentTarget, 'Select and copy instead'); }
  });

  // Rider: print just the rider (save as PDF from the print dialog).
  document.querySelector('[data-print]').addEventListener('click', () => {
    document.body.classList.add('print-rider');
    addEventListener('afterprint', () => document.body.classList.remove('print-rider'), { once: true });
    print();
  });

  // Photos: zip every full-size photo in the browser. JPEGs don't compress further,
  // so the zip just stores them (no library needed).
  const crcTable = Array.from({ length: 256 }, (_, n) => {
    for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1;
    return n >>> 0;
  });
  const crc32 = (buf) => {
    let c = ~0;
    for (const b of buf) c = crcTable[(c ^ b) & 255] ^ (c >>> 8);
    return ~c >>> 0;
  };
  function zip(files) {
    const enc = new TextEncoder(), parts = [], central = [];
    let offset = 0;
    for (const { name, data } of files) {
      const n = enc.encode(name), crc = crc32(data);
      const head = (sig, extra) => {
        const h = new DataView(new ArrayBuffer(extra ? 46 : 30));
        let i = 0; const u32 = (v) => { h.setUint32(i, v, true); i += 4; }, u16 = (v) => { h.setUint16(i, v, true); i += 2; };
        u32(sig); if (extra) u16(20); u16(20); u16(0x0800); u16(0); u16(0); u16(0x21);
        u32(crc); u32(data.length); u32(data.length); u16(n.length); u16(0);
        if (extra) { u16(0); u16(0); u16(0); u32(0); u32(offset); }
        return new Uint8Array(h.buffer);
      };
      const local = head(0x04034b50, false);
      parts.push(local, n, data);
      central.push(head(0x02014b50, true), n);
      offset += local.length + n.length + data.length;
    }
    const size = central.reduce((s, p) => s + p.length, 0);
    const end = new DataView(new ArrayBuffer(22));
    end.setUint32(0, 0x06054b50, true); end.setUint16(8, files.length, true); end.setUint16(10, files.length, true);
    end.setUint32(12, size, true); end.setUint32(16, offset, true);
    return new Blob([...parts, ...central, end], { type: 'application/zip' });
  }
  document.querySelector('[data-zip]').addEventListener('click', async (e) => {
    const b = e.currentTarget;
    b.disabled = true; b.textContent = 'Zipping…';
    try {
      const links = [...document.querySelectorAll('.photos a')];
      const files = await Promise.all(links.map(async (a) => ({
        name: a.getAttribute('href').split('/').pop(),
        data: new Uint8Array(await (await fetch(a.href)).arrayBuffer()),
      })));
      const url = URL.createObjectURL(zip(files));
      Object.assign(document.createElement('a'), { href: url, download: 'postbag-press-photos.zip' }).click();
      setTimeout(() => URL.revokeObjectURL(url), 10000);
      b.disabled = false; b.textContent = 'Download all (.zip)'; flash(b, 'Downloaded');
    } catch {
      b.disabled = false; b.textContent = 'Download all (.zip)';
    }
  });
  document.getElementById('y').textContent = new Date().getFullYear();
}
