// ==UserScript==
// @name         Монеточка: твикер
// @namespace    https://github.com/DeL1TMe/monetochka-script
// @version      1.4
// @description  Меню твиков для игры монеточка.
// @match        https://*.candygrill.com/unity-assets/webgl-vk-app/*
// @updateURL    https://raw.githubusercontent.com/DeL1TMe/monetochka-script/refs/heads/main/monetochka.user.js
// @downloadURL  https://raw.githubusercontent.com/DeL1TMe/monetochka-script/refs/heads/main/monetochka.user.js
// @grant        GM_addElement
// @run-at       document-start
// ==/UserScript==

/* global GM_addElement */
(function () {
  'use strict';

  const SCRIPT_VERSION = '1.4';

  function page() {
    const WIDGET_ID = 'mono-tweaks';
    const SCRIPT_VER = __SCRIPT_VERSION__;
    const MAX_MULT = 25;
    const TARGET_AD_RATE = 16;
    // Палец вместо мыши: элементы крупнее (22px не попасть на телефоне).
    const TOUCH = matchMedia('(pointer: coarse)').matches;
    const H = TOUCH ? 36 : 22;
    const FS = TOUCH ? 15 : 12;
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
      if (villageBusy || !isOn(K.autoVillage)) return;
      // До экрана слота баланс в клиенте может быть ещё не с сервера.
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
        console.log(`[mono] деревня: постройка #${idx}, этапов: ${stages}, монет: ${user.player.coins}`);
        await user.villageUpgradeBuilding(idx, stages);
      } catch (e) {
        console.warn('[mono] деревня: ошибка улучшения', e);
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

    // ---------- Пропуск рекламы ----------
    let lastCloseAt = 0;
    let lastContinueAt = 0;

    function isVisible(el) {
      if (!el) return false;
      const win = (el.ownerDocument && el.ownerDocument.defaultView) || window;
      const st = win.getComputedStyle(el);
      if (st.display === 'none' || st.visibility === 'hidden' || Number(st.opacity) === 0) return false;
      const r = el.getBoundingClientRect();
      return r.width > 0 && r.height > 0;
    }

    function isTimerDone(el) {
      if (!el) return true;
      if (!isVisible(el)) return true;
      const digits = (el.textContent || '').replace(/[^0-9]/g, '');
      return !digits || Number(digits) === 0;
    }

    function fireClick(el) {
      if (!el) return;
      const win = (el.ownerDocument && el.ownerDocument.defaultView) || window;
      for (const type of ['pointerdown', 'mousedown', 'mouseup', 'click']) {
        try {
          el.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true, view: win }));
        } catch (e) {}
      }
      if (typeof el.click === 'function') {
        try { el.click(); } catch (e) {}
      }
    }

    function collectDocs(rootDoc, out = [], depth = 0) {
      if (!rootDoc || out.includes(rootDoc) || depth > 3) return out;
      out.push(rootDoc);
      const frames = [...rootDoc.querySelectorAll('iframe')];
      for (const f of frames) {
        try {
          if (f.contentDocument) collectDocs(f.contentDocument, out, depth + 1);
        } catch (e) {}
      }
      return out;
    }

    function findActiveVideos(banner) {
      const docs = collectDocs(document);
      const list = [];
      const seen = new Set();

      const pushFrom = (container) => {
        if (!container) return;
        for (const v of container.querySelectorAll('video')) {
          if (seen.has(v)) continue;
          seen.add(v);
          if (isVisible(v)) list.push(v);
        }
      };

      if (banner && isVisible(banner)) pushFrom(banner);
      for (const d of docs) pushFrom(d);
      return list;
    }

    function findCloseButton(banner) {
      const docs = collectDocs(document);
      const scopes = [];
      if (banner && isVisible(banner)) scopes.push(banner);
      for (const d of docs) scopes.push(d);

      for (const scope of scopes) {
        const byId = scope.getElementById ? scope.getElementById('cpClose') : null;
        const candidates = [
          byId,
          scope.querySelector && scope.querySelector('#cpClose'),
          scope.querySelector && scope.querySelector('[aria-label*="закрыт" i], [aria-label*="close" i]'),
        ];
        for (const el of candidates) {
          if (!el || el.disabled) continue;
          if (el.id === WIDGET_ID || (el.closest && el.closest('#' + WIDGET_ID))) continue;
          if (isVisible(el)) return el;
        }
      }
      return null;
    }

    function skipAdsTick() {
      if (!isOn(K.skipAds)) return;

      const banner = document.getElementById('html-banner-view');
      const bannerVisible = banner && isVisible(banner);

      const askWnd = document.getElementById('cpWnd');
      if (askWnd && isVisible(askWnd)) {
        const now = Date.now();
        const btns = [...askWnd.querySelectorAll('button, [role="button"]')];
        const contBtn = btns.find(b => /продолж|resume|continue/i.test(b.textContent || '')) || btns[0];
        if (contBtn && now - lastContinueAt > 800) {
          lastContinueAt = now;
          fireClick(contBtn);
        }
        return;
      }

      const videos = findActiveVideos(bannerVisible ? banner : null);
      let anyVideoNotDone = false;

      for (const video of videos) {
        video.muted = true;
        video.volume = 0;
        try {
          if (video.playbackRate !== TARGET_AD_RATE) {
            video.playbackRate = TARGET_AD_RATE;
          }
        } catch (e) {}

        const done =
          video.ended ||
          (Number.isFinite(video.duration) && video.duration > 0 && video.currentTime >= video.duration - 0.25);
        if (!done && !video.paused) {
          anyVideoNotDone = true;
        }
      }

      if (anyVideoNotDone) return;

      const timerEl =
        document.getElementById('cpCloseTimer') ||
        (bannerVisible && banner.querySelector('[id*="timer" i], [class*="timer" i]'));
      if (!isTimerDone(timerEl)) return;

      const closeBtn = findCloseButton(bannerVisible ? banner : null);
      if (!closeBtn) return;

      const now = Date.now();
      if (now - lastCloseAt > 800) {
        lastCloseAt = now;
        fireClick(closeBtn);
      }
    }

    setInterval(skipAdsTick, 250);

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
      // Игра могла выставить множитель вне 1–25.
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
      label.style.cssText = 'display:flex;align-items:center;justify-content:space-between;gap:10px';
      const span = document.createElement('span');
      span.textContent = labelText;
      label.append(span, control);
      return label;
    }

    function makeToggleBtn(key, after) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.style.cssText =
        `height:${H}px;min-width:${H * 2.4}px;padding:0 8px;border:0;border-radius:4px;` +
        `color:#fff;font:600 ${FS}px/1 system-ui,sans-serif;cursor:pointer;touch-action:manipulation`;
      btn.addEventListener('click', () => {
        toggle(key);
        render();
        after();
      });
      return btn;
    }

    // В полноэкранном режиме (на телефоне main.js включает его сам) видно только
    // содержимое fullscreen-элемента — панель должна жить внутри него.
    function panelHost() {
      const fs = document.fullscreenElement || document.webkitFullscreenElement;
      if (fs && fs !== document.documentElement && fs.tagName !== 'CANVAS') return fs;
      return document.body;
    }

    function buildPanel() {
      const host = panelHost();
      if (!host) return;
      const existing = document.getElementById(WIDGET_ID);
      if (existing) {
        if (existing.parentNode !== host) host.appendChild(existing);
        return;
      }

      const box = document.createElement('div');
      box.id = WIDGET_ID;
      box.style.cssText =
        'position:fixed;z-index:2147483647;' +
        'left:calc(4px + env(safe-area-inset-left,0px));bottom:calc(4px + env(safe-area-inset-bottom,0px));' +
        'display:flex;flex-direction:column-reverse;align-items:flex-start;gap:4px;' +
        `font:${FS}px/1.2 system-ui,sans-serif;color:#fff;-webkit-user-select:none;user-select:none`;
      // Не даём касаниям по панели долетать до игры.
      for (const ev of ['touchstart', 'touchend', 'pointerdown', 'pointerup', 'mousedown', 'mouseup']) {
        box.addEventListener(ev, (e) => e.stopPropagation());
      }

      const gear = document.createElement('button');
      gear.type = 'button';
      gear.textContent = '⚙';
      gear.title = 'Твики';
      gear.setAttribute('aria-label', 'Открыть меню твиков');
      gear.setAttribute('aria-expanded', 'false');
      gear.style.cssText =
        `width:${H}px;height:${H}px;padding:0;border:0;border-radius:50%;cursor:pointer;` +
        `background:rgba(0,0,0,.55);color:#fff;font:${FS + 2}px/${H}px system-ui,sans-serif;opacity:.6;touch-action:manipulation`;

      const menu = document.createElement('div');
      menu.style.cssText =
        'background:rgba(0,0,0,.85);border-radius:6px;padding:8px;' +
        `display:none;flex-direction:column;gap:${TOUCH ? 10 : 6}px;min-width:${TOUCH ? 250 : 210}px;` +
        'max-width:calc(100vw - 16px);max-height:calc(100vh - 60px);overflow:auto';

      const title = document.createElement('div');
      title.textContent = 'Твики';
      title.style.cssText = 'font-weight:700';

      multSelect = document.createElement('select');
      multSelect.style.cssText = `height:${H}px;border-radius:4px;font:600 ${FS}px system-ui,sans-serif`;
      for (let i = 1; i <= MAX_MULT; i++) multSelect.add(new Option('x' + i, String(i)));
      multSelect.addEventListener('change', () => {
        setPref(multSelect.value);
        applyNow();
      });

      villageBtn = makeToggleBtn(K.autoVillage, villageTick);
      hideSpinLimitBtn = makeToggleBtn(K.hideSpinLimit, refreshSpinLabel);
      skipAdsBtn = makeToggleBtn(K.skipAds, skipAdsTick);

      const verLabel = document.createElement('div');
      verLabel.textContent = `Версия: v${SCRIPT_VER}`;
      verLabel.style.cssText = `font-size:${Math.max(11, FS - 2)}px;opacity:.65;margin-top:2px`;

      menu.append(
        title,
        row('Множитель ставки', multSelect),
        row('Автопрокачка деревни', villageBtn),
        row('Скрытие лимита энергии', hideSpinLimitBtn),
        row('Пропуск рекламы', skipAdsBtn),
        verLabel
      );

      gear.addEventListener('click', () => {
        const open = menu.style.display === 'none';
        menu.style.display = open ? 'flex' : 'none';
        gear.setAttribute('aria-expanded', String(open));
        gear.style.opacity = open ? '1' : '.6';
      });

      box.append(gear, menu);
      host.appendChild(box);
      render();
    }

    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', buildPanel, { once: true });
    } else {
      buildPanel();
    }
    // Игра может пересоздать body — тогда возвращаем панель.
    setInterval(buildPanel, 1000);
    document.addEventListener('fullscreenchange', buildPanel);
    document.addEventListener('webkitfullscreenchange', buildPanel);

    // ---------- Патч SlotScreen ----------
    function patch() {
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
      if (!d || !d.set || !refresh) {
        console.warn('[mono] структура SlotScreen изменилась');
        return true;
      }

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
            console.log(`[mono] ставлю множитель x${pref} (текущий: x${cur})`);
            d.set.call(this, pref);
          } finally {
            setTimeout(() => { applying = false; }, 120);
          }
          return;
        }

        return refresh.apply(this, arguments);
      };

      if (applySpin) {
        // Игра пишет в spinLabel «N/лимит» (или «лимит/лимит +M»); заменяем на одно число.
        P.applySpinValue = function (v) {
          lastSlot = this;
          const res = applySpin.apply(this, arguments);
          if (isOn(K.hideSpinLimit) && this.spinLabel) this.spinLabel.string = String(Math.round(v));
          return res;
        };
      } else {
        console.warn('[mono] applySpinValue не найден — скрытие лимита не работает');
      }

      P.__monoPatched = true;
      console.log('[mono] патч готов, выбран множитель:', getPref() || 'авто');
      applyNow();
      return true;
    }

    const timer = setInterval(() => {
      if (patch()) clearInterval(timer);
    }, 500);
  }

  const code = '(' + page.toString().replace('__SCRIPT_VERSION__', JSON.stringify(SCRIPT_VERSION)) + ')();';
  if (typeof GM_addElement === 'function') {
    GM_addElement('script', { textContent: code });
  } else {
    // Менеджер без GM_addElement: обычная вставка (может упереться в CSP страницы).
    const s = document.createElement('script');
    s.textContent = code;
    (document.head || document.documentElement).appendChild(s);
    s.remove();
  }
})();
