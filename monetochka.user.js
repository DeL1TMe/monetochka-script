// ==UserScript==
// @name         MonetochkaTweaker
// @namespace    https://github.com/DeL1TMe/monetochka-script
// @version      1.0
// @description  Множитель ставки, автопрокачка деревни, скрытие лимита энергии и базовый пропуск баннеров
// @match        *://*.candygrill.com/*
// @match        *://*.vk.com/*
// @match        *://*.vk.ru/*
// @updateURL    https://raw.githubusercontent.com/DeL1TMe/monetochka-script/refs/heads/main/mono.js
// @downloadURL  https://raw.githubusercontent.com/DeL1TMe/monetochka-script/refs/heads/main/mono.js
// @grant        none
// @run-at       document-start
// ==/UserScript==

/* global GM_addElement */
(function () {
  'use strict';

  function page() {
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

    function isTimerDone(el) {
      if (!el) return true;
      const st = getComputedStyle(el);
      if (st.display === 'none' || st.visibility === 'hidden') return true;
      const digits = (el.textContent || '').replace(/[^0-9]/g, '');
      return !digits || Number(digits) === 0;
    }

    function skipAdsTick() {
      if (!isOn(K.skipAds)) return;
      const banner = document.getElementById('html-banner-view');
      if (!banner) return;
      const st = getComputedStyle(banner);
      if (st.display === 'none' || st.visibility === 'hidden') return;

      const askWnd = document.getElementById('cpWnd');
      if (askWnd && getComputedStyle(askWnd).display !== 'none') {
        const now = Date.now();
        const btns = [...askWnd.querySelectorAll('button, [role="button"]')];
        const contBtn = btns.find(b => /продолж|resume|continue/i.test(b.textContent || '')) || btns[0];
        if (contBtn && now - lastContinueAt > 800) {
          lastContinueAt = now;
          contBtn.click();
        }
        return;
      }

      const video = banner.querySelector('video');
      if (video) {
        video.muted = true;
        try {
          if (!video.paused && video.playbackRate !== TARGET_AD_RATE) {
            video.playbackRate = TARGET_AD_RATE;
          }
        } catch (e) {}
      }

      const videoDone =
        !video ||
        video.ended ||
        (Number.isFinite(video.duration) && video.duration > 0 && video.currentTime >= video.duration - 0.15);
      if (!videoDone) return;

      const timerEl = document.getElementById('cpCloseTimer');
      if (!isTimerDone(timerEl)) return;

      const closeBtn = document.getElementById('cpClose');
      if (!closeBtn || closeBtn.disabled) return;
      const btnSt = getComputedStyle(closeBtn);
      if (btnSt.display === 'none' || btnSt.visibility === 'hidden') return;

      const now = Date.now();
      if (now - lastCloseAt > 800) {
        lastCloseAt = now;
        closeBtn.click();
      }
    }

    setInterval(skipAdsTick, 200);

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
      label.style.cssText = 'display:flex;align-items:center;justify-content:space-between;gap:16px';
      const span = document.createElement('span');
      span.textContent = labelText;
      label.append(span, control);
      return label;
    }

    function makeToggleBtn(key, after) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.style.cssText =
        'height:clamp(30px,4vw,44px);min-width:clamp(64px,9vw,96px);padding:0 clamp(10px,1.5vw,16px);' +
        'border:0;border-radius:6px;touch-action:manipulation;' +
        'color:#fff;font:600 clamp(13px,1.7vw,18px)/1 system-ui,sans-serif;cursor:pointer';
      btn.addEventListener('click', () => {
        toggle(key);
        render();
        after();
      });
      return btn;
    }

    function buildPanel() {
      if (document.getElementById(WIDGET_ID) || !document.body) return;

      const box = document.createElement('div');
      box.id = WIDGET_ID;
      box.style.cssText =
        'position:fixed;left:clamp(10px,2vw,24px);bottom:clamp(10px,2vw,24px);z-index:2147483647;' +
        'display:flex;flex-direction:column-reverse;align-items:flex-start;gap:clamp(8px,1.2vw,14px);' +
        'max-width:calc(100vw - 24px);font:clamp(14px,1.9vw,20px)/1.3 system-ui,sans-serif;color:#fff';

      const gear = document.createElement('button');
      gear.type = 'button';
      gear.textContent = '⚙';
      gear.title = 'Твики';
      gear.setAttribute('aria-label', 'Открыть меню твиков');
      gear.setAttribute('aria-expanded', 'false');
      gear.style.cssText =
        'width:clamp(38px,5.2vw,56px);height:clamp(38px,5.2vw,56px);padding:0;border:0;border-radius:50%;' +
        'cursor:pointer;touch-action:manipulation;background:rgba(0,0,0,.72);color:#fff;' +
        'font:clamp(18px,2.8vw,28px)/1 system-ui,sans-serif;opacity:.85';

      const menu = document.createElement('div');
      menu.style.cssText =
        'background:rgba(0,0,0,.9);border-radius:10px;padding:clamp(12px,1.8vw,20px);' +
        'display:none;flex-direction:column;gap:clamp(10px,1.4vw,16px);' +
        'min-width:clamp(240px,36vw,380px);max-width:calc(100vw - 24px);box-sizing:border-box';

      const title = document.createElement('div');
      title.textContent = 'Твики';
      title.style.cssText = 'font-weight:700';

      multSelect = document.createElement('select');
      multSelect.style.cssText =
        'height:clamp(30px,4vw,44px);min-width:clamp(64px,9vw,96px);padding:0 8px;border-radius:6px;' +
        'font:600 clamp(13px,1.7vw,18px) system-ui,sans-serif;touch-action:manipulation';
      for (let i = 1; i <= MAX_MULT; i++) multSelect.add(new Option('x' + i, String(i)));
      multSelect.addEventListener('change', () => {
        setPref(multSelect.value);
        applyNow();
      });

      villageBtn = makeToggleBtn(K.autoVillage, villageTick);
      hideSpinLimitBtn = makeToggleBtn(K.hideSpinLimit, refreshSpinLabel);
      skipAdsBtn = makeToggleBtn(K.skipAds, skipAdsTick);

      menu.append(
        title,
        row('Множитель ставки', multSelect),
        row('Автопрокачка деревни', villageBtn),
        row('Скрытие лимита энергии', hideSpinLimitBtn),
        row('Пропуск рекламы', skipAdsBtn)
      );

      gear.addEventListener('click', () => {
        const open = menu.style.display === 'none';
        menu.style.display = open ? 'flex' : 'none';
        gear.setAttribute('aria-expanded', String(open));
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
    // Игра может пересоздать body — тогда возвращаем панель.
    setInterval(buildPanel, 1000);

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

  const code = '(' + page + ')();';
  if (typeof GM_addElement === 'function') {
    GM_addElement('script', { textContent: code });
  } else {
    const s = document.createElement('script');
    s.textContent = code;
    (document.head || document.documentElement).appendChild(s);
  }
})();
