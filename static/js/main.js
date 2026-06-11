/* VideoWeave project page – muted autoplay playback.
 *
 * Results and comparison clips start automatically, muted and looped.
 * Comparison videos sharing data-strip="..." finish each loop together by
 * speeding longer clips up to the shortest clip and syncing normalized progress.
 *
 * No frameworks, no build step.
 */
(function () {
  "use strict";

  // The hero background video should always play on its own. Autoplay can be
  // throttled (poster shown, tab restored, power-saving), so kick it.
  const hero = document.querySelector("video.title-bg");
  if (hero) {
    const kickHero = () => { hero.play().catch(() => {}); };
    kickHero();
    hero.addEventListener("canplay", kickHero, { once: true });
    hero.addEventListener("loadeddata", kickHero, { once: true });
    document.addEventListener("visibilitychange", () => {
      if (!document.hidden) kickHero();
    });
    // Last resort if the browser blocks muted autoplay until a gesture.
    window.addEventListener("pointerdown", kickHero, { once: true });
  }

  /** @type {Record<string, HTMLVideoElement[]>} */
  const strips = {};
  for (const v of document.querySelectorAll("video[data-strip]")) {
    const k = v.getAttribute("data-strip");
    if (!k) continue;
    (strips[k] ||= []).push(v);
  }

  // A strip is "ready" only when every member has buffered enough to play
  // smoothly. Alignment is gated on this so we never seek a clip while it is
  // still buffering.
  const STRIP_READY = 3; // HTMLMediaElement.HAVE_FUTURE_DATA
  function stripReady(arr) {
    return arr.every((v) => v.readyState >= STRIP_READY);
  }

  function hasDuration(v) {
    return Number.isFinite(v.duration) && v.duration > 0;
  }

  function stripCycleDuration(arr) {
    let min = Infinity;
    for (const v of arr) {
      if (hasDuration(v)) min = Math.min(min, v.duration);
    }
    return Number.isFinite(min) ? min : 0;
  }

  function alignPlaybackRates(arr) {
    const cycleDuration = stripCycleDuration(arr);
    if (!cycleDuration) return;
    for (const v of arr) {
      if (!hasDuration(v)) continue;
      v.playbackRate = v.duration / cycleDuration;
    }
  }

  function syncStrip(arr) {
    if (arr.length < 2 || !stripReady(arr)) return;
    const cycleDuration = stripCycleDuration(arr);
    if (!cycleDuration) return;
    alignPlaybackRates(arr);

    const leader = arr.find((v) => !v.paused) || arr[0];
    if (leader.paused || !hasDuration(leader)) return;

    const progress = Math.min(0.999, leader.currentTime / leader.duration);
    for (const v of arr) {
      if (v === leader || !hasDuration(v)) continue;
      const target = progress * v.duration;
      const drift = Math.abs((v.currentTime / v.duration) - progress);
      if (drift > 0.04) {
        try { v.currentTime = target; } catch (e) { /* noop */ }
      }
    }
  }

  setInterval(function () {
    for (const k in strips) syncStrip(strips[k]);
  }, 900);

  for (const k in strips) {
    const arr = strips[k];
    arr.forEach((v) => {
      v.addEventListener("durationchange", () => alignPlaybackRates(arr));
      v.addEventListener("loadedmetadata", () => alignPlaybackRates(arr));
      v.addEventListener("playing", () => syncStrip(arr));
      v.addEventListener("seeked", () => syncStrip(arr));
    });
  }

  const all = document.querySelectorAll("video:not(.title-bg)");

  // Lightweight poster (matching first-frame jpg next to the .mp4) so the
  // tile shows real content before the clip has decoded.
  all.forEach((v) => {
    if (v.poster) return;
    const s = v.getAttribute("src");
    if (s) v.poster = s.replace(/\?.*$/, "").replace(/\.mp4$/, ".jpg");
  });

  // Wrap each video so the loading spinner anchors to the clip itself
  // (not the caption above it).
  const activated = new WeakSet();

  function setLoading(v, on) {
    const w = v.parentElement;
    if (w && w.classList.contains("vwrap")) w.classList.toggle("is-loading", on);
  }

  function startGroup(arr) {
    arr.forEach((v) => {
      activated.add(v);
      const w = v.parentElement;
      if (w) w.classList.add("is-playing");
      if (v.readyState < STRIP_READY) setLoading(v, true);
      v.play().catch(() => {});
    });
  }

  all.forEach((v) => {
    const wrap = document.createElement("div");
    wrap.className = "vwrap is-playing";
    v.parentNode.insertBefore(wrap, v);
    wrap.appendChild(v);

    v.addEventListener("waiting", () => setLoading(v, true));
    v.addEventListener("stalled", () => setLoading(v, true));
    v.addEventListener("canplay", () => setLoading(v, false));
    v.addEventListener("playing", () => setLoading(v, false));
    v.addEventListener("error", () => {
      setLoading(v, false);
      console.warn("Video failed to load:", v.currentSrc || v.src);
    });
  });

  for (const v of all) {
    v.autoplay = true;
    v.setAttribute("autoplay", "");
    v.muted = true;
    v.loop = true;
    v.playsInline = true;
  }

  for (const k in strips) startGroup(strips[k]);
  for (const v of all) {
    if (!v.getAttribute("data-strip")) startGroup([v]);
  }

  // Pause clips when scrolled off-screen; resume when scrolled back.
  if ("IntersectionObserver" in window) {
    const io = new IntersectionObserver((entries) => {
      for (const ent of entries) {
        const v = ent.target;
        if (!activated.has(v)) continue;
        if (ent.isIntersecting) {
          v.play().catch(() => {});
        } else {
          v.pause();
        }
      }
    }, { rootMargin: "200px 0px", threshold: 0.1 });
    all.forEach((v) => io.observe(v));
  }
})();
