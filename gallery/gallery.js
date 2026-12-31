// Gallery renderer: loads gallery.json, renders grid, opens PhotoSwipe lightbox
import PhotoSwipe from 'https://cdn.jsdelivr.net/npm/photoswipe@5.4.4/dist/photoswipe.esm.min.js';

(function(){
  const grid = document.getElementById('galleryGrid');
  if (!grid) return;

  const getLang = () => localStorage.getItem('language') || ((navigator.language || '').startsWith('zh') ? 'zh-HK' : 'en');

  const t = (key, fallback, lang) => {
    const table = typeof translations !== 'undefined' ? translations[lang || getLang()] : null;
    return (table && table[key]) || fallback || key;
  };

  const imgPath = item => 'gallery/' + String(item.src).replace(/^gallery\//, '');

  // Alt text follows the page language, not the Chinese-only alt in gallery.json.
  const labelOf = (item, lang) => item.caption?.[lang] || item.caption?.en || item.alt || '';

  // Format date for display (accepts string or Date). Localized: zh -> "YYYY年M月D日", otherwise "DD Mon YYYY"
  function formatDisplayDate(raw, lang) {
    if (!raw) return '';
    if (!lang) lang = getLang();
    let d = null;
    if (raw instanceof Date && !isNaN(raw)) d = raw;
    else if (typeof raw === 'string') {
      // EXIF can be like "YYYY:MM:DD HH:MM:SS"
      const exifMatch = raw.match(/^(\d{4}):(\d{2}):(\d{2})/);
      if (exifMatch) {
        d = new Date(Number(exifMatch[1]), Number(exifMatch[2]) - 1, Number(exifMatch[3]));
      } else {
        const normalized = raw.replace(/\./g,'-').replace(/\//g,'-').replace(/\s+/,'T');
        const parsed = new Date(normalized);
        if (!isNaN(parsed)) d = parsed;
        else {
          const ymd = raw.match(/(\d{4})\D?(\d{2})\D?(\d{2})/);
          if (ymd) d = new Date(Number(ymd[1]), Number(ymd[2]) - 1, Number(ymd[3]));
        }
      }
    }
    if (!d || isNaN(d)) return (typeof raw === 'string') ? raw : '';
    const yyyy = d.getFullYear();
    const m = d.getMonth() + 1;
    const dd = d.getDate();
    if (lang && lang.startsWith('zh')) {
      return `${yyyy}年${m}月${dd}日`;
    } else {
      const monthNames = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
      return `${dd} ${monthNames[d.getMonth()]} ${yyyy}`;
    }
  }

  // exifr is only needed when a slide has no JSON date — load on demand.
  let exifrPromise = null;
  function loadExifr() {
    if (!exifrPromise) {
      exifrPromise = new Promise((resolve, reject) => {
        if (window.exifr) return resolve(window.exifr);
        const s = document.createElement('script');
        s.src = 'https://cdn.jsdelivr.net/npm/exifr/dist/full.umd.js?v=1';
        s.onload = () => resolve(window.exifr);
        s.onerror = () => reject(new Error('exifr failed to load'));
        document.head.appendChild(s);
      });
    }
    return exifrPromise;
  }

  // Resolve a display date for an item: JSON date first, EXIF as fallback.
  // Result is cached on the slide data object (_exifDate: undefined=unchecked, null=none, Date|string=found).
  async function resolveDate(slide) {
    const item = slide._item;
    if (item.date && item.date.trim()) return item.date;
    if (slide._exifDate !== undefined) return slide._exifDate;
    slide._exifDate = null;
    try {
      const exifr = await loadExifr();
      if (exifr && typeof exifr.parse === 'function') {
        const resp = await fetch(slide.src);
        const buf = await resp.arrayBuffer();
        const exif = await exifr.parse(buf).catch(() => null);
        if (exif && exif.DateTimeOriginal) {
          const d = new Date(exif.DateTimeOriginal);
          if (!isNaN(d)) slide._exifDate = d;
        }
      }
    } catch {}
    return slide._exifDate;
  }

  let galleryItems = [];
  let thumbImgs = [];
  let slidesPromise = null;

  function renderGrid(items){
    galleryItems = items;
    slidesPromise = null; // captions depend on language; rebuild slide data on next open
    const lang = getLang();
    grid.innerHTML = '';
    thumbImgs = [];
    items.forEach((item) => {
      const fig = document.createElement('figure');
      fig.className = 'gallery-item';
      fig.tabIndex = 0;
      fig.setAttribute('role', 'button');
      fig.setAttribute('aria-label', t('gallery_open', 'Open image', lang));

      const img = document.createElement('img');
      img.loading = 'lazy';
      img.decoding = 'async';
      img.src = imgPath(item);
      img.alt = labelOf(item, lang);

      const title = item.caption?.[lang] || item.caption?.en || '';

      const meta = document.createElement('figcaption');
      meta.className = 'gallery-meta';

      const cap = document.createElement('span');
      cap.className = 'gallery-caption';
      cap.textContent = title;
      meta.appendChild(cap);

      if (item.date && item.date.trim()) {
        const dateElement = document.createElement('span');
        dateElement.className = 'gallery-date';
        dateElement.textContent = formatDisplayDate(item.date, lang);
        meta.appendChild(dateElement);
      }

      fig.appendChild(img);
      fig.appendChild(meta);
      grid.appendChild(fig);
      thumbImgs.push(img);

      const open = () => openAt(galleryItems.indexOf(item));
      fig.addEventListener('click', open);
      fig.addEventListener('keypress', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); open(); } });
    });
  }

  function dimsOf(img){
    if (img.naturalWidth) {
      return Promise.resolve({ width: img.naturalWidth, height: img.naturalHeight });
    }
    return img.decode()
      .then(() => ({ width: img.naturalWidth, height: img.naturalHeight }))
      .catch(() => ({ width: 1200, height: 1500 }));
  }

  // PhotoSwipe needs intrinsic dimensions for every slide up front.
  // The grid thumbnails are the same files, so decode() is cheap.
  function buildSlides() {
    if (!slidesPromise) {
      slidesPromise = Promise.all(galleryItems.map(async (item, i) => {
        const d = await dimsOf(thumbImgs[i]);
        return {
          src: imgPath(item),
          width: d.width,
          height: d.height,
          alt: labelOf(item, getLang()),
          element: thumbImgs[i],
          _item: item,
        };
      }));
    }
    return slidesPromise;
  }

  let captionRefs = null;

  function updateCaption(pswp) {
    if (!captionRefs) return;
    const data = (pswp.currSlide && pswp.currSlide.data) || pswp.getItemData(pswp.currIndex);
    const item = data && data._item;
    if (!item) return;
    const lang = getLang();
    const title = item.caption?.[lang] || item.caption?.en || '';

    captionRefs.title.textContent = title;

    const showMeta = (dateRaw) => {
      const parts = [];
      const dateText = dateRaw ? formatDisplayDate(dateRaw, lang) : '';
      if (dateText) parts.push(dateText);
      if (item.camera) parts.push(item.camera);
      captionRefs.meta.textContent = parts.join('  ·  ');
      captionRefs.meta.style.display = parts.length ? '' : 'none';
    };

    captionRefs.meta.textContent = t('exif_loading', 'Loading…', lang);
    captionRefs.meta.style.display = '';

    if (item.date && item.date.trim()) {
      showMeta(item.date);
    } else {
      resolveDate(data).then(showMeta);
    }
  }

  let activePswp = null;
  let closedByPopstate = false;

  // Browser/gesture back should dismiss the lightbox, not leave the page.
  window.addEventListener('popstate', () => {
    if (activePswp) {
      closedByPopstate = true;
      activePswp.close();
    }
  });

  async function openAt(index) {
    if (activePswp) return;
    const dataSource = await buildSlides();
    const pswp = new PhotoSwipe({
      dataSource,
      index,
      mainClass: 'pswp--mmw',
      wheelToZoom: true,
      imageClickAction: 'zoom-or-close',
      bgClickAction: 'close',
    });

    pswp.on('uiRegister', () => {
      pswp.ui.registerElement({
        name: 'caption',
        order: 10,
        isButton: false,
        appendTo: 'wrapper',
        html: '<div class="pswp-caption"><div class="pswp-caption-title"></div><div class="pswp-caption-meta"></div></div>',
        onInit: (el) => {
          captionRefs = {
            root: el,
            title: el.querySelector('.pswp-caption-title'),
            meta: el.querySelector('.pswp-caption-meta'),
          };
        },
      });
    });
    pswp.on('change', () => updateCaption(pswp));

    // Keep the corner radius visually constant (~12px) regardless of zoom level.
    // Runs every frame so it also tracks the open/close and swipe transitions,
    // which don't dispatch zoomPanUpdate.
    const syncRadius = () => {
      // Measure the current slide's image — during the close animation only
      // currSlide's zoom-wrap shrinks, so other slides would give a wrong scale.
      const slide = pswp.currSlide;
      const img = slide && slide.container && slide.container.querySelector('.pswp__img');
      if (!img || !img.offsetWidth) return;
      const scale = img.getBoundingClientRect().width / img.offsetWidth || 1;
      // Skip frames where PhotoSwipe is mid-resize and the measurement is garbage —
      // otherwise the radius flashes to ~0 (square corners) for a frame or two.
      if (!isFinite(scale) || scale < 0.05 || scale > 20) return;
      pswp.element.style.setProperty('--pswp-rad', `${12 / scale}px`);
    };
    let rafId = 0;
    const tick = () => {
      // Keep tracking through the closing animation — pswp.isOpen flips false
      // at close start, but the radius must keep updating until the element
      // is removed from the DOM or the corners shrink with the image.
      if (!pswp.element || !pswp.element.isConnected) { rafId = 0; return; }
      syncRadius();
      rafId = requestAnimationFrame(tick);
    };
    pswp.on('afterInit', () => { rafId = requestAnimationFrame(tick); });
    pswp.on('destroy', () => {
      cancelAnimationFrame(rafId);
      activePswp = null;
      // Closed via UI (X / ESC / backdrop): drop the history entry we pushed
      // so the next Back press leaves the page normally.
      if (!closedByPopstate) history.back();
      closedByPopstate = false;
    });

    activePswp = pswp;
    history.pushState({ galleryLightbox: true }, '');

    pswp.init();
    updateCaption(pswp);
  }

  // Fetch gallery data
  fetch('gallery/gallery.json', { cache: 'no-store' })
    .then(r => r.json())
    .then(items => {
      renderGrid(items);
      const openParam = new URLSearchParams(location.search).get('open');
      if (openParam !== null) openAt(Math.min(Math.max(parseInt(openParam, 10) || 0, 0), items.length - 1));
    })
    .catch(err => {
      console.error('Failed to load gallery.json', err);
      grid.innerHTML = '<div style="opacity:.7">Cannot load gallery.</div>';
    });

  // Re-render captions when language changes (called by index.html switchLanguage)
  window.setLanguage = function() {
    if (galleryItems.length) renderGrid(galleryItems);
  };
})();
