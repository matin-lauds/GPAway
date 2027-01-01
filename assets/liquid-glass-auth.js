(() => {
    'use strict';
    const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
    const reduceTransp = window.matchMedia('(prefers-reduced-transparency: reduce)');
    const SESSION_KEY = 'gpaway.session.v1';
    const ACCOUNTS_KEY = 'gpaway.accounts.v1';

    // 读取本地账号列表。
    function readAccounts() {
      try {
        const raw = localStorage.getItem(ACCOUNTS_KEY);
        const parsed = raw ? JSON.parse(raw) : {};
        return parsed && typeof parsed === 'object' ? parsed : {};
      } catch { return {}; }
    }
    // 保存本地账号列表。
    function saveAccounts(accounts) { localStorage.setItem(ACCOUNTS_KEY, JSON.stringify(accounts)); }

    /* ========================================================================
       Authentic leonardseo/liquid-glass-react Optical Engine (Vanilla Runtime)
       - Snell's-law convex squircle bezel refraction (maps.ts / GlassFilter.tsx)
       - Angle-dependent -135deg DPR specular rim + bezel-masked clear-rim tint
       - Works across Desktop (Blink SVG refraction), iPadOS & iOS Safari (0ms scroll cost)
       ======================================================================== */
    const LGR = (() => {
      const SVG_NS = 'http://www.w3.org/2000/svg';
      const ua = navigator.userAgent || '';
      const supportsSvg = !reduceTransp.matches && /Chrome\/\d+/.test(ua) && !/CriOS|FxiOS|EdgiOS/.test(ua);
      const SAMPLES = 256;
      const CACHE_LIMIT = 64;
      const mapCache = new Map();
      let filterSeq = 0;

      // 计算曲面高度。
      function profileHeight(t) {
        t = Math.min(1, Math.max(0, t));
        return Math.pow(1 - Math.pow(1 - t, 4), 0.25);
      }

      // 计算折射曲线。
      function refractionProfile(bezel, thickness, ior) {
        const out = new Float32Array(SAMPLES);
        const eta = 1 / ior;
        const h = 1e-3;
        for (let i = 0; i < SAMPLES; i++) {
          const t = (i + 0.5) / SAMPLES;
          const z = profileHeight(t) * thickness;
          const slope = ((profileHeight(t + h) - profileHeight(t - h)) / (2 * h)) * (thickness / bezel);
          const inv = 1 / Math.hypot(slope, 1);
          const nx = -slope * inv;
          const nz = inv;
          const k = 1 - eta * eta * (1 - nz * nz);
          if (k < 0) { out[i] = 0; continue; }
          const f = eta * nz - Math.sqrt(k);
          const tx = f * nx;
          const tz = -eta + f * nz;
          out[i] = (tx / -tz) * z;
        }
        return out;
      }

      // 计算圆角矩形距离场。
      function roundedRectField(px, py, w, h, r, f) {
        const hw = w / 2, hh = h / 2;
        const dx = px - hw, dy = py - hh;
        const sx = dx < 0 ? -1 : 1, sy = dy < 0 ? -1 : 1;
        const qx = Math.abs(dx) - (hw - r);
        const qy = Math.abs(dy) - (hh - r);
        if (qx > 0 && qy > 0) {
          const len = Math.hypot(qx, qy) || 1e-4;
          f.dist = r - len;
          f.nx = (sx * qx) / len;
          f.ny = (sy * qy) / len;
        } else if (qx > qy) {
          f.dist = r - qx; f.nx = sx; f.ny = 0;
        } else {
          f.dist = r - qy; f.nx = 0; f.ny = sy;
        }
      }

      // 将图像数据转换为地址。
      function imageDataToUrl(w, h, rgba) {
        const c = document.createElement('canvas');
        c.width = w; c.height = h;
        const ctx = c.getContext('2d');
        if (!ctx) return '';
        const img = ctx.createImageData(w, h);
        img.data.set(rgba);
        ctx.putImageData(img, 0, 0);
        return c.toDataURL('image/png');
      }

      // 生成位移贴图。
      function buildDisplacementMap(width, height, radius, bezel, thickness, ior) {
        const step = (width * height > 110000) ? 0.5 : 1;
        const W = Math.max(8, Math.round(width * step));
        const H = Math.max(8, Math.round(height * step));
        const R = Math.min(radius * step, W / 2, H / 2);
        const B = Math.max(1, Math.min(bezel * step, W / 2, H / 2));
        const prof = refractionProfile(bezel, thickness, ior);
        let max = 0;
        for (let i = 0; i < prof.length; i++) max = Math.max(max, Math.abs(prof[i]));
        max = max || 1;

        const data = new Uint8ClampedArray(W * H * 4);
        const f = { dist: 0, nx: 0, ny: 0 };
        for (let y = 0; y < H; y++) {
          for (let x = 0; x < W; x++) {
            const o = (y * W + x) * 4;
            roundedRectField(x + 0.5, y + 0.5, W, H, R, f);
            let vx = 0, vy = 0;
            if (f.dist >= 0 && f.dist < B) {
              const s = prof[Math.min(SAMPLES - 1, Math.floor((f.dist / B) * SAMPLES))] / max;
              vx = -f.nx * s;
              vy = -f.ny * s;
            }
            data[o] = 128 + vx * 127;
            data[o + 1] = 128 + vy * 127;
            data[o + 2] = 128;
            data[o + 3] = 255;
          }
        }
        return { url: imageDataToUrl(W, H, data), scale: max * 2, width, height };
      }

      // 生成高光贴图。
      function buildSpecularMap(width, height, radius, bezel, angleDeg, dpr) {
        const W = Math.max(4, Math.round(width * dpr));
        const H = Math.max(4, Math.round(height * dpr));
        const data = new Uint8ClampedArray(W * H * 4);
        const rimWidth = 1.25;
        const glowWidth = Math.min(20, Math.max(5, bezel * 0.62));
        const cutoff = Math.max(rimWidth * 6, glowWidth * 3.4);
        const lx = Math.cos((angleDeg * Math.PI) / 180);
        const ly = Math.sin((angleDeg * Math.PI) / 180);
        const f = { dist: 0, nx: 0, ny: 0 };
        const R = Math.max(cutoff, radius) * dpr;
        const skipY0 = cutoff * dpr;
        const skipY1 = H - cutoff * dpr;
        for (let y = 0; y < H; y++) {
          const rowSkip = y > skipY0 && y < skipY1;
          for (let x = 0; x < W; x++) {
            if (rowSkip && x > R && x < W - R) {
              x = Math.floor(W - R);
              continue;
            }
            roundedRectField((x + 0.5) / dpr, (y + 0.5) / dpr, width, height, radius, f);
            if (f.dist < 0 || f.dist > cutoff) continue;
            const facing = f.nx * lx + f.ny * ly;
            const lit = Math.pow(Math.abs(facing), 1.55);
            const directional = facing < 0 ? lit : lit * 0.72;
            const ambient = 0.32;
            const line = Math.exp(-Math.pow(f.dist / rimWidth, 2));
            const inner = Math.exp(-Math.pow((f.dist - rimWidth * 2.2) / rimWidth, 2)) * 0.36;
            const glow = Math.exp(-f.dist / glowWidth) * (0.07 + 0.30 * directional);
            const aa = Math.min(1, f.dist * dpr + 0.5);
            const a = ((line + inner) * (ambient + directional * 0.72) + glow) * aa;
            const o = (y * W + x) * 4;
            data[o] = data[o + 1] = data[o + 2] = 255;
            data[o + 3] = Math.min(255, a * 255);
          }
        }
        return imageDataToUrl(W, H, data);
      }

      // 生成内部遮罩。
      function buildInteriorMask(width, height, radius, bezel) {
        const scale = (width * height > 90000) ? 0.5 : 1;
        const W = Math.max(4, Math.round(width * scale));
        const H = Math.max(4, Math.round(height * scale));
        const R = Math.min(radius * scale, W / 2, H / 2);
        const B = Math.max(1, Math.min(bezel * scale, W / 2, H / 2));
        const data = new Uint8ClampedArray(W * H * 4);
        const f = { dist: 0, nx: 0, ny: 0 };
        for (let y = 0; y < H; y++) {
          for (let x = 0; x < W; x++) {
            roundedRectField(x + 0.5, y + 0.5, W, H, R, f);
            const t = Math.min(1, Math.max(0, f.dist / B));
            const s = t * t * (3 - 2 * t);
            const o = (y * W + x) * 4;
            data[o] = data[o + 1] = data[o + 2] = 255;
            data[o + 3] = Math.round((0.22 + 0.78 * s) * 255);
          }
        }
        return imageDataToUrl(W, H, data);
      }

      // 获取玻璃效果贴图。
      function getGlassMaps(rawW, rawH, rawR, variant) {
        const width = Math.max(16, Math.round(rawW / 2) * 2);
        const height = Math.max(16, Math.round(rawH / 2) * 2);
        const radius = Math.min(Math.max(4, Math.round(rawR)), width / 2, height / 2);
        const dpr = 1;
        const key = `${width}|${height}|${radius}|${variant}|${dpr}|${supportsSvg ? 1 : 0}`;
        const hit = mapCache.get(key);
        if (hit) return hit;

        const minSide = Math.min(width, height);
        const isClear = (variant === 'clear');
        const bezel = isClear
          ? Math.max(8, Math.min(Math.min(minSide * 0.24, 44), Math.min(radius, minSide / 2)))
          : Math.max(6, Math.min(Math.min(minSide * 0.14, 28), Math.min(radius, minSide / 2)));
        const thickness = bezel * (isClear ? 1.55 : 1.85);
        const refraction = isClear ? 1.35 : 1.55;

        const disp = supportsSvg ? buildDisplacementMap(width, height, radius, bezel, thickness, 1.5) : null;
        const specular = buildSpecularMap(width, height, radius, bezel, -135, dpr);
        const mask = buildInteriorMask(width, height, radius, bezel);
        const res = {
          displacement: disp ? disp.url : '',
          scale: disp ? disp.scale * refraction : 0,
          specular,
          mask,
          width,
          height
        };
        mapCache.set(key, res);
        if (mapCache.size > CACHE_LIMIT) mapCache.delete(mapCache.keys().next().value);
        return res;
      }

      // 创建SVG元素。
      function svgEl(tag, attrs) {
        const el = document.createElementNS(SVG_NS, tag);
        for (const [k, v] of Object.entries(attrs || {})) el.setAttribute(k, String(v));
        return el;
      }

      // 获取滤镜容器。
      function getFilterBank() {
        let bank = document.getElementById('lg-svg-defs-bank');
        if (!bank) {
          bank = svgEl('svg', {
            id: 'lg-svg-defs-bank',
            class: 'lg__defs',
            'aria-hidden': 'true',
            focusable: 'false',
            width: '0',
            height: '0'
          });
          bank.appendChild(svgEl('defs'));
          document.body.appendChild(bank);
        }
        return bank.firstChild;
      }

      // 创建或更新SVG滤镜。
      function upsertSvgFilter(filterId, maps) {
        if (!supportsSvg || !maps.displacement) return;
        const defs = getFilterBank();
        let filter = document.getElementById(filterId);
        if (!filter) {
          filter = svgEl('filter', {
            id: filterId,
            filterUnits: 'userSpaceOnUse',
            primitiveUnits: 'userSpaceOnUse',
            'color-interpolation-filters': 'sRGB'
          });
          defs.appendChild(filter);
        }
        filter.setAttribute('x', '0');
        filter.setAttribute('y', '0');
        filter.setAttribute('width', String(maps.width));
        filter.setAttribute('height', String(maps.height));
        filter.textContent = '';

        filter.appendChild(svgEl('feImage', {
          href: maps.displacement,
          x: '0', y: '0',
          width: String(maps.width),
          height: String(maps.height),
          preserveAspectRatio: 'none',
          result: 'map'
        }));

        filter.appendChild(svgEl('feDisplacementMap', {
          in: 'SourceGraphic', in2: 'map',
          scale: maps.scale.toFixed(2),
          xChannelSelector: 'R', yChannelSelector: 'G'
        }));
      }

      const resizeObs = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(entries => {
        entries.forEach(ent => scheduleSync(ent.target));
      }) : null;
      let syncPending = false;
      // 安排状态同步。
      function scheduleSync(el) {
        if (syncPending) return;
        syncPending = true;
        // 同步当前状态。
        const sync = () => {
          syncPending = false;
          syncSurface(el);
        };
        if (window.requestIdleCallback) requestIdleCallback(sync);
        else setTimeout(sync, 250);
      }

      // 同步表面效果。
      function syncSurface(el) {
        if (!el || !el.isConnected || reduceTransp.matches || document.querySelector('dialog[open]')) return;
        const width = el.offsetWidth;
        const height = el.offsetHeight;
        if (width < 20 || height < 20) return;
        const cs = getComputedStyle(el);
        if (cs.display === 'none' || cs.visibility === 'hidden') return;
        const rad = parseFloat(cs.borderTopLeftRadius) || 24;
        const variant = el.dataset.lgVariant || 'regular';
        const key = [width, height, rad, window.devicePixelRatio].join(':');
        if (el.dataset.lgSize === key) return;
        el.dataset.lgSize = key;
        const maps = getGlassMaps(width, height, rad, variant);

        const blurVar = 'var(--lg-blur, var(--lg-preset-blur))';
        const toneVars = 'saturate(var(--lg-saturation, var(--lg-preset-saturation))) brightness(var(--lg-brightness, var(--lg-preset-brightness)))';
        let backdrop;
        if (supportsSvg && maps.displacement) {
          const fid = el.dataset.lgFilterId;
          upsertSvgFilter(fid, maps);
          backdrop = `blur(${blurVar}) url(#${fid}) ${toneVars}`;
        } else {
          backdrop = `blur(${blurVar}) ${toneVars}`;
        }
        el.style.backdropFilter = `var(--lg-backdrop-override, ${backdrop})`;
        el.style.webkitBackdropFilter = `var(--lg-backdrop-override, ${backdrop})`;

        if (el.tagName === 'DETAILS') {
          el.style.setProperty('--lg-spec-url', `url("${maps.specular}")`);
        } else {
          const tintEl = el.querySelector(':scope > .lg__tint');
          const specEl = el.querySelector(':scope > .lg__specular');
          if (tintEl) {
            tintEl.style.maskImage = `url("${maps.mask}")`;
            tintEl.style.webkitMaskImage = `url("${maps.mask}")`;
          }
          if (specEl) {
            specEl.style.backgroundImage = `url("${maps.specular}")`;
          }
        }
      }

      // 挂载单个表面。
      function mountSurface(el, variant = 'regular') {
        if (!el || el.dataset.lgMounted === '1') return;
        el.dataset.lgMounted = '1';
        el.dataset.lgVariant = variant;
        el.dataset.lgFilterId = 'lg-f-' + (++filterSeq);
        el.classList.add('lg-surface', 'lg--' + variant);
        if (!supportsSvg) el.classList.add('lg--fallback');

        if (el.tagName !== 'DETAILS' && el.tagName !== 'INPUT') {
          const tint = document.createElement('span');
          tint.className = 'lg__tint';
          tint.setAttribute('aria-hidden', 'true');
          const spec = document.createElement('span');
          spec.className = 'lg__specular';
          spec.setAttribute('aria-hidden', 'true');
          el.appendChild(tint);
          el.appendChild(spec);
        } else if (el.tagName === 'DETAILS') {
          el.classList.add('lg--details');
          el.addEventListener('toggle', () => scheduleSync(el));
        }

        if (resizeObs) resizeObs.observe(el);
        scheduleSync(el);
      }

      // 挂载全部表面。
      function mountAll() {
        mountSurface(document.querySelector('.masthead'), 'clear');
      }

      // 绑定交互。
      function bindInteractions() {
        const targets = '.masthead, .auth-card, .card, .overview-card, .start-card, .term-picker-menu';
        const pillSelector = '.doc-download-pill, .settings-back-btn, .overview-card .manage-courses';
        const glows = new WeakMap();
        const movingPills = new Set();
        let surface = null;
        let pointer = null;
        let frame = 0;

        // 清除光效。
        function clearLight() {
          surface?.style.setProperty('--lg-glow-op', '0');
          surface = null;
        }

        // 重置胶囊控件。
        function resetPill(pill) {
          pill.style.removeProperty('--lg-pill-x');
          pill.style.removeProperty('--lg-pill-y');
          movingPills.delete(pill);
        }

        // 重置指针状态。
        function resetPointer() {
          pointer = null;
          clearLight();
          movingPills.forEach(resetPill);
        }

        // 绘制光效。
        function drawLight() {
          frame = 0;
          if (!pointer || document.querySelector('dialog[open]')) { if (surface) clearLight(); return; }
          const glass = pointer.target?.closest?.(targets);
          const next = glass?.matches('details:not([open])') ? glass.querySelector(':scope > summary') : glass;
          if (next !== surface) clearLight();
          if (next?.isConnected && !next.closest('[hidden], [data-closing]')) {
            const rect = next.getBoundingClientRect();
            if (rect.width && rect.height) {
              if (!glows.get(next)?.isConnected) {
                const glow = document.createElement('span');
                glow.className = 'lg__glow';
                glow.setAttribute('aria-hidden', 'true');
                next.append(glow);
                glows.set(next, glow);
              }
              const x = (pointer.clientX - rect.left) / rect.width * 100;
              const y = (pointer.clientY - rect.top) / rect.height * 100;
              next.style.setProperty('--lg-px', x.toFixed(1) + '%');
              next.style.setProperty('--lg-py', y.toFixed(1) + '%');
              next.style.setProperty('--lg-glow-op', '0.85');
              surface = next;
            }
          }

          const adjustments = [];
          const inAiView = Boolean(document.querySelector('#analysis-page:not([hidden])'));
          for (const pill of inAiView ? [] : document.querySelectorAll(pillSelector)) {
            const r = pill.getBoundingClientRect();
            if (!r.width || !r.height) continue;
            const x = parseFloat(pill.style.getPropertyValue('--lg-pill-x')) || 0;
            const y = parseFloat(pill.style.getPropertyValue('--lg-pill-y')) || 0;
            const dx = pointer.clientX - (r.left - x + r.width / 2);
            const dy = pointer.clientY - (r.top - y + r.height / 2);
            const distance = Math.hypot(Math.max(0, Math.abs(dx) - r.width / 2), Math.max(0, Math.abs(dy) - r.height / 2));
            if (distance < 110) adjustments.push([pill, dx * .008 * (1 - distance / 110), dy * .008 * (1 - distance / 110)]);
          }
          const active = new Set(adjustments.map(([pill]) => pill));
          movingPills.forEach(pill => { if (!active.has(pill)) resetPill(pill); });
          for (const [pill, x, y] of adjustments) {
            pill.style.setProperty('--lg-pill-x', x.toFixed(2) + 'px');
            pill.style.setProperty('--lg-pill-y', y.toFixed(2) + 'px');
            pill.classList.add('lgr-elastic-pill');
            movingPills.add(pill);
          }
        }

        window.addEventListener('pointermove', event => {
          if (event.pointerType !== 'mouse' || reduceMotion.matches || reduceTransp.matches) return;
          const skipAiPointerMove = Boolean(document.querySelector('#analysis-page:not([hidden])') && !event.target?.closest?.('.masthead, dialog[open]'));
          if (skipAiPointerMove) return;
          pointer = event;
          if (!frame) frame = requestAnimationFrame(drawLight);
        }, { passive: true });

        document.addEventListener('pointerout', event => {
          if (event.pointerType !== 'mouse') return;
          if (!event.relatedTarget) resetPointer();
          else if (surface && !surface.contains(event.relatedTarget)) {
            pointer = null;
            clearLight();
          }
        }, { passive: true });
        window.addEventListener('blur', resetPointer);
        document.addEventListener('close', resetPointer, true);
        reduceMotion.addEventListener('change', resetPointer);
        reduceTransp.addEventListener('change', resetPointer);
      }

      // 同步所有可见表面。
      function syncAllVisible() {
        document.querySelectorAll('.lg-surface').forEach(el => scheduleSync(el));
      }

      return {
        // 初始化当前模块。
        init() {
          mountAll();
          bindInteractions();
          window.addEventListener('resize', syncAllVisible, { passive: true });
        },
        // 挂载全部表面。
        mountAll() {
          mountAll();
          syncAllVisible();
        },
        syncSurface
      };
    })();
    window.__gpawayLGR = LGR;

    /* Standalone Auth Page Controller */
    const authPage = document.getElementById('auth-page');
    const appShell = document.getElementById('app-shell');
    const form = document.getElementById('auth-form');
    const cardTitle = document.getElementById('auth-card-title');
    const cardSubtitle = document.getElementById('auth-card-subtitle');
    const tabsWrap = document.getElementById('auth-tabs');
    const tabButtons = Array.from(document.querySelectorAll('[data-auth-mode]'));
    const userInput = document.getElementById('auth-user');
    const stepNextBtn = document.getElementById('auth-step-next');
    const passReveal = document.getElementById('auth-pass-reveal');
    const passInput = document.getElementById('auth-pass');
    const confirmReveal = document.getElementById('auth-confirm-reveal');
    const confirmInput = document.getElementById('auth-confirm');
    const togglePass = document.getElementById('auth-toggle-pass');
    const errorEl = document.getElementById('auth-error');
    const submitBtn = document.getElementById('auth-submit');
    const lockBtn = document.getElementById('lock-system');
    const accountLabel = document.getElementById('settings-account-name');
    const logoutForm = document.getElementById('logout-form');
    const logoutDialog = document.getElementById('logout-dialog');
    const openChangePwBtn = document.getElementById('open-change-password');
    const cpDialog = document.getElementById('change-password-dialog');
    const cpForm = document.getElementById('change-password-form');
    const cpCurrent = document.getElementById('cp-current');
    const cpNext = document.getElementById('cp-next');
    const cpConfirm = document.getElementById('cp-confirm');
    const cpError = document.getElementById('cp-error');
    const openDeleteAcctBtn = document.getElementById('open-delete-account');
    const userReveal = document.getElementById('auth-user-reveal');
    const agreeReveal = document.getElementById('auth-agree-reveal');
    const agreeCheck = document.getElementById('auth-agree-check');
    const openAgreeBtn = document.getElementById('open-agreement-btn');
    const agreeDialog = document.getElementById('agreement-dialog');
    const agreeForm = document.getElementById('agreement-form');
    const agreeConfirmBtn = document.getElementById('agreement-confirm-btn');
    const mailSwitch = document.getElementById('agreement-mail-optin');
    let mailObservation=null, submittedMailChoice=null;
    const agreementCheckbox = document.getElementById('agreement-modal-check');
    const agreementConsentRow = document.getElementById('agreement-modal-consent-row');

    const settingsRootView = document.getElementById('settings-root-view');
    const settingsPageHead = document.querySelector('#settings-page > .page-heading');
    const settingsSubpages = Array.from(document.querySelectorAll('.settings-subpage'));
    const profileForm = document.getElementById('profile-form');
    const profileDisplayInput = document.getElementById('profile-display-name');
    const profileDisplayValue = document.getElementById('profile-display-value');
    const profileEditNameBtn = document.getElementById('profile-edit-name-btn');
    const profileCancelNameBtn = document.getElementById('profile-cancel-name-btn');
    const profileUserLabel = document.getElementById('profile-username-label');
    const profileAvatarPreview = document.getElementById('profile-avatar-preview');
    const settingsAvatarPreview = document.getElementById('settings-avatar-preview');
    const settingsDisplayName = document.getElementById('settings-display-name');
    const profileAvatarFile = document.getElementById('profile-avatar-file');
    const profileAvatarUpload = document.getElementById('profile-avatar-upload');
    const profileAvatarReset = document.getElementById('profile-avatar-reset');
    const openProfileAgreeBtn = document.getElementById('open-profile-agreement');
    const agreeRegisterActions = document.getElementById('agreement-register-actions');
    const agreeReviewActions = document.getElementById('agreement-review-actions');
    const agreeObjectDeleteBtn = document.getElementById('agreement-object-delete');

    const onboardingDialog = document.getElementById('onboarding-dialog');
    const onboardingForm = document.getElementById('onboarding-form');

    const cropDialog = document.getElementById('avatar-crop-dialog');
    const cropForm = document.getElementById('avatar-crop-form');
    const cropStage = document.getElementById('avatar-crop-stage');
    const cropCanvas = document.getElementById('avatar-crop-canvas');
    const cropZoom = document.getElementById('avatar-crop-zoom');
    const DEFAULT_LOGO_URL = document.querySelector('.auth-topbar-logo')?.getAttribute('src') || '';

    let mode = 'login';
    let passStepOpen = false;
    let transitioning = false;
    let agreementReadDone = false;
    let agreementConfirmed = false;
    let agreementTimer = 0;
    let agreementSecondsLeft = 15;
    let pendingAvatarDataUrl = '';

    // 生成资料存储键。
    function profileKey(acct) { return 'gpaway.profile.v1:' + (acct?.keyId || 'guest'); }
    // 读取个人资料。
    function readProfile(acct) {
      if (!acct) return { displayName: '', avatar: '' };
      try {
        const raw = localStorage.getItem(profileKey(acct));
        const p = raw ? JSON.parse(raw) : {};
        return { displayName: String(p.displayName || ''), avatar: String(p.avatar || '') };
      } catch { return { displayName: '', avatar: '' }; }
    }
    // 保存个人资料。
    function saveProfile(acct, prof) {
      if (!acct) return;
      try { localStorage.setItem(profileKey(acct), JSON.stringify(prof)); } catch {}
      if (acct.cloud) window.__gpawayCloud?.saveProfile({
        displayName: prof.displayName || '', avatar: prof.avatar || ''
      });
    }
    // 渲染圆形头像。
    function renderAvatarCircle(el, avatarUrl) {
      if (!el) return;
      if (/^data:image\/(?:jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(avatarUrl)) {
        el.classList.remove('is-default-logo');
        const image = document.createElement('img');
        image.alt = '头像';
        image.src = avatarUrl;
        el.replaceChildren(image);
      } else {
        el.classList.add('is-default-logo');
        el.innerHTML = DEFAULT_LOGO_URL
          ? `<img src="${DEFAULT_LOGO_URL}" alt="GPAway" class="avatar-default-logo">`
          : 'GPAway';
      }
    }

    // 同步账号徽章。
    function syncAccountBadge() {
      const acct = window.__gpawayActiveAccount;
      if (accountLabel) accountLabel.textContent = acct ? acct.username : '';
      const prof = readProfile(acct);
      const shownName = prof.displayName || (acct ? acct.username : '用户信息');
      if (settingsDisplayName) settingsDisplayName.textContent = shownName;
      if (profileDisplayValue) profileDisplayValue.textContent = acct ? shownName : '';
      accountLabel?.parentElement?.toggleAttribute('data-repeated-id', shownName === acct?.username);
      renderAvatarCircle(settingsAvatarPreview, prof.avatar);
    }

    // 绑定专业选择控件。
    function bindMajorSelectors(college, major, /* 判断是否应排除 */ excluded = () => '') {
      const colleges = [...new Set(Object.values(GPAwayMajors).map(plan => plan.college))];
      college.replaceChildren(new Option('请选择学院', ''), ...colleges.map(name => new Option(name, name)));
      // 更新当前视图。
      const update = () => {
        const options = Object.entries(GPAwayMajors).filter(([id, plan]) =>
          plan.college === college.value && id !== excluded());
        major.replaceChildren(new Option('请选择专业', ''), ...options.map(([id, plan]) => new Option(plan.name, id)));
        major.disabled = !college.value;
      };
      college.addEventListener('change', update);
      return () => { college.value = ''; update(); };
    }
    const resetOnboardingMajor = bindMajorSelectors(
      document.getElementById('onboarding-college'), document.getElementById('onboarding-major'));
    const majorSwitchDialog = document.getElementById('major-switch-dialog');
    const majorSwitchForm = document.getElementById('major-switch-form');
    const switchMajor = document.getElementById('switch-major');
    const switchError = document.getElementById('major-switch-error');
    const resetSwitchMajor = bindMajorSelectors(document.getElementById('switch-college'), switchMajor,
      () => window.__gpawayGetMajor());
    // 清除切换错误。
    const clearSwitchError = () => { switchError.hidden = true; switchError.textContent = ''; };
    const majorOptions = document.getElementById('settings-major-options');
    const majorActions = document.getElementById('settings-major-actions');
    // 收起专业选项。
    function closeMajorOptions() {
      majorOptions.setAttribute('aria-expanded', 'false');
    }
    majorOptions.addEventListener('click', () => {
      const expanded = majorOptions.getAttribute('aria-expanded') === 'true';
      majorOptions.setAttribute('aria-expanded', String(!expanded));
      if (!expanded) window.__gpawayRevealPanel(majorActions, 4);
    });
    document.getElementById('open-major-switch').addEventListener('click', () => {
      majorSwitchForm.reset();
      resetSwitchMajor();
      clearSwitchError();
      document.getElementById('major-switch-current').textContent = '当前专业：' +
        GPAwayMajors[window.__gpawayGetMajor()].name;
      window.__gpawayOpenDialog(majorSwitchDialog);
    });
    bindSensitiveEmail(majorSwitchForm, majorSwitchDialog, 'major-switch', switchError, async code => {
      const major = switchMajor.value;
      if (!Object.hasOwn(GPAwayMajors, major) || major === window.__gpawayGetMajor()) {
        throw new Error('请选择不同的专业。');
      }
      const account = window.__gpawayActiveAccount;
      const result = await window.__gpawayChangeMajor(major, code);
      if (account !== window.__gpawayActiveAccount) return;
      await window.__gpawayCloseDialog(majorSwitchDialog);
      if (account !== window.__gpawayActiveAccount) return;
      if (result === 'suspended') {
        leaveToAuthPage();
        setTimeout(openSuspensionNotice, (reduceMotion.matches ? 0 : 140) + 25);
        return;
      }
      window.__gpawayAnnounce('专业已更换，原有注册课程及成绩已保留。');
    }, () => {
      const major = switchMajor.value;
      if (!Object.hasOwn(GPAwayMajors, major) || major === window.__gpawayGetMajor()) {
        throw new Error('请先选择要更换的专业。');
      }
      return window.__gpawayCloud.sendMajorChangeCode(major);
    });

    /* 15-Second Mandatory User Agreement Reading Gate */
    // 重置协议状态。
    function resetAgreementState() {
      agreementConfirmed = false;
      clearInterval(agreementTimer);
      agreementTimer = 0;
      agreementReadDone = false;
      agreementSecondsLeft = 15;
      if (agreeCheck) agreeCheck.checked = false;
    }

    // 同步协议控件。
    function updateAgreementControls() {
      if (!agreeConfirmBtn) return;
      if (agreementCheckbox) agreementCheckbox.disabled = !agreementReadDone;
      agreeConfirmBtn.disabled = !agreementReadDone || !agreementCheckbox?.checked;
      const subscribe = !mailSwitch?.disabled && mailSwitch?.checked && mailObservation?.subscribed === false;
      agreeConfirmBtn.textContent = !agreementReadDone
        ? '请先阅读协议（剩余 ' + agreementSecondsLeft + ' 秒）'
        : agreeConfirmBtn.disabled ? '请先勾选同意框'
        : subscribe ? '同意跨境传输并订阅邮件' : '同意跨境传输并继续';
    }

    // 打开协议弹窗。
    function openAgreementModal(modeOpt = false) {
      clearInterval(agreementTimer);
      const isPublicView = modeOpt === 'public-view';
      const isReview = Boolean(modeOpt);
      if (agreeRegisterActions) agreeRegisterActions.hidden = isReview;
      if (agreeReviewActions) agreeReviewActions.hidden = !isReview;
      if (agreementConsentRow) agreementConsentRow.hidden = isReview;
      if (agreeObjectDeleteBtn) agreeObjectDeleteBtn.hidden = isPublicView || !window.__gpawayActiveAccount;
      if (!isReview) {
        if (agreementCheckbox) agreementCheckbox.checked = false;
        if (!agreementReadDone) {
          agreementSecondsLeft = 15;
          agreementTimer = setInterval(() => {
            if (--agreementSecondsLeft <= 0) {
              clearInterval(agreementTimer);
              agreementTimer = 0;
              agreementReadDone = true;
            }
            updateAgreementControls();
          }, 1000);
        }
        updateAgreementControls();
      }
      if (window.__gpawayOpenDialog) window.__gpawayOpenDialog(agreeDialog);
      else if (agreeDialog && !agreeDialog.open) agreeDialog.showModal();
    }

    mailSwitch?.addEventListener('change', updateAgreementControls);
    agreementCheckbox?.addEventListener('change', updateAgreementControls);

    const agreeBox = document.getElementById('auth-agree-box');
    agreeBox?.addEventListener('click', (e) => {
      if (e.target === openAgreeBtn || openAgreeBtn?.contains(e.target)) return;
      if (!agreementReadDone) {
        e.preventDefault();
        if (agreeCheck) agreeCheck.checked = false;
        openAgreementModal(false);
      } else if (e.target === agreeBox && agreeCheck) {
        agreeCheck.checked = !agreeCheck.checked;
      }
    });
    agreeCheck?.addEventListener('click', (e) => {
      if (!agreementReadDone) {
        e.preventDefault();
        agreeCheck.checked = false;
        openAgreementModal(false);
      }
    });
    openAgreeBtn?.addEventListener('click', () => openAgreementModal(false));
    openProfileAgreeBtn?.addEventListener('click', () => openAgreementModal(true));
    agreeObjectDeleteBtn?.addEventListener('click', window.gpAction(async () => {
      if (window.__gpawayCloseDialog) await window.__gpawayCloseDialog(agreeDialog);
      else if (agreeDialog.open) agreeDialog.close();
      openDeleteAcctBtn?.click();
    }));
    agreeDialog?.addEventListener('close', () => {
      if (!agreementReadDone) {
        clearInterval(agreementTimer);
        agreementTimer = 0;
      }
    });
    agreeForm?.addEventListener('submit', window.gpAction(async (e) => {
      e.preventDefault();
      // Only the explicit cross-border action confirms cloud use. Checking
      // the terms box or closing the dialog does not provide that consent.
      if (!agreementReadDone || !agreementCheckbox?.checked || !agreeDialog?.open ||
          !agreeConfirmBtn || agreeConfirmBtn.disabled || e.submitter !== agreeConfirmBtn) return;
      agreementConfirmed = true;
      submittedMailChoice = null;
      if (mailSwitch && !mailSwitch.disabled && mailObservation) {
        if (!mailObservation.decided || mailSwitch.checked!==mailObservation.subscribed)
          submittedMailChoice = {subscribed:mailSwitch.checked,observed:mailObservation.changedAt};
      }
      if (agreeCheck) agreeCheck.checked = true;
      showError('');
      if (window.__gpawayCloseDialog) await window.__gpawayCloseDialog(agreeDialog);
      else if (agreeDialog.open) agreeDialog.close();
    }));

    /* Native Settings Subpage Push/Pop Navigation (NOT popups!) */
    const settingsPageEl = document.getElementById('settings-page');
    settingsRootView.prepend(settingsPageHead);
    const settingsPanels = [settingsRootView, ...settingsSubpages];
    const settingsDetails = new Map();
    for (const [id, parent] of [
      ['rules-dialog', 'rules'], ['export-dialog', 'backup'], ['import-dialog', 'backup'],
      ['change-password-dialog', 'profile']
    ]) {
      const dialog = document.getElementById(id);
      const panel = document.createElement('section');
      panel.className = 'settings-subpage settings-detail-page';
      panel.hidden = true;
      const back = document.createElement('button');
      back.type = 'button';
      back.className = 'settings-back-btn';
      back.textContent = '返回';
      back.addEventListener('click', () => window.__gpawayCloseDialog(dialog));
      panel.append(back);
      settingsPageEl.append(panel);
      settingsPanels.push(panel);
      const anchor = document.createComment(id);
      dialog.before(anchor);
      settingsDetails.set(dialog, { panel, parent, back, anchor });
    }
    // 手机设置区在主内容内独立滚动，详情返回时恢复同一容器的位置。
    const settingsScroller = () => window.matchMedia('(max-width: 760px)').matches
      ? settingsPageEl.closest('main') : document.scrollingElement
    let activeDetail;
    let activeSettingsPanel = settingsRootView;
    let settingsRootScroll = 0;
    // 切换设置面板。
    function switchSettingsPanel(next, scroll = 0) {
      activeSettingsPanel = next;
      for (const panel of settingsPanels) {
        panel.hidden = panel !== next;
        panel.inert = panel !== next;
      }
      if (!settingsPageEl.hidden) {
        settingsScroller().scrollTop = scroll;
        window.__gpawayRevealPanel(next);
      }
    }
    // 打开设置详情。
    window.__gpawayOpenSettingsDetail = dialog => {
      const detail = settingsDetails.get(dialog);
      if (!detail || settingsPageEl.hidden || activeSettingsPanel.id !== 'settings-sub-' + detail.parent) return false;
      if (dialog.open) return true;
      activeDetail = { dialog, previous: activeSettingsPanel, trigger: document.activeElement, scroll: settingsScroller().scrollTop };
      detail.panel.hidden = false;
      detail.panel.inert = false;
      detail.panel.append(dialog);
      dialog.show();
      switchSettingsPanel(detail.panel);
      detail.back.focus({ preventScroll: true });
      return true;
    };
    // 关闭设置详情。
    window.__gpawayCloseSettingsDetail = dialog => {
      const detail = activeDetail;
      if (detail?.dialog !== dialog) return;
      if (detail.closing) return detail.closing;
      const { panel, anchor } = settingsDetails.get(dialog);
      // 完成收尾并返回结果。
      const finish = () => {
        if (activeDetail !== detail) return;
        activeDetail = undefined;
        switchSettingsPanel(detail.previous, detail.scroll);
        dialog.close();
        anchor.after(dialog);
        delete dialog.dataset.closing;
        detail.trigger?.focus({ preventScroll: true });
      };
      const animation = window.__gpawayExitPanel(panel);
      if (!animation) {
        finish();
        return true;
      }
      dialog.dataset.closing = 'true';
      detail.animation = animation;
      detail.closing = animation.finished.catch(() => {}).then(() => {
        finish();
        animation.cancel();
      });
      return detail.closing;
    };
    document.addEventListener('keydown', event => {
      if (event.key !== 'Escape' || !activeDetail || document.querySelector('dialog:modal')) return;
      event.preventDefault();
      window.__gpawayCloseSettingsDetail(activeDetail.dialog);
    });

    // 显示设置首页。
    function showSettingsRoot() {
      const previous = activeDetail?.previous || activeSettingsPanel;
      if (activeDetail) {
        const detail = activeDetail;
        activeDetail = undefined;
        detail.animation?.cancel();
        detail.dialog.close();
        settingsDetails.get(detail.dialog).anchor.after(detail.dialog);
        delete detail.dialog.dataset.closing;
      }
      if (activeSettingsPanel === settingsRootView) return;
      const returnTarget = previous.id.replace('settings-sub-', '');
      switchSettingsPanel(settingsRootView, settingsRootScroll);
      if (settingsPageEl.hidden) return;
      const trigger = settingsRootView.querySelector(`[data-settings-open="${returnTarget}"]`);
      if (!trigger) return;
      trigger.focus({ preventScroll: true });
      // 浏览器可能在 popstate 结束后才恢复滚动位置。若已离开当前入口，保留新的操作。
      requestAnimationFrame(() => {
        if (settingsPageEl.hidden || activeSettingsPanel !== settingsRootView || document.activeElement !== trigger) return;
        const scroller = settingsScroller();
        if (scroller.scrollTop !== settingsRootScroll) scroller.scrollTop = settingsRootScroll;
        // 横竖屏切换或从站内链接进入时，仍可能需要露出入口。
        const bounds = trigger.getBoundingClientRect();
        const top = Math.max(0, settingsPageHead.getBoundingClientRect().bottom);
        const bottom = document.getElementById('mobile-dock')?.getBoundingClientRect().top || window.innerHeight;
        if (bounds.top < top) scroller.scrollTop += bounds.top - top;
        else if (bounds.bottom > bottom) scroller.scrollTop += bounds.bottom - bottom;
      });
    }

    // 打开设置子页。
    function openSettingsSubpage(name) {
      const target = document.getElementById('settings-sub-' + name);
      if (!target) return;
      if (activeSettingsPanel === settingsRootView) settingsRootScroll = settingsScroller().scrollTop;
      if (name === 'profile') {
        const acct = window.__gpawayActiveAccount;
        const prof = readProfile(acct);
        pendingAvatarDataUrl = prof.avatar || '';
        const shown = prof.displayName || (acct ? acct.username : '');
        if (profileDisplayInput) profileDisplayInput.value = prof.displayName || '';
        if (profileDisplayValue) profileDisplayValue.textContent = shown;
        if (profileNameSlot) profileNameSlot.classList.remove('is-editing');
        const profileEmailSlotEl = document.getElementById('profile-email-slot');
        const profileEmailValEl = document.getElementById('profile-email-value');
        const profileEmailInpEl = document.getElementById('profile-email-input');
        const accountsMap = readAccounts();
        const savedEmail = acct?.cloud ? acct.username : (prof.email || (acct && accountsMap[acct.username]?.email) || '').trim();
        if (profileEmailValEl) profileEmailValEl.textContent = savedEmail || '未设置';
        if (profileEmailInpEl) profileEmailInpEl.value = savedEmail;
        if (profileEmailSlotEl) profileEmailSlotEl.classList.remove('is-editing');
        if (profileUserLabel) profileUserLabel.textContent = acct ? '@' + acct.username : '';
        renderAvatarCircle(profileAvatarPreview, pendingAvatarDataUrl);
      }
      switchSettingsPanel(target);
      target.querySelector('[data-settings-back]')?.focus({preventScroll:true});
    }

    document.querySelectorAll('[data-settings-open]').forEach(btn => {
      btn.addEventListener('click', () => openSettingsSubpage(btn.dataset.settingsOpen));
    });
    // The main navigation targets /app/settings even when Settings is already
    // visible. Inline shortcuts still open their own subpage.
    document.querySelectorAll('[data-settings-back], header.masthead [data-page="settings"], #mobile-dock [data-m-tab="settings"]').forEach(btn => {
      btn.addEventListener('click', showSettingsRoot);
    });
    /* Clicking "设置当前学期" from Overview jumps straight into Settings -> 学期设置 */
    document.addEventListener('click', (e) => {
      const link = e.target?.closest?.('.inline-link[data-page="settings"]');
      if (link && !settingsPageEl.hidden) openSettingsSubpage('term');
    });
    if (settingsPageEl) {
      new MutationObserver(() => {
        if (settingsPageEl.hidden) {
          closeMajorOptions();
          showSettingsRoot();
        }
      }).observe(settingsPageEl, { attributes: true, attributeFilter: ['hidden'] });
    }

    /* Interactive Circular Avatar Cropper (Drag + Zoom) */
    let cropImg = null;
    let cropScale = 1;
    let cropOffX = 0;
    let cropOffY = 0;
    let cropDragging = false;
    let cropStartX = 0;
    let cropStartY = 0;

    // 绘制头像裁剪区域。
    function drawCropCanvas() {
      if (!cropCanvas || !cropImg) return;
      const ctx = cropCanvas.getContext('2d');
      const S = cropCanvas.width;
      ctx.clearRect(0, 0, S, S);
      const baseScale = Math.max(S / cropImg.width, S / cropImg.height);
      const drawW = cropImg.width * baseScale * cropScale;
      const drawH = cropImg.height * baseScale * cropScale;
      const maxX = Math.max(0, (drawW - S) / 2);
      const maxY = Math.max(0, (drawH - S) / 2);
      cropOffX = Math.max(-maxX, Math.min(maxX, cropOffX));
      cropOffY = Math.max(-maxY, Math.min(maxY, cropOffY));
      const dx = (S - drawW) / 2 + cropOffX;
      const dy = (S - drawH) / 2 + cropOffY;
      ctx.drawImage(cropImg, dx, dy, drawW, drawH);
    }

    cropZoom?.addEventListener('input', () => {
      cropScale = parseFloat(cropZoom.value) || 1;
      drawCropCanvas();
    });
    cropStage?.addEventListener('pointerdown', (e) => {
      if (!cropImg) return;
      cropDragging = true;
      cropStartX = e.clientX - cropOffX;
      cropStartY = e.clientY - cropOffY;
      try { cropStage.setPointerCapture(e.pointerId); } catch {}
    });
    cropStage?.addEventListener('pointermove', (e) => {
      if (!cropDragging) return;
      cropOffX = e.clientX - cropStartX;
      cropOffY = e.clientY - cropStartY;
      drawCropCanvas();
    });
    // 结束裁剪拖动。
    const endCropDrag = () => { cropDragging = false; };
    cropStage?.addEventListener('pointerup', endCropDrag);
    cropStage?.addEventListener('pointercancel', endCropDrag);

    const avatarActionDialog = document.getElementById('avatar-action-dialog');
    const avatarActionPreview = document.getElementById('avatar-action-preview');
    profileAvatarPreview?.addEventListener('click', () => {
      const acct = window.__gpawayActiveAccount;
      const curAvatar = acct ? (readProfile(acct).avatar || '') : pendingAvatarDataUrl;
      renderAvatarCircle(avatarActionPreview, curAvatar);
      if (profileAvatarReset) profileAvatarReset.disabled = !curAvatar;
      window.__gpawayOpenDialog?.(avatarActionDialog);
    });
    profileAvatarUpload?.addEventListener('click', () => {
      profileAvatarFile?.click();
      if (avatarActionDialog?.open) {
        if (window.__gpawayCloseDialog) window.__gpawayCloseDialog(avatarActionDialog);
        else avatarActionDialog.close();
      }
    });
    profileAvatarFile?.addEventListener('change', () => {
      const file = profileAvatarFile.files?.[0];
      if (!file) return;
      const reader = new FileReader();
      // 处理加载完成事件。
      reader.onload = () => {
        const img = new Image();
        // 处理加载完成事件。
        img.onload = () => {
          cropImg = img;
          cropScale = 1;
          cropOffX = 0;
          cropOffY = 0;
          if (cropZoom) cropZoom.value = '1';
          drawCropCanvas();
          window.__gpawayOpenDialog?.(cropDialog);
        };
        img.src = String(reader.result || '');
      };
      reader.readAsDataURL(file);
      profileAvatarFile.value = '';
    });

    cropForm?.addEventListener('submit', window.gpAction(async (e) => {
      e.preventDefault();
      if (!cropCanvas || !cropImg) return;
      const out = document.createElement('canvas');
      out.width = 256; out.height = 256;
      const octx = out.getContext('2d');
      octx.drawImage(cropCanvas, 0, 0, 256, 256);
      pendingAvatarDataUrl = out.toDataURL('image/jpeg', 0.88);
      renderAvatarCircle(profileAvatarPreview, pendingAvatarDataUrl);
      const acct = window.__gpawayActiveAccount;
      if (acct) {
        const cur = readProfile(acct);
        saveProfile(acct, { ...cur, avatar: pendingAvatarDataUrl });
        syncAccountBadge();
      }
      if (window.__gpawayCloseDialog) await window.__gpawayCloseDialog(cropDialog);
      else cropDialog.close();
      if (acct && acct === window.__gpawayActiveAccount) window.__gpawayAnnounce?.('头像已更新');
    }));

    profileAvatarReset?.addEventListener('click', window.gpAction(async () => {
      pendingAvatarDataUrl = '';
      renderAvatarCircle(profileAvatarPreview, '');
      renderAvatarCircle(avatarActionPreview, '');
      const acct = window.__gpawayActiveAccount;
      if (acct) {
        const cur = readProfile(acct);
        saveProfile(acct, { ...cur, avatar: '' });
        syncAccountBadge();
      }
      if (avatarActionDialog?.open) {
        if (window.__gpawayCloseDialog) await window.__gpawayCloseDialog(avatarActionDialog);
        else avatarActionDialog.close();
      }
      if (acct && acct === window.__gpawayActiveAccount) window.__gpawayAnnounce?.('已恢复默认头像');
    }));

    const profileNameSlot = document.getElementById('profile-name-slot');
    // 切换姓名编辑状态。
    function setNameEditing(editing) {
      if (!profileNameSlot) return;
      if (profileForm) profileForm.hidden = false;
      profileNameSlot.classList.toggle('is-editing', Boolean(editing));
      if (editing) {
        const acct = window.__gpawayActiveAccount;
        const cur = readProfile(acct);
        if (profileDisplayInput) {
          profileDisplayInput.value = cur.displayName || '';
          setTimeout(() => window.__gpawaySafeFocus?.(profileDisplayInput), 80);
        }
      }
    }
    /* Mobile Centered Liquid Glass Modal for Editing Display Name / Email */
    const pfDialog = document.getElementById('profile-field-dialog');
    const pfForm = document.getElementById('profile-field-form');
    const pfTitle = document.getElementById('profile-field-title');
    const pfLabel = document.getElementById('profile-field-label');
    const pfInput = document.getElementById('profile-field-input');
    const pfError = document.getElementById('profile-field-error');
    let activeProfileField = 'name';

    // 打开资料字段编辑框。
    function openProfileFieldModal(field) {
      const acct = window.__gpawayActiveAccount;
      if (!acct || !pfDialog) return;
      activeProfileField = field;
      const cur = readProfile(acct);
      const accountsMap = readAccounts();
      const pfSubhint = document.getElementById('profile-field-subhint');
      if (pfError) pfError.textContent = '';
      if (field === 'email') {
        if (pfTitle) pfTitle.textContent = '编辑电子邮件';
        if (pfLabel) pfLabel.textContent = '电子邮件';
        if (pfSubhint) { pfSubhint.textContent = '用于找回密码验证'; pfSubhint.hidden = false; }
        if (pfInput) {
          pfInput.type = 'email';
          pfInput.inputMode = 'email';
          pfInput.maxLength = 64;
          pfInput.placeholder = '请输入电子邮箱';
          pfInput.value = (cur.email || accountsMap[acct.username]?.email || '').trim();
        }
      } else {
        if (pfTitle) pfTitle.textContent = '编辑自定义用户名';
        if (pfLabel) pfLabel.textContent = '自定义用户名';
        if (pfSubhint) { pfSubhint.textContent = ''; pfSubhint.hidden = true; }
        if (pfInput) {
          pfInput.type = 'text';
          pfInput.inputMode = 'text';
          pfInput.maxLength = 24;
          pfInput.placeholder = '请输入自定义用户名';
          pfInput.value = cur.displayName || '';
        }
      }
      window.__gpawayOpenDialog?.(pfDialog);
    }
    pfDialog?.querySelectorAll('[data-close]').forEach(btn => {
      btn.addEventListener('click', () => {
        if (window.__gpawayCloseDialog) window.__gpawayCloseDialog(pfDialog);
        else pfDialog.close();
      });
    });
    pfInput?.addEventListener('input', () => { if (pfError) pfError.textContent = ''; });
    pfForm?.addEventListener('submit', window.gpAction(async (e) => {
      e.preventDefault();
      const acct = window.__gpawayActiveAccount;
      if (!acct) return;
      const val = (pfInput?.value || '').trim();
      const cur = readProfile(acct);
      if (activeProfileField === 'email') {
        if (val && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(val)) {
          if (pfError) pfError.textContent = '请输入有效的电子邮箱地址。';
          return;
        }
        saveProfile(acct, { ...cur, email: val });
        try {
          const accounts = readAccounts();
          if (Object.hasOwn(accounts, acct.username)) {
            accounts[acct.username].email = val;
            saveAccounts(accounts);
          }
        } catch {}
        if (profileEmailValue) profileEmailValue.textContent = val || '未设置';
        if (window.__gpawayCloseDialog) await window.__gpawayCloseDialog(pfDialog);
        else pfDialog.close();
        if (acct === window.__gpawayActiveAccount) window.__gpawayAnnounce?.(val ? '电子邮件已保存' : '已清除电子邮件');
      } else {
        saveProfile(acct, { ...cur, displayName: val, avatar: pendingAvatarDataUrl || cur.avatar || '' });
        if (profileDisplayValue) profileDisplayValue.textContent = val || acct.username;
        syncAccountBadge();
        if (window.__gpawayCloseDialog) await window.__gpawayCloseDialog(pfDialog);
        else pfDialog.close();
        if (acct === window.__gpawayActiveAccount) window.__gpawayAnnounce?.('自定义用户名已保存');
      }
    }));

    profileEditNameBtn?.addEventListener('click', () => {
      if (window.__gpawayIsMobile?.()) openProfileFieldModal('name');
      else setNameEditing(true);
    });
    profileCancelNameBtn?.addEventListener('click', () => setNameEditing(false));
    profileDisplayInput?.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') { e.preventDefault(); setNameEditing(false); }
    });

    profileForm?.addEventListener('submit', (e) => {
      e.preventDefault();
      const acct = window.__gpawayActiveAccount;
      if (!acct) return;
      const cur = readProfile(acct);
      const displayName = (profileDisplayInput?.value || '').trim();
      saveProfile(acct, { ...cur, displayName, avatar: pendingAvatarDataUrl || cur.avatar || '' });
      if (profileDisplayValue) profileDisplayValue.textContent = displayName || acct.username;
      setNameEditing(false);
      syncAccountBadge();
      window.__gpawayAnnounce?.('自定义用户名已保存');
    });

    /* Settings -> Profile Email Inline Editor */
    const profileEmailSlot = document.getElementById('profile-email-slot');
    const profileEmailValue = document.getElementById('profile-email-value');
    const profileEmailForm = document.getElementById('profile-email-form');
    const profileEmailInput = document.getElementById('profile-email-input');
    const profileEditEmailBtn = document.getElementById('profile-edit-email-btn');
    const profileCancelEmailBtn = document.getElementById('profile-cancel-email-btn');
    // 切换邮箱编辑状态。
    function setEmailEditing(editing) {
      if (!profileEmailSlot) return;
      if (profileEmailForm) profileEmailForm.hidden = false;
      profileEmailSlot.classList.toggle('is-editing', Boolean(editing));
      if (editing) {
        const acct = window.__gpawayActiveAccount;
        const cur = readProfile(acct);
        const accountsMap = readAccounts();
        const curEmail = (cur.email || (acct && accountsMap[acct.username]?.email) || '').trim();
        if (profileEmailInput) {
          profileEmailInput.value = curEmail;
          setTimeout(() => window.__gpawaySafeFocus?.(profileEmailInput), 80);
        }
      }
    }
    // 控制重发邮件冷却时间。
    function emailResendCooldown(button) {
      let deadline = 0;
      let timer;
      // 渲染当前视图。
      function render() {
        const seconds = Math.max(0, Math.ceil((deadline - Date.now()) / 1000));
        button.disabled = seconds > 0;
        button.textContent = seconds > 0 ? `${seconds} 秒后可重发` : '重新发送验证码';
        if (seconds > 0) timer = setTimeout(render, 1000);
      }
      return {
        // 开始当前流程。
        start(until = Date.now() + 60_000) {
          clearTimeout(timer);
          deadline = until;
          render();
        },
        // 重置当前状态。
        reset() {
          clearTimeout(timer);
          deadline = 0;
          render();
        }
      };
    }

    // 绑定敏感操作邮箱验证。
    function bindSensitiveEmail(form, dialog, id, errorMessage, confirm, sendCode) {
      const send = document.getElementById(id + '-send');
      const code = document.getElementById(id + '-code');
      const submit = form.querySelector('button[type="submit"]');
      const cooldown = emailResendCooldown(send);
      let busy = false;
      let generation = 0;

      // 生成提示信息。
      function message(text) {
        errorMessage.textContent = text;
        errorMessage.hidden = !text;
      }

      // 重置当前状态。
      function reset() {
        generation++;
        cooldown.reset();
        showButtonSpinner(send);
        send.textContent = '发送验证码';
        code.value = '';
        code.parentElement.hidden = true;
        submit.disabled = true;
        message('');
      }
      reset();
      dialog.addEventListener('close', reset);

      send.addEventListener('click', async () => {
        if (busy) return;
        const requestGeneration = generation;
        busy = true;
        send.disabled = true;
        showButtonSpinner(send, '正在发送验证码');
        submit.disabled = true;
        message('');
        try {
          const result = await sendCode();
          if (generation !== requestGeneration) return;
          code.value = result?.inlineCode || '';
          if (code.parentElement.hidden) {
            code.parentElement.hidden = false;
            window.__gpawayRevealPanel?.(code.parentElement);
          }
          cooldown.start();
          window.__gpawaySafeFocus?.(code, { preventScroll: true });
        } catch (error) {
          if (generation !== requestGeneration) return;
          if (error?.status === 429) cooldown.start();
          else send.disabled = false;
          message(error.message || '验证码暂时无法发送，请稍后重试。');
        } finally {
          busy = false;
          if (generation === requestGeneration) {
            showButtonSpinner(send);
            submit.disabled = code.parentElement.hidden;
          }
        }
      });

      form.addEventListener('submit', window.gpAction(async event => {
        event.preventDefault();
        if (busy || submit.disabled || dialog.dataset.closing) return;
        const token = code.value.trim();
        if (!/^\d{6}$/.test(token)) {
          message('请输入当前邮箱收到的 6 位数字验证码。');
          return;
        }
        busy = true;
        submit.disabled = true;
        message('');
        try {
          await confirm(token);
        } catch (error) {
          message(error.message || '操作未完成，请重试。');
        } finally {
          busy = false;
          submit.disabled = code.parentElement.hidden;
        }
      }));
    }

    const emailChangeDialog = document.getElementById('cloud-email-change');
    const emailChangeForm = document.getElementById('cloud-email-change-form');
    const emailChangeNew = document.getElementById('cloud-email-new');
    const emailChangeOldCode = document.getElementById('cloud-email-old-code');
    const emailChangeNewCode = document.getElementById('cloud-email-new-code');
    const emailChangeCodes = document.getElementById('cloud-email-change-codes');
    const emailChangeStatus = document.getElementById('cloud-email-change-status');
    const emailChangeSubmit = emailChangeForm.querySelector('.dialog-actions button[type=submit]');
    const emailChangeResend = document.getElementById('cloud-email-resend');
    const emailChangeCooldown = emailResendCooldown(emailChangeResend);
    let emailChange;
    // 展示待确认邮箱变更。
    function showPendingEmailChange(change, animate = false) {
      emailChangeNew.value = change.requested;
      emailChangeNew.readOnly = true;
      emailChangeOldCode.readOnly = change.oldVerified;
      emailChangeOldCode.placeholder = change.oldVerified ? '已验证' : '';
      document.getElementById('cloud-email-old-label').textContent = `原邮箱验证码（${change.original}）`;
      document.getElementById('cloud-email-new-label').textContent = `新邮箱验证码（${change.requested}）`;
      emailChangeCodes.hidden = false;
      if (animate) window.__gpawayRevealPanel?.(emailChangeCodes);
      emailChangeSubmit.textContent = '验证并更换';
      emailChangeCooldown.start(change.retryAt);
    }

    profileEditEmailBtn?.addEventListener('click', window.gpAction(async () => {
      const account = window.__gpawayActiveAccount;
      if (!account?.cloud || emailChangeDialog.open) return;
      const progressKey = 'gpaway.email-change.v1:' + account.keyId;
      const change = { original: account.username, requested: null, retryAt: 0, oldVerified: false, progressKey };
      emailChange = change;
      emailChangeForm.reset();
      emailChangeNew.readOnly = false;
      emailChangeOldCode.readOnly = false;
      emailChangeCodes.hidden = true;
      emailChangeStatus.textContent = '';
      emailChangeSubmit.textContent = '发送验证码';
      emailChangeSubmit.disabled = true;
      window.__gpawayOpenDialog(emailChangeDialog);
      try {
        const pending = await window.__gpawayCloud.pendingEmailChange();
        if (emailChange !== change || !pending) return;
        change.original = pending.original;
        change.retryAt = pending.sentAt + 60_000;
        if (Date.now() >= pending.sentAt + 300_000) {
          emailChangeStatus.textContent = '上次验证码已过期，请输入新邮箱并重新发送。';
          sessionStorage.removeItem(progressKey);
          return;
        }
        change.pending = pending;
        emailChangeStatus.textContent = '重新输入上次的新邮箱可继续验证，也可以填入其他地址。';
      } catch {
        if (emailChange === change) emailChangeStatus.textContent = '暂时无法查看上次的发信记录。';
      } finally {
        if (emailChange === change) emailChangeSubmit.disabled = false;
      }
    }));
    emailChangeNew.addEventListener('input', () => {
      const pending = emailChange?.pending;
      if (!emailChange || emailChange.requested) return;
      const canResume = pending && Date.now() < pending.sentAt + 300_000 &&
        emailChangeNew.value.trim().toLowerCase() === pending.requested.toLowerCase();
      emailChangeSubmit.textContent = canResume ? '继续验证' : '发送验证码';
    });
    emailChangeDialog.addEventListener('close', () => {
      emailChange = undefined;
      emailChangeCooldown.reset();
      showButtonSpinner(emailChangeSubmit);
      showButtonSpinner(emailChangeResend);
    });
    // 提交邮箱变更。
    async function submitEmailChangeForm(event) {
      event.preventDefault();
      const change = emailChange;
      const account = window.__gpawayActiveAccount;
      const resending = event.currentTarget === emailChangeResend;
      if (!change || emailChangeSubmit.disabled || (resending && (!change.requested || emailChangeResend.disabled))) return;
      emailChangeStatus.textContent = '';
      emailChangeSubmit.disabled = true;
      const sendButton = resending ? emailChangeResend : emailChangeSubmit;
      try {
        if (!change.requested || resending) {
          const next = emailChangeNew.value.trim();
          if (!emailChangeNew.validity.valid || next.toLowerCase() === change.original.toLowerCase()) {
            emailChangeStatus.textContent = '请输入不同于当前邮箱的有效地址。';
            return;
          }
          const pending = change.pending;
          if (!resending && pending && Date.now() < pending.sentAt + 300_000 &&
              next.toLowerCase() === pending.requested.toLowerCase()) {
            change.requested = pending.requested;
            change.sentAt = pending.sentAt;
            change.oldVerified = sessionStorage.getItem(change.progressKey) === String(pending.sentAt);
            showPendingEmailChange(change, true);
            emailChangeStatus.textContent = '请继续使用已发送的验证码。';
            return;
          }
          const remaining = Math.ceil((change.retryAt - Date.now()) / 1000);
          if (remaining > 0) {
            emailChangeStatus.textContent = `请等待 ${remaining} 秒后再发送验证码。`;
            return;
          }
          showButtonSpinner(sendButton, '正在发送验证码');
          const sentAt = await window.__gpawayCloud.requestEmailChange(next);
          if (emailChange !== change) return;
          change.requested = next;
          change.sentAt = sentAt;
          change.retryAt = sentAt + 60_000;
          sessionStorage.removeItem(change.progressKey);
          change.oldVerified = false;
          emailChangeOldCode.readOnly = false;
          emailChangeOldCode.value = '';
          emailChangeNewCode.value = '';
          showPendingEmailChange(change, emailChangeCodes.hidden);
          emailChangeStatus.textContent = '请查收原邮箱和新邮箱中的验证码。';
          return;
        }
        const oldCode = emailChangeOldCode.value.trim();
        const newCode = emailChangeNewCode.value.trim();
        if ((!change.oldVerified && !/^\d{6}$/.test(oldCode)) || !/^\d{6}$/.test(newCode)) {
          emailChangeStatus.textContent = '请输入原邮箱和新邮箱各自的 6 位数字验证码。';
          return;
        }
        showButtonSpinner(sendButton, '正在验证');
        if (!change.oldVerified) {
          await window.__gpawayCloud.verifyEmailChange(change.original, oldCode);
          change.oldVerified = true;
          sessionStorage.setItem(change.progressKey, String(change.sentAt));
          emailChangeOldCode.value = '';
          emailChangeOldCode.readOnly = true;
          emailChangeOldCode.placeholder = '已验证';
        }
        await window.__gpawayCloud.verifyEmailChange(change.requested, newCode);
        const confirmed = await window.__gpawayCloud.currentEmail();
        if (!account || account !== window.__gpawayActiveAccount) return;
        if (confirmed?.toLowerCase() !== change.requested.toLowerCase()) throw new Error('Email change is incomplete');
        sessionStorage.removeItem(change.progressKey);
        window.__gpawayActiveAccount.username = confirmed;
        if (profileEmailValue) profileEmailValue.textContent = confirmed;
        syncAccountBadge();
        if (emailChange === change && emailChangeDialog.open) await window.__gpawayCloseDialog(emailChangeDialog);
        if (account === window.__gpawayActiveAccount) window.__gpawayAnnounce?.('电子邮件已更换。');
      } catch (error) {
        if (emailChange === change) {
          if (error?.status === 429) {
            change.retryAt = Date.now() + 60_000;
            if (change.requested) emailChangeCooldown.start(change.retryAt);
            emailChangeStatus.textContent = '请求过于频繁，请稍后重试。已收到的验证码仍可使用。';
          } else {
            emailChangeStatus.textContent = !change.requested || resending
              ? '验证码发送失败，请稍后重试。'
              : '验证未完成，请检查验证码或在到期后重发。';
          }
        }
      } finally {
        if (emailChange === change) {
          showButtonSpinner(sendButton);
          emailChangeSubmit.disabled = false;
        }
      }
    }
    emailChangeForm.addEventListener('submit', submitEmailChangeForm);
    emailChangeResend.addEventListener('click', submitEmailChangeForm);
    profileCancelEmailBtn?.addEventListener('click', () => setEmailEditing(false));
    profileEmailInput?.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') { e.preventDefault(); setEmailEditing(false); }
    });
    profileEmailForm?.addEventListener('submit', (e) => {
      e.preventDefault();
      const acct = window.__gpawayActiveAccount;
      if (!acct) return;
      const email = (profileEmailInput?.value || '').trim();
      if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        window.__gpawayAnnounce?.('请输入有效的电子邮箱地址');
        return;
      }
      const cur = readProfile(acct);
      saveProfile(acct, { ...cur, email });
      try {
        const accounts = readAccounts();
        if (Object.hasOwn(accounts, acct.username)) {
          accounts[acct.username].email = email;
          saveAccounts(accounts);
        }
      } catch {}
      if (profileEmailValue) profileEmailValue.textContent = email || '未设置';
      setEmailEditing(false);
      window.__gpawayAnnounce?.(email ? '电子邮件已保存' : '已清除电子邮件');
    });

    /* Always-on Semester Detection & Onboarding Dialog (Grade + Semester) */
    let termCheckTimer = 0;
    let setupOwner = '';
    // 检查当前学期提示。
    function checkCurrentTermPrompt(delayMs = 160) {
      clearTimeout(termCheckTimer);
      termCheckTimer = setTimeout(() => {
        if (!window.__gpawayActiveAccount || appShell.hidden) return;
        if (!onboardingDialog || onboardingDialog.open) return;
        if (!window.__gpawayActiveAccount.needsSetup) return;
        if (window.__gpawayGetCurrentTerm?.() && window.__gpawayGetEnrollmentYear?.()) return;
        if (document.querySelector('dialog[open]')) return;
        const majorFields = document.getElementById('onboarding-major-fields');
        majorFields.hidden = !window.__gpawayNeedsMajor();
        if (!majorFields.hidden) resetOnboardingMajor();
        setupOwner = window.__gpawayActiveAccount.keyId;
        const obCohort = document.getElementById('onboarding-cohort');
        if (obCohort) {
          const preset = window.__gpawayGetEnrollmentYear?.();
          obCohort.value = (preset && preset >= 2018 && preset <= 2035) ? String(preset) : '';
        }
        document.getElementById('onboarding-error').hidden = true;
        window.__gpawayOpenDialog?.(onboardingDialog);
      }, delayMs);
    }
    window.__gpawayCheckCurrentTerm = checkCurrentTermPrompt;
    document.querySelectorAll('dialog').forEach((dlg) => {
      if (dlg === onboardingDialog) return;
      dlg.addEventListener('close', () => checkCurrentTermPrompt(180));
    });
    onboardingDialog?.addEventListener('cancel', (e) => e.preventDefault());
    const setupFeedback = document.getElementById('onboarding-error');
    onboardingForm?.addEventListener('change', ({target}) => {
      if (target.id && target.id === setupFeedback.dataset.field && target.validity?.valid) setupFeedback.hidden = true;
    });
    onboardingForm?.addEventListener('submit', window.gpAction(async (e) => {
      e.preventDefault();
      const account = window.__gpawayActiveAccount;
      if (!setupOwner || account?.keyId !== setupOwner || !account.needsSetup) return;
      const obCohortEl = document.getElementById('onboarding-cohort');
      const obCohortYear = obCohortEl ? parseInt(obCohortEl.value, 10) : null;
      if (obCohortEl && (!obCohortYear || obCohortYear < 2018 || obCohortYear > 2035)) {
        setupFeedback.dataset.field = 'onboarding-cohort';
        setupFeedback.textContent = '请选择入学年份。';
        setupFeedback.hidden = false;
        obCohortEl.focus();
        return;
      }
      const major = window.__gpawayNeedsMajor()
        ? document.getElementById('onboarding-major').value : window.__gpawayGetMajor();
      try {
        window.__gpawayCompleteSetup(major, obCohortYear);
        account.needsSetup = false;
        setupOwner = '';
      } catch (error) {
        setupFeedback.dataset.field = major ? '' : 'onboarding-major';
        setupFeedback.textContent = error.message;
        setupFeedback.hidden = false;
        return;
      }
      try {
        if (window.__gpawayCloseDialog) await window.__gpawayCloseDialog(onboardingDialog);
        else onboardingDialog.close();
      } catch {
        try { onboardingDialog.close(); } catch {}
      }
      if (account === window.__gpawayActiveAccount) window.__gpawayAnnounce?.('学业计划已设置');
    }));

    // 返回认证界面。
    function leaveToAuthPage() {
      const exitMs = reduceMotion.matches ? 0 : 140;
      appShell.classList.add('is-exiting');
      setTimeout(() => {
        try { localStorage.removeItem(SESSION_KEY); sessionStorage.removeItem(SESSION_KEY); } catch {}
        window.__gpawayDismissToast?.();
        window.__gpawayActiveAccount = null;
        syncAccountBadge();
        appShell.hidden = true;
        appShell.classList.remove('is-exiting');

        userInput.value = '';
        setMode('login');

        authPage.hidden = false;
        authPage.scrollTop = 0;
        window.scrollTo(0, 0);
        requestAnimationFrame(() => {
          window.__gpawaySafeFocus?.(userInput);
          transitioning = false;
        });
      }, exitMs);
    }

    // 打开暂停通知。
    function openSuspensionNotice() {
      window.__gpawayOpenDialog(document.getElementById('account-suspended-dialog'));
    }
    window.__gpawayShowSuspension = openSuspensionNotice;

    // 展示错误信息。
    function showError(msg) {
      errorEl.textContent = msg;
      errorEl.classList.toggle('is-visible', Boolean(msg));
    }

    // 触发抖动提示。
    function triggerShake() {
      if (reduceMotion.matches) return;
      form.classList.remove('is-shaking');
      void form.offsetWidth;
      form.classList.add('is-shaking');
    }
    form.addEventListener('animationend', (e) => {
      if (e.animationName === 'auth-shake') form.classList.remove('is-shaking');
    });

    // 进入密码步骤。
    function openPasswordStep() {
      if (!userInput.validity.valid) {
        showError('请输入有效的电子邮件地址。');
        userInput.focus();
        return;
      }
      showError('');
      passStepOpen = true;
      setAuthReveal(forgotRow, mode === 'login');
      setAuthReveal(passReveal, true);
      setAuthReveal(confirmReveal, mode === 'register');
      stepNextBtn.classList.add('is-done');
      stepNextBtn.tabIndex = -1;
      submitBtn.textContent = mode === 'register' ? '继续验证邮箱' : '登录';
      cardSubtitle.textContent = mode === 'register' ? '请设置密码，再验证邮箱。' : '请输入电子邮件对应的密码。';
      passInput.focus({ preventScroll: true });
    }

    const forgotRow = document.getElementById('auth-forgot-row');
    const authTerms = form.querySelector('.auth-footnote-reveal');

    // 切换认证内容显示。
    function setAuthReveal(field, open) {
      field.inert = !open;
      field.classList.toggle('is-collapsed', !open);
    }

    // 换邮箱、切换表单或离开时同时清空两次输入，并恢复默认掩码。
    function resetPasswordStep() {
      passInput.value = '';
      confirmInput.value = '';
      setMaskedInput(passInput, true);
      setMaskedInput(confirmInput, true);
      togglePass.textContent = '显示';
      passStepOpen = false;
      setAuthReveal(forgotRow, false);
      setAuthReveal(passReveal, false);
      setAuthReveal(confirmReveal, false);
      stepNextBtn.classList.remove('is-done');
      stepNextBtn.tabIndex = 0;
      cardSubtitle.textContent = mode === 'register' ? '请输入电子邮件地址以创建账号。' : '请输入电子邮件地址以继续。';
      submitBtn.textContent = '继续';
    }

    // 设置当前模式。
    function setMode(nextMode) {
      const changed = mode !== nextMode;
      mode = nextMode;
      tabsWrap.dataset.mode = mode;
      tabButtons.forEach(btn => btn.setAttribute('aria-selected', String(btn.dataset.authMode === mode)));
      const registering = mode === 'register';
      showError('');
      if (changed) userInput.value = '';
      resetPasswordStep();
      resetAgreementState();
      userInput.readOnly = false;
      passInput.autocomplete = registering ? 'new-password' : 'current-password';
      userReveal.classList.remove('is-collapsed');
      setAuthReveal(agreeReveal, false);
      setAuthReveal(authTerms, !registering);
      cardTitle.textContent = registering ? '创建账号' : '账号登录';
      if (!form.contains(document.activeElement)) window.__gpawaySafeFocus?.(userInput, { preventScroll: true });
    }

    tabButtons.forEach(btn => btn.addEventListener('click', () => {
      setMode(btn.dataset.authMode);
      const current = currentAuthRoute();
      if (current !== mode && (current || mode === 'register')) {
        const entry = location.hash === '#subscription' ? { gpawaySubscription: true } : history.state;
        history.replaceState(entry, '', authFormPath(mode));
        if (mobileAuthLayout.matches) authPage.dataset.mobileRoute = mode;
      }
    }));

    const mobileAuthLayout = window.matchMedia('(max-width: 760px)');
    const mOpenLoginBtn = document.getElementById('m-open-login');
    const mAuthCloseBtn = document.getElementById('mobile-auth-close');

    // 判断当前认证路由。
    function currentAuthRoute() {
      if (location.hash === '#login') return 'login';
      if (location.hash === '#register') return 'register';
      return '';
    }

    // <base href="/"> 会把单独的锚点解析到宣传页。只保留站内目的地和已知隐私门户入口，
    // 不把授权回调参数或其他查询内容复制到登录历史中。
    function authFormPath(nextMode) {
      const path = window.__gpawayCurrentAppDestination?.().split('#')[0] || '/app';
      const portal = new URLSearchParams(location.search).get('privacyReturn');
      const query = /^\/portal\/(?:export|delete|history|account-log|authenticator|passkeys|ai|email)$/.test(portal)
        ? '?privacyReturn=' + encodeURIComponent(portal) : '';
      return path + query + '#' + nextMode;
    }

    const authStage = authPage.querySelector('.auth-stage');
    let routeMotion;
    // 同步移动端认证路径。
    function syncMobileAuthRoute(animate = false, resizing = false) {
      const requested = window.__gpawayActiveAccount ? '' : currentAuthRoute();
      const route = mobileAuthLayout.matches ? requested : '';
      // 桌面切换语言也会重新加载页面。只恢复标签，不恢复邮箱或密码。
      if (!mobileAuthLayout.matches && !resizing && requested && requested !== mode) setMode(requested);
      const previous = authPage.dataset.mobileRoute;
      if ((previous || '') === route) {
        if (!animate) routeMotion?.cancel();
        return;
      }
      routeMotion?.cancel();
      const moving = animate && mobileAuthLayout.matches && !reduceMotion.matches && !authPage.hidden;
      const direction = route ? 1 : -1;
      authPage.setAttribute('aria-labelledby', route ? 'auth-card-title' : 'auth-heading');
      // 横竖屏共用一个表单。仅改变布局，不重置当前步骤，也不把焦点移到返回按钮。
      if (resizing && !authPage.hidden) {
        if (route) authPage.dataset.mobileRoute = mode;
        else delete authPage.dataset.mobileRoute;
        const current = form.contains(document.activeElement) ? document.activeElement : passStepOpen ? passInput : userInput;
        if (!document.querySelector('dialog[open]')) requestAnimationFrame(() => current.scrollIntoView({block:'nearest'}));
        return;
      }
      if (route) {
        setMode(route);
        authPage.dataset.mobileRoute = route;
        mAuthCloseBtn.focus({ preventScroll: true });
      } else {
        delete authPage.dataset.mobileRoute;
        if (form.contains(document.activeElement)) document.activeElement.blur();
        if (passStepOpen) resetPasswordStep();
        if (mobileAuthLayout.matches && !authPage.hidden) {
          mOpenLoginBtn.focus({ preventScroll: true });
        }
      }
      authPage.scrollTop = 0;
      window.scrollTo(0, 0);
      if (moving) {
        routeMotion = authStage.animate([
          { opacity: .76, translate: `${direction * 20}px 0` },
          { opacity: 1, translate: '0 0' }
        ], {duration: 230, easing: 'cubic-bezier(.18,.79,.23,1)'});
      }
    }

    // 打开移动端密码页。
    function openMobilePasswordPage() {
      if (!mobileAuthLayout.matches || currentAuthRoute()) return;
      history.pushState({ gpawayAuth: true, gpawaySubscription: location.hash === '#subscription' }, '', authFormPath('login'));
      syncMobileAuthRoute(true);
    }

    // 返回欢迎页。
    function returnToWelcome() {
      if (history.state?.gpawayAuth) history.back();
      else {
        history.replaceState(null, '', location.pathname + location.search);
        syncMobileAuthRoute(true);
      }
    }

    window.addEventListener('hashchange', () => syncMobileAuthRoute(true));
    mobileAuthLayout.addEventListener('change', () => {
      if (mobileAuthLayout.matches && !authPage.hidden && !window.__gpawayActiveAccount && !currentAuthRoute()
          && (userInput.value || passStepOpen || mode === 'register')) {
        history.pushState({ gpawayAuth: true, gpawaySubscription: location.hash === '#subscription' }, '', authFormPath(mode));
      }
      syncMobileAuthRoute(false, true);
    });
    mOpenLoginBtn.addEventListener('click', openMobilePasswordPage);
    const emailDialog = document.getElementById('auth-email-dialog');
    const emailForm = document.getElementById('auth-email-form');
    const emailAddress = document.getElementById('auth-email-address');
    const emailError = document.getElementById('auth-email-error');
    const emailSubmit = document.getElementById('auth-email-submit');

    // 显示按钮加载动画。
    function showButtonSpinner(button, label = '') {
      button.toggleAttribute('data-login-spinner', Boolean(label));
      if (label) {
        button.setAttribute('aria-busy', 'true');
        button.setAttribute('aria-label', label);
      } else {
        button.removeAttribute('aria-busy');
        button.removeAttribute('aria-label');
      }
    }

    let providerButton;
    let providerResetTimer;
    // 重置第三方登录按钮。
    function resetProviderButton(button = providerButton) {
      if (!button || providerButton !== button) return;
      clearTimeout(providerResetTimer);
      button.disabled = false;
      showButtonSpinner(button);
      providerButton = undefined;
    }
    window.addEventListener('pageshow', () => resetProviderButton());

    // 显示通行密钥恢复提示。
    function showPasskeyRecoveryHint() {
      let btn = form.querySelector('.gp-passkey-recovery-hint');
      if (!btn) {
        btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'gp-passkey-recovery-hint';
        btn.textContent = '无法使用通行密钥？使用恢复码验证';
        btn.addEventListener('click', () => {
          window.__gpawayOpenRecoveryLoginDialog?.(userInput.value.trim());
        });
        errorEl.after(btn);
      }
      btn.hidden = false;
    }

    // 使用指定服务商登录。
    async function loginWithProvider(button, provider) {
      if (providerButton) return;
      if (provider === 'passkey') {
        providerButton = button;
        button.disabled = true;
        showError('');
        showButtonSpinner(button, '正在验证通行密钥');
        try {
          await window.__gpawayCloud.passkeyLogin();
        } catch (error) {
          const message = error?.name === 'NotAllowedError' || error?.name === 'AbortError'
            ? '已取消通行密钥验证，请重试或使用恢复码验证。'
            : (error?.message || '通行密钥验证失败，请使用恢复码验证或发送邮件至 support@gpaway.cn 说明情况。');
          showError(message);
          showPasskeyRecoveryHint();
          window.__gpawayAnnounce?.(message);
        } finally {
          resetProviderButton(button);
        }
        return;
      }
      providerButton = button;
      button.disabled = true;
      showError('');
      showButtonSpinner(button, provider === 'microsoft' ? '正在前往 Microsoft' : '正在登录');
      providerResetTimer = setTimeout(() => {
        resetProviderButton(button);
        showError('登录暂未跳转，请重试。');
        window.__gpawayAnnounce?.('登录暂未跳转，请重试。');
      }, 15000);
      try {
        const url = await (provider === 'google'
          ? window.__gpawayCloud.googleLoginUrl()
          : window.__gpawayCloud.socialLoginUrl(provider === 'microsoft' ? 'azure' : provider));
        if (providerButton === button) location.assign(url);
      } catch (error) {
        if (providerButton !== button) return;
        resetProviderButton(button);
        const message = error?.code === 'provider_disabled'
          ? 'Microsoft 登录暂未开放。'
          : '登录暂未完成，请稍后重试。';
        showError(message);
        window.__gpawayAnnounce?.(message);
      }
    }

    const emailCodeFields = document.getElementById('auth-email-code-fields');
    const emailCode = document.getElementById('auth-email-code');
    const emailCodeHelp = document.getElementById('auth-email-code-help');
    const emailResend = document.getElementById('auth-email-resend');
    const emailCooldown = emailResendCooldown(emailResend);
    let emailRequest;
    let sentAddress;
    let emailPurpose = 'login';
    let pendingResetEmail;
    const emailTitle = document.getElementById('auth-email-title');
    const emailPasswordFields = document.getElementById('auth-email-password-fields');
    const emailNewPassword = document.getElementById('auth-email-new-password');
    const emailConfirmPassword = document.getElementById('auth-email-confirm-password');

    // 重置邮箱验证码。
    function resetEmailCode() {
      emailCooldown.reset();
      sentAddress = undefined;
      emailCode.value = '';
      emailCodeFields.hidden = true;
      emailPasswordFields.hidden = true;
      emailNewPassword.value = '';
      emailConfirmPassword.value = '';
      emailSubmit.textContent = '发送验证码';
      emailError.hidden = true;
    }

    // 打开邮箱验证界面。
    async function waitForCloud() {
      if (window.__gpawayCloud) return true;
      await (window.__gpawayEnsureCloud?.() || window.__gpawayCloudReady);
      return Boolean(window.__gpawayCloud);
    }

    function connectionHint() {
      if (window.__gpawayPreviewOnly) return '此预览未启用账号服务，请在 gpaway.cn 登录。';
      return navigator.onLine === false ? '当前处于离线状态，连接网络后请重试。' : '暂时无法连接云端，请稍后重试。';
    }

    function isConnectionError(error) {
      const status = Number(error?.status);
      return navigator.onLine === false || status === 0 || status === 408 || status >= 500 ||
        ['TypeError','TimeoutError','AbortError','AuthRetryableFetchError'].includes(error?.name);
    }

    function retryHint(error) {
      return window.GPAwayI18n?.retryAfterMessage?.(error?.retryAfterSeconds) || '操作过于频繁，请稍后再试。';
    }

    function passwordError(error) {
      if (Number(error?.status) === 429) return retryHint(error);
      if (isConnectionError(error)) return connectionHint();
      switch (error?.code) {
        case 'invalid_credentials': return '更改失败，请检查当前密码，或退出后通过邮箱找回密码。';
        case 'same_password': return '新密码不能与当前密码相同。';
        case 'weak_password': return '新密码强度不足，请换一个更安全的密码。';
        case 'totp_status': return '暂时无法检查动态验证，请稍后重试。';
        case 'totp_cancelled': return '尚未完成动态验证，请重试。';
        case 'credential_check': return '请重新登录并完成验证后再试。';
        default: return '更新失败，请重试。';
      }
    }

    function passwordWarning(warning) {
      return warning === 'sessions'
        ? '密码已更新，但未能确认其他会话已退出。请使用新密码重新登录。'
        : '密码已更新，请使用新密码重新登录。';
    }

    function emailRequestError(error, verifying) {
      if (Number(error?.status) === 429) return retryHint(error);
      if (isConnectionError(error)) return connectionHint();
      if (error?.code === 'totp_status') return passwordError(error);
      return verifying ? '验证或保存失败。请核对验证码，或重新获取后再试。' : '验证码发送失败，请稍后重试。';
    }

    async function openEmailVerification(purpose) {
      if (!await waitForCloud()) {
        showError(connectionHint());
        return;
      }
      emailPurpose = purpose;
      resetEmailCode();
      emailAddress.value = userInput.value.trim();
      emailAddress.readOnly = purpose === 'register';
      emailTitle.textContent = { login: '通过电子邮件验证码登录', register: '验证注册邮箱', reset: '通过邮箱找回密码' }[purpose];
      window.__gpawayOpenDialog(emailDialog);
      window.__gpawaySafeFocus?.(emailAddress, { preventScroll: true });
    }

    emailDialog.addEventListener('close', () => {
      emailRequest = undefined;
      if (pendingResetEmail) void window.__gpawayCloud.discardPending().catch(() => {});
      pendingResetEmail = undefined;
      emailSubmit.disabled = false;
      showButtonSpinner(emailSubmit);
      showButtonSpinner(emailResend);
      emailAddress.readOnly = false;
      resetEmailCode();
    });
    emailAddress.addEventListener('input', resetEmailCode);
    // 软键盘压缩可用高度时，进入下一步或校验失败后也要看得到目标。
    function showEmailField(field) {
      window.__gpawaySafeFocus?.(field, { preventScroll: true });
      requestAnimationFrame(() => {
        if (emailDialog.open && field.getClientRects().length) field.scrollIntoView({ block: 'nearest' });
      });
    }
    function showEmailError(message) {
      emailError.textContent = message;
      emailError.hidden = false;
      emailError.scrollIntoView({ block: 'nearest' });
    }
    // 提交邮箱表单。
    async function submitEmailForm(event) {
      event.preventDefault();
      const resending = event.currentTarget === emailResend;
      if (emailRequest || (resending && (emailResend.disabled || pendingResetEmail))) return;
      emailError.hidden = true;
      const address = emailAddress.value.trim();
      const token = emailCode.value.trim();
      const verifying = !resending && address === sentAddress;
      if (!emailAddress.validity.valid || (verifying && !pendingResetEmail && !/^\d{6}$/.test(token))) {
        showEmailError(emailAddress.validity.valid ? '请输入邮件中的 6 位数字验证码。' : '请输入有效的电子邮件地址。');
        return;
      }
      if (pendingResetEmail && (!emailNewPassword.validity.valid || emailNewPassword.value !== emailConfirmPassword.value)) {
        showEmailError('新密码至少需要 8 个字符，且两次输入须一致。');
        return;
      }
      const request = {};
      const purpose = emailPurpose;
      emailRequest = request;
      emailAddress.readOnly = true;
      emailSubmit.disabled = true;
      const actionButton = resending ? emailResend : emailSubmit;
      showButtonSpinner(actionButton, verifying ? '正在验证' : '正在发送验证码');
      try {
        if (!verifying) {
          if (purpose === 'reset') {
            await window.__gpawayCloud.sendRecoveryCode(address);
          } else if (purpose === 'register') {
            if (resending) await window.__gpawayCloud.resendRegistrationCode(address);
            else await window.__gpawayCloud.sendRegistrationCode(address, passInput.value);
          } else {
            await window.__gpawayCloud.sendEmailCode(address);
          }
          if (emailRequest !== request || !emailDialog.open) return;
          sentAddress = address;
          if (emailCodeFields.hidden) {
            emailCodeFields.hidden = false;
            window.__gpawayRevealPanel?.(emailCodeFields);
          }
          emailCode.value = '';
          emailCooldown.start();
          emailCodeHelp.textContent = purpose === 'register'
            ? '如该邮箱可用于注册，你会收到验证码。已有账号请返回登录。'
            : '验证码已发送，请查看邮箱。';
          emailSubmit.textContent = purpose === 'login' ? '验证并登录' : '验证邮箱';
          showEmailField(emailCode);
          return;
        }
        if (!pendingResetEmail) {
          if (purpose === 'reset') {
            await window.__gpawayCloud.verifyEmailCode(address, token, 'recovery');
          } else if (purpose === 'register') {
            await window.__gpawayCloud.verifyEmailCode(address, token, 'signup');
          } else {
            await window.__gpawayCloud.verifyEmailCode(address, token);
          }
          if (emailRequest !== request || !emailDialog.open) {
            await window.__gpawayCloud.discardPending();
            return;
          }
        }
        if (purpose === 'reset' && !pendingResetEmail) {
          pendingResetEmail = address;
          emailCodeFields.hidden = true;
          emailPasswordFields.hidden = false;
          emailSubmit.textContent = '保存新密码';
          showEmailField(emailNewPassword);
          return;
        }
        if (purpose === 'reset') {
          let warning = await window.__gpawayCloud.setVerifiedPassword(emailNewPassword.value);
          pendingResetEmail = undefined;
          try { await window.__gpawayCloud.discardPending(); }
          catch { warning = 'sessions'; }
          await window.__gpawayCloseDialog(emailDialog);
          window.__gpawayAnnounce?.(warning ? passwordWarning(warning) : '密码已重置，请使用新密码登录。');
        } else {
          if (purpose === 'register') {
            passInput.value = '';
            confirmInput.value = '';
          }
          await window.__gpawayCloseDialog(emailDialog);
          try {
            await window.__gpawayCloud.finishEmailLogin(purpose === 'register');
          } catch {
            await window.__gpawayCloud.discardPending().catch(() => {});
            window.__gpawayAnnounce?.('登录未完成，请重新获取验证码后重试。');
          }
        }
      } catch (error) {
        if (emailRequest !== request || !emailDialog.open) return;
        if (resending && error?.status === 429) {
          const seconds = error.retryAfterSeconds;
          emailCooldown.start(Number.isSafeInteger(seconds) && seconds > 0 && seconds <= 86400 ? Date.now() + seconds * 1000 : undefined);
        }
        showEmailError(pendingResetEmail ? passwordError(error) : emailRequestError(error, verifying));
      } finally {
        if (emailRequest === request) {
          emailRequest = undefined;
          emailAddress.readOnly = purpose === 'register' || Boolean(pendingResetEmail);
          emailSubmit.disabled = false;
          showButtonSpinner(actionButton);
        }
      }
    }
    emailForm.addEventListener('submit', submitEmailForm);
    emailResend.addEventListener('click', submitEmailForm);

    authPage.querySelectorAll('[data-auth-provider]').forEach(button => {
      button.addEventListener('click', () => {
        const provider = button.dataset.authProvider;
        void loginWithProvider(button, provider);
      });
    });
    mAuthCloseBtn.addEventListener('click', returnToWelcome);

    stepNextBtn.addEventListener('click', openPasswordStep);
    userInput.addEventListener('input', () => {
      if (passStepOpen) resetPasswordStep();
    });

    /* Anti-Strong-Password masking for iOS Safari (-webkit-text-security: disc on type="text") */
    const supportsTextSecurity = typeof CSS !== 'undefined' && CSS.supports && CSS.supports('-webkit-text-security', 'disc');
    // 设置掩码输入。
    function setMaskedInput(el, masked) {
      if (!el) return;
      if (supportsTextSecurity) {
        el.type = 'text';
        el.classList.toggle('is-masked', Boolean(masked));
      } else {
        el.type = masked ? 'password' : 'text';
      }
    }
    document.getElementById('auth-forgot-btn').addEventListener('click', () => openEmailVerification('reset'));
    document.getElementById('auth-use-code').addEventListener('click', () => openEmailVerification('login'));
    [passInput, confirmInput, cpCurrent, cpNext, cpConfirm].forEach(el => setMaskedInput(el, true));

    /* Lock pinch-to-zoom on iOS Safari */
    ['gesturestart', 'gesturechange', 'gestureend'].forEach(ev => {
      document.addEventListener(ev, e => e.preventDefault(), { passive: false });
    });

    togglePass.addEventListener('click', () => {
      const currentlyMasked = supportsTextSecurity ? passInput.classList.contains('is-masked') : passInput.type === 'password';
      setMaskedInput(passInput, !currentlyMasked);
      if (mode === 'register') setMaskedInput(confirmInput, !currentlyMasked);
      togglePass.textContent = currentlyMasked ? '隐藏' : '显示';
      window.__gpawaySafeFocus?.(passInput);
    });

    [userInput, passInput, confirmInput].forEach(el => el.addEventListener('input', () => showError('')));

    /* Zero-Overlap Standalone Page Route Transition (#auth-page -> #app-shell) */
    // 进入应用路由。
    function enterAppRoute(session, onEntered) {
      if (form.contains(document.activeElement)) document.activeElement.blur();
      transitioning = true;
      window.__gpawayActiveAccount = session;
      try {
        if (session.cloud) { localStorage.removeItem(SESSION_KEY); sessionStorage.removeItem(SESSION_KEY); }
        else localStorage.setItem(SESSION_KEY, JSON.stringify(session));
      } catch {}
      syncAccountBadge();
      showError('');
      submitBtn.disabled = true;

      const exitMs = reduceMotion.matches ? 0 : 140;
      authPage.classList.add('is-exiting');

      setTimeout(() => {
        authPage.hidden = true;
        if (currentAuthRoute()) {
          const anchor = history.state?.gpawaySubscription === true ? '#subscription' : '';
          history.replaceState(null, '', location.pathname + location.search + anchor);
        }
        syncMobileAuthRoute();
        authPage.classList.remove('is-exiting');
        submitBtn.disabled = false;
        window.__gpawayReloadAccount?.();
        appShell.hidden = false;
        if (!reduceMotion.matches) {
          appShell.classList.add('is-entering');
          setTimeout(() => appShell.classList.remove('is-entering'), 210);
        }
        transitioning = false;
        checkCurrentTermPrompt(280);
        if (window.__gpawayActiveAccount === session) onEntered?.();
      }, exitMs);
    }

    // Only consume a choice made at confirmation, for this address and login attempt.
    let pendingMailChoice = null;
    window.__gpawayTakeMailChoice = address => {
      const choice = pendingMailChoice;
      pendingMailChoice = null;
      return choice && choice.address === address?.trim().toLowerCase() ? choice.preference : null;
    };
    userInput.addEventListener('input', () => { pendingMailChoice = null; });
    window.__gpawayReadCloudAgreement = async (address, preference) => {
      pendingMailChoice = null;
      submittedMailChoice = null;
      // Only the pre-registration UI can supply the explicit "new" sentinel.
      const state=preference;
      mailObservation = state?.decided===false && state?.subscribed===false
        ? {decided:false,subscribed:false,changedAt:null}
        : state?.decided===true && typeof state.subscribed==='boolean' && typeof state.changedAt==='string'
          ? {decided:true,subscribed:state.subscribed,changedAt:state.changedAt} : null;
      if (mailSwitch) {
        mailSwitch.disabled = !mailObservation;
        // Only preselect a first choice. A prior opt-out, a missing
        // preference response or a closed dialog cannot start a subscription.
        mailSwitch.checked = mailObservation?.decided === false || mailObservation?.subscribed === true;
      }
      await window.GPAwayLegalReady;
      return new Promise(resolve => {
        resetAgreementState();
        openAgreementModal(false);
        agreeDialog.addEventListener('close', () => {
          if (agreementConfirmed) {
            if (address && submittedMailChoice) pendingMailChoice = {address:address.trim().toLowerCase(),preference:submittedMailChoice};
          }
          resolve(agreementConfirmed);
        }, { once: true });
      });
    };
    window.__gpawayEnterCloud = enterAppRoute;

    form.addEventListener('submit', window.gpAction(async event => {
      event.preventDefault();
      if (transitioning || submitBtn.disabled) return;
      if (!passStepOpen) { openPasswordStep(); return; }
      if (!userInput.validity.valid || !passInput.value) {
        showError('请输入有效的电子邮件地址和密码。');
        return;
      }
      if (mode === 'register' && (passInput.value.length < 8 || passInput.value !== confirmInput.value)) {
        showError('密码至少需要 8 个字符，且两次输入须一致。');
        return;
      }
      showError('');
      submitBtn.disabled = true;
      try {
        if (!await waitForCloud()) { showError(connectionHint()); return; }
        if (transitioning || window.__gpawayActiveAccount?.cloud) return;
        if (mode === 'register') {
          if (!await window.__gpawayReadCloudAgreement(userInput.value.trim(),{decided:false,subscribed:false})) {
            showError('未同意协议，已取消注册。');
            return;
          }
          openEmailVerification('register');
        } else {
          await window.__gpawayCloud.passwordLogin(userInput.value.trim(), passInput.value);
        }
      } catch (error) {
        const status = Number(error?.status);
        if (status === 429) showError(retryHint(error));
        else if (mode !== 'register' && error?.code === 'invalid_credentials') {
          showError('电子邮件或密码不正确。');
          triggerShake();
        } else if (status >= 500 || !status || navigator.onLine === false)
          showError(connectionHint());
        else showError(mode === 'register' ? '暂时无法创建账号，请重试。' : '登录暂未完成，请稍后重试。');
      } finally {
        if (!transitioning) submitBtn.disabled = false;
      }
    }));

    lockBtn?.addEventListener('click', () => window.__gpawayOpenLogoutDialog?.());

    logoutForm?.addEventListener('submit', window.gpAction(async (e) => {
      e.preventDefault();
      if (transitioning) return;
      transitioning = true;
      let cancelled = false;
      try {
        if (window.__gpawayActiveAccount?.cloud) cancelled = await window.__gpawayCloud.logout() === false;
      } catch {
        transitioning = false;
        window.__gpawayAnnounce?.('退出失败，请再试一次。');
        return;
      }
      if (window.__gpawayCloseDialog) await window.__gpawayCloseDialog(logoutDialog);
      else logoutDialog.close();
      if (cancelled) { transitioning = false; return; }
      history.replaceState(null, '', '/');
      leaveToAuthPage();
    }));

    openChangePwBtn?.addEventListener('click', () => {
      cpForm.reset();
      cpError.textContent = '';
      window.__gpawayOpenDialog?.(cpDialog);
    });
    let passwordRequest;
    cpDialog?.addEventListener('close', () => {
      passwordRequest = undefined;
      cpForm.reset();
    });
    cpForm?.addEventListener('submit', window.gpAction(async event => {
      event.preventDefault();
      const submit = cpForm.querySelector('button[type=submit]');
      if (submit.disabled) return;
      if (!cpCurrent.value || cpNext.value.length < 8 || cpNext.value !== cpConfirm.value) {
        cpError.textContent = '请输入当前密码，并确认两次新密码相同且至少 8 个字符。';
        return;
      }
      submit.disabled = true;
      cpError.textContent = '';
      const account = window.__gpawayActiveAccount;
      const request = passwordRequest = {};
      const current = () => passwordRequest === request && cpDialog.open && !cpDialog.dataset.closing;
      try {
        const warning = await window.__gpawayCloud.changePassword(cpCurrent.value, cpNext.value, current);
        if (account !== window.__gpawayActiveAccount) return;
        // 已发出的写入不能撤回，表单关闭后仍应告知原账号最终结果。
        if (!current()) {
          window.__gpawayAnnounce?.(warning ? passwordWarning(warning) : '密码已更新。');
          return;
        }
        if (warning) {
          cpForm.reset();
          cpError.textContent = passwordWarning(warning);
          return;
        }
        await window.__gpawayCloseDialog(cpDialog);
        if (account === window.__gpawayActiveAccount) window.__gpawayAnnounce?.('密码已更新。');
      } catch (error) {
        if (account !== window.__gpawayActiveAccount || !current()) return;
        cpError.textContent = passwordError(error);
      } finally {
        if (passwordRequest === request) passwordRequest = undefined;
        submit.disabled = false;
      }
    }));

    openDeleteAcctBtn?.addEventListener('click', () => location.assign('https://privacy.gpaway.cn/portal/delete'));

    if (window.__gpawayActiveAccount) {
      syncAccountBadge();
      checkCurrentTermPrompt(260);
    } else if (!window.__gpawayDirectLogin) {
      requestAnimationFrame(() => window.__gpawaySafeFocus?.(userInput));
    }

    /* ========================================================================
       Unhurried Multi-Stroke Living Rough-Ink Claude-Orange Sketch Engine
       - Graceful multi-stroke editorial illustration (NOT rushed, NOT tangled):
         1) Arching botanical branch & unfurling leaves with delicate veins
         2) Soft flowing breeze ribbon
         3) Clean, unmistakably graceful soaring swallow in flight
         4) Hand-sketched Claude warm terracotta sun-starburst & floating petals
       - Calm unhurried drawing cadence (~4.4s) + serene living rhythm (~3.4s)
       - Tactile rough dry-brush paper grain + continuous thick-to-thin width
         pulsation & gentle 6fps hand-drawn boil even after drawing finishes
       ======================================================================== */
    const sceneSketch = document.getElementById('auth-scene-sketch');
    const scenePreview = document.getElementById('auth-scene-preview');
    const sketchCanvas = document.getElementById('auth-sketch-canvas');
    let sceneTimer = 0;
    let sketchRaf = 0;

    // 生成伪随机数。
    function prng(n) {
      const s = Math.sin(n * 127.1 + 311.7) * 43758.5453;
      return s - Math.floor(s);
    }

    // 采样笔画轨迹。
    function sampleStroke(segs, startMs, durMs, widthScale, seedBase) {
      const raw = [];
      for (let s = 0; s < segs.length; s++) {
        const [x0, y0, x1, y1, x2, y2, x3, y3] = segs[s];
        const approxLen = Math.hypot(x1-x0, y1-y0) + Math.hypot(x2-x1, y2-y1) + Math.hypot(x3-x2, y3-y2);
        const steps = Math.max(12, Math.ceil(approxLen * 0.9));
        for (let i = (s === 0 ? 0 : 1); i <= steps; i++) {
          const t = i / steps, mt = 1 - t;
          raw.push({
            x: mt*mt*mt*x0 + 3*mt*mt*t*x1 + 3*mt*t*t*x2 + t*t*t*x3,
            y: mt*mt*mt*y0 + 3*mt*mt*t*y1 + 3*mt*t*t*y2 + t*t*t*y3
          });
        }
      }
      const cum = [0];
      for (let i = 1; i < raw.length; i++) {
        cum.push(cum[i - 1] + Math.hypot(raw[i].x - raw[i - 1].x, raw[i].y - raw[i - 1].y));
      }
      const totalLen = Math.max(1, cum[cum.length - 1]);
      const count = mobileAuthLayout.matches ? 48 : 72;
      const pts = [];
      let j = 0;
      for (let k = 0; k <= count; k++) {
        const d = (k / count) * totalLen;
        while (j < cum.length - 2 && cum[j + 1] < d) j++;
        const span = Math.max(1e-5, cum[j + 1] - cum[j]);
        const frac = (d - cum[j]) / span;
        pts.push({
          x: raw[j].x + (raw[j + 1].x - raw[j].x) * frac,
          y: raw[j].y + (raw[j + 1].y - raw[j].y) * frac,
          u: k / count,
          r1: prng(seedBase + k * 1.7 + 3) - 0.5,
          r2: prng(seedBase + k * 2.9 + 11) - 0.5,
          grain: prng(seedBase + k * 5.3 + 19)
        });
      }

      const nibX = Math.cos(-0.62), nibY = Math.sin(-0.62);
      for (let i = 0; i < pts.length; i++) {
        const prev = pts[Math.max(0, i - 2)];
        const next = pts[Math.min(pts.length - 1, i + 2)];
        const dx = next.x - prev.x, dy = next.y - prev.y;
        const len = Math.hypot(dx, dy) || 1;
        const tx = dx / len, ty = dy / len;
        pts[i].nx = -ty;
        pts[i].ny = tx;

        const nibCross = Math.abs(tx * nibY - ty * nibX);
        const organic = 0.5 + 0.5 * Math.sin(pts[i].u * Math.PI * 5.5 + seedBase);
        let w = (0.95 + nibCross * 2.75 + organic * 0.45 + pts[i].r1 * 0.4) * widthScale;

        if (pts[i].u < 0.08) w *= (0.18 + 0.82 * (pts[i].u / 0.08));
        if (pts[i].u > 0.90) w *= (0.16 + 0.84 * ((1 - pts[i].u) / 0.10));
        pts[i].w = Math.max(0.42, w);
      }

      for (let pass = 0; pass < 2; pass++) {
        const copy = pts.map(p => p.w);
        for (let i = 2; i < pts.length - 2; i++) {
          pts[i].w = (copy[i-2] + copy[i-1]*2 + copy[i]*3 + copy[i+1]*2 + copy[i+2]) / 9;
        }
      }
      return { pts, startMs, durMs, seedBase };
    }

    /* ========================================================================
       Act 1 -> True Geometric Swirl Morph -> Act 2 (GPAway Logo)
       - 10 paired strokes (73 uniform points each) for 1-to-1 point morphing
       - Multi-nib orchestral drawing: 3-4 glowing nibs paint flower, leaves,
         branch, wind ribbon & soaring swallow simultaneously!
       - Seamless curved vortex morph + sparkling terracotta ink-dust trail
         sculpts the exact botanical strokes directly into "GPAway" + arc!
       ======================================================================== */
    const sketchStrokes = [
      /* 0 (Nib A, 0.00s): Sweeping botanical branch -> morphs into GPAway underline arc */
      sampleStroke([
        [ 32, 164,  88, 152, 154, 134, 212, 114],
        [212, 114, 238, 105, 256,  98, 270,  94]
      ], 0, 1250, 1.16, 11),

      /* 1 (Nib B, 0.25s, parallel!): Blooming Flower — Left & Upper Petals -> morphs into 'G' */
      sampleStroke([
        [134, 106, 112,  98,  96,  76, 106,  58],
        [106,  58, 118,  42, 136,  54, 138,  84],
        [138,  84, 138,  52, 156,  38, 170,  54],
        [170,  54, 180,  68, 166,  92, 146, 104]
      ], 250, 1200, 1.04, 73),

      /* 2 (Nib C, 0.38s, parallel!): Blooming Flower — Outer Side & Lower Petals -> morphs into 'P' stem */
      sampleStroke([
        [132, 106, 104, 114,  82, 104,  82,  86],
        [ 82,  86,  84,  70, 104,  76, 130,  96]
      ], 380, 980, 0.96, 141),

      /* 3 (Nib D, 0.52s, parallel!): Blooming Flower — Right Petal & Inner Crown -> morphs into 'P' bowl */
      sampleStroke([
        [146, 102, 174, 104, 194,  90, 190,  72],
        [190,  72, 184,  58, 164,  68, 146,  92],
        [146,  92, 138,  82, 130,  86, 126,  96]
      ], 520, 1050, 0.96, 209),

      /* 4 (Nib B, 0.85s, parallel!): Sprouting Lower-Left Leaf -> morphs into 'A' legs */
      sampleStroke([
        [ 84, 150,  68, 130,  70, 106,  86,  98],
        [ 86,  98, 102, 112, 100, 134,  88, 148]
      ], 850, 880, 0.94, 277),

      /* 5 (Nib C, 1.05s, parallel!): Sprouting Lower-Right Leaf -> morphs into 'A' crossbar */
      sampleStroke([
        [168, 128, 186, 136, 204, 148, 212, 164],
        [212, 164, 190, 166, 170, 152, 164, 132]
      ], 1050, 820, 0.92, 349),

      /* 6 (Nib A, 1.25s, parallel!): Flowing Wind Ribbon curling upward -> morphs into 'w' */
      sampleStroke([
        [218, 118, 254, 128, 286, 114, 314,  96],
        [314,  96, 336,  82, 358,  80, 382,  86]
      ], 1250, 960, 0.78, 419),

      /* 7 (Nib D, 1.55s, parallel!): Soaring Swallow — sweeping front wing & back -> morphs into 'a' */
      sampleStroke([
        [284,  84, 300,  48, 322,  22, 348,  16],
        [348,  16, 350,  40, 340,  58, 328,  68],
        [328,  68, 350,  56, 372,  52, 398,  58]
      ], 1550, 1020, 1.06, 503),

      /* 8 (Nib B, 1.85s, parallel!): Soaring Swallow — far lifted wing -> morphs into 'y' cup */
      sampleStroke([
        [332,  58, 348,  36, 364,  22, 380,  20],
        [380,  20, 376,  38, 366,  50, 354,  58]
      ], 1850, 760, 0.88, 593),

      /* 9 (Nib C, 1.95s, parallel!): Soaring Swallow — chest & forked tail -> morphs into 'y' descender */
      sampleStroke([
        [396,  58, 378,  66, 360,  76, 338,  84],
        [338,  84, 310,  94, 282,  98, 258, 104],
        [258, 104, 286,  92, 304,  86, 318,  84]
      ], 1950, 880, 0.96, 683)
    ];

    /* 10 paired target strokes forming italic "GPAway" + signature sweeping crescent arc */
    const logoStrokes = [
      /* 0 <- Branch: Signature GPAway upward-sweeping crescent underline */
      sampleStroke([
        [ 86, 158, 162, 143, 258, 141, 354, 152],
        [354, 152, 372, 154, 388, 157, 402, 161]
      ], 0, 1, 1.18, 11),

      /* 1 <- Flower main petals: 'G' */
      sampleStroke([
        [133,  74, 126,  60, 106,  58,  92,  70],
        [ 92,  70,  76,  84,  72, 114,  84, 129],
        [ 84, 129,  96, 141, 118, 138, 127, 124],
        [127, 124, 130, 114, 131, 105, 132,  99],
        [132,  99, 123,  99, 115,  99, 107,  99]
      ], 0, 1, 1.32, 73),

      /* 2 <- Flower side petal: 'P' stem */
      sampleStroke([
        [144, 136, 149, 112, 155,  86, 161,  62]
      ], 0, 1, 1.34, 141),

      /* 3 <- Flower right petal: 'P' bowl */
      sampleStroke([
        [161,  62, 184,  60, 196,  70, 192,  84],
        [192,  84, 188,  98, 171, 102, 152, 102]
      ], 0, 1, 1.24, 209),

      /* 4 <- Leaf 1: 'A' legs */
      sampleStroke([
        [191, 136, 203, 108, 215,  82, 227,  62],
        [227,  62, 232,  86, 237, 112, 242, 136]
      ], 0, 1, 1.30, 277),

      /* 5 <- Leaf 2: 'A' crossbar */
      sampleStroke([
        [203, 112, 215, 111, 227, 111, 237, 111]
      ], 0, 1, 1.12, 349),

      /* 6 <- Wind ribbon: 'w' */
      sampleStroke([
        [255,  88, 258, 106, 261, 124, 265, 135],
        [265, 135, 272, 118, 279, 101, 286,  90],
        [286,  90, 289, 108, 292, 124, 296, 135],
        [296, 135, 304, 118, 312, 101, 320,  88]
      ], 0, 1, 1.22, 419),

      /* 7 <- Swallow wing: 'a' */
      sampleStroke([
        [356,  96, 349,  85, 332,  86, 324,  98],
        [324,  98, 316, 112, 319, 131, 332, 136],
        [332, 136, 344, 139, 353, 126, 356, 112],
        [356, 112, 358, 100, 359,  92, 360,  88],
        [360,  88, 356, 106, 353, 124, 354, 136]
      ], 0, 1, 1.20, 503),

      /* 8 <- Swallow back wing: 'y' upper cup */
      sampleStroke([
        [371,  88, 374, 105, 377, 121, 381, 132],
        [381, 132, 389, 118, 397, 102, 405,  88]
      ], 0, 1, 1.18, 593),

      /* 9 <- Swallow tail: 'y' sweeping descender */
      sampleStroke([
        [405,  88, 394, 114, 382, 140, 370, 155],
        [370, 155, 363, 163, 356, 165, 350, 162]
      ], 0, 1, 1.18, 683)
    ];

    const MORPH_START_MS = 4350;
    const MORPH_DUR_MS   = 1850;

    // 绘制手绘太阳。
    function drawHandSketchedSun(ctx, cx, cy, r, alpha, boilFrame, elapsedMs) {
      if (alpha <= 0.01) return;
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(elapsedMs * 0.00024);
      ctx.globalAlpha = alpha;
      const rays = 9;
      for (let i = 0; i < rays; i++) {
        const baseAngle = (i / rays) * Math.PI * 2;
        const jA = (prng(i * 13 + boilFrame * 7) - 0.5) * 0.07;
        const jL = 0.88 + prng(i * 17 + boilFrame * 5) * 0.24;
        const len = (i % 2 === 0 ? r : r * 0.65) * jL;
        const baseW = (i % 2 === 0 ? 2.15 : 1.35) * (0.9 + 0.20 * Math.sin(elapsedMs * 0.0032 + i));
        ctx.save();
        ctx.rotate(baseAngle + jA);
        ctx.beginPath();
        ctx.moveTo(2.8, -baseW * 0.55);
        ctx.quadraticCurveTo(len * 0.48, -baseW * 0.36, len, (prng(i + boilFrame) - 0.5) * 0.75);
        ctx.quadraticCurveTo(len * 0.52,  baseW * 0.36, 2.8,  baseW * 0.55);
        ctx.closePath();
        ctx.fillStyle = '#D97757';
        ctx.fill();
        ctx.restore();
      }
      ctx.restore();
    }

    // 绘制四角星。
    function drawFourPointSpark(ctx, x, y, r, alpha) {
      if (alpha <= 0.02 || r <= 0.4) return;
      ctx.save();
      ctx.translate(x, y);
      ctx.globalAlpha = alpha;
      ctx.fillStyle = '#E68A62';
      ctx.beginPath();
      ctx.moveTo(0, -r);
      ctx.quadraticCurveTo(r * 0.22, -r * 0.22, r, 0);
      ctx.quadraticCurveTo(r * 0.22,  r * 0.22, 0, r);
      ctx.quadraticCurveTo(-r * 0.22, r * 0.22, -r, 0);
      ctx.quadraticCurveTo(-r * 0.22,-r * 0.22, 0, -r);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }

    // 计算四次缓动值。
    function easeInOutQuart(t) {
      return t < 0.5 ? 8 * t * t * t * t : 1 - Math.pow(-2 * t + 2, 4) / 2;
    }

    // 绘制书写动画帧。
    function renderCalligraphicFrame(elapsedMs) {
      if (!sketchCanvas) return;
      const ctx = sketchCanvas.getContext('2d');
      if (!ctx) return;
      const W = 468, H = 210;
      const isNarrow = window.innerWidth <= 760;
      const dpr = Math.min(isNarrow ? 1.25 : 1.5, window.devicePixelRatio || 2);
      if (sketchCanvas.width !== Math.round(W * dpr) || sketchCanvas.height !== Math.round(H * dpr)) {
        sketchCanvas.width = Math.round(W * dpr);
        sketchCanvas.height = Math.round(H * dpr);
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, W, H);

      /* Graceful fade-out over the final 850ms before looping back to the flower */
      const loopFadeOut = reduceMotion.matches ? 0 : Math.max(0, Math.min(1, (elapsedMs - 8900) / 850));
      const loopAlpha = 1 - (loopFadeOut < 0.5 ? 2 * loopFadeOut * loopFadeOut : 1 - Math.pow(-2 * loopFadeOut + 2, 2) / 2);
      if (loopAlpha <= 0.005) return;
      ctx.save();
      ctx.globalAlpha = loopAlpha;

      const boilFrame = reduceMotion.matches ? 0 : Math.floor(elapsedMs / 150);
      const tSec = reduceMotion.matches ? 0 : elapsedMs * 0.001;
      const wavePhase = tSec * 3.1;

      /* Global morph progress: 0 = Flower+Swallow, 0..1 = Curved Vortex Morph, 1 = GPAway Logo */
      const morphGlobal = reduceMotion.matches
        ? 1
        : Math.max(0, Math.min(1, (elapsedMs - MORPH_START_MS) / MORPH_DUR_MS));

      /* Subtle warm light-sweep shimmer across GPAway right as morph finishes */
      const glintT = Math.max(0, Math.min(1, (elapsedMs - (MORPH_START_MS + MORPH_DUR_MS - 180)) / 920));
      const glintX = 50 + glintT * 380;

      const grad = ctx.createLinearGradient(20, 172, 445, 18);
      grad.addColorStop(0,    '#C25A38');
      grad.addColorStop(0.45, '#D97757');
      grad.addColorStop(0.78, '#E48964');
      grad.addColorStop(1,    '#CB623F');

      const activeTips = [];

      // 计算植物动画偏移。
      function liveBotanicalOffset(sIdx, p, life) {
        if (reduceMotion.matches || life <= 0) return { dx: 0, dy: 0 };
        if (sIdx >= 7) {
          const glideX = Math.sin(tSec * 1.45) * 5.8;
          const glideY = Math.sin(tSec * 2.25) * 6.8;
          const wingArea = Math.max(0, (78 - p.y) / 60);
          const wingFlap = -Math.sin(tSec * 3.8) * 6.4 * wingArea * wingArea;
          return {
            dx: (glideX + Math.cos(tSec * 2.1 + p.u * 3) * 1.6) * life,
            dy: (glideY + wingFlap) * life
          };
        }
        if (sIdx === 6) {
          return {
            dx: Math.sin(tSec * 1.9 + p.u * 2.5) * 4.0 * life,
            dy: Math.sin(p.u * 6.2 - tSec * 3.4) * 5.2 * life
          };
        }
        if (sIdx >= 1 && sIdx <= 3) {
          /* Flower petals bloom gently outward and breathe */
          const bloom = Math.sin(tSec * 2.1 + sIdx * 0.9) * 3.4;
          const ang = Math.atan2(p.y - 84, p.x - 138);
          return {
            dx: Math.cos(ang) * bloom * life,
            dy: (Math.sin(ang) * bloom + Math.cos(tSec * 1.7 + p.u * 2) * 2.0) * life
          };
        }
        if (sIdx === 4 || sIdx === 5) {
          const ph = sIdx * 1.3;
          return {
            dx: Math.sin(tSec * 1.8 + ph) * 3.4 * life,
            dy: Math.cos(tSec * 2.2 + ph + p.u * 2.2) * 4.2 * life
          };
        }
        const reach = 0.22 + 0.78 * p.u;
        return {
          dx: Math.sin(tSec * 1.35 + p.u * 2.4) * 2.6 * reach * life,
          dy: Math.cos(tSec * 1.65 + p.u * 3.0) * 3.6 * reach * life
        };
      }

      // 计算标志偏移。
      function liveLogoOffset(sIdx, p, life) {
        if (reduceMotion.matches || life <= 0) return { dx: 0, dy: 0 };
        if (sIdx === 0) {
          return {
            dx: Math.sin(tSec * 1.85 + p.u * 2.4) * 3.0 * life,
            dy: Math.sin(p.u * 5.6 - tSec * 3.1) * 4.2 * life
          };
        }
        const ph = sIdx * 0.68;
        return {
          dx: Math.sin(tSec * 1.55 + ph + p.u * 1.8) * 2.2 * life,
          dy: Math.cos(tSec * 2.15 + ph + p.u * 2.4) * 3.6 * life
        };
      }

      for (let sIdx = 0; sIdx < sketchStrokes.length; sIdx++) {
        const stA = sketchStrokes[sIdx];
        const stB = logoStrokes[sIdx];
        if (!reduceMotion.matches && elapsedMs < stA.startMs) continue;

        const rawT = reduceMotion.matches ? 1 : Math.min(1, (elapsedMs - stA.startMs) / stA.durMs);
        const prog = rawT < 0.5 ? 2 * rawT * rawT : 1 - Math.pow(-2 * rawT + 2, 2) / 2;
        const settleMs = Math.max(0, elapsedMs - (stA.startMs + stA.durMs * 0.68));
        const life = reduceMotion.matches ? 0 : Math.min(1, settleMs / 620);

        const ptsA = stA.pts;
        const ptsB = stB.pts;
        const endIdx = Math.max(2, Math.min(ptsA.length - 1, Math.floor(prog * (ptsA.length - 1))));

        /* Build morphed centerline points for this frame */
        const morphed = new Array(endIdx + 1);
        const swirlDir = (sIdx % 2 === 0 ? 1 : -1);
        for (let i = 0; i <= endIdx; i++) {
          const pA = ptsA[i];
          const pB = ptsB[i];

          /* Staggered wave morph per stroke & point */
          const stagger = sIdx * 0.036 + pA.u * 0.14;
          const localRaw = Math.max(0, Math.min(1, (morphGlobal - stagger) / Math.max(0.25, 1 - 0.46)));
          const m = easeInOutQuart(localRaw);

          const oA = m < 1 ? liveBotanicalOffset(sIdx, pA, life) : { dx: 0, dy: 0 };
          const oB = m > 0 ? liveLogoOffset(sIdx, pB, life) : { dx: 0, dy: 0 };
          const ax = pA.x + oA.dx, ay = pA.y + oA.dy;
          const bx = pB.x + oB.dx, by = pB.y + oB.dy;

          /* Curved swirling ribbon lift during mid-morph */
          const ddx = bx - ax, ddy = by - ay;
          const dist = Math.hypot(ddx, ddy) || 1;
          const perpX = -ddy / dist, perpY = ddx / dist;
          const arcEnv = Math.sin(Math.PI * m);
          const swirlAmp = Math.min(54, dist * 0.34 + 14) * swirlDir * Math.sin(pA.u * Math.PI * 0.85 + 0.15);

          const x = ax + ddx * m + perpX * arcEnv * swirlAmp;
          const y = ay + ddy * m + perpY * arcEnv * swirlAmp;
          const baseW = pA.w * (1 - m) + pB.w * m;
          const morphRibbonBoost = 1 + arcEnv * 0.24;

          morphed[i] = {
            x, y,
            w: baseW * morphRibbonBoost,
            u: pA.u,
            r1: pA.r1,
            r2: pA.r2,
            grain: pA.grain,
            m,
            arcEnv
          };
        }

        /* Recompute smooth normals along the morphed centerline */
        for (let i = 0; i <= endIdx; i++) {
          const prev = morphed[Math.max(0, i - 2)];
          const next = morphed[Math.min(endIdx, i + 2)];
          const tx = next.x - prev.x, ty = next.y - prev.y;
          const len = Math.hypot(tx, ty) || 1;
          morphed[i].nx = -ty / len;
          morphed[i].ny = tx / len;
        }

        /* 1) Primary rough-edged calligraphic stroke with living thick-thin pulsation */
        ctx.save();
        ctx.fillStyle = grad;
        ctx.beginPath();
        for (let i = 0; i <= endIdx; i++) {
          const p = morphed[i];
          const dHead = endIdx - i;
          const headTaper = (prog < 0.992 && dHead < 9) ? (dHead === 0 ? 0.85 : 1 + 0.34 * Math.sin(((9 - dHead) / 9) * Math.PI)) : 1;
          const wave = 0.5 + 0.5 * Math.sin(p.u * 7.2 + sIdx * 0.95 - wavePhase);
          const pulse = (1 - life) * 1.0 + life * (0.50 + wave * 1.08);
          const boilShift = (prng(stA.seedBase + i * 3.1 + boilFrame * 17.3) - 0.5) * (0.72 + life * 0.55);
          const hw = Math.max(0.24, p.w * 0.5 * pulse * headTaper) + (p.r1 * 0.78 + boilShift * 0.62) * 0.62;
          const lx = p.x + p.nx * hw, ly = p.y + p.ny * hw;
          if (i === 0) ctx.moveTo(lx, ly);
          else ctx.lineTo(lx, ly);
        }
        for (let i = endIdx; i >= 0; i--) {
          const p = morphed[i];
          const dHead = endIdx - i;
          const headTaper = (prog < 0.992 && dHead < 9) ? (dHead === 0 ? 0.85 : 1 + 0.34 * Math.sin(((9 - dHead) / 9) * Math.PI)) : 1;
          const wave = 0.5 + 0.5 * Math.sin(p.u * 7.2 + sIdx * 0.95 - wavePhase);
          const pulse = (1 - life) * 1.0 + life * (0.50 + wave * 1.08);
          const boilShift = (prng(stA.seedBase + i * 4.7 + boilFrame * 23.1) - 0.5) * (0.72 + life * 0.55);
          const hw = Math.max(0.24, p.w * 0.5 * pulse * headTaper) + (p.r2 * 0.78 + boilShift * 0.62) * 0.62;
          ctx.lineTo(p.x - p.nx * hw, p.y - p.ny * hw);
        }
        ctx.closePath();
        ctx.fill();

        /* 2) Dry-brush fibrous secondary scratch & rough paper grain */
        ctx.strokeStyle = 'rgba(196, 90, 54, 0.36)';
        ctx.lineWidth = 0.9;
        ctx.lineCap = 'round';
        for (let i = 3; i < endIdx - 2; i += 4) {
          const p = morphed[i];
          if (p.grain < 0.34) continue;
          const p2 = morphed[Math.min(endIdx, i + 2)];
          const wave = 0.5 + 0.5 * Math.sin(p.u * 7.2 + sIdx * 0.95 - wavePhase);
          const pulse = (1 - life) * 1.0 + life * (0.50 + wave * 1.08);
          const scratchOff = (p.r2 > 0 ? 1 : -1) * (p.w * 0.46 * pulse + 0.65);
          ctx.beginPath();
          ctx.moveTo(p.x + p.nx * scratchOff, p.y + p.ny * scratchOff);
          ctx.lineTo(p2.x + p2.nx * scratchOff, p2.y + p2.ny * scratchOff);
          ctx.stroke();
        }

        /* 3) Paper-tooth flecks + mid-morph stardust particles shedding off flying curves */
        for (let i = 4; i < endIdx; i += 5) {
          const p = morphed[i];
          if (p.arcEnv > 0.18 && p.grain > 0.56) {
            const drift = (prng(stA.seedBase + i * 11 + boilFrame * 2) - 0.5) * 18 * p.arcEnv;
            const driftY = -10 * p.arcEnv + (prng(stA.seedBase + i * 13 + boilFrame * 3) - 0.5) * 14 * p.arcEnv;
            drawFourPointSpark(ctx, p.x + drift, p.y + driftY, (2.2 + p.grain * 2.4) * p.arcEnv, 0.78 * p.arcEnv);
          } else if (p.w >= 1.65 && p.grain >= 0.44) {
            ctx.fillStyle = 'rgba(217, 119, 87, 0.32)';
            const jx = (prng(stA.seedBase + i * 7 + boilFrame * 3) - 0.5) * 4.4;
            const jy = (prng(stA.seedBase + i * 9 + boilFrame * 5) - 0.5) * 4.4;
            ctx.fillRect(p.x + jx, p.y + jy, 1.25, 1.25);
          }
        }

        /* 4) Subtle warm light-glint ripple across GPAway as it settles */
        if (glintT > 0.01 && glintT < 0.99 && !reduceMotion.matches) {
          for (let i = 2; i < endIdx; i += 3) {
            const p = morphed[i];
            const gd = Math.abs(p.x - glintX);
            if (gd < 30) {
              const ga = (1 - gd / 30) * 0.42 * Math.sin(Math.PI * glintT);
              ctx.fillStyle = 'rgba(255, 244, 232, ' + ga.toFixed(3) + ')';
              ctx.beginPath();
              ctx.arc(p.x, p.y, p.w * 0.55 + 1.2, 0, Math.PI * 2);
              ctx.fill();
            }
          }
        }
        ctx.restore();

        /* Collect ALL active simultaneous nib tips (multi-nib orchestra!) */
        if (prog > 0.02 && prog < 0.985) {
          activeTips.push({ x: morphed[endIdx].x, y: morphed[endIdx].y, sIdx });
        }
      }

      /* Flower stamen golden-terracotta dots (fade out gracefully as morph begins) */
      const botAlpha = Math.max(0, 1 - morphGlobal * 2.4);
      if (botAlpha > 0.01 && (elapsedMs > 900 || reduceMotion.matches)) {
        const sa = (reduceMotion.matches ? 1 : Math.min(1, (elapsedMs - 900) / 360)) * botAlpha;
        const stamens = [[133, 84], [140, 80], [146, 85], [139, 90]];
        ctx.save();
        ctx.fillStyle = 'rgba(194, 88, 52, ' + (sa * 0.85).toFixed(3) + ')';
        for (let k = 0; k < stamens.length; k++) {
          const sx = stamens[k][0] + Math.sin(tSec * 2.2 + k) * 1.4;
          const sy = stamens[k][1] + Math.cos(tSec * 2.5 + k) * 1.4;
          ctx.beginPath();
          ctx.arc(sx, sy, 1.85, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.restore();
      }

      /* Expressive bird eye dot (fades cleanly as swallow morphs into 'a' & 'y') */
      if (botAlpha > 0.01 && (elapsedMs > 2350 || reduceMotion.matches)) {
        const ea = (reduceMotion.matches ? 1 : Math.min(1, (elapsedMs - 2350) / 260)) * botAlpha;
        const bLife = reduceMotion.matches ? 0 : Math.min(1, Math.max(0, elapsedMs - 2400) / 620);
        const eyeOff = liveBotanicalOffset(7, { x: 374, y: 58, u: 0.85 }, bLife);
        ctx.save();
        ctx.fillStyle = 'rgba(194, 88, 52, ' + ea.toFixed(3) + ')';
        ctx.beginPath();
        ctx.arc(374 + eyeOff.dx, 58 + eyeOff.dy, 1.9, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }

      /* No artificial halo dots — active ink head naturally swells slightly bolder along the stroke */

      /* Living Claude sun-starbursts orbiting softly through both acts (fade cleanly with loopAlpha!) */
      if (elapsedMs > 2100 || reduceMotion.matches) {
        const p1 = reduceMotion.matches ? 1 : Math.min(1, (elapsedMs - 2100) / 620);
        const breathe = 0.82 + 0.28 * Math.sin(tSec * 2.8);
        const sx1 = 424 * (1 - morphGlobal) + 418 * morphGlobal + Math.cos(tSec * 1.2) * 2.4;
        const sy1 =  38 * (1 - morphGlobal) +  54 * morphGlobal + Math.sin(tSec * 1.7) * 3.5;
        drawHandSketchedSun(ctx, sx1, sy1, (15.5 - morphGlobal * 2.0) * p1 * breathe, 0.92 * p1 * loopAlpha, boilFrame, elapsedMs);
      }
      if (elapsedMs > 1250 || reduceMotion.matches) {
        const p2 = reduceMotion.matches ? 1 : Math.min(1, (elapsedMs - 1250) / 580);
        const breathe2 = 0.78 + 0.30 * Math.sin(tSec * 3.1 + 1.5);
        const sx2 = 248 * (1 - morphGlobal) +  64 * morphGlobal + Math.sin(tSec * 1.4) * 2.8;
        const sy2 =  44 * (1 - morphGlobal) +  52 * morphGlobal + Math.cos(tSec * 2.0) * 3.8;
        drawHandSketchedSun(ctx, sx2, sy2, 8.2 * p2 * breathe2, 0.68 * p2 * loopAlpha, boilFrame + 3, -elapsedMs * 0.7);
      }
      ctx.restore();
    }
    // 启动书写动画。
    function startCalligraphicDraw() {
      cancelAnimationFrame(sketchRaf);
      if (reduceMotion.matches) {
        renderCalligraphicFrame(5000);
        return;
      }
      const start = performance.now();
      let lastDraw = -Infinity;
      // 推进动画帧。
      function tick(now) {
        if (authPage.hidden || authPage.dataset.mobileRoute || !sceneSketch.classList.contains('is-active')) return;
        const interval = 1000 / 30;
        if (!document.hidden && now - lastDraw >= interval) {
          lastDraw = now;
          renderCalligraphicFrame(now - start);
        }
        sketchRaf = requestAnimationFrame(tick);
      }
      sketchRaf = requestAnimationFrame(tick);
    }

    // 播放认证场景。
    function playAuthScene(name) {
      if (!sceneSketch || !scenePreview) return;
      clearTimeout(sceneTimer);
      cancelAnimationFrame(sketchRaf);
      const isMobileLanding = window.matchMedia('(max-width: 760px)').matches;
      const showSketch = isMobileLanding ? true : (name === 'sketch');
      const editorialEl = document.querySelector('.auth-editorial');
      if (editorialEl) editorialEl.classList.toggle('is-preview-mode', !showSketch);
      sceneSketch.classList.remove('is-active');
      scenePreview.classList.remove('is-active');
      if (authPage.hidden || authPage.dataset.mobileRoute) return;
      const target = showSketch ? sceneSketch : scenePreview;
      void target.offsetWidth;
      target.classList.add('is-active');
      if (showSketch) startCalligraphicDraw();
      if (reduceMotion.matches) return;
      const holdMs = showSketch ? 9800 : 4400;
      sceneTimer = setTimeout(() => {
        if (!authPage.hidden && !document.hidden) {
          playAuthScene(isMobileLanding ? 'sketch' : (showSketch ? 'preview' : 'sketch'));
        }
      }, holdMs);
    }

    // 同步欢迎页手绘动画。
    function syncWelcomeSketch() {
      if (document.hidden || authPage.hidden || authPage.dataset.mobileRoute || document.querySelector('dialog[open]')) {
        clearTimeout(sceneTimer);
        cancelAnimationFrame(sketchRaf);
      } else {
        playAuthScene('sketch');
      }
    }
    const authObserver = new MutationObserver(syncWelcomeSketch);
    document.addEventListener('visibilitychange', syncWelcomeSketch);
    for (const dialog of document.querySelectorAll('dialog')) {
      authObserver.observe(dialog, {attributes: true, attributeFilter: ['open']});
    }
    syncMobileAuthRoute();
    authObserver.observe(authPage, { attributes: true, attributeFilter: ['hidden', 'data-mobile-route'] });
    if (!authPage.hidden && !authPage.dataset.mobileRoute) playAuthScene('sketch');

    /* ========================================================================
       Course Sync Receiver (Shared Plugin: US KeanWISE & China WKU Campus)
       ======================================================================== */
    // 校验同步成绩。
    function validSyncGrade(value) {
      return /^(?:[A-D][+-]?|F|P|W|NP|I|S|U|AU|CR|NC|不通过|优(?:秀)?|良(?:好)?|中(?:等)?|及格|不及格|合格|不合格|通过|未通过|-|(?:\d{1,2}(?:\.\d+)?|100(?:\.0+)?))$/i.test(String(value).trim())
    }
    /* GPAway Extension Direct Auto-Sync Bridge (v3.1.5) */
    // 获取当前账号显示名。
    function resolveActiveAccountLabel() {
      const raw = window.__gpawayActiveAccount;
      if (typeof raw === 'string') return raw;
      if (raw && typeof raw === 'object') {
        return String(raw.email || raw.displayName || raw.username || raw.name || '');
      }
      return '';
    }
    // 打开同步完成提示。
    function showSyncCompleteDialog(syncedItems, mode, serverSynced) {
      const dlg = document.getElementById('sync-complete-dialog');
      const titleEl = document.getElementById('sync-complete-title');
      const listEl = document.getElementById('sync-complete-list');
      if (!dlg || !listEl || !Array.isArray(syncedItems) || !syncedItems.length) return;
      if (titleEl) titleEl.textContent = serverSynced
        ? '已同步 ' + syncedItems.length + ' 门' + (mode === 'CHINA' ? '中方' : '美方') + '课程'
          : '已保存在本机，云端待确认';
      listEl.innerHTML = '';
      const states = {
        REGISTERED_NOT_STARTED: ['is-not-started', '已注册未开课'],
        PLANNED: ['is-planned', '计划中'],
        dropped: ['is-dropped', '已退课']
      };
      for (const item of syncedItems) {
        const row = document.createElement('div');
        row.className = 'sync-done-row';
        const left = document.createElement('div');
        left.className = 'sync-done-left';
        const primary = document.createElement('span');
        primary.className = 'sync-done-code';
        const section = item.schedule?.sectionNumber || item.section;
        primary.textContent = mode === 'CHINA' ? (item.name || item.code) : item.missingCode ? item.title :
          section ? item.code.replace(' ', '*') + '*' + section : (item.code || item.id);
        left.appendChild(primary);
        if (item.term) {
          const termEl = document.createElement('span');
          termEl.className = 'sync-done-term';
          const code = item.schedule?.termCode || item.termCode;
          termEl.textContent = code && window.GPAwayTermPlanner?.catalogTermLabel?.(code) || item.term;
          left.appendChild(termEl);
        }
        row.appendChild(left);
        const right = document.createElement('div');
        right.className = 'sync-done-right';
        if (item.grade) {
          const gradePill = document.createElement('span');
          gradePill.className = 'sync-done-pill is-grade';
          gradePill.textContent = '成绩 ' + item.grade;
          right.appendChild(gradePill);
        } else {
          const stPill = document.createElement('span');
          const [stCls, stTxt] = item.missingCode ? ['is-planned','待补课号'] : states[item.state] || ['is-progress', '在读'];
          stPill.className = 'sync-done-pill ' + stCls;
          stPill.textContent = stTxt;
          right.appendChild(stPill);
        }
        row.appendChild(right);
        listEl.appendChild(row);
      }
      if (dlg.open) return;
      if (window.__gpawayOpenDialog) window.__gpawayOpenDialog(dlg);
      else dlg.showModal();
    }

    // 插件已在弹窗中确认选课。后台标签页只核对本次扫描的账号和数据，不再弹出原生确认框。
    let scannedAccount = null;
    let scannedYear, scannedTerm;
    let importInFlight = false;
    let lastImportId = null;
    const syncStates = new Set(['COMPLETED', 'IN_PROGRESS', 'REGISTERED_NOT_STARTED', 'PLANNED', 'dropped']);
    // 候补、计划班不能顶替已有班级。删除会同时移除该课的登记与日历，
    // 因此已有班级时，退课记录还必须对应同一班号及校区学期。
    function conflictsWithRegistration(item, previous) {
      if (!previous) return false;
      const schedules = previous.schedules || [];
      if (item.state === 'PLANNED') {
        if (previous.status > 0 || previous.grade || previous.multipleRegistrations) return true;
        if (!schedules.length) return false;
        // A user may retry their own exact Timeline plan, but never replace
        // a registration, a hand-picked alternative or another campus.
        const [saved] = schedules;
        const term = item.termCode && window.GPAwayTermPlanner?.canonicalTerm(item.termCode);
        return schedules.length !== 1 || !saved.planned || saved.synced || !term || term !== saved.termCode ||
          !item.section || item.section.toUpperCase() !== saved.section;
      }
      if (item.state !== 'dropped' || !schedules.length) return false;
      const termCode = item.termCode && window.GPAwayTermPlanner.canonicalTerm(item.termCode);
      if (!termCode && schedules.length > 1) return true;
      return schedules.filter(s => s.synced !== false && s.section === item.section?.toUpperCase() &&
        (!termCode || termCode === s.termCode)).length !== 1;
    }
    async function flushPluginImport() {
      // 插件桥在 15 秒后关闭，慢请求继续在后台保存，及时告知插件本机写入结果。
      let timer;
      try {
        return await Promise.race([
          window.__gpawayCloud?.flushNow?.(),
          new Promise(resolve => { timer = setTimeout(() => resolve(null), 9000); })
        ]);
      } catch {
        return null;
      } finally {
        clearTimeout(timer);
      }
    }
    window.addEventListener('message', async (e) => {
      if (e.source !== window || e.origin !== location.origin || !e.data) return;
      const { type, reqId } = e.data;
      if (type !== 'GPAWAY_AUTH_STATUS_REQ' && type !== 'GPAWAY_AUTO_SYNC_REQ') return;
      // 3.1.0 和 3.1.1 用随机串与时间戳，3.1.2 起用 UUID。编号仅用于配对回执。
      if (typeof reqId !== 'string' || !/^gp_(?:[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}|[a-z\d]{1,16}_\d{13})$/i.test(reqId)) return;
      const shell = document.getElementById('app-shell');
      const account = window.__gpawayActiveAccount;
      const loggedIn = Boolean(!transitioning && account?.keyId && shell && !shell.hidden);
      const activeLabel = resolveActiveAccountLabel();
      if (type === 'GPAWAY_AUTH_STATUS_REQ') {
        if (loggedIn && window.__gpawayCourseDataCurrent?.() === false) {
          scannedAccount = null;
          window.postMessage({type:'GPAWAY_AUTH_STATUS_RES',reqId,ok:false,loggedIn:false,
            error:'stale_data',targetAccount:account.keyId},location.origin);
          return;
        }
        const boot = document.getElementById('auth-boot-overlay');
        scannedAccount = loggedIn ? account : null;
        // 会话恢复后遮罩先消失，课程数据要等切页完成后才可读，通知插件稍后再查询。
        const bootPending = transitioning || Boolean(boot && !boot.hidden);
        const enrollmentYear = loggedIn ? window.__gpawayGetEnrollmentYear?.() || null : undefined;
        const currentTerm = loggedIn ? window.__gpawayGetCurrentTerm?.() || null : undefined;
        scannedYear = enrollmentYear;
        scannedTerm = currentTerm;
        const existingCourses = loggedIn ? window.__gpawayGetExistingSummary?.() : undefined;
        window.postMessage({ type: 'GPAWAY_AUTH_STATUS_RES', reqId, ok: true, loggedIn, targetAccount:scannedAccount?.keyId, account: loggedIn ? activeLabel : '', enrollmentYear, currentTerm, existingCourses, language:document.documentElement.dataset.lang, bootPending }, location.origin);
        return;
      }
      let replied = false;
      function reply(result) {
        if (replied) return;
        window.postMessage({ type: 'GPAWAY_AUTO_SYNC_RES', reqId, ...result }, location.origin);
        replied = true;
      }
      const fail = error => reply({ ok: false, error });
      const payload = e.data.payload || {};
      if (!loggedIn) return fail('not_logged_in');
      if (scannedAccount !== account || payload.targetAccount !== account.keyId) return fail('account_changed');
      if (window.__gpawayCourseDataCurrent?.() === false) return fail('app_not_ready');
      if (importInFlight || lastImportId === reqId) return fail('sync_in_progress');
      // 插件按扫描时的入学年和当前学期判定在读状态。设置变化后需重新扫描。
      const year = scannedYear, term = scannedTerm;
      const termChanged = () => year !== (window.__gpawayGetEnrollmentYear?.() || null) ||
        term !== (window.__gpawayGetCurrentTerm?.() || null);
      if (termChanged() || (year && payload.cohort && Number(payload.cohort) !== year)) return fail('source_changed');
      const { mode, courses: rawCourses } = payload;
      const planner = window.GPAwayTermPlanner;
      const validPending = item => {
        if (mode !== 'US' || item.missingCode !== true || !planner?.pendingCourse?.(item)) return false;
        const meta = planner.parseTermMeta(item.termCode);
        const label = planner.parseTermMeta('',item.term);
        return label && meta.year === label.year && meta.seasonCn === label.seasonCn;
      };
      if ((mode !== 'US' && mode !== 'CHINA') || !Array.isArray(rawCourses) || !rawCourses.length || rawCourses.length > 250 ||
          rawCourses.some(item => !item || typeof item.code !== 'string' || (!item.code.trim() && !validPending(item)) ||
            !syncStates.has(item.state) || item.code.length > 64 || (item.term != null && (typeof item.term !== 'string' || item.term.length > 80)) ||
            (item.section && (typeof item.section !== 'string' || !/^[A-Z0-9-]{1,16}$/i.test(item.section))) ||
            (item.termCode && (!window.GPAwayTermPlanner?.canonicalTerm(item.termCode) || typeof item.termCode !== 'string')) ||
            (item.meetings != null && (!Array.isArray(item.meetings) || item.meetings.length > 16)) ||
            (item.title && item.title.length > 320) ||
            (item.title != null && typeof item.title !== 'string') || (item.grade != null && typeof item.grade !== 'string'))) {
        return fail('invalid_courses');
      }
      const invalid = rawCourses.find(item => item.grade && !validSyncGrade(item.grade));
      if (invalid) return reply({ ok: false, error: 'invalid_grade', code: invalid.code });
      if (typeof window.__gpawaySyncKeanwise !== 'function') return fail('app_not_ready');
      importInFlight = true;
      lastImportId = reqId;
      let syncFinished = false;
      try {
        const cohort = year || Number(payload.cohort) || null;
        const currentTerm = typeof payload.currentTerm === 'string' ? payload.currentTerm : null;
        const existing = window.__gpawayGetExistingSummary?.() || { us: {}, china: {} };
        const activeClass = row => ['REGISTERED_NOT_STARTED','IN_PROGRESS'].includes(row.state) &&
          (!row.grade || row.grade === '-');
        const matched = [];
        const skipped = [];
        const seen = new Set();
        const usedIds = new Set();
        const occupiedSlots = new Set();
        for (const slot of ['pe1', 'pe2', 'pe3', 'pe4', 'art1', 'art2']) {
          if (existing.china && existing.china[slot]) occupiedSlots.add(slot);
        }
        for (let item of rawCourses) {
          // 旧版插件可能发来没有学期的记录，不能按正在浏览的学期入账。
          if (!item.term?.trim()) {
            skipped.push(item);
            continue;
          }
          if (item.code === '' && item.missingCode) {
            const pending = planner.pendingCourse(item);
            const key = JSON.stringify([pending.termCode,pending.title]);
            if (!seen.has(key)) matched.push({...pending,system:'US',code:'',term:item.term,missingCode:true});
            seen.add(key);
          } else if (mode === 'CHINA') {
            const normCode = String(item.code || '').toUpperCase().replace(/\s+/g, ' ').trim();
            const identity=normCode.replace(/\s/g,'');
            if (seen.has(identity)) continue;
            seen.add(identity);
            const query = (normCode + ' ' + String(item.title || '')).trim();
            let matchedSlot = null;
            for (const slot of ['pe1', 'pe2', 'pe3', 'pe4', 'art1', 'art2']) {
              const rec = existing.china?.[slot];
              if (!rec) continue;
              const rc = String(rec.courseCode || '').toUpperCase().replace(/\s+/g, ' ').trim();
              const rn = String(rec.notes || '').toUpperCase().replace(/\s+/g, ' ');
              if (normCode && (rc.replace(/\s/g,'') === identity || rn.includes(normCode))) { matchedSlot = slot; break; }
            }
            let hit = null;
            if (matchedSlot) {
              hit = { system: 'China', id: matchedSlot, code: normCode, name: existing.china[matchedSlot].courseName || normCode };
              usedIds.add(matchedSlot);
            } else {
              const lookupUsed = new Set([...usedIds, ...occupiedSlots]);
              hit = window.__gpawayChinaLookup?.(query, lookupUsed);
              if (hit) hit = {...hit,code:normCode};
              if (hit) usedIds.add(hit.id);
            }
            if (hit && !conflictsWithRegistration(item, existing.china?.[hit.id])) {
              matched.push({ ...hit, grade: item.grade || '', term: item.term || '', state: item.state || 'IN_PROGRESS', isUpdate: Boolean(item.isUpdate) });
            } else {
              skipped.push(item);
            }
          } else {
            const ref = planner?.courseReference?.(item.code);
            const code = ref?.courseCode || String(item.code).toUpperCase().replace(/\s+/g, ' ').trim();
            const labeled = planner?.termCodeFromLabel?.(item.term);
            if (labeled && !item.termCode) item = {...item,termCode:labeled};
            if (ref?.sectionNumber) {
              if (item.section && item.section.toUpperCase() !== ref.sectionNumber) { skipped.push(item); continue; }
              item = {...item,code,section:ref.sectionNumber};
            }
            const previous = existing.byTerm?.[item.term + '|' + code] || existing.us?.[code];
            if (conflictsWithRegistration(item, previous)) {
              skipped.push(item);
              continue;
            }
            const hit = window.__gpawayCatalogLookup?.(code) ||
              ((item.section || activeClass(item)) && item.state !== 'dropped' &&
                window.GPAwayTermPlanner?.courseMetadata?.(code, item));
            const withdrawal = item.state === 'dropped' && item.termCode && item.section
              ? '|drop|' + window.GPAwayTermPlanner.canonicalTerm(item.termCode) + '|' + item.section.toUpperCase() : '';
            const uniq = (item.term || '') + '|' + (hit ? (hit.system + ':' + hit.id) : code) + withdrawal;
            if (hit && !seen.has(uniq)) {
              seen.add(uniq);
              matched.push({
                ...hit,
                code,
                grade: item.grade || '',
                term: item.term || '',
                state: item.state,
                ...(item.source === 'timeline' ? {source:'timeline'} : {}),
                isUpdate: item.isUpdate === true,
                title: item.title || hit.name || code,
                startDate: item.startDate,
                endDate: item.endDate,
                section: typeof item.section === 'string' ? item.section : '',
                termCode: typeof item.termCode === 'string' ? item.termCode : '',
                faculty: Array.isArray(item.faculty) ? item.faculty : [],
                meetings: Array.isArray(item.meetings) ? item.meetings : [],
                // 目录学分只能作后备，不能把它当作学生在本学期实际选择的值。
                credits: Number.isFinite(item.credits) ? item.credits : undefined,
                creditsPending: item.creditsPending === true
              });
            } else if (!hit) {
              skipped.push(item);
            }
          }
        }
        const deferred = [];
        // 只有课号的在册班也要查目录。慢请求可在插件收到登记回执后继续核对。
        const calendar = window.GPAwayCalendarPlanner;
        if (matched.some(row => row.system === 'US' && !row.missingCode && row.state !== 'dropped' &&
            (row.section || (activeClass(row) && calendar?.preparePluginItems)))) {
          if (!calendar?.preparePluginItems) return fail('app_not_ready');
          const before = window.__gpawayReadCoreData?.();
          await calendar.preparePluginItems(matched, account);
          if (transitioning || account !== window.__gpawayActiveAccount || shell.hidden) return fail('account_changed');
          if (termChanged()) return fail('source_changed');
          if (before !== window.__gpawayReadCoreData?.() || window.__gpawayCourseDataCurrent?.() === false) return fail('app_not_ready');
        }
        const imported = window.__gpawaySyncKeanwise(matched, cohort, currentTerm, deferred);
        const snapshot = window.__gpawayReadCoreData?.();
        const accepted = matched.filter(row => !deferred.includes(row));
        const pending = skipped.concat(deferred);
        if (pending.length) {
          // 保留手动粘贴时的原生提示，插件则直接在选课窗口显示未导入数量。
          try { window.__gpawayKeepUnmatched?.(pending, { notify: false }); } catch {}
        }
        const saved = imported && account.cloud ? await flushPluginImport() : null;
        if (transitioning || window.__gpawayActiveAccount !== account || account.keyId !== payload.targetAccount || shell.hidden) return fail('account_changed');
        const serverSynced = saved?.synced === true;
        const calendarSyncing = Boolean(calendar?.finishSync?.(account, accepted, snapshot));
        syncFinished = true;
        // A transcript may identify a section without recording its historical meeting times.
        const checked = calendarSyncing ? [] : accepted.filter(row => row.system === 'US' && activeClass(row));
        const gaps = checked.filter(row => row.schedule && !row.lookupFailed)
          .map(row => window.GPAwayTermPlanner.scheduleGaps(row.schedule));
        const pendingTimes = gaps.filter(g => g.time).length, pendingDates = gaps.filter(g => g.dates).length;
        const pendingSections = checked.filter(row => row.scheduleLookup && !row.schedule && !row.lookupFailed).length;
        const pendingCodes = checked.filter(row => row.missingCode).length;
        const lookupFailed = checked.some(row => row.lookupFailed);
        reply({ ok: true, imported, calendarSyncing, lookupFailed, pendingCodes, pendingSections, pendingTimes, pendingDates, serverSynced, revision: saved?.revision ?? null, matchedCount: matched.length,
          skippedCount: pending.length, account: activeLabel, existingCourses: window.__gpawayGetExistingSummary?.() });
        if (imported) {
          window.__gpawayAnnounce?.(!serverSynced ? '已保存在本机，云端待确认' : '已实时同步 ' + imported + ' 门' + (mode === 'CHINA' ? '中方' : '美方') + '课程至云端');
          showSyncCompleteDialog(accepted, mode, serverSynced);
        }
      } catch (err) {
        fail(err?.name === 'MajorChangedError' ? 'app_not_ready' : 'sync_failed');
      } finally {
        importInFlight = false;
        if (!syncFinished) window.GPAwayCalendarPlanner?.finishSync?.(account);
      }
    });

    /* Mobile navigation and course tabs */
    const mobileDock = document.getElementById('mobile-dock');
    const mobileDockTabs = Array.from(document.querySelectorAll('.mobile-dock-tab'));
    // 系统最小字号可能让多个标签都只剩开头几个字。仅在实际截断时补上原有图标。
    const dockLabels = mobileDockTabs.map(tab => tab.querySelector('span')).filter(Boolean);
    function syncDockIcons() {
      if (!mobileDock.offsetWidth) return;
      mobileDock.toggleAttribute('data-dock-icons', dockLabels.some(label => label.scrollWidth > label.clientWidth));
    }
    if (typeof ResizeObserver !== 'undefined') {
      const sizes = new ResizeObserver(syncDockIcons);
      dockLabels.forEach(label => sizes.observe(label));
    }
    new MutationObserver(syncDockIcons).observe(mobileDock, { childList: true, characterData: true, subtree: true });
    document.fonts?.ready.then(syncDockIcons);
    const mSysSeg = document.getElementById('m-system-seg');
    const mSysBtns = Array.from(document.querySelectorAll('[data-m-sys]'));
    const mUsWrap = document.getElementById('m-us-subpills-wrap');
    const mViewBtns = Array.from(document.querySelectorAll('[data-m-view]'));

    let lastMobileCourseSys = 'US';
    let lastMobileUsView = 'registered';

    // 同步移动端导航状态。
    function syncMobileNavState() {
      const coursesVisible = !document.getElementById('courses-page')?.hidden;
      const current = mobileDockTabs.find(btn => !document.getElementById(btn.dataset.mTab+'-page')?.hidden);
      const activeTab = current?.dataset.mTab || (!document.getElementById('favorites-page')?.hidden ? 'keanwise' : 'analysis');
      const idx = mobileDockTabs.findIndex(btn=>btn.dataset.mTab===activeTab);
      if (mobileDock) mobileDock.dataset.activeIdx = String(idx);
      mobileDockTabs.forEach(btn => {
        if (btn.dataset.mTab === activeTab) {
          if (!btn.hasAttribute('aria-current')) btn.setAttribute('aria-current', 'page');
        }
        else btn.removeAttribute('aria-current');
      });

      const activeCourseBtn = document.querySelector('#course-navigation [data-system="China"][aria-current="page"]') ||
        document.querySelector('#us-course-dock [aria-current="page"]');
      if (activeCourseBtn) {
        const sys = activeCourseBtn.dataset.system === 'China' ? 'China' : 'US';
        lastMobileCourseSys = sys;
        if (sys === 'US' && activeCourseBtn.dataset.usview) lastMobileUsView = activeCourseBtn.dataset.usview;
      }
      if (mSysSeg) mSysSeg.dataset.active = lastMobileCourseSys;
      mSysBtns.forEach(b => b.setAttribute('aria-selected', String(b.dataset.mSys === lastMobileCourseSys)));
      if (mUsWrap) mUsWrap.classList.toggle('is-collapsed', lastMobileCourseSys !== 'US');
      mViewBtns.forEach(b => {
        const selected = b.dataset.mView === lastMobileUsView;
        if (b.getAttribute('aria-selected') === String(selected)) return;
        b.setAttribute('aria-selected', String(selected));
        if (selected && lastMobileCourseSys === 'US' && coursesVisible) {
          requestAnimationFrame(() => {
            const rail = b.parentElement;
            if (rail?.clientWidth && rail.scrollWidth > rail.clientWidth)
              rail.scrollLeft = b.offsetLeft - (rail.clientWidth - b.offsetWidth) / 2;
          });
        }
      });
    }

    // 触发桌面端课程入口。
    function clickDesktopCourseTarget(sys, usView) {
      if (window.__gpawayNavigateCourses) {
        window.__gpawayNavigateCourses(sys, usView || 'registered');
      } else {
        const sel = sys === 'China'
          ? '#course-navigation button[data-system="China"]'
          : `#course-navigation button[data-usview="${usView || 'registered'}"]`;
        document.querySelector(sel)?.click();
      }

    }

    mobileDockTabs.forEach(btn => {
      btn.addEventListener('click', () => {
        const tab = btn.dataset.mTab;
        if (tab === 'courses') clickDesktopCourseTarget(lastMobileCourseSys, lastMobileUsView);
        else window.__gpawayNavigatePage(tab);
        syncMobileNavState();
      });
    });

    mSysBtns.forEach(btn => {
      btn.addEventListener('click', () => {
        const sys = btn.dataset.mSys;
        lastMobileCourseSys = sys;
        clickDesktopCourseTarget(sys, lastMobileUsView);
      });
    });

    mViewBtns.forEach(btn => {
      btn.addEventListener('click', () => {
        const view = btn.dataset.mView;
        lastMobileCourseSys = 'US';
        lastMobileUsView = view;
        clickDesktopCourseTarget('US', view);
      });
    });

    /* Keep mobile dock & segmented control in sync whenever desktop/app logic switches views */
    const navSyncObs = new MutationObserver(syncMobileNavState);
    ['home-page', 'courses-page', 'analysis-page', 'settings-page', 'calendar-page', 'keanwise-page', 'favorites-page'].forEach(id => {
      const el = document.getElementById(id);
      if (el) navSyncObs.observe(el, { attributes: true, attributeFilter: ['hidden'] });
    });
    const subnav = document.getElementById('us-course-dock');
    if (subnav) navSyncObs.observe(subnav, {subtree:true,attributes:true,attributeFilter:['aria-current']});
    const courseNavEl = document.getElementById('course-navigation');
    if (courseNavEl) navSyncObs.observe(courseNavEl, { subtree: true, attributes: true, attributeFilter: ['aria-current'] });
    syncMobileNavState();

    /* Centered Liquid Glass Modal: tap backdrop outside modal to dismiss cleanly on mobile */
    const mobileMQ = window.matchMedia('(max-width: 760px)');
    document.querySelectorAll('dialog').forEach(dlg => {
      if (dlg.id === 'onboarding-dialog') return;
      dlg.addEventListener('click', (e) => {
        if (!mobileMQ.matches || e.target !== dlg || !dlg.open) return;
        const rect = dlg.getBoundingClientRect();
        if (e.clientY < rect.top || e.clientY > rect.bottom || e.clientX < rect.left || e.clientX > rect.right) {
          if (window.__gpawayCloseDialog) window.__gpawayCloseDialog(dlg);
          else dlg.close();
        }
      });
    });

    /* Mobile Content Protection: Lock text selection, copy/paste, and long-press callout outside inputs */
    // 判断目标是否可编辑。
    const isEditableTarget = (el) => {
      if (!el || el.nodeType !== 1) return false;
      return Boolean(el.closest('input, textarea, select, [contenteditable="true"]'));
    };
    ['copy', 'cut', 'selectstart', 'contextmenu'].forEach((evtName) => {
      document.addEventListener(evtName, (e) => {
        if (!mobileMQ.matches) return;
        if (isEditableTarget(e.target)) return;
        e.preventDefault();
      }, { passive: false });
    });

    const coursesHeadRow = document.querySelector('.courses-head-row');
    const coursesPageNode = document.getElementById('courses-page');
    coursesHeadRow.querySelectorAll('.course-search').forEach(wrap => {
      const input = wrap.querySelector('input');
      const field = wrap.querySelector('.search-field');
      const openButton = wrap.querySelector('.m-search-open');
      // 设置展开状态。
      function setExpanded(open, returnFocus = false) {
        wrap.classList.toggle('is-expanded', open);
        coursesHeadRow.classList.toggle('is-search-open', open);
        coursesPageNode.classList.toggle('is-mobile-searching', open);
        openButton.setAttribute('aria-expanded', String(open));
        openButton.inert = open;
        field.inert = mobileMQ.matches && !open;
        if (open) input.focus({ preventScroll: true });
        else {
          if (input.value) {
            input.value = '';
            input.dispatchEvent(new Event('input', {bubbles: true}));
          }
          if (returnFocus) openButton.focus({preventScroll: true});
        }
      }
      // 同步搜索框可见性。
      function syncSearchVisibility() {
        if (wrap.classList.contains('is-expanded') && (wrap.hidden || coursesPageNode.hidden || !mobileMQ.matches)) {
          setExpanded(false);
        } else {
          field.inert = mobileMQ.matches && !wrap.classList.contains('is-expanded');
        }
      }
      openButton.addEventListener('click', () => setExpanded(true));
      wrap.querySelector('.m-search-close').addEventListener('click', () => setExpanded(false, true));
      input.addEventListener('keydown', event => {
        if (event.key === 'Escape' && wrap.classList.contains('is-expanded')) {
          event.preventDefault();
          setExpanded(false, true);
        }
      });
      const visibility = new MutationObserver(syncSearchVisibility);
      for (const node of [wrap, coursesPageNode]) visibility.observe(node, {attributes: true, attributeFilter: ['hidden']});
      mobileMQ.addEventListener('change', syncSearchVisibility);
      syncSearchVisibility();
    });

    // iOS can pan and shrink the visual viewport without resizing the layout viewport.
    const viewport = window.visualViewport;
    if (viewport) {
      const shortForms = ['auth-email-dialog', 'profile-field-dialog'].map(id => document.getElementById(id)).filter(Boolean);
      let viewportFrame = 0, lastHeight = viewport.height;
      // 先让浏览器随键盘自然平移。视口稳定后，仅补救仍完全不可见的登录输入框。
      let pendingInput = null, inputTimer;
      function checkLoginInput() {
        const focus = document.activeElement;
        if (!pendingInput && viewport.height < lastHeight && viewport.scale === 1 &&
            !authPage.hidden && (focus === userInput || focus === passInput || focus === confirmInput)) {
          pendingInput = { field: focus, tab: mode, height: lastHeight };
        }
        if (!pendingInput) return;
        clearTimeout(inputTimer);
        inputTimer = setTimeout(() => {
          const { field, tab, height } = pendingInput;
          pendingInput = null;
          if (viewport.height >= height || viewport.scale !== 1 || authPage.hidden || window.__gpawayActiveAccount ||
              document.activeElement !== field || mode !== tab || document.querySelector('dialog[open]')) return;
          const rect = field.getBoundingClientRect();
          if (rect.height && (rect.bottom <= viewport.offsetTop || rect.top >= viewport.offsetTop + viewport.height)) {
            field.scrollIntoView({block:'center',inline:'nearest',behavior:'instant'});
          }
        }, 180);
      }
      // 定位弹层。
      function positionSheets() {
        viewportFrame = 0;
        checkLoginInput();
        // 横屏手机也可能超过 760px。输入区不足时整张表单滚动，避免页眉页脚遮住输入框。
        const resized = lastHeight !== viewport.height;
        lastHeight = viewport.height;
        for (const dialog of shortForms) {
          const short = viewport.height < 380;
          dialog.toggleAttribute('data-short-viewport', short);
          if (short) {
            dialog.style.setProperty('--sheet-top', viewport.offsetTop + 'px');
            dialog.style.setProperty('--sheet-height', viewport.height + 'px');
            const focus = document.activeElement;
            if (resized && dialog.open && dialog.contains(focus) && focus.matches('input')) {
              requestAnimationFrame(() => {
                if (dialog.open && document.activeElement === focus) focus.scrollIntoView({block:'center'});
              });
            }
          }
        }
        if (!mobileMQ.matches) {
          document.getElementById('analysis-page')?.removeAttribute('data-keyboard');
          return;
        }
        const style = document.documentElement.style;
        style.setProperty('--visual-top', viewport.offsetTop + 'px');
        style.setProperty('--visual-height', viewport.height + 'px');
        style.setProperty('--visual-bottom', (document.documentElement.clientHeight - viewport.offsetTop - viewport.height) + 'px');
        document.getElementById('analysis-page')?.toggleAttribute('data-keyboard',
          viewport.scale === 1 && window.innerHeight - viewport.height > 96);
      }
      // 安排弹层定位。
      function queuePosition() {
        if (!viewportFrame) viewportFrame = requestAnimationFrame(positionSheets);
      }
      viewport.addEventListener('resize', queuePosition);
      viewport.addEventListener('scroll', queuePosition);
      mobileMQ.addEventListener('change', queuePosition);
      positionSheets();
    }

    // Track the lens with transforms and reuse the dock bounds for the whole gesture.
    const dockLens = mobileDock.querySelector('.mobile-dock-indicator');
    let dockGesture = null;
    let dockFrame = 0;
    // 绘制底栏透镜。
    function drawDockLens() {
      dockFrame = 0;
      if (!dockGesture) return;
      const { position, dragged } = dockGesture;
      mobileDock.style.setProperty('--dock-light-x', `${position * 100}%`);
      if (dragged) {
        const offset = Math.max(0, Math.min(mobileDockTabs.length-1, position * mobileDockTabs.length - .5)) * 100;
        dockLens.style.transform = `translate3d(${offset}%, 0, 0) scale(1.04, .92)`;
      }
    }
    mobileDock.addEventListener('pointerdown', event => {
      if (!mobileMQ.matches || reduceMotion.matches || !event.isPrimary || event.button !== 0) return;
      const rect = mobileDock.getBoundingClientRect();
      dockGesture = {
        pointerId: event.pointerId,
        startX: event.clientX,
        rect,
        position: Math.max(0, Math.min(1, (event.clientX - rect.left) / rect.width)),
        dragged: false
      };
      drawDockLens();
      mobileDock.classList.add('is-pressed');
    });
    mobileDock.addEventListener('pointermove', event => {
      if (dockGesture?.pointerId !== event.pointerId) return;
      const { rect, startX, dragged } = dockGesture;
      dockGesture.position = Math.max(0, Math.min(1, (event.clientX - rect.left) / rect.width));
      if (!dragged && Math.abs(event.clientX - startX) > 7) {
        dockGesture.dragged = true;
        mobileDock.classList.add('is-dragging');
        mobileDock.setPointerCapture(event.pointerId);
      }
      if (!dockFrame) dockFrame = requestAnimationFrame(drawDockLens);
    });
    // 结束底栏手势。
    function finishDockGesture(event) {
      if (dockGesture?.pointerId !== event.pointerId) return;
      const { dragged, position } = dockGesture;
      dockGesture = null;
      cancelAnimationFrame(dockFrame);
      dockFrame = 0;
      mobileDock.classList.remove('is-pressed', 'is-dragging');
      dockLens.style.transform = '';
      if (dragged && event.type === 'pointerup') {
        mobileDockTabs[Math.min(mobileDockTabs.length-1, Math.floor(position * mobileDockTabs.length))].click();
      }
    }
    for (const type of ['pointerup', 'pointercancel', 'lostpointercapture', 'pointerleave']) {
      mobileDock.addEventListener(type, event => {
        if (type === 'lostpointercapture' && event.target !== mobileDock) return;
        if (type !== 'pointerleave' || !dockGesture?.dragged) finishDockGesture(event);
      });
    }

    if (!/Chrome\//.test(navigator.userAgent)) LGR.init();
  })();
