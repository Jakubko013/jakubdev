/* jakubdev.net — shared script
   cs/en (remembered), nav + mobile menu, reveals, price odometer, the player.js
   terminal, copy-to-clipboard, the contact form and, on the home page, the net scene. */

const root = document.documentElement;
const MAIL = 'kocvara@jakubdev.net';
const page = (document.querySelector('main') || root).dataset.page || 'home';
const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const finePointer = window.matchMedia('(hover: hover) and (pointer: fine)').matches;

// storage can be blocked (private mode, disabled site data) — never let it break the page
const store = {
  get(k) { try { return localStorage.getItem(k); } catch { return null; } },
  set(k, v) { try { localStorage.setItem(k, v); } catch { /* ignore */ } },
};

let lang = store.get('lang') === 'en' ? 'en' : 'cs';
let dictMod = null;
const loadDict = () => (dictMod ||= import('./i18n.js'));
// strings JS needs before the dictionary is loaded (Czech is what the HTML ships with)
const CS = { menu_open: 'Menu', menu_close: 'Zavřít', copy: 'Kopírovat', copied: 'Zkopírováno', copy_status: 'E-mail zkopírován do schránky.' };
let dict = null;
const t = (k) => (dict && dict[k]) || CS[k] || '';

/* ---------- nav + mobile menu ---------- */
const nav = document.querySelector('[data-nav]');
const toggle = document.querySelector('[data-menu-toggle]');
const menu = document.getElementById('menu');
const syncNav = () => nav && nav.toggleAttribute('data-scrolled', window.scrollY > 8 || (menu && !menu.hidden));
addEventListener('scroll', syncNav, { passive: true });
syncNav();

function setMenu(open) {
  if (!menu || !toggle) return;
  menu.hidden = !open;
  toggle.setAttribute('aria-expanded', String(open));
  toggle.querySelector('.nav__toggle-label').textContent = t(open ? 'menu_close' : 'menu_open');
  syncNav();
}
if (toggle && menu) {
  toggle.addEventListener('click', () => setMenu(menu.hidden));
  menu.addEventListener('click', (e) => { if (e.target.closest('a')) setMenu(false); });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !menu.hidden) { setMenu(false); toggle.focus(); }
  });
  window.matchMedia('(min-width: 861px)').addEventListener('change', (e) => { if (e.matches) setMenu(false); });
}

/* ---------- player.js terminal (about page) ---------- */
const term = document.getElementById('typeTarget');
let typingGen = 0;
const cursor = () => { const c = document.createElement('span'); c.className = 'cursor'; return c; };

async function startTyping() {
  if (!term) return;
  const gen = ++typingGen;
  const { CODE } = await loadDict();
  if (gen !== typingGen) return;
  const tokens = CODE[lang];
  term.textContent = '';
  if (reduceMotion) {
    tokens.forEach(([text, cls]) => {
      const s = document.createElement('span');
      if (cls) s.className = cls;
      s.textContent = text;
      term.appendChild(s);
    });
    term.appendChild(cursor());
    return;
  }
  let idx = 0;
  (function nextToken() {
    if (gen !== typingGen) return;
    if (idx >= tokens.length) { term.appendChild(cursor()); return; }
    const [text, cls] = tokens[idx];
    const span = document.createElement('span');
    if (cls) span.className = cls;
    term.appendChild(span);
    let i = 0;
    (function nextChar() {
      if (gen !== typingGen) return;
      if (i < text.length) {
        span.textContent += text[i++];
        setTimeout(nextChar, 12 + Math.random() * 18);
      } else {
        idx++;
        setTimeout(nextToken, 30);
      }
    })();
  })();
}

/* ---------- language ---------- */
const langBtn = document.getElementById('langToggle');

async function applyLang(l) {
  const { I18N } = await loadDict();
  lang = l;
  dict = I18N[l];
  root.lang = l;
  const title = dict['title_' + page];
  if (title) document.title = title;
  document.querySelectorAll('[data-i18n]').forEach((el) => {
    const v = dict[el.dataset.i18n];
    if (v !== undefined) el.innerHTML = v;
  });
  document.querySelectorAll('[data-i18n-aria]').forEach((el) => {
    const v = dict[el.dataset.i18nAria];
    if (v !== undefined) el.setAttribute('aria-label', v);
  });
  if (langBtn) {
    langBtn.textContent = l === 'cs' ? 'EN' : 'CZ';
    langBtn.setAttribute('aria-label', l === 'cs' ? 'Switch to English' : 'Přepnout do češtiny');
  }
  if (toggle && menu) toggle.querySelector('.nav__toggle-label').textContent = t(menu.hidden ? 'menu_open' : 'menu_close');
  // only restart the terminal if it has already been typed once; otherwise swap the static listing
  if (typingGen) startTyping();
  else if (term) {
    const { CODE } = await loadDict();
    term.textContent = '';
    CODE[l].forEach(([text, cls]) => { const sp = document.createElement('span'); if (cls) sp.className = cls; sp.textContent = text; term.appendChild(sp); });
  }
  document.dispatchEvent(new CustomEvent('langchange', { detail: { lang: l, dict } }));
}

if (lang !== 'cs') applyLang(lang);
else root.lang = 'cs';
if (langBtn) {
  langBtn.addEventListener('click', () => {
    const next = lang === 'cs' ? 'en' : 'cs';
    store.set('lang', next);
    applyLang(next);
  });
}

/* ---------- price odometer ---------- */
const odos = [...document.querySelectorAll('[data-odo]')];
odos.forEach((el) => {
  const plain = el.querySelector('.odo__plain');
  if (!plain) return;
  const vis = document.createElement('span');
  vis.className = 'odo__vis';
  vis.setAttribute('aria-hidden', 'true');
  let n = 0;
  for (const ch of el.dataset.odo) {
    if (ch === ' ') { const g = document.createElement('span'); g.className = 'odo__gap'; vis.append(g); continue; }
    const cell = document.createElement('span');
    cell.className = 'odo__d';
    const sizer = document.createElement('span');
    sizer.className = 'odo__sizer';
    sizer.textContent = ch;
    const strip = document.createElement('span');
    strip.className = 'odo__strip';
    for (let k = 0; k < 20; k++) { const d = document.createElement('span'); d.textContent = String(k % 10); strip.append(d); }
    strip.dataset.target = String(10 + Number(ch));
    strip.style.setProperty('--dd', `${n * 80}ms`);
    if (reduceMotion) strip.style.setProperty('--n', strip.dataset.target);
    cell.append(sizer, strip);
    vis.append(cell);
    n++;
  }
  plain.replaceWith(vis);
});
const spinOdo = (el) => el.querySelectorAll('.odo__strip').forEach((s) => s.style.setProperty('--n', s.dataset.target));

/* ---------- reveals (+ terminal start) ---------- */
if ('IntersectionObserver' in window && !reduceMotion) {
  document.querySelectorAll('.reveal').forEach((el) => {
    const sibs = [...el.parentElement.children].filter((c) => c.classList.contains('reveal'));
    el.style.setProperty('--rd', `${Math.min(sibs.indexOf(el), 4) * 90}ms`);
  });
  root.classList.add('reveal-ready');
  const io = new IntersectionObserver((entries) => {
    entries.forEach((en) => {
      if (!en.isIntersecting) return;
      en.target.classList.add('is-in');
      en.target.querySelectorAll('[data-odo]').forEach(spinOdo);
      io.unobserve(en.target);
    });
  }, { rootMargin: '0px 0px -10% 0px', threshold: 0 });
  document.querySelectorAll('.reveal, .steps-wrap').forEach((el) => io.observe(el));
} else {
  odos.forEach(spinOdo);
}
if (term) {
  if ('IntersectionObserver' in window) {
    const tio = new IntersectionObserver((entries) => {
      if (!entries.some((e) => e.isIntersecting)) return;
      tio.disconnect();
      if (!typingGen) startTyping();
    }, { threshold: 0.4 });
    tio.observe(term);
  } else startTyping();
}

/* ---------- pointer niceties: board glow, device tilt, net-strip light ---------- */
if (finePointer && !reduceMotion) {
  document.querySelectorAll('[data-glow]').forEach((el) => {
    el.addEventListener('pointermove', (e) => {
      const r = el.getBoundingClientRect();
      el.style.setProperty('--mx', `${e.clientX - r.left}px`);
      el.style.setProperty('--my', `${e.clientY - r.top}px`);
    });
  });
  document.querySelectorAll('[data-tilt]').forEach((el) => {
    const host = el.parentElement;
    host.addEventListener('pointermove', (e) => {
      const r = host.getBoundingClientRect();
      const x = (e.clientX - r.left) / r.width - 0.5;
      const y = (e.clientY - r.top) / r.height - 0.5;
      el.style.setProperty('--ry', `${(x * 7).toFixed(2)}deg`);
      el.style.setProperty('--rx', `${(-y * 6).toFixed(2)}deg`);
    });
    host.addEventListener('pointerleave', () => { el.style.removeProperty('--rx'); el.style.removeProperty('--ry'); });
  });
  document.querySelectorAll('[data-strip]').forEach((strip) => {
    const host = strip.parentElement;
    host.addEventListener('pointermove', (e) => {
      const r = strip.getBoundingClientRect();
      strip.style.setProperty('--sx', `${e.clientX - r.left}px`);
      strip.style.setProperty('--sy', `${e.clientY - r.top}px`);
      strip.classList.add('is-lit');
    });
    host.addEventListener('pointerleave', () => strip.classList.remove('is-lit'));
  });
}

/* ---------- copy e-mail ---------- */
document.querySelectorAll('[data-copy]').forEach((btn) => {
  const label = btn.querySelector('[data-copy-label]');
  const status = btn.closest('.container, .contact__copy')?.querySelector('[data-copy-status]');
  btn.addEventListener('click', async () => {
    const text = btn.dataset.copy;
    let ok = false;
    try { await navigator.clipboard.writeText(text); ok = true; } catch {
      const ta = document.createElement('textarea');
      ta.value = text; ta.setAttribute('readonly', ''); ta.style.position = 'fixed'; ta.style.opacity = '0';
      document.body.append(ta); ta.select();
      try { ok = document.execCommand('copy'); } catch { ok = false; }
      ta.remove();
    }
    if (!ok) { window.location.href = `mailto:${text}`; return; }
    btn.classList.add('is-done');
    if (label) label.textContent = t('copied');
    if (status) status.textContent = t('copy_status');
    clearTimeout(btn._t);
    btn._t = setTimeout(() => {
      btn.classList.remove('is-done');
      if (label) label.textContent = t('copy');
      if (status) status.textContent = '';
    }, 2200);
  });
});

/* ---------- contact form (Netlify Forms, mail fallback) ---------- */
// Spam protection is layered: Netlify checks the honeypot and runs its own
// spam filter on the server; the checks below stop simple bots before a
// request is even sent, without any third-party captcha or cookies.
const form = document.getElementById('contactForm');
if (form) {
  const status = document.getElementById('formStatus');
  const submit = form.querySelector('button[type="submit"]');
  const MIN_FILL_MS = 3000; // nobody types name, email and a message faster
  const MAX_LINKS = 2; // link-stuffed messages are almost always spam
  const shownAt = Date.now();

  const say = (cls, html) => {
    status.className = 'form-status' + (cls ? ' ' + cls : '');
    status.innerHTML = html;
  };

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const elapsed = Date.now() - shownAt;
    const { I18N } = await loadDict();
    const d = I18N[lang];
    const data = new FormData(form);
    const message = String(data.get('zprava') || '');

    // a filled honeypot means a bot: act as if it worked, send nothing
    if (String(data.get('bot-field') || '').trim()) {
      form.reset();
      say('ok', d.f_ok);
      return;
    }
    if (elapsed < MIN_FILL_MS) {
      say('err', d.f_fast);
      return;
    }
    if ((message.match(/https?:\/\/|www\./gi) || []).length > MAX_LINKS) {
      say('err', d.f_links);
      return;
    }

    submit.disabled = true;
    say('', d.f_sending);

    try {
      const res = await fetch('/', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams(data).toString(),
      });
      if (!res.ok) throw new Error('HTTP ' + res.status);
      form.reset();
      say('ok', d.f_ok);
    } catch (err) {
      // 404/405 here means Netlify has not registered the form (form detection off or no redeploy since)
      console.error('Contact form submit failed:', err);
      const body = message + '\n\n— ' + (data.get('jmeno') || '') + ' (' + (data.get('email') || '') + ')';
      say('err', d.f_err);
      const link = status.querySelector('a');
      if (link) link.href = 'mailto:' + MAIL + '?subject=' + encodeURIComponent(d.f_subject) + '&body=' + encodeURIComponent(body);
    } finally {
      submit.disabled = false;
    }
  });
}

/* ---------- the scene (home: net → court → rally) ---------- */
const sceneEl = document.querySelector('[data-scene]');
if (sceneEl && root.classList.contains('motion')) {
  import('./scene.js')
    .then(({ initScene }) => {
      if (!root.classList.contains('motion')) return;
      initScene(sceneEl);
      root.classList.add('scene-ok');
    })
    .catch(() => root.classList.remove('motion', 'scene-live'));
}
