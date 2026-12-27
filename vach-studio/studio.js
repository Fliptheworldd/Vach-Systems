/* Each shot plays on the hardware video decoder. Scrolling seeks the same short-GOP file. */
(() => {
  "use strict";

  const one = selector => document.querySelector(selector);
  const scene = one(".vs-runway");
  const stage = one(".vs-stage");
  const header = one(".vs-header");
  const menuButton = one(".vs-menu-trigger");
  const menu = one("#vs-menu");

  function setMenu(open) {
    menu.hidden = !open;
    menuButton.setAttribute("aria-expanded", String(open));
  }
  if (menu && menuButton) {
    menuButton.addEventListener("click", () => setMenu(menu.hidden));
    menu.addEventListener("click", () => setMenu(false));
    document.addEventListener("click", event => {
      if (!header.contains(event.target)) setMenu(false);
    });
    document.addEventListener("keydown", event => {
      if (event.key === "Escape" && !menu.hidden) {
        setMenu(false);
        menuButton.focus();
      }
    });
  }
  if (!scene || !stage) return;

  const switchEnd = 0.455;
  const signalEnd = 0.815;
  const dockEnd = 1.13;
  const reduced = matchMedia("(prefers-reduced-motion: reduce)");
  const narrow = matchMedia("(max-width:740px) and (orientation:portrait)");
  const connection = navigator.connection;
  const useLite = !!(connection && (connection.saveData ||
    connection.effectiveType === "2g" || connection.effectiveType === "slow-2g"));
  const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
  const mix = (a, b, t) => a + (b - a) * t;
  function smooth(a, b, x) {
    const t = clamp((x - a) / (b - a));
    return t * t * (3 - 2 * t);
  }

  let pendingFrame = 0;
  function schedule() {
    if (!pendingFrame && !document.hidden) pendingFrame = requestAnimationFrame(paint);
  }

  class Shot {
    constructor(video, name) {
      this.video = video;
      this.hd = video.dataset.film || "/vach-studio/" + name + ".mp4";
      this.lite = video.dataset.lite || "/vach-studio/" + name + "-lite.mp4";
      this.low = useLite;
      this.initialized = false;
      this.failed = false;
      this.running = false;
      this.playPending = false;
      this.align = false;
      this.generation = 0;
      this.target = 0;
      this.presented = null;
      this.callbackId = null;
      this.watchdog = 0;
      this.lastAdvance = 0;

      video.muted = true;
      video.defaultMuted = true;
      video.playsInline = true;
      video.setAttribute("playsinline", "");
      video.setAttribute("webkit-playsinline", "");
      video.addEventListener("loadedmetadata", () => { this.seek(); schedule(); });
      video.addEventListener("loadeddata", () => {
        if (!video.seeking && !this.align) video.style.opacity = "1";
        schedule();
      });
      video.addEventListener("seeked", () => {
        if (this.running && this.align && Number.isFinite(video.duration) &&
            Math.abs(video.currentTime - this.target*video.duration) > .085) {
          this.seek();
          return;
        }
        this.align = false;
        this.presented = video.currentTime;
        if (!this.running) this.seek();
        if (!video.seeking && video.readyState >= 2) video.style.opacity = "1";
        schedule();
      });
      video.addEventListener("canplay", () => {
        if (this.running && video.paused) this.playNative();
        schedule();
      });
      video.addEventListener("error", () => this.retry());
      video.addEventListener("ended", schedule);
      video.addEventListener("timeupdate", schedule);
    }

    prepare() {
      if (this.initialized || this.failed) return;
      this.initialized = true;
      this.video.preload = "auto";
      this.video.src = this.low ? this.lite : this.hd;
      this.video.load();
    }

    seek() {
      const video = this.video;
      if (this.failed || !this.initialized || !Number.isFinite(video.duration) || !video.duration || video.seeking) return;
      if (this.running && !this.align) return;
      const end = Math.max(0, video.duration - 1 / 120);
      const time = Math.min(end, this.target * video.duration);
      if (Math.abs(video.currentTime - time) > (this.low ? 1/60 : 1/120)) {
        try {
          video.currentTime = time;
          if (this.running) this.align = true;
        } catch { /* Metadata or the next seeked event will retry. */ }
      } else {
        this.align = false;
      }
    }

    scrub(fraction) {
      if (this.failed) return;
      this.target = clamp(fraction);
      this.prepare();
      this.seek();
    }

    armWatchdog() {
      clearTimeout(this.watchdog);
      if (!this.running || this.failed) return;
      this.watchdog = setTimeout(() => {
        if (!this.running || this.failed) return;
        // A stalled decoder keeps the page at the visible frame. Give a smaller source
        // one chance before the controller moves on to the next chapter.
        if (performance.now() - this.lastAdvance > 6800) this.retry();
        else this.armWatchdog();
      }, 7000);
    }

    retry() {
      if (this.failed) return;
      const position = this.position();
      this.cancelFrames();
      this.generation++;
      this.playPending = false;
      this.video.pause();
      this.video.style.opacity = "0";
      if (this.low) {
        this.failed = true;
        clearTimeout(this.watchdog);
        schedule();
        return;
      }
      this.low = true;
      this.target = this.running ? position : this.target;
      this.presented = null;
      this.initialized = false;
      this.align = this.running;
      this.prepare();
      if (this.running) {
        this.lastAdvance = performance.now();
        this.armWatchdog();
        this.playNative();
        this.watchFrames();
      }
      schedule();
    }

    position() {
      const video = this.video;
      if (this.align || !Number.isFinite(video.duration) || video.duration <= 0) return this.target;
      const stamp = !video.requestVideoFrameCallback || this.presented == null ? video.currentTime : this.presented;
      return clamp(stamp / video.duration);
    }

    playNative() {
      if (this.failed || !this.running || this.playPending) return;
      const token = this.generation;
      this.playPending = true;
      const result = this.video.play();
      if (!result || !result.then) { this.playPending = false; return; }
      result.then(() => {
        if (token === this.generation) this.playPending = false;
      }, error => {
        if (token !== this.generation) return;
        this.playPending = false;
        if (error.name === "AbortError") return;
        if (error.name === "NotAllowedError") {
          this.failed = true;
          schedule();
        } else this.retry();
      });
    }

    watchFrames() {
      const video = this.video;
      if (!this.running || this.failed || this.callbackId !== null || !video.requestVideoFrameCallback) return;
      this.callbackId = video.requestVideoFrameCallback((now, frame) => {
        this.callbackId = null;
        if (!this.running) return;
        if (!this.align && !video.seeking) {
          this.presented = frame.mediaTime;
          this.lastAdvance = now;
          this.video.style.opacity = "1";
        }
        schedule();
        this.watchFrames();
      });
    }

    cancelFrames() {
      if (this.callbackId !== null && this.video.cancelVideoFrameCallback) {
        this.video.cancelVideoFrameCallback(this.callbackId);
      }
      this.callbackId = null;
    }

    begin(fraction) {
      if (this.failed) return;
      this.generation++;
      this.playPending = false;
      this.running = true;
      this.align = true;
      this.target = clamp(fraction);
      this.presented = null;
      this.lastAdvance = performance.now();
      this.prepare();
      this.seek();
      // This call is made synchronously on the initial button gesture, including on iOS.
      this.playNative();
      this.watchFrames();
      this.armWatchdog();
    }

    stop() {
      this.generation++;
      this.running = false;
      this.playPending = false;
      this.align = false;
      this.video.pause();
      this.cancelFrames();
      clearTimeout(this.watchdog);
    }
  }

  const shots = [new Shot(one("#vs-switch-video"), "switch"), new Shot(one("#vs-signal-video"), "signal")];
  const starts = [0, switchEnd], ends = [switchEnd, signalEnd];
  const front = one(".vs-front"), intro = one(".vs-intro"), actions = one(".vs-actions");
  const filmSpace = one(".vs-film-space"), product = one(".vs-film-media"), surface = one(".vs-surface");
  const ride = one(".vs-ride"), wash = one(".vs-pagewash"), caption = one(".vs-caption");
  const arrival = one(".vs-arrival"), receipt = one(".vs-receipt");
  const transport = one(".vs-transport"), playButton = one("#vs-playstate");
  const bars = Array.from(one(".vs-timeline").children);
  const software = one("#software"), sheet = one(".vj-sheet");
  const proxy = sheet.cloneNode(true);
  proxy.removeAttribute("id");
  proxy.querySelectorAll("[id]").forEach(node => node.removeAttribute("id"));
  proxy.classList.add("vs-paper-proxy");
  proxy.hidden = true;
  proxy.inert = true;
  proxy.setAttribute("aria-hidden", "true");
  document.body.appendChild(proxy);

  let width = 0, height = 0, slideX = 0, slideY = 0, coverScale = 1;
  let sectionTop = 0, endPinned = 1, finishY = 1;
  let cardWidth = 0, cardHeight = 0, cardLeft = 0, cardDocumentTop = 0;
  let previousVisual = "", visible = true, playing = false, chapter = -1;
  let playPosition = 0, paperStart = 0, paperTime = 0, focusOnEnd = false;
  let landed = false, previousScrollY = window.scrollY, openingStart = performance.now();
  function measure() {
    width = stage.clientWidth;
    height = stage.clientHeight;
    sectionTop = scene.getBoundingClientRect().top + window.scrollY;
    endPinned = sectionTop + Math.max(1, scene.offsetHeight - height);
    finishY = Math.max(endPinned + 1, software.getBoundingClientRect().top + window.scrollY - header.offsetHeight);
    slideX = (0.5 - (narrow.matches ? .5 : .68)) * filmSpace.clientWidth;
    slideY = (0.5 - (narrow.matches ? .58 : .50)) * filmSpace.clientHeight;
    coverScale = Math.max(1.05, Math.max(width,height)/Math.max(1, product.clientWidth)*1.065);
    const card = sheet.getBoundingClientRect();
    cardWidth = card.width; cardHeight = card.height; cardLeft = card.left;
    cardDocumentTop = card.top + window.scrollY;
    previousVisual = "";
    schedule();
  }
  function scrollPosition(y) {
    if (y <= endPinned) return clamp((y-sectionTop)/(endPinned-sectionTop));
    return 1 + .13 * clamp((y-endPinned)/(finishY-endPinned));
  }
  function pageY(position) {
    return position <= 1 ? mix(sectionTop,endPinned,position) :
      mix(endPinned,finishY,clamp((position-1)/.13));
  }
  function showTransport(show) {
    if (transport.hidden === show) transport.hidden = !show;
    const label = playing ? "Film pausieren" : "Film fortsetzen";
    if (show && playButton.textContent !== label) playButton.textContent = label;
  }
  function stop() {
    if (!playing) return;
    playing = false;
    focusOnEnd = false;
    shots.forEach(shot => shot.stop());
    chapter = -1;
    previousVisual = "";
    schedule();
  }
  function goToWork(focus) {
    stop();
    landed = true;
    window.scrollTo(0,finishY);
    history.replaceState(null,"","#software");
    if (focus) { software.tabIndex = -1; software.focus({preventScroll:true}); }
    schedule();
  }
  function startChapter(index, position) {
    if (chapter >= 0 && chapter < shots.length) shots[chapter].stop();
    chapter = index;
    if (index >= shots.length) {
      paperStart = Math.max(signalEnd,position);
      paperTime = performance.now();
    } else {
      shots[index].begin(clamp((position-starts[index])/(ends[index]-starts[index])));
    }
    schedule();
  }
  function play(event) {
    const keyboard = event.detail === 0;
    if (reduced.matches) { goToWork(keyboard); return; }
    playPosition = scrollPosition(window.scrollY);
    if (playPosition >= dockEnd-.001) { goToWork(keyboard); return; }
    playing = true;
    landed = false;
    focusOnEnd = keyboard;
    showTransport(true);
    if (keyboard) playButton.focus({preventScroll:true});
    startChapter(playPosition < switchEnd ? 0 : playPosition < signalEnd ? 1 : 2, playPosition);
  }
  function advance(now) {
    if (chapter < shots.length) {
      const shot = shots[chapter], video = shot.video;
      if (shot.failed || (video.ended && !shot.align)) {
        playPosition = ends[chapter];
        startChapter(chapter+1,playPosition);
      } else {
        // Media time stands still during buffering and never takes the camera ahead of the actual picture.
        const unit = shot.position();
        const value = mix(starts[chapter], ends[chapter], unit);
        if (value > playPosition) { playPosition = value; shot.lastAdvance = now; }
        if (chapter === 0 && unit > .75 && !useLite) shots[1].prepare();
      }
    } else {
      playPosition = Math.min(dockEnd,paperStart+(now-paperTime)/11000);
    }
    if (playPosition >= dockEnd) { goToWork(focusOnEnd); return; }
    window.scrollTo(0,pageY(playPosition));
  }

  function dock(p, y) {
    if (landed || p < .915 || y >= finishY-1 || !cardWidth) {
      if (!proxy.hidden) { proxy.hidden = true; sheet.style.visibility = ""; }
      return;
    }
    const startWidth = Math.min(width*.80,420);
    const initialScale = startWidth/cardWidth;
    const land = smooth(endPinned,finishY,y);
    const reveal = smooth(.915,.962,p);
    const scale = mix(initialScale,1,land) * mix(.97,1,reveal);
    if (proxy.hidden) {
      const shown = sheet.querySelectorAll(".vj-sheetbody");
      proxy.querySelectorAll(".vj-sheetbody").forEach((part,i) => {part.hidden=shown[i].hidden;});
    }
    proxy.hidden = false;
    sheet.style.visibility = "hidden";
    const left = mix((width-startWidth)*.5,cardLeft,land);
    const top = mix((height-cardHeight*initialScale)*.5,cardDocumentTop-y,land)+(1-reveal)*16;
    Object.assign(proxy.style,{width:cardWidth+"px",left:"0",top:"0",opacity:String(reveal),
      transform:"translate3d("+left+"px,"+top+"px,0) scale("+scale+")"});
  }
  function paint(now) {
    pendingFrame = 0;
    if (document.hidden) return;
    if (playing) advance(now);
    const y = window.scrollY;
    const p = reduced.matches ? 0 : clamp(scrollPosition(y));
    // On the return journey the paper retraces the handoff even while the sticky
    // scene's own progress is still clamped at 100%. A click inside the real card
    // can release it again without having its visibility reset in the same frame.
    if (p < .98 || (y < finishY-2 && y < previousScrollY-.5)) landed = false;
    if (y >= finishY-1) landed = true;
    previousScrollY = y;
    if ((!visible && !playing) || y > finishY+height || y < sectionTop-height) {
      dock(0,y);
      return;
    }

    if (!playing && !reduced.matches) {
      if (p > .001 && p <= switchEnd+.015) shots[0].scrub(clamp(p/switchEnd));
      else if (p <= .001 && shots[0].initialized) shots[0].scrub(0);
      if (p >= switchEnd-.015 && p < signalEnd+.015) {
        shots[1].scrub(clamp((p-switchEnd)/(signalEnd-switchEnd)));
      } else if (p > .18 && p < switchEnd && !useLite) shots[1].prepare();
    }
    const opening = !reduced.matches && !useLite && p < .004 && !playing ?
      1-smooth(0,1250,now-openingStart) : 0;
    const token = [p.toFixed(5), opening.toFixed(3), playing, landed, p>=.915 ? Math.round(y) : 0].join("|");
    if (token !== previousVisual) {
      previousVisual = token;
      const dissolve = smooth(.43,.48,p);
      const takeover = smooth(.045,.375,p);
      const zoom = mix(1,coverScale,takeover) + .58*opening;
      product.style.transform = "translate(-50%,-50%) translate3d("+slideX*takeover+"px,"+
        slideY*takeover+"px,0) scale("+zoom+")";
      filmSpace.style.opacity = String(1-dissolve);
      const textAlpha = 1-smooth(.015,.123,p);
      intro.style.opacity = actions.style.opacity = String(textAlpha);
      intro.style.transform = "translateY("+(-48*(1-textAlpha))+"px)";
      surface.style.opacity = String(1-smooth(.035,.25,p));
      front.inert = p > .09 || playing;
      ride.style.opacity = String(dissolve*(1-smooth(.802,.845,p)));
      stage.style.setProperty("--lens", String(.55*smooth(.414,.452,p)*(1-smooth(.454,.506,p))));
      const captionAlpha = smooth(.505,.556,p)*(1-smooth(.65,.705,p));
      caption.style.opacity = String(captionAlpha);
      caption.style.transform = "translateY("+((1-captionAlpha)*13)+"px)";
      wash.style.opacity = String(smooth(.783,.835,p));
      const printed = smooth(.80,.856,p), spread = smooth(.918,.96,p);
      arrival.style.opacity = String(printed*(1-spread));
      receipt.style.transform = "translateY("+((1-printed)*85 - spread*12)+"px) rotateX("+
        ((1-printed)*42-spread*3)+"deg) rotateZ("+((1-printed)*-6)+"deg) scale("+(.87+.13*printed)+")";
      dock(p,y);
      const controls = !landed && !reduced.matches && (p>.05 || playing) && y<finishY-1;
      showTransport(controls);
      if (controls) {
        transport.toggleAttribute("data-paper",p>.817);
        const fills = [clamp(p/switchEnd),clamp((p-switchEnd)/(signalEnd-switchEnd)),clamp((p-signalEnd)/(1-signalEnd))];
        bars.forEach((bar,i) => bar.style.setProperty("--fill",String(fills[i])));
      }
    }
    // Modern video rendering schedules on presented frames, including 60 Hz. Older UAs sample their media clock.
    if (opening > 0 || (playing && (chapter >= 2 || !shots[chapter].video.requestVideoFrameCallback))) schedule();
  }

  function cancelOnTouch(event) { if (!transport.contains(event.target)) stop(); }
  window.addEventListener("touchstart",cancelOnTouch,{passive:true});
  window.addEventListener("pointerdown",cancelOnTouch,{passive:true});
  window.addEventListener("wheel",stop,{passive:true});
  window.addEventListener("keydown",event => {
    if (["PageDown","PageUp","Home","End","ArrowUp","ArrowDown","Escape"].includes(event.key)) stop();
  });
  window.addEventListener("hashchange",() => { stop(); landed=location.hash==="#software"; schedule(); });
  function releaseCard() {
    landed=true; proxy.hidden=true; sheet.style.visibility=""; showTransport(false);
  }
  software.addEventListener("pointerdown",releaseCard,{passive:true});
  software.addEventListener("focusin",releaseCard);
  one("#vs-start").addEventListener("click",play);
  one(".vs-hardware").addEventListener("click",play);
  playButton.addEventListener("click",event => { if (playing) stop(); else play(event); });
  transport.querySelector("a").addEventListener("click",stop);
  document.addEventListener("visibilitychange",() => { if (document.hidden) stop(); else schedule(); });
  if ("IntersectionObserver" in window) {
    new IntersectionObserver(entries => {
      visible = entries[0].isIntersecting;
      schedule();
    }, {rootMargin:"80px 0px"}).observe(scene);
  }
  let resizeTimer = 0;
  window.addEventListener("resize",() => {
    clearTimeout(resizeTimer);
    resizeTimer=setTimeout(measure,90);
  });
  window.addEventListener("pageshow",measure);
  window.addEventListener("scroll",schedule,{passive:true});
  const motionChanged = () => { stop(); measure(); };
  if (reduced.addEventListener) reduced.addEventListener("change",motionChanged);
  else if (reduced.addListener) reduced.addListener(motionChanged);
  if (document.fonts) document.fonts.ready.then(measure);
  if ("ResizeObserver" in window) new ResizeObserver(measure).observe(sheet);
  measure();
})();
