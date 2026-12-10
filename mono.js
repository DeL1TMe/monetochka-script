(function () {
  'use strict';

  const SCRIPT_BUILD = 'v3.13-ios-banner';
  const RAW_URL = 'https://raw.githubusercontent.com/DeL1TMe/monetochka-script/refs/heads/main/mono.js';

  const host = location.hostname || '';
  const isGameHost = host.endsWith('candygrill.com');
  const isVkHost =
    host === 'vk.com' ||
    host.endsWith('.vk.com') ||
    host === 'm.vk.ru' ||
    host.endsWith('.vk.ru') ||
    host === 'vk.ru';

  if (!isGameHost && !isVkHost) return;
  if (window.__monoInjected) return;
  window.__monoInjected = true;

  const WIDGET_ID = 'mono-tweaks';
  const MAX_MULT = 25;
  const TARGET_AD_RATE = 16;
  const K = {
    pref: 'mono_pref_bet',
    autoVillage: 'mono_auto_village',
    hideSpinLimit: 'mono_hide_spin_limit',
    skipAds: 'mono_skip_ads',
  };

  const ls = {
    get(k) {
      try { return localStorage.getItem(k); } catch (e) { return null; }
    },
    set(k, v) {
      try { localStorage.setItem(k, v); } catch (e) {}
    },
  };
  const isOn = (k) => ls.get(k) === '1';
  const toggle = (k) => ls.set(k, isOn(k) ? '0' : '1');

  const getPref = () => {
    const n = Number(ls.get(K.pref));
    return Number.isFinite(n) && n > 0 ? n : 0;
  };

  function setPref(v) {
    const num = Number(v);
    if (!Number.isFinite(num) || num <= 0) return;
    if (num !== getPref()) ls.set(K.pref, String(num));
    render();
  }

  let lastSlot = null;
  let slotReadyAt = 0;
  let setMult = null;
  let applying = false;

  function applyNow() {
    const p = getPref();
    if (p > 0 && lastSlot && setMult && !applying) {
      applying = true;
      try {
        setMult.call(lastSlot, p);
      } finally {
        setTimeout(() => { applying = false; }, 120);
      }
    }
  }

  // ---------- Автопрокачка деревни ----------
  let villageBusy = false;

  function pickBuilding(user) {
    const items = user.player.village.items;
    let best = -1;
    for (let i = 0; i < items.length; i++) {
      if (user.canUpgradeBuilding(i) && (best < 0 || items[i].costStage < items[best].costStage)) best = i;
    }
    return best;
  }

  async function villageTick() {
    if (!isGameHost) return;
    if (villageBusy || !isOn(K.autoVillage)) return;
    if (!slotReadyAt || Date.now() - slotReadyAt < 5000) return;
    let user;
    try {
      user = window.__require('AccessUser').user();
    } catch (e) {
      return;
    }
    if (!user || !user.player || !user.player.village || !user.player.village.items) return;

    const idx = pickBuilding(user);
    if (idx < 0) return;

    villageBusy = true;
    try {
      const stages = user.player.village.items[idx].getUpStages(user.player.coins);
      await user.villageUpgradeBuilding(idx, stages);
    } catch (e) {
    } finally {
      setTimeout(() => { villageBusy = false; }, 1500);
    }
  }

  setInterval(villageTick, 2000);

  // ---------- Скрытие лимита энергии ----------
  function refreshSpinLabel() {
    if (lastSlot && lastSlot.applySpinValue && lastSlot._spinValue !== undefined) {
      lastSlot.applySpinValue(lastSlot._spinValue);
    }
  }

  // ---------- Пропуск рекламы и баннеров ----------
  let lastCloseAt = 0;
  let lastContinueAt = 0;

  function isVisibleEl(el) {
    if (!el) return false;
    const st = getComputedStyle(el);
    if (st.display === 'none' || st.visibility === 'hidden' || Number(st.opacity) === 0) return false;
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0;
  }

  function isTimerDone(el) {
    if (!el) return true;
    if (!isVisibleEl(el)) return true;
    const digits = (el.textContent || '').replace(/[^0-9]/g, '');
    return !digits || Number(digits) === 0;
  }

  function fireCloseClick(el) {
    if (!el) return;
    try {
      el.focus({ preventScroll: true });
    } catch (e) {}

    const rect = el.getBoundingClientRect();
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;

    const events = [
      ['pointerdown', typeof PointerEvent === 'function' ? PointerEvent : MouseEvent],
      ['mousedown', MouseEvent],
      ['mouseup', MouseEvent],
      ['click', MouseEvent],
    ];

    for (const [type, Ctor] of events) {
      try {
        const ev = new Ctor(type, {
          bubbles: true,
          cancelable: true,
          view: window,
          clientX: cx,
          clientY: cy,
        });
        el.dispatchEvent(ev);
      } catch (e) {
        if (type === 'click' && typeof el.click === 'function') {
          el.click();
        }
      }
    }
  }

  function findActiveVideo(banner) {
    const scope = banner || document;
    const videos = [...scope.querySelectorAll('video')];
    return videos.find(v => {
      if (!isVisibleEl(v)) return false;
      return v.currentTime > 0 || !v.paused || v.readyState > 0;
    }) || videos.find(isVisibleEl) || null;
  }

  function findOverlayBannerCloseButton() {
    // Ищем крестик баннера (например, в правом верхнем углу модального окна/баннера),
    // не затрагивая верхнюю панель самого мини-приложения (y < 95)
    const nodes = [...document.querySelectorAll('button, [role="button"], a, div, span, svg')];
    const candidates = [];

    for (const el of nodes) {
      if (!el || el.disabled) continue;
      if (el.id === WIDGET_ID || el.closest('#' + WIDGET_ID)) continue;
      if (!isVisibleEl(el)) continue;

      const r = el.getBoundingClientRect();
      if (r.top < 95 || r.top > window.innerHeight * 0.55) continue;
      if (r.width < 14 || r.width > 72 || r.height < 14 || r.height > 72) continue;
      if (r.left < window.innerWidth * 0.65) continue;

      const txt = (el.textContent || '').trim();
      const cls = String(el.className || '');
      const aria = String(el.getAttribute('aria-label') || '');
      const looksLikeClose =
        txt === 'x' ||
        txt === 'X' ||
        txt === '×' ||
        txt === '✕' ||
        txt === '✖' ||
        /close|dismiss|cancel/i.test(cls) ||
        /закрыт|close/i.test(aria) ||
        (txt === '' && el.querySelector('path, line, polyline, circle'));

      if (looksLikeClose) {
        candidates.push({ el, r });
      }
    }

    if (!candidates.length) return null;

    // Предпочитаем самый верхний и правый элемент в зоне баннера
    candidates.sort((a, b) => (a.r.top - b.r.top) || (b.r.right - a.r.right));
    return candidates[0].el;
  }

  function findCloseButton(banner) {
    const scope = banner || document;
    const directCandidates = [
      document.getElementById('cpClose'),
      scope.querySelector('#cpClose'),
      scope.querySelector('[aria-label*="закрыт" i], [aria-label*="close" i], [data-testid*="close" i]'),
    ];

    for (const el of directCandidates) {
      if (!el || el.disabled) continue;
      if (el.id === WIDGET_ID || el.closest('#' + WIDGET_ID)) continue;
      if (isVisibleEl(el)) return el;
    }

    const overlayBtn = findOverlayBannerCloseButton();
    if (overlayBtn) return overlayBtn;

    const hasAdLabel = [...document.querySelectorAll('span, div, button, a')].some(node => {
      if (!isVisibleEl(node)) return false;
      const txt = (node.textContent || '').trim();
      return /^реклама$/i.test(txt) || /^ad$/i.test(txt);
    });

    if (hasAdLabel) {
      const topButtons = [...document.querySelectorAll('button, [role="button"], svg, div, span')].filter(el => {
        if (!el || el.disabled || el.closest('#' + WIDGET_ID)) return false;
        if (!isVisibleEl(el)) return false;
        const r = el.getBoundingClientRect();
        if (r.top < 95 || r.top > window.innerHeight * 0.25 || r.width > 80 || r.height > 80 || r.width < 12 || r.height < 12) {
          return false;
        }
        const txt = (el.textContent || '').trim();
        return txt === '×' || txt === '✕' || txt === '✖' || txt === '' || /close/i.test(el.className || '');
      });

      topButtons.sort((a, b) => {
        const ra = a.getBoundingClientRect();
        const rb = b.getBoundingClientRect();
        return (rb.right - ra.right) || (ra.top - rb.top);
      });
      if (topButtons[0]) return topButtons[0];
    }

    return null;
  }

  function skipAdsTick() {
    if (!isOn(K.skipAds)) return;
    const banner = document.getElementById('html-banner-view');

    const askWnd = document.getElementById('cpWnd');
    if (askWnd && isVisibleEl(askWnd)) {
      const now = Date.now();
      const btns = [...askWnd.querySelectorAll('button, [role="button"]')];
      const contBtn = btns.find(b => /продолж|resume|continue/i.test(b.textContent || '')) || btns[0];
      if (contBtn && now - lastContinueAt > 800) {
        lastContinueAt = now;
        fireCloseClick(contBtn);
      }
      return;
    }

    const video = findActiveVideo(banner);
    if (video) {
      video.muted = true;
      try {
        if (!video.paused && video.playbackRate !== TARGET_AD_RATE) {
          video.playbackRate = TARGET_AD_RATE;
        }
      } catch (e) {}

      const videoDone =
        video.ended ||
        (Number.isFinite(video.duration) && video.duration > 0 && video.currentTime >= video.duration - 0.15);
      if (!videoDone) return;
    }

    const timerEl =
      document.getElementById('cpCloseTimer') ||
      (banner && banner.querySelector('[id*="timer" i], [class*="timer" i]'));
    if (!isTimerDone(timerEl)) return;

    const closeBtn = findCloseButton(banner);
    if (!closeBtn) return;

    const now = Date.now();
    if (now - lastCloseAt > 1200) {
      lastCloseAt = now;
      fireCloseClick(closeBtn);
    }
  }

  setInterval(skipAdsTick, 250);

  // ---------- Принудительная проверка свежей версии с GitHub ----------
  let syncBtn = null;
  let statusEl = null;

  async function forceCheckRemote() {
    if (!syncBtn) return;
    syncBtn.disabled = true;
    const prevText = syncBtn.textContent;
    syncBtn.textContent = '...';
    try {
      const resp = await fetch(`${RAW_URL}?t=${Date.now()}`, { cache: 'no-store' });
      if (!resp.ok) throw new Error('HTTP ' + resp.status);
      const code = await resp.text();
      if (!code.includes('__monoInjected')) throw new Error('Некорректный JS');
      if (statusEl) statusEl.textContent = `Скрипт: ${SCRIPT_BUILD} · сеть OK`;
      window.__monoInjected = false;
      new Function(code)();
    } catch (e) {
      if (statusEl) statusEl.textContent = `Скрипт: ${SCRIPT_BUILD} · кэш/офлайн`;
    } finally {
      syncBtn.disabled = false;
      syncBtn.textContent = prevText;
    }
  }

  // ---------- UI ----------
  let multSelect = null;
  let villageBtn = null;
  let hideSpinLimitBtn = null;
  let skipAdsBtn = null;

  function setToggleStyle(btn, on) {
    btn.textContent = on ? 'ВКЛ' : 'ВЫКЛ';
    btn.style.background = on ? '#2e7d32' : '#616161';
    btn.setAttribute('aria-pressed', String(on));
  }

  function render() {
    if (!multSelect) return;
    const pref = getPref() || 1;
    if (![...multSelect.options].some(o => Number(o.value) === pref)) {
      multSelect.add(new Option('x' + pref, String(pref)));
    }
    multSelect.value = String(pref);
    setToggleStyle(villageBtn, isOn(K.autoVillage));
    setToggleStyle(hideSpinLimitBtn, isOn(K.hideSpinLimit));
    setToggleStyle(skipAdsBtn, isOn(K.skipAds));
  }

  function row(labelText, control) {
    const label = document.createElement('label');
    label.style.cssText = 'display:flex;align-items:center;justify-content:space-between;gap:14px';
    const span = document.createElement('span');
    span.textContent = labelText;
    label.append(span, control);
    return label;
  }

  function makeToggleBtn(key, after) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.style.cssText =
      'height:34px;min-width:68px;padding:0 12px;border:0;border-radius:6px;touch-action:manipulation;' +
      'color:#fff;font:600 14px/1 -apple-system,sans-serif;cursor:pointer';
    btn.addEventListener('click', () => {
      toggle(key);
      render();
      after();
    });
    return btn;
  }

  function buildPanel() {
    if (!isGameHost) return;
    if (document.getElementById(WIDGET_ID) || !document.body) return;

    const box = document.createElement('div');
    box.id = WIDGET_ID;
    box.style.cssText =
      'position:fixed;left:12px;bottom:calc(12px + env(safe-area-inset-bottom, 0px));z-index:2147483647;' +
      'display:flex;flex-direction:column-reverse;align-items:flex-start;gap:8px;' +
      'max-width:calc(100vw - 24px);font:15px/1.3 -apple-system,sans-serif;color:#fff';

    const gear = document.createElement('button');
    gear.type = 'button';
    gear.textContent = '⚙';
    gear.style.cssText =
      'width:42px;height:42px;padding:0;border:0;border-radius:50%;cursor:pointer;touch-action:manipulation;' +
      'background:rgba(0,0,0,.72);color:#fff;font:20px/42px -apple-system,sans-serif;opacity:.85';

    const menu = document.createElement('div');
    menu.style.cssText =
      'background:rgba(0,0,0,.9);border-radius:12px;padding:12px;' +
      'display:none;flex-direction:column;gap:10px;min-width:250px;max-width:calc(100vw - 24px);box-sizing:border-box';

    const title = document.createElement('div');
    title.textContent = 'Твики';
    title.style.cssText = 'font-weight:700;font-size:16px';

    multSelect = document.createElement('select');
    multSelect.style.cssText =
      'height:34px;min-width:68px;padding:0 8px;border-radius:6px;' +
      'font:600 14px -apple-system,sans-serif;touch-action:manipulation';
    for (let i = 1; i <= MAX_MULT; i++) multSelect.add(new Option('x' + i, String(i)));
    multSelect.addEventListener('change', () => {
      setPref(multSelect.value);
      applyNow();
    });

    villageBtn = makeToggleBtn(K.autoVillage, villageTick);
    hideSpinLimitBtn = makeToggleBtn(K.hideSpinLimit, refreshSpinLabel);
    skipAdsBtn = makeToggleBtn(K.skipAds, skipAdsTick);

    statusEl = document.createElement('div');
    statusEl.textContent = `Скрипт: ${SCRIPT_BUILD}`;
    statusEl.style.cssText = 'font-size:12px;opacity:.75';

    syncBtn = document.createElement('button');
    syncBtn.type = 'button';
    syncBtn.textContent = 'Обновить';
    syncBtn.style.cssText =
      'height:30px;padding:0 10px;border:0;border-radius:6px;touch-action:manipulation;' +
      'background:#1976d2;color:#fff;font:600 12px/1 -apple-system,sans-serif;cursor:pointer';
    syncBtn.addEventListener('click', forceCheckRemote);

    const footerRow = document.createElement('div');
    footerRow.style.cssText = 'display:flex;align-items:center;justify-content:space-between;gap:8px;margin-top:2px';
    footerRow.append(statusEl, syncBtn);

    menu.append(
      title,
      row('Множитель ставки', multSelect),
      row('Автопрокачка деревни', villageBtn),
      row('Скрытие лимита энергии', hideSpinLimitBtn),
      row('Пропуск рекламы', skipAdsBtn),
      footerRow
    );

    gear.addEventListener('click', () => {
      const open = menu.style.display === 'none';
      menu.style.display = open ? 'flex' : 'none';
      gear.style.opacity = open ? '1' : '.85';
    });

    box.append(gear, menu);
    document.body.appendChild(box);
    render();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', buildPanel, { once: true });
  } else {
    buildPanel();
  }
  setInterval(buildPanel, 1000);

  // ---------- Патч SlotScreen ----------
  function patch() {
    if (!isGameHost) return true;
    let Slot;
    try {
      Slot = window.__require && window.__require('SlotScreen').default;
    } catch (e) {
      return false;
    }
    if (!Slot || Slot.prototype.__monoPatched) return !!Slot;

    const P = Slot.prototype;
    const d = Object.getOwnPropertyDescriptor(P, 'multiplier');
    const refresh = P.refreshBetFactor;
    const applySpin = P.applySpinValue;
    if (!d || !d.set || !refresh) return true;

    setMult = d.set;

    Object.defineProperty(P, 'multiplier', {
      get: d.get,
      set(v) {
        setPref(v);
        d.set.call(this, v);
      },
      configurable: true,
      enumerable: d.enumerable,
    });

    P.refreshBetFactor = function () {
      lastSlot = this;
      if (!slotReadyAt) slotReadyAt = Date.now();
      const cur = d.get.call(this);

      let pref = getPref();
      if (!pref && cur > 0) {
        setPref(cur);
        pref = cur;
      }

      if (!applying && pref > 0 && cur !== pref) {
        applying = true;
        try {
          d.set.call(this, pref);
        } finally {
          setTimeout(() => { applying = false; }, 120);
        }
        return;
      }

      return refresh.apply(this, arguments);
    };

    if (applySpin) {
      P.applySpinValue = function (v) {
        lastSlot = this;
        const res = applySpin.apply(this, arguments);
        if (isOn(K.hideSpinLimit) && this.spinLabel) this.spinLabel.string = String(Math.round(v));
        return res;
      };
    }

    P.__monoPatched = true;
    applyNow();
    return true;
  }

  const timer = setInterval(() => {
    if (patch()) clearInterval(timer);
  }, 500);
})();
