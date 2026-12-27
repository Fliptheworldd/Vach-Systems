(() => {
  "use strict";

  const header = document.querySelector(".vs-header");
  const menu = document.getElementById("vs-menu");
  const menuButton = document.querySelector(".vs-menu-trigger");
  if (header && menu && menuButton) {
    function setMenu(open) {
      menu.hidden = !open;
      menuButton.setAttribute("aria-expanded", String(open));
    }
    menuButton.addEventListener("click", () => setMenu(menu.hidden));
    menu.addEventListener("click", () => setMenu(false));
    document.addEventListener("click", event => {
      if (!menu.hidden && !header.contains(event.target)) setMenu(false);
    });
    document.addEventListener("keydown", event => {
      if (event.key === "Escape" && !menu.hidden) {
        setMenu(false);
        menuButton.focus();
      }
    });
  }

  const scene = document.querySelector(".vs-runway");
  if (!scene) return;

  const find = selector => scene.querySelector(selector);
  const stage = find(".vs-stage");
  const filmSpace = find(".vs-film-space");
  const product = find(".vs-film-media");
  const front = find(".vs-front");
  const surface = find(".vs-surface");
  const ride = find(".vs-ride");
  const iris = find(".vs-iris");
  const wash = find(".vs-ink-wash");
  const request = find(".vs-request");
  const motion = window.matchMedia("(prefers-reduced-motion: reduce)");
  const connection = navigator.connection;
  const lowBandwidth = !!(connection && (connection.saveData ||
    ["slow-2g", "2g", "3g"].includes(connection.effectiveType)));

  const clamp = value => Math.max(0, Math.min(1, value));
  function ramp(start, end, value) {
    const t = clamp((value - start) / (end - start));
    return t * t * (3 - 2 * t);
  }

  // Safari can postpone a paused video's first decode. A lightweight sheet made
  // from the same shots preserves the scroll direction while that decoder waits.
  class Shot {
    constructor(video) {
      this.video = video;
      this.sheet = video.previousElementSibling;
      this.poster = this.sheet.previousElementSibling;
      this.rows = Number(video.dataset.rows);
      this.started = false;
      this.lite = lowBandwidth;
      this.failed = false;
      this.fraction = 0;
      this.watch = 0;
      this.sheetImage = null;
      this.useSheet = false;
      this.sheetIndex = -1;
      this.presented = -1;

      for (const event of ["loadedmetadata", "loadeddata", "canplay", "seeked"]) {
        video.addEventListener(event, () => {
          if (!this.started || motion.matches) return;
          if (!video.seeking && video.readyState >= 2) {
            this.presented = video.currentTime;
            if (Math.abs(this.time() - this.presented) <= .075) {
              clearTimeout(this.watch);
              this.watch = 0;
              this.useSheet = false;
            }
          }
          this.update();
        });
      }
      video.addEventListener("error", () => {
        if (!this.started || !video.error || motion.matches) return;
        this.showSheet();
        if (!this.lite) {
          this.lite = true;
          this.presented = -1;
          this.load();
        } else {
          this.failed = true;
        }
      });
    }

    prepare() {
      if (this.started || motion.matches) return;
      this.started = true;
      if (this.poster.dataset.src) this.poster.src = this.poster.dataset.src;
      this.load();
    }

    load() {
      this.video.preload = "auto";
      this.video.src = this.lite ? this.video.dataset.lite : this.video.dataset.film;
      this.video.load();
    }

    time() {
      const rate = this.lite ? 30 : 60;
      const duration = this.video.duration;
      if (!Number.isFinite(duration) || duration <= 0) return 0;
      // Seek to the centre of a real frame, including at the very end.
      const last = Math.max(0, Math.round(duration * rate) - 1);
      return (Math.round(this.fraction * last) + .4) / rate;
    }

    showSheet() {
      if (!this.started || motion.matches) return;
      this.useSheet = true;
      if (!this.sheetImage) {
        const image = new Image();
        this.sheetImage = image;
        image.onload = () => {
          this.sheet.style.backgroundImage = 'url("' + image.src + '")';
          this.sheet.style.backgroundSize = "600% " + this.rows * 100 + "%";
          this.updateSheet();
        };
        image.src = this.video.dataset.frames;
      }
      this.updateSheet();
    }

    updateSheet() {
      const visible = this.started && this.useSheet && this.sheetImage &&
        this.sheetImage.complete && this.sheetImage.naturalWidth > 0;
      this.sheet.style.opacity = visible ? "1" : "0";
      this.video.style.opacity = this.fraction > .001 && this.presented >= 0 && !visible ? "1" : "0";
      if (!visible) return;
      const index = Math.round(this.fraction * (this.rows * 6 - 1));
      if (this.sheetIndex === index) return;
      this.sheetIndex = index;
      this.sheet.style.backgroundPosition =
        ((index % 6) * 20) + "% " + (Math.floor(index / 6) * 100 / (this.rows - 1)) + "%";
    }

    update(fraction = this.fraction) {
      this.fraction = clamp(fraction);
      if (!this.started || motion.matches) return;
      this.updateSheet();
      if (this.failed) return;
      const video = this.video;
      const target = this.time();
      if (this.fraction > 0 && !this.watch && !this.useSheet &&
          (this.presented < 0 || Math.abs(target - this.presented) > .12)) {
        this.watch = window.setTimeout(() => {
          this.watch = 0;
          this.showSheet();
        }, 800);
      }
      if (!video.seeking && Number.isFinite(video.duration) &&
          Math.abs(video.currentTime - target) > (this.lite ? 1/60 : 1/120)) {
        try {
          video.currentTime = target;
        } catch { /* Wait for the next metadata or canplay event. */ }
      }
    }

    reset() {
      clearTimeout(this.watch);
      this.watch = 0;
      this.fraction = 0;
      this.presented = -1;
      this.failed = false;
      this.useSheet = false;
      if (this.started) {
        this.started = false;
        this.video.removeAttribute("src");
        this.video.load();
      }
      this.updateSheet();
    }
  }

  const key = new Shot(find("#vs-switch-video"));
  const signal = new Shot(find("#vs-signal-video"));
  let top = 0, distance = 1, horizontal = 0, vertical = 0, scale = 1;
  let previous = -1, frame = 0;

  function measure() {
    const film = filmSpace.getBoundingClientRect();
    top = scene.getBoundingClientRect().top + window.scrollY;
    distance = Math.max(1, scene.offsetHeight - stage.offsetHeight);
    horizontal = film.width * .5 - product.offsetLeft;
    vertical = film.height * .5 - product.offsetTop;
    scale = Math.max(1, Math.max(film.width * 1.06, film.height * 1.09) / Math.max(1, product.offsetWidth));
    previous = -1;
    schedule();
  }

  function paint() {
    frame = 0;
    if (document.hidden) return;
    const value = motion.matches ? 0 : clamp((window.scrollY - top) / distance);
    if (value === previous) return;
    previous = value;

    if (!motion.matches) {
      if (value > .002 && value < .56) key.prepare();
      if (value > (lowBandwidth ? .43 : .27) && value < 1) signal.prepare();
      if (value <= .58) key.update(value / .51);
      if (value >= .26) signal.update((value - .50) / .48);
    }

    const enter = ramp(.035, .36, value);
    const dissolve = ramp(.485, .538, value);
    const intro = 1 - ramp(.012, .13, value);
    const arrival = ramp(.77, .93, value);
    product.style.transform = "translate(-50%,-50%) translate3d(" + (horizontal * enter) +
      "px," + (vertical * enter) + "px,0) scale(" + (1 + (scale - 1) * enter) + ")";
    filmSpace.style.opacity = String(1 - dissolve);
    surface.style.opacity = String(1 - ramp(.027, .27, value));
    front.style.opacity = String(intro);
    front.style.transform = "translate3d(0," + (-32 * (1 - intro)) + "px,0)";
    ride.style.opacity = String(dissolve);
    iris.style.opacity = String(.57 * ramp(.473, .507, value) * (1 - ramp(.507, .555, value)));
    wash.style.opacity = String(arrival);
    request.style.opacity = String(ramp(.80, .91, value));
    request.style.transform = "translate3d(0," + ((1 - arrival) * 28) + "px,0)";
  }

  function schedule() {
    if (!frame && !document.hidden) frame = requestAnimationFrame(paint);
  }
  function applyMotion() {
    scene.toggleAttribute("data-scrub", !motion.matches);
    if (motion.matches) {
      key.reset();
      signal.reset();
    }
    measure();
  }
  if (motion.addEventListener) motion.addEventListener("change", applyMotion);
  else motion.addListener(applyMotion);

  window.addEventListener("scroll", schedule, {passive: true});
  window.addEventListener("resize", measure, {passive: true});
  window.addEventListener("pageshow", measure);
  document.addEventListener("visibilitychange", schedule);
  applyMotion();

  // Prioritise the sharp opening photograph. On a good connection the decoder
  // can warm up before the first swipe, but only when this scene is on screen.
  function warmKey() {
    if (!motion.matches && !lowBandwidth && !document.hidden &&
        window.scrollY >= top - stage.offsetHeight && window.scrollY < top + distance * .25) key.prepare();
  }
  if ("requestIdleCallback" in window) window.requestIdleCallback(warmKey, {timeout: 1400});
  else window.setTimeout(warmKey, 700);
})();
