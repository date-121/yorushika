/* 夜鹿 · 本命歌词签 — interaction layer */
(function () {
  "use strict";

  const DATA = window.YORUSHIKA_DATA;
  if (!DATA || !Array.isArray(DATA.songs) || DATA.songs.length === 0) {
    console.error("YORUSHIKA_DATA is missing or empty.");
    return;
  }

  const songs = DATA.songs;
  const songById = new Map(songs.map((song) => [String(song.id), song]));
  const allIds = songs.map((song) => String(song.id));
  const total = songs.length;
  const CLIP_LENGTH = 10;
  const STORAGE_KEY = "yorushika-omikuji:v1";
  const BASE_TITLE = "夜鹿 · 本命歌词签｜新春限定";

  const $ = (selector, root = document) => root.querySelector(selector);
  const $$ = (selector, root = document) => Array.from(root.querySelectorAll(selector));

  const els = {
    card: $("#card"),
    cardIndex: $("#cardIndex"),
    cardStamp: $("#cardStamp"),
    cardBody: $("#cardBody"),
    cardBottom: $("#cardBottom"),
    drawBtn: $("#drawBtn"),
    drawBtnLabel: $("#drawBtnLabel"),
    drawBtnSub: $("#drawBtnSub"),
    drawCount: $("#drawCount"),
    progressFill: $("#progressFill"),
    resetBtn: $("#resetBtn"),
    soundToggle: $("#soundToggle"),
    audio: $("#audio"),
    live: $("#live"),
    toast: $("#toast"),
    yearLabel: $("#yearLabel"),
  };

  const reduceMotionQuery = window.matchMedia("(prefers-reduced-motion: reduce)");
  let reduceMotion = reduceMotionQuery.matches;

  const state = {
    deck: [],
    last: null,
    soundOn: true,
  };

  let isDrawing = false;
  let currentSong = null;
  let toastTimer = 0;
  let drawingTimer = 0;

  /* ------------------------------------------------------------------------
     Utilities
     ------------------------------------------------------------------------ */

  const escapeHtml = (value) =>
    String(value).replace(/[&<>"']/g, (character) => {
      switch (character) {
        case "&":
          return "&amp;";
        case "<":
          return "&lt;";
        case ">":
          return "&gt;";
        case '"':
          return "&quot;";
        case "'":
          return "&#39;";
        default:
          return character;
      }
    });

  function cryptoRandom() {
    if (window.crypto && typeof window.crypto.getRandomValues === "function") {
      const buffer = new Uint32Array(1);
      window.crypto.getRandomValues(buffer);
      return buffer[0] / 4294967296;
    }
    return Math.random();
  }

  function shuffle(list) {
    const copy = list.slice();
    for (let index = copy.length - 1; index > 0; index -= 1) {
      const swapIndex = Math.floor(cryptoRandom() * (index + 1));
      [copy[index], copy[swapIndex]] = [copy[swapIndex], copy[index]];
    }
    return copy;
  }

  function formatClock(seconds) {
    const safe = Math.max(0, Math.ceil(seconds));
    const minutes = Math.floor(safe / 60);
    const rest = safe % 60;
    return `${String(minutes).padStart(2, "0")}:${String(rest).padStart(2, "0")}`;
  }

  function showToast(message) {
    if (!message) return;
    els.toast.textContent = message;
    els.toast.classList.add("is-visible");
    window.clearTimeout(toastTimer);
    toastTimer = window.setTimeout(() => {
      els.toast.classList.remove("is-visible");
    }, 2800);
  }

  function announce(message) {
    if (!els.live) return;
    els.live.textContent = "";
    window.setTimeout(() => {
      els.live.textContent = message;
    }, 30);
  }

  function yearLabelForNow() {
    const now = new Date();
    let year = now.getFullYear();
    if (now.getMonth() >= 9) year += 1;
    const stems = "甲乙丙丁戊己庚辛壬癸";
    const branches = "子丑寅卯辰巳午未申酉戌亥";
    return {
      year,
      label: `${year} · ${stems[(year - 4) % 10]}${branches[(year - 4) % 12]}`,
    };
  }

  function updateStaticCounts() {
    $$("[data-count]").forEach((node) => {
      node.textContent = String(total);
    });
  }

  function updateYearLabel() {
    if (els.yearLabel) {
      els.yearLabel.textContent = yearLabelForNow().label;
    }
  }

  /* ------------------------------------------------------------------------
     Persistence
     ------------------------------------------------------------------------ */

  function isValidDeck(value) {
    if (!Array.isArray(value) || value.length > total) return false;
    const seen = new Set();
    for (const id of value) {
      if (!songById.has(String(id)) || seen.has(String(id))) return false;
      seen.add(String(id));
    }
    return true;
  }

  function loadState() {
    try {
      const raw = window.localStorage.getItem(STORAGE_KEY);
      if (!raw) return false;
      const saved = JSON.parse(raw);
      if (!saved || typeof saved !== "object") return false;

      if (typeof saved.soundOn === "boolean") {
        state.soundOn = saved.soundOn;
      }

      if (!isValidDeck(saved.deck)) return false;

      state.deck = saved.deck.map(String);
      if (saved.last && songById.has(String(saved.last))) {
        state.last = String(saved.last);
        const lastPosition = state.deck.indexOf(state.last);
        if (lastPosition !== -1) state.deck.splice(lastPosition, 1);
      }
      return true;
    } catch (error) {
      console.warn("Could not restore the omikuji state.", error);
      return false;
    }
  }

  function saveState() {
    try {
      window.localStorage.setItem(
        STORAGE_KEY,
        JSON.stringify({
          deck: state.deck,
          last: state.last,
          soundOn: state.soundOn,
        }),
      );
    } catch (error) {
      /* localStorage can be unavailable in private or file contexts. */
    }
  }

  function drawnCount() {
    return total - state.deck.length;
  }

  /* ------------------------------------------------------------------------
     Draw / update UI
     ------------------------------------------------------------------------ */

  function updateDrawingUI() {
    const drawn = drawnCount();
    const remaining = state.deck.length;

    els.drawCount.textContent = String(drawn);
    els.progressFill.style.width = `${(drawn / total) * 100}%`;
    els.resetBtn.hidden = drawn === 0;

    if (isDrawing) {
      els.drawBtn.disabled = true;
      els.drawBtn.classList.add("is-drawing");
      els.drawBtnLabel.textContent = "摇签中…";
      els.drawBtnSub.textContent = "摇一摇，听听签筒里有什么";
      return;
    }

    els.drawBtn.disabled = false;
    els.drawBtn.classList.remove("is-drawing");

    if (remaining === 0) {
      els.drawBtnLabel.textContent = "再摇一支";
      els.drawBtnSub.textContent = "本轮已摇满 · 点击再摇一轮";
    } else if (drawn > 0) {
      els.drawBtnLabel.textContent = "再摇一支";
      els.drawBtnSub.textContent = `签筒里还剩 ${remaining} 支`;
    } else {
      els.drawBtnLabel.textContent = "摇签 · 抽本命歌词";
      els.drawBtnSub.textContent = "摇晃签筒，听十秒夜鹿";
    }
  }

  function createEmptyMarkup() {
    return `
      <div class="empty" id="emptyState">
        <span class="empty__watermark" aria-hidden="true">籤</span>
        <p class="empty__eyebrow">签筒未启</p>
        <p class="empty__wish">愿新岁<br>有歌可听，有人可想。</p>
        <p class="empty__hint">点击「摇签」，抽取你的本命歌词。</p>
      </div>
    `;
  }

  function createEmptyBottomMarkup() {
    return `
      <span class="card__micro">YORUSHIKA · LYRIC OMIKUJI</span>
      <span class="card__micro card__micro--right">新春限定</span>
    `;
  }

  function renderEmpty() {
    els.cardIndex.textContent = "N° —";
    els.cardStamp.textContent = "未启";
    els.cardStamp.classList.add("card__stamp--empty");
    els.cardBody.innerHTML = createEmptyMarkup();
    els.cardBottom.classList.add("card__bottom--empty");
    els.cardBottom.innerHTML = createEmptyBottomMarkup();
    els.card.classList.remove("is-drawing", "is-revealing");
    els.cardBody.style.pointerEvents = "";
    document.title = BASE_TITLE;
  }

  function makeWave(seedSource) {
    let seed = 2166136261;
    for (let index = 0; index < seedSource.length; index += 1) {
      seed ^= seedSource.charCodeAt(index);
      seed = Math.imul(seed, 16777619);
    }
    const random = () => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return seed / 4294967296;
    };
    let markup = "";
    for (let index = 0; index < 48; index += 1) {
      const height = 18 + Math.round(random() * 72);
      const delay = Math.round(random() * 900);
      markup += `<i style="--h:${height};--d:${delay}"></i>`;
    }
    return markup;
  }

  function renderResult(song, options = {}) {
    const { animate = true, autoplay = false } = options;
    if (!song) {
      renderEmpty();
      return;
    }

    els.cardIndex.textContent = `N° ${String(song.no).padStart(3, "0")}`;
    els.cardStamp.textContent = "本命";
    els.cardStamp.classList.remove("card__stamp--empty");
    els.cardBottom.classList.remove("card__bottom--empty");

    els.cardBody.innerHTML = `
      <div class="result">
        <span class="result__quote" aria-hidden="true">“</span>
        <blockquote class="result__lyric" lang="ja">${escapeHtml(song.line)}</blockquote>
        <div class="result__trans">
          <span class="result__trans-tag" aria-label="中文译意">译</span>
          <p lang="zh-CN">${escapeHtml(song.zh)}</p>
        </div>
      </div>
      <div class="song">
        <div class="song__cover-wrap" id="songCoverWrap">
          <img class="song__cover" id="songCover" src="${escapeHtml(song.artwork)}" alt="《${escapeHtml(song.album)}》专辑封面" loading="eager" referrerpolicy="no-referrer">
        </div>
        <div class="song__meta">
          <h2 class="song__title" lang="ja" title="${escapeHtml(song.title)}">${escapeHtml(song.title)}</h2>
          <p class="song__album" lang="ja">《${escapeHtml(song.album)}》<span aria-hidden="true"> · </span>${escapeHtml(song.year)}</p>
        </div>
      </div>
      <div class="player" id="player">
        <button class="player__toggle" id="playBtn" type="button" aria-label="播放 10 秒试听">
          <svg class="icon-play" viewBox="0 0 24 24" width="18" height="18" fill="currentColor" aria-hidden="true"><path d="M8 5.2v13.6L19 12 8 5.2Z"/></svg>
          <svg class="icon-pause" viewBox="0 0 24 24" width="18" height="18" fill="currentColor" aria-hidden="true"><path d="M7 5h3.7v14H7V5Zm6.3 0H17v14h-3.7V5Z"/></svg>
        </button>
        <div class="player__main">
          <div class="player__wave" aria-hidden="true">${makeWave(String(song.id) + song.line)}</div>
          <div class="player__row">
            <span class="player__label">10 秒试听</span>
            <span class="player__status" id="audioStatus">待播放</span>
            <span class="player__time" id="timeLeft">00:10</span>
          </div>
          <div class="player__track" aria-hidden="true"><i id="clipFill"></i></div>
        </div>
      </div>
    `;

    els.cardBottom.innerHTML = `
      <div class="card__links">
        <button class="quiet-btn" id="copyBtn" type="button">复制签文</button>
        <span class="dot" aria-hidden="true">·</span>
        <a class="quiet-link" href="${escapeHtml(song.appleMusic)}" target="_blank" rel="noopener noreferrer">Apple Music <span aria-hidden="true">↗</span></a>
      </div>
      <button class="text-btn" id="nextBtn" type="button">换一支 <span aria-hidden="true">→</span></button>
    `;

    els.cardBody.style.pointerEvents = "";
    els.card.classList.remove("is-drawing");

    if (animate) {
      els.card.classList.remove("is-revealing");
      // Force a style flush so the reveal animation reliably restarts.
      void els.card.offsetWidth;
      els.card.classList.add("is-revealing");
      window.setTimeout(() => els.card.classList.remove("is-revealing"), 760);
    } else {
      els.card.classList.remove("is-revealing");
    }

    bindPlayerEvents();
    bindResultButtons(song);
    prepareAudio(song, autoplay);
    document.title = `${song.title} — 夜鹿 · 本命歌词签`;
  }

  function bindResultButtons(song) {
    const nextButton = $("#nextBtn");
    if (nextButton) {
      nextButton.addEventListener("click", draw);
    }

    const copyButton = $("#copyBtn");
    if (copyButton) {
      copyButton.addEventListener("click", () => copySign(song));
    }

    const cover = $("#songCover");
    if (cover) {
      cover.addEventListener("error", () => {
        const wrapper = $("#songCoverWrap");
        if (wrapper) wrapper.classList.add("is-broken");
      });
    }
  }

  /* ------------------------------------------------------------------------
     Fireworks / ambient snow
     ------------------------------------------------------------------------ */

  let launchFireworks = () => {};

  function initEffects() {
    const canvas = $("#fx");
    if (!canvas) return;
    const context = canvas.getContext("2d", { alpha: true });
    if (!context) return;

    let width = window.innerWidth;
    let height = window.innerHeight;
    let dpr = Math.min(2, window.devicePixelRatio || 1);
    let snow = [];
    let dust = [];
    let bursts = [];
    let lastTime = performance.now();

    function recreateAmbient() {
      const snowCount = width < 620 ? 18 : 34;
      const dustCount = width < 620 ? 12 : 22;

      snow = Array.from({ length: snowCount }, () => ({
        x: Math.random() * width,
        y: Math.random() * height,
        radius: 0.55 + Math.random() * 1.55,
        speed: 0.18 + Math.random() * 0.55,
        drift: 0.09 + Math.random() * 0.35,
        phase: Math.random() * Math.PI * 2,
        alpha: 0.1 + Math.random() * 0.3,
      }));

      dust = Array.from({ length: dustCount }, () => ({
        x: Math.random() * width,
        y: Math.random() * height,
        radius: 0.7 + Math.random() * 1.4,
        speed: 0.08 + Math.random() * 0.25,
        drift: 0.05 + Math.random() * 0.25,
        phase: Math.random() * Math.PI * 2,
        alpha: 0.16 + Math.random() * 0.3,
      }));
    }

    function resize() {
      width = window.innerWidth;
      height = window.innerHeight;
      dpr = Math.min(2, window.devicePixelRatio || 1);
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
      context.setTransform(dpr, 0, 0, dpr, 0, 0);
      recreateAmbient();
      bursts = [];
    }

    function createBurst(x, y, delay) {
      const colors = ["#f5dca6", "#e8b65c", "#d05b3f", "#f8e7c5", "#bc3d2e"];
      const count = width < 620 ? 38 : 64;
      const colorA = colors[Math.floor(Math.random() * colors.length)];
      const colorB = colors[Math.floor(Math.random() * colors.length)];
      const particles = [];

      for (let index = 0; index < count; index += 1) {
        const angle = Math.random() * Math.PI * 2;
        const speed = 1.4 + Math.random() * 4.8;
        const life = 0.8 + Math.random() * 1.05;
        particles.push({
          x,
          y,
          vx: Math.cos(angle) * speed,
          vy: Math.sin(angle) * speed,
          radius: 1.05 + Math.random() * 1.85,
          life,
          maxLife: life,
          color: Math.random() > 0.45 ? colorA : colorB,
        });
      }

      bursts.push({
        x,
        y,
        delay,
        age: 0,
        flash: 0,
        particles,
      });
    }

    launchFireworks = function launch() {
      if (reduceMotion) return;
      const compact = width < 620;
      createBurst(width * 0.15, height * 0.27, compact ? 0 : 0);
      createBurst(width * 0.84, height * 0.22, compact ? 0 : 210);
      createBurst(width * 0.09, height * 0.64, compact ? 0 : 410);
      if (!compact) createBurst(width * 0.91, height * 0.7, 580);
      if (!compact) createBurst(width * 0.5, height * 0.1, 270);
    };

    function drawBackground(deltaSeconds) {
      const time = performance.now() / 1000;
      const step = deltaSeconds * 60;

      for (const flake of snow) {
        flake.y += flake.speed * step;
        flake.x += (Math.sin(time * 0.35 + flake.phase) * flake.drift + 0.06) * step;
        if (flake.y > height + 8) {
          flake.y = -8;
          flake.x = Math.random() * width;
        }
        if (flake.x > width + 8) flake.x = -8;
        if (flake.x < -8) flake.x = width + 8;

        context.beginPath();
        context.arc(flake.x, flake.y, flake.radius, 0, Math.PI * 2);
        context.fillStyle = `rgba(248, 234, 213, ${flake.alpha})`;
        context.fill();
      }

      for (const mote of dust) {
        mote.y -= mote.speed * step;
        mote.x += (Math.sin(time * 0.25 + mote.phase) * mote.drift + 0.015) * step;
        if (mote.y < -8) {
          mote.y = height + 8;
          mote.x = Math.random() * width;
        }
        const shimmer = 0.68 + Math.sin(time * 0.9 + mote.phase) * 0.32;
        context.beginPath();
        context.arc(mote.x, mote.y, mote.radius, 0, Math.PI * 2);
        context.fillStyle = `rgba(231, 183, 102, ${mote.alpha * shimmer})`;
        context.fill();
      }
    }

    function drawBursts(deltaSeconds) {
      const step = deltaSeconds * 60;
      const now = performance.now();
      for (const burst of bursts) {
        if (burst.delay > 0) {
          burst.delay -= deltaSeconds * 1000;
          if (burst.delay > 0) continue;
        }
        burst.age += deltaSeconds;
        burst.flash = Math.max(0, burst.flash + deltaSeconds);

        if (burst.age < 0.14) {
          const flashAlpha = (1 - burst.age / 0.14) * 0.22;
          context.beginPath();
          context.arc(burst.x, burst.y, 12 + burst.age * 170, 0, Math.PI * 2);
          context.fillStyle = `rgba(246, 212, 148, ${flashAlpha})`;
          context.fill();
        }

        for (const particle of burst.particles) {
          if (particle.life <= 0) continue;
          particle.life -= deltaSeconds;
          if (particle.life <= 0) continue;
          particle.x += particle.vx * step;
          particle.y += particle.vy * step;
          particle.vy += 0.055 * step;
          particle.vx *= 0.988;
          particle.vy *= 0.988;
          const lifeRatio = particle.life / particle.maxLife;
          const alpha = Math.min(1, lifeRatio * 1.4) * 0.9;
          context.globalAlpha = alpha;
          context.beginPath();
          context.arc(particle.x, particle.y, particle.radius * (0.55 + lifeRatio * 0.55), 0, Math.PI * 2);
          context.fillStyle = particle.color;
          context.fill();
        }
        context.globalAlpha = 1;
      }

      bursts = bursts.filter(
        (burst) => burst.delay > 0 || burst.particles.some((particle) => particle.life > 0),
      );
      void now;
    }

    function frame(now) {
      if (!reduceMotion) {
        const deltaSeconds = Math.min(0.05, (now - lastTime) / 1000);
        lastTime = now;
        context.clearRect(0, 0, width, height);
        drawBackground(deltaSeconds);
        drawBursts(deltaSeconds);
      }
      window.requestAnimationFrame(frame);
    }

    resize();
    window.addEventListener("resize", resize, { passive: true });
    window.requestAnimationFrame(frame);
  }

  /* ------------------------------------------------------------------------
     Audio player
     ------------------------------------------------------------------------ */

  let audioPhase = "idle"; // idle | loading | ready | playing | paused | ended | error
  let clipStart = 5;
  let clipEnd = 15;
  let pendingAuto = false;
  let resumeAfterMute = false;
  let playToken = 0;
  let endTimer = 0;
  let tickFrame = 0;

  function setAudioStatusText() {
    switch (audioPhase) {
      case "loading":
        return state.soundOn ? "加载中…" : "静音中";
      case "playing":
        return "试听中";
      case "paused":
        return state.soundOn ? "已暂停" : "静音中";
      case "ready":
        return state.soundOn ? "点击播放" : "静音中";
      case "ended":
        return "试听结束";
      case "error":
        return "试听失败";
      default:
        return "待播放";
    }
  }

  function clearClipTimers() {
    window.clearTimeout(endTimer);
    endTimer = 0;
    if (tickFrame) {
      window.cancelAnimationFrame(tickFrame);
      tickFrame = 0;
    }
  }

  function syncPlayerUI() {
    const player = $("#player");
    if (!player) return;
    const playButton = $("#playBtn");
    const status = $("#audioStatus");
    const time = $("#timeLeft");
    const fill = $("#clipFill");

    const isPlaying = audioPhase === "playing";
    player.classList.toggle("is-playing", isPlaying);

    let ratio = 0;
    if (currentSong) {
      if (audioPhase === "playing" || audioPhase === "paused") {
        ratio = (els.audio.currentTime - clipStart) / CLIP_LENGTH;
      } else if (audioPhase === "ended") {
        ratio = 1;
      }
    }
    ratio = Math.max(0, Math.min(1, ratio));

    if (fill) fill.style.width = `${ratio * 100}%`;
    if (status) {
      const nextStatus = setAudioStatusText();
      if (status.textContent !== nextStatus) status.textContent = nextStatus;
    }
    if (time) {
      if (!currentSong || audioPhase === "idle" || audioPhase === "loading") {
        time.textContent = "00:10";
      } else if (audioPhase === "ended") {
        time.textContent = "00:00";
      } else if (audioPhase === "error") {
        time.textContent = "—";
      } else {
        time.textContent = formatClock(clipEnd - els.audio.currentTime);
      }
    }

    if (playButton) {
      let label = "播放 10 秒试听";
      if (audioPhase === "playing") label = "暂停试听";
      else if (audioPhase === "ended") label = "再听一次";
      else if (audioPhase === "error") label = "重试试听";
      else if (audioPhase === "paused") label = "继续试听";
      playButton.setAttribute("aria-label", label);
    }
  }

  function prepareAudio(song, autoPlay) {
    clearClipTimers();
    playToken += 1;
    try {
      els.audio.pause();
    } catch (error) {
      /* ignore */
    }
    els.audio.volume = 1;
    currentSong = song;
    clipStart = Number(song.clipStart) || 5;
    clipEnd = clipStart + CLIP_LENGTH;
    audioPhase = "loading";
    pendingAuto = Boolean(autoPlay) && state.soundOn;
    resumeAfterMute = false;

    if (!song.preview) {
      audioPhase = "error";
      pendingAuto = false;
      syncPlayerUI();
      return;
    }

    els.audio.src = song.preview;
    els.audio.load();
    syncPlayerUI();
  }

  function scheduleClipEnd() {
    window.clearTimeout(endTimer);
    const remainingMilliseconds = Math.max(0, (clipEnd - els.audio.currentTime) * 1000);
    endTimer = window.setTimeout(finishPlayback, remainingMilliseconds + 90);
  }

  function tickPlayback() {
    if (audioPhase !== "playing") {
      tickFrame = 0;
      return;
    }
    if (els.audio.currentTime >= clipEnd - 0.02) {
      finishPlayback();
      return;
    }

    // A short fade keeps the 10-second cut from sounding like a broken file.
    const remaining = clipEnd - els.audio.currentTime;
    els.audio.volume = remaining < 0.45 ? Math.max(0.08, remaining / 0.45) : 1;

    syncPlayerUI();
    tickFrame = window.requestAnimationFrame(tickPlayback);
  }

  function startPlayback(options = {}) {
    if (!currentSong || !state.soundOn || audioPhase === "loading" || audioPhase === "error") return;
    const fromStart = Boolean(options.fromStart) || audioPhase === "ended";
    if (fromStart) {
      try {
        els.audio.currentTime = clipStart;
      } catch (error) {
        /* ignore seek errors before metadata is ready */
      }
    }
    if (els.audio.currentTime >= clipEnd - 0.03) {
      try {
        els.audio.currentTime = clipStart;
      } catch (error) {
        /* ignore */
      }
    }

    const token = ++playToken;
    els.audio.volume = 1;
    audioPhase = "playing";
    pendingAuto = false;
    clearClipTimers();
    scheduleClipEnd();
    tickFrame = window.requestAnimationFrame(tickPlayback);
    syncPlayerUI();

    const playPromise = els.audio.play();
    if (!playPromise || typeof playPromise.then !== "function") return;
    playPromise
      .then(() => {
        if (token !== playToken || !currentSong) return;
        if (els.audio.paused) return;
        syncPlayerUI();
      })
      .catch((error) => {
        if (token !== playToken || !currentSong) return;
        if (error && error.name === "AbortError") return;
        clearClipTimers();
        try {
          els.audio.pause();
        } catch (pauseError) {
          /* ignore */
        }
        if (error && (error.name === "NotSupportedError" || error.name === "NotAllowedError")) {
          if (error.name === "NotAllowedError") {
            audioPhase = "ready";
            syncPlayerUI();
            showToast("浏览器暂时不允许自动播放，点一下播放键就好");
          } else {
            audioPhase = "error";
            syncPlayerUI();
            showToast("试听加载失败，去 Apple Music 听全曲吧");
          }
        } else {
          audioPhase = "ready";
          syncPlayerUI();
          showToast("试听暂时卡住了，再点一下播放键试试");
        }
      });
  }

  function pausePlayback() {
    playToken += 1;
    clearClipTimers();
    try {
      els.audio.pause();
    } catch (error) {
      /* ignore */
    }
    els.audio.volume = 1;
    pendingAuto = false;
    audioPhase = "paused";
    syncPlayerUI();
  }

  function finishPlayback() {
    if (!currentSong) return;
    playToken += 1;
    clearClipTimers();
    try {
      els.audio.pause();
      els.audio.currentTime = clipStart;
    } catch (error) {
      /* ignore */
    }
    els.audio.volume = 1;
    audioPhase = "ended";
    pendingAuto = false;
    syncPlayerUI();
  }

  function stopAudio() {
    playToken += 1;
    clearClipTimers();
    try {
      els.audio.pause();
      els.audio.removeAttribute("src");
      els.audio.load();
    } catch (error) {
      /* ignore */
    }
    els.audio.volume = 1;
    currentSong = null;
    audioPhase = "idle";
    pendingAuto = false;
    resumeAfterMute = false;
  }

  function togglePlayback() {
    if (!currentSong) return;

    if (!state.soundOn) {
      setSoundOn(true, { autoResume: false, announce: false });
    }

    if (audioPhase === "playing") {
      pausePlayback();
      return;
    }

    if (audioPhase === "loading") {
      pendingAuto = true;
      return;
    }

    if (audioPhase === "paused") {
      startPlayback();
      return;
    }

    if (audioPhase === "ready" || audioPhase === "ended") {
      startPlayback({ fromStart: audioPhase === "ended" });
      return;
    }

    if (audioPhase === "error") {
      prepareAudio(currentSong, true);
    }
  }

  function bindPlayerEvents() {
    const playButton = $("#playBtn");
    if (playButton) {
      playButton.addEventListener("click", togglePlayback);
    }
    syncPlayerUI();
  }

  function bindAudioEvents() {
    els.audio.addEventListener("loadedmetadata", () => {
      if (!currentSong) return;
      const duration = Number.isFinite(els.audio.duration) ? els.audio.duration : 30;
      const latestStart = Math.max(0, duration - CLIP_LENGTH);
      clipStart = Math.min(Math.max(0, Number(currentSong.clipStart) || 5), latestStart);
      clipEnd = Math.min(duration, clipStart + CLIP_LENGTH);
      try {
        els.audio.currentTime = clipStart;
      } catch (error) {
        /* ignore */
      }

      audioPhase = "ready";
      if (pendingAuto && state.soundOn) {
        pendingAuto = false;
        startPlayback();
      } else {
        pendingAuto = false;
        syncPlayerUI();
      }
    });

    els.audio.addEventListener("timeupdate", () => {
      if (audioPhase === "playing" || audioPhase === "paused") {
        if (els.audio.currentTime >= clipEnd - 0.02 && audioPhase === "playing") {
          finishPlayback();
          return;
        }
        syncPlayerUI();
      }
    });

    els.audio.addEventListener("ended", () => {
      if (audioPhase === "playing") finishPlayback();
    });

    els.audio.addEventListener("error", () => {
      if (!currentSong || audioPhase === "idle") return;
      clearClipTimers();
      audioPhase = "error";
      pendingAuto = false;
      syncPlayerUI();
      showToast("试听加载失败，去 Apple Music 听全曲吧");
    });
  }

  function updateSoundButton() {
    els.soundToggle.setAttribute("aria-pressed", String(state.soundOn));
    els.soundToggle.setAttribute("aria-label", state.soundOn ? "关闭声音" : "开启声音");
  }

  function setSoundOn(nextValue, options = {}) {
    const { autoResume = true, announce = true } = options;
    if (state.soundOn === nextValue) {
      updateSoundButton();
      return;
    }

    state.soundOn = nextValue;

    if (!nextValue) {
      resumeAfterMute =
        Boolean(currentSong) &&
        autoResume &&
        (audioPhase === "playing" || audioPhase === "loading" || pendingAuto);

      if (audioPhase === "playing") {
        playToken += 1;
        clearClipTimers();
        try {
          els.audio.pause();
        } catch (error) {
          /* ignore */
        }
        els.audio.volume = 1;
        audioPhase = "paused";
      }
      pendingAuto = false;
      if (announce) showToast("声音已关闭");
    } else {
      if (autoResume && currentSong && resumeAfterMute) {
        if (audioPhase === "paused" || audioPhase === "ready") {
          startPlayback();
        } else if (audioPhase === "loading") {
          pendingAuto = true;
        }
      }
      resumeAfterMute = false;
      if (announce) showToast("声音已开启");
    }

    updateSoundButton();
    saveState();
    syncPlayerUI();
  }

  /* ------------------------------------------------------------------------
     Copy / share
     ------------------------------------------------------------------------ */

  async function copySign(song) {
    const host = window.location.hostname;
    const isLocal =
      window.location.protocol === "file:" ||
      host === "localhost" ||
      host === "127.0.0.1" ||
      host === "[::1]";
    const shareUrl = /^https?:$/i.test(window.location.protocol) && !isLocal ? window.location.href : "";
    const text = [
      "夜鹿 · 本命歌词签",
      "",
      `「${song.line}」`,
      `—— ${song.title}《${song.album}》`,
      "",
      song.zh,
      shareUrl ? `\n${shareUrl}` : "",
    ]
      .filter((line) => line !== undefined)
      .join("\n")
      .trim();

    try {
      if (navigator.clipboard && window.isSecureContext) {
        await navigator.clipboard.writeText(text);
      } else {
        const textarea = document.createElement("textarea");
        textarea.value = text;
        textarea.setAttribute("readonly", "");
        textarea.style.position = "fixed";
        textarea.style.opacity = "0";
        textarea.style.pointerEvents = "none";
        document.body.appendChild(textarea);
        textarea.select();
        const copied = document.execCommand("copy");
        textarea.remove();
        if (!copied) throw new Error("copy command failed");
      }
      showToast("签文已复制，去分享你的本命歌词吧");
    } catch (error) {
      showToast("复制没有成功，可以手动选中歌词分享");
    }
  }

  /* ------------------------------------------------------------------------
     Draw flow
     ------------------------------------------------------------------------ */

  function chooseNextSong() {
    if (state.deck.length === 0) {
      state.deck = shuffle(allIds);
      if (state.deck.length > 1 && state.deck[state.deck.length - 1] === state.last) {
        const lastPosition = state.deck.indexOf(state.last);
        [state.deck[lastPosition], state.deck[state.deck.length - 1]] = [
          state.deck[state.deck.length - 1],
          state.deck[lastPosition],
        ];
      }
      showToast("签筒已摇满一轮，重新为你摇满");
    }

    if (state.deck.length > 1 && state.deck[state.deck.length - 1] === state.last) {
      const lastPosition = state.deck.indexOf(state.last);
      [state.deck[lastPosition], state.deck[state.deck.length - 1]] = [
        state.deck[state.deck.length - 1],
        state.deck[lastPosition],
      ];
    }

    const id = state.deck.pop();
    const song = songById.get(String(id));
    if (!song) return null;
    state.last = String(id);
    return song;
  }

  function setCardBusy(busy) {
    els.cardBody.style.pointerEvents = busy ? "none" : "";
    const nextButton = $("#nextBtn");
    if (nextButton) nextButton.disabled = busy;
  }

  function draw() {
    if (isDrawing) return;

    const song = chooseNextSong();
    if (!song) {
      showToast("签筒里暂时没有可用的歌词签");
      return;
    }

    // Warm the cover during the shake animation so the card opens with artwork.
    const coverPreloader = new Image();
    coverPreloader.src = song.artwork;

    isDrawing = true;
    stopAudio();
    setCardBusy(true);
    els.card.classList.add("is-drawing");
    updateDrawingUI();
    saveState();

    window.clearTimeout(drawingTimer);
    drawingTimer = window.setTimeout(
      () => {
        renderResult(song, { animate: true, autoplay: true });
        setCardBusy(false);
        isDrawing = false;
        updateDrawingUI();
        saveState();
        launchFireworks();
        announce(`第 ${song.no} 签，${song.title}：${song.line}。${song.zh}`);

        if (window.matchMedia("(max-width: 980px)").matches) {
          window.setTimeout(() => {
            els.card.scrollIntoView({
              behavior: reduceMotion ? "auto" : "smooth",
              block: "start",
            });
          }, 80);
        }
      },
      reduceMotion ? 40 : 640,
    );
  }

  function resetCycle() {
    const confirmed = window.confirm("清空本轮已抽记录，重新摇满签筒？");
    if (!confirmed) return;

    window.clearTimeout(drawingTimer);
    isDrawing = false;
    stopAudio();
    state.deck = shuffle(allIds);
    state.last = null;
    currentSong = null;
    renderEmpty();
    setCardBusy(false);
    updateDrawingUI();
    saveState();
    showToast("签筒已重置，重新摇满啦");
    announce("签筒已重置，所有歌词签重新入筒。");
  }

  /* ------------------------------------------------------------------------
     Initialisation
     ------------------------------------------------------------------------ */

  function bindGlobalEvents() {
    els.drawBtn.addEventListener("click", draw);
    els.resetBtn.addEventListener("click", resetCycle);
    els.soundToggle.addEventListener("click", () => {
      setSoundOn(!state.soundOn);
    });

    const handleMotionPreference = (event) => {
      reduceMotion = event.matches;
    };
    if (typeof reduceMotionQuery.addEventListener === "function") {
      reduceMotionQuery.addEventListener("change", handleMotionPreference);
    } else if (typeof reduceMotionQuery.addListener === "function") {
      reduceMotionQuery.addListener(handleMotionPreference);
    }
  }

  function init() {
    updateStaticCounts();
    updateYearLabel();
    bindAudioEvents();
    bindGlobalEvents();
    initEffects();

    const restored = loadState();
    updateSoundButton();

    if (!restored) {
      state.deck = shuffle(allIds);
      state.last = null;
    } else if (state.deck.length === 0 && !state.last) {
      state.deck = shuffle(allIds);
    }

    if (state.last && songById.has(state.last)) {
      renderResult(songById.get(state.last), { animate: false, autoplay: false });
    } else {
      state.last = null;
      renderEmpty();
    }

    updateDrawingUI();
    saveState();
  }

  init();
})();
