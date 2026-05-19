/* ============================================================
   Designfy Studio — Scroll-Driven Logo Reveal
   Lenis + GSAP ScrollTrigger + Canvas frame scrub
   ============================================================ */

gsap.registerPlugin(ScrollTrigger);

const FRAME_COUNT     = 121;
const FRAME_PATH      = (i) => `frames/frame_${String(i).padStart(4, "0")}.webp`;
const FRAME_COUNT_2   = 193;
const FRAME_PATH_2    = (i) => `frames2/frame_${String(i).padStart(4, "0")}.webp`;
const IMAGE_SCALE     = 0.94;
// Video 1 finishes by the end of section 2; Video 2 starts when section 3 enters.
const VIDEO1_SCRUB_START = 0.00;
const VIDEO1_SCRUB_END   = 0.38;
const VIDEO2_SCRUB_START = 0.42;
const VIDEO2_SCRUB_END   = 0.94;
const HERO_FADE_END   = 0.067;
const WIPE_START      = 0.01;
const WIPE_END        = 0.07;
// Crossfade window between V1 last frame and V2 first frame — no opacity dip.
const CANVAS_HANDOFF_START   = 0.38;
const CANVAS_HANDOFF_END     = 0.42;
const STATS_OVERLAY_ENTER = 0.90;
const STATS_OVERLAY_LEAVE = 0.96;
const FOOTER_FADE_IN_START = 0.985;
const FOOTER_FADE_IN_END   = 0.999;
const CONTACT_FADEOUT_START = 0.98;
const CONTACT_FADEOUT_END   = 0.99;
const LOADER_MIN_DURATION_MS = 5000;

const canvas        = document.getElementById("canvas");
const canvasWrap    = document.getElementById("canvas-wrap");
const heroSection   = document.querySelector(".hero-standalone");
const scrollEl      = document.getElementById("scroll-container");
const darkOverlay   = document.getElementById("dark-overlay");
const footerEl      = document.getElementById("footer");
const loaderEl      = document.getElementById("loader");
const loaderBar     = document.getElementById("loader-bar-fill");
const loaderPercent = document.getElementById("loader-percent");

const ctx = canvas.getContext("2d", { alpha: false });

/* ============================================================
   Canvas sizing (devicePixelRatio aware, wrap-relative)
   ============================================================ */
let dpr = Math.min(window.devicePixelRatio || 1, 2);
let canvasCssW = 0, canvasCssH = 0;
function sizeCanvas() {
  dpr = Math.min(window.devicePixelRatio || 1, 2);
  const rect = canvasWrap.getBoundingClientRect();
  const w = Math.max(1, Math.round(rect.width));
  const h = Math.max(1, Math.round(rect.height));
  canvasCssW = w; canvasCssH = h;
  canvas.width  = w * dpr;
  canvas.height = h * dpr;
  canvas.style.width  = w + "px";
  canvas.style.height = h + "px";
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
}
sizeCanvas();

/* ============================================================
   Frame preloader (two-phase: first 10 priority, rest in bg)
   ============================================================ */
const frames  = new Array(FRAME_COUNT);
const frames2 = new Array(FRAME_COUNT_2);
let loadedCount = 0;
let firstFrameReady = false;

function loadInto(arr, pathFn, i) {
  return new Promise((resolve) => {
    const img = new Image();
    img.decoding = "async";
    img.onload = () => { arr[i] = img; resolve(img); };
    img.onerror = () => { resolve(null); };
    img.src = pathFn(i + 1);
  });
}

function updateLoaderUI(p) {
  loaderBar.style.width = (p * 100).toFixed(1) + "%";
  loaderPercent.textContent = Math.round(p * 100);
}

async function preloadAllFrames() {
  // Phase 1: load first 10 of Video 1 to allow paint
  const priority = [];
  for (let i = 0; i < Math.min(10, FRAME_COUNT); i++) {
    priority.push(loadInto(frames, FRAME_PATH, i));
  }
  await Promise.all(priority);
  loadedCount = priority.length;
  firstFrameReady = true;
  drawFrame(frames, 0);

  // Phase 2: remaining Video 1 frames + all Video 2 frames, batched
  const promises = [];
  for (let i = 10; i < FRAME_COUNT; i++) {
    promises.push(loadInto(frames, FRAME_PATH, i).then((img) => { loadedCount++; return img; }));
  }
  for (let i = 0; i < FRAME_COUNT_2; i++) {
    promises.push(loadInto(frames2, FRAME_PATH_2, i).then((img) => { loadedCount++; return img; }));
  }
  await Promise.all(promises);
}

/* Loader UI animation — drives the bar 0→1 over a fixed duration regardless of
   how fast the frames actually load. Guarantees a deliberate 5-second beat. */
function animateLoaderTo100(durationMs) {
  return new Promise((resolve) => {
    const start = performance.now();
    function tick(now) {
      const t = Math.min(1, (now - start) / durationMs);
      // Ease-out cubic for a gentle settle near the end
      const eased = 1 - Math.pow(1 - t, 3);
      updateLoaderUI(eased);
      if (t < 1) requestAnimationFrame(tick);
      else resolve();
    }
    requestAnimationFrame(tick);
  });
}

/* ============================================================
   Sampled bg color (will be near pure black; pre-fill canvas)
   ============================================================ */
let bgColor = "#000000";
function sampleBgColor(img) {
  if (!img) return "#000000";
  try {
    const probe = document.createElement("canvas");
    probe.width = 8; probe.height = 8;
    const pctx = probe.getContext("2d", { willReadFrequently: true });
    pctx.drawImage(img, 0, 0, 8, 8);
    const d = pctx.getImageData(0, 0, 8, 8).data;
    let r = 0, g = 0, b = 0, n = 0;
    // Sample only corner pixels
    const corners = [[0,0],[7,0],[0,7],[7,7]];
    corners.forEach(([x, y]) => {
      const idx = (y * 8 + x) * 4;
      r += d[idx]; g += d[idx+1]; b += d[idx+2]; n++;
    });
    r = Math.round(r / n); g = Math.round(g / n); b = Math.round(b / n);
    return `rgb(${r}, ${g}, ${b})`;
  } catch (e) {
    return "#000000";
  }
}

/* ============================================================
   drawFrame — padded cover mode, pre-fill matches frame bg
   ============================================================ */
let currentFrame = -1;
let currentSource = null;
function drawFrame(arr, index) {
  const img = arr[index];
  if (!img) return;
  if (index % 20 === 0) bgColor = sampleBgColor(img);

  const cw = canvasCssW || canvasWrap.getBoundingClientRect().width;
  const ch = canvasCssH || canvasWrap.getBoundingClientRect().height;
  const iw = img.naturalWidth;
  const ih = img.naturalHeight;

  // Aspect-aware scaling: portrait source in landscape viewport → fit by smaller axis (contain),
  // padded by IMAGE_SCALE so text zones flank the image. Background fill is pure black so
  // any padding blends with the page.
  const sourcePortrait = ih > iw;
  const viewportLandscape = cw > ch;
  const useContain = sourcePortrait && viewportLandscape;
  const baseScale = useContain
    ? Math.min(cw / iw, ch / ih)
    : Math.max(cw / iw, ch / ih);
  const scale = baseScale * IMAGE_SCALE;
  const dw = iw * scale;
  const dh = ih * scale;
  const dx = (cw - dw) / 2;
  const dy = (ch - dh) / 2;

  ctx.fillStyle = bgColor;
  ctx.fillRect(0, 0, cw, ch);
  ctx.drawImage(img, dx, dy, dw, dh);
}

/* ============================================================
   Lenis smooth scroll
   ============================================================ */
const lenis = new Lenis({
  duration: 1.2,
  easing: (t) => Math.min(1, 1.001 - Math.pow(2, -10 * t)),
  smoothWheel: true,
  smoothTouch: false,
  touchMultiplier: 2,
});
lenis.on("scroll", ScrollTrigger.update);
gsap.ticker.add((time) => lenis.raf(time * 1000));
gsap.ticker.lagSmoothing(0);

/* ============================================================
   Section animation system
   ============================================================ */
function positionSection(section) {
  // Persistent sections use position:fixed (handled in CSS) so they stay at
  // viewport center regardless of scroll — skip JS positioning for them.
  if (section.dataset.persist === "true") return;

  const enter = parseFloat(section.dataset.enter) / 100;
  const leave = parseFloat(section.dataset.leave) / 100;
  const midpoint = (enter + leave) / 2;
  // ScrollTrigger maps progress 0..1 across (containerH - viewportH) of scrolling,
  // starting when scrollEl top hits viewport top. At progress = midpoint we want the
  // section's center to sit at the viewport center. In container-local coords:
  //   sectionCenter = midpoint × (containerH - viewportH) + viewportH/2
  const containerH = scrollEl.offsetHeight;
  const viewportH = window.innerHeight;
  const topPx = midpoint * (containerH - viewportH) + viewportH / 2;
  section.style.top = (topPx / containerH * 100) + "%";
}

function setupSectionAnimation(section) {
  const type = section.dataset.animation;
  const persist = section.dataset.persist === "true";
  const enter = parseFloat(section.dataset.enter) / 100;
  const leave = parseFloat(section.dataset.leave) / 100;

  positionSection(section);

  const children = section.querySelectorAll(
    ".section-label, .section-heading, .section-body, .section-list, " +
    ".process-list, .work-list, .case-studies-block, .case-studies-nav, " +
    ".testimonials-block, .testimonial-next, .stats-grid, .cta-button, .stat"
  );

  // Build a paused timeline that we will SCRUB via ScrollTrigger onUpdate.
  // Total timeline duration is 1s normalized — we drive it with .progress(0..1).
  const tl = gsap.timeline({ paused: true });

  switch (type) {
    case "slide-left":
      gsap.set(children, { x: -80, opacity: 0 });
      tl.to(children, { x: 0, opacity: 1, stagger: 0.10, duration: 0.7, ease: "power3.out" });
      break;
    case "slide-right":
      gsap.set(children, { x: 80, opacity: 0 });
      tl.to(children, { x: 0, opacity: 1, stagger: 0.10, duration: 0.7, ease: "power3.out" });
      break;
    case "fade-up":
      gsap.set(children, { y: 60, opacity: 0 });
      tl.to(children, { y: 0, opacity: 1, stagger: 0.10, duration: 0.7, ease: "power3.out" });
      break;
    case "scale-up":
      gsap.set(children, { scale: 0.9, opacity: 0, transformOrigin: "right center" });
      tl.to(children, { scale: 1, opacity: 1, stagger: 0.10, duration: 0.8, ease: "power2.out" });
      break;
    case "stagger-up":
      gsap.set(children, { y: 70, opacity: 0 });
      tl.to(children, { y: 0, opacity: 1, stagger: 0.12, duration: 0.7, ease: "power3.out" });
      break;
    case "clip-reveal": {
      gsap.set(children, { opacity: 1 });
      const targets = section.querySelectorAll(
        ".section-label, .section-heading, .process-row, .section-body"
      );
      gsap.set(targets, { y: 40, opacity: 0, clipPath: "inset(0% 0% 100% 0%)" });
      tl.to(targets, {
        y: 0,
        opacity: 1,
        clipPath: "inset(0% 0% 0% 0%)",
        stagger: 0.14,
        duration: 0.85,
        ease: "power3.out",
      });
      break;
    }
    default:
      gsap.set(children, { y: 40, opacity: 0 });
      tl.to(children, { y: 0, opacity: 1, stagger: 0.10, duration: 0.7, ease: "power3.out" });
  }

  // Visibility band — non-persist sections are positioned at their midpoint
  // (absolute inside scroll-container), so the geometric visibility window is
  // ~±10% of scroll progress around midpoint. Use a soft fade at the edges.
  const midpoint = (enter + leave) / 2;
  const visHalfWidth = Math.max(0.085, (leave - enter) * 0.7);
  let visIn  = midpoint - visHalfWidth;
  let visMid = midpoint - visHalfWidth * 0.7;
  const visOut = midpoint + visHalfWidth * 0.7;
  const visEnd = midpoint + visHalfWidth;
  // Prevent sections from fading in before their own scroll entry point
  if (visIn < enter) {
    const diff = enter - visIn;
    visIn  += diff;
    visMid += diff;
  }

  ScrollTrigger.create({
    trigger: scrollEl,
    start: "top top",
    end: "bottom bottom",
    scrub: true,
    onUpdate: (self) => {
      const p = self.progress;

      // SCRUB the entrance animation across [enter, leave]
      let animP = (p - enter) / (leave - enter);
      animP = Math.max(0, Math.min(1, animP));
      tl.progress(animP);

      let op;
      if (persist) {
        // Persistent sections (fixed at viewport center): fade in over [enter, leave],
        // hold, then fade back out once the footer takes over so they don't collide.
        if (p < enter) op = 0;
        else if (p < leave) op = (p - enter) / (leave - enter);
        else if (p < CONTACT_FADEOUT_START) op = 1;
        else if (p < CONTACT_FADEOUT_END)
          op = 1 - (p - CONTACT_FADEOUT_START) / (CONTACT_FADEOUT_END - CONTACT_FADEOUT_START);
        else op = 0;
      } else {
        if (p < visIn)          op = 0;
        else if (p < visMid)    op = (p - visIn) / (visMid - visIn);
        else if (p <= visOut)   op = 1;
        else if (p <= visEnd)   op = 1 - (p - visOut) / (visEnd - visOut);
        else                    op = 0;
      }

      section.style.opacity = op.toFixed(3);
      section.style.pointerEvents = op > 0.6 ? "auto" : "none";
    },
  });
}

/* ============================================================
   Counter animations
   ============================================================ */
function setupCounters() {
  document.querySelectorAll(".stat-number").forEach((el) => {
    const target = parseFloat(el.dataset.value);
    const decimals = parseInt(el.dataset.decimals || "0", 10);
    el.textContent = "0";
    gsap.to(el, {
      textContent: target,
      duration: 2.0,
      ease: "power1.out",
      snap: { textContent: decimals === 0 ? 1 : 1 / Math.pow(10, decimals) },
      scrollTrigger: {
        trigger: scrollEl,
        start: () => "top top",
        end: () => "bottom bottom",
        onUpdate: (self) => {
          // Only trigger once when entering stats range
        },
      },
      onUpdate: function () {
        const val = parseFloat(this.targets()[0].textContent);
        el.textContent = decimals === 0 ? Math.round(val) : val.toFixed(decimals);
      },
    });
  });

  // Trigger counters when stats section enters
  let countersFired = false;
  ScrollTrigger.create({
    trigger: scrollEl,
    start: "top top",
    end: "bottom bottom",
    scrub: true,
    onUpdate: (self) => {
      const p = self.progress;
      if (!countersFired && p >= STATS_OVERLAY_ENTER - 0.01) {
        countersFired = true;
        document.querySelectorAll(".stat-number").forEach((el) => {
          const target = parseFloat(el.dataset.value);
          const decimals = parseInt(el.dataset.decimals || "0", 10);
          const obj = { v: 0 };
          gsap.to(obj, {
            v: target,
            duration: 2.0,
            ease: "power1.out",
            onUpdate: () => {
              el.textContent = decimals === 0 ? Math.round(obj.v) : obj.v.toFixed(decimals);
            },
          });
        });
      }
      if (countersFired && p < STATS_OVERLAY_ENTER - 0.06) {
        // Reset when scrolling far above the stats section so re-entry replays
        countersFired = false;
        document.querySelectorAll(".stat-number").forEach((el) => { el.textContent = "0"; });
      }
    },
  });
}

/* ============================================================
   Dark overlay (for stats section)
   ============================================================ */
function setupDarkOverlay() {
  const fade = 0.04;
  ScrollTrigger.create({
    trigger: scrollEl,
    start: "top top",
    end: "bottom bottom",
    scrub: true,
    onUpdate: (self) => {
      const p = self.progress;
      let op = 0;
      if (p >= STATS_OVERLAY_ENTER - fade && p <= STATS_OVERLAY_ENTER) {
        op = ((p - (STATS_OVERLAY_ENTER - fade)) / fade) * 0.92;
      } else if (p > STATS_OVERLAY_ENTER && p < STATS_OVERLAY_LEAVE) {
        op = 0.92;
      } else if (p >= STATS_OVERLAY_LEAVE && p <= STATS_OVERLAY_LEAVE + fade) {
        op = 0.92 * (1 - (p - STATS_OVERLAY_LEAVE) / fade);
      }
      darkOverlay.style.opacity = op.toFixed(3);
    },
  });
}

/* ============================================================
   Hero transition (fade + circle-wipe canvas reveal + canvas dim + footer)
   ============================================================ */
function setupHeroTransition() {
  ScrollTrigger.create({
    trigger: scrollEl,
    start: "top top",
    end: "bottom bottom",
    scrub: true,
    onUpdate: (self) => {
      const p = self.progress;

      // Hero fades out aggressively in first 6.7%
      const heroOp = Math.max(0, 1 - p / HERO_FADE_END);
      heroSection.style.opacity = heroOp.toFixed(3);
      heroSection.style.pointerEvents = heroOp < 0.05 ? "none" : "auto";

      // Canvas circle-wipe reveal between WIPE_START and WIPE_END
      const w = Math.min(1, Math.max(0, (p - WIPE_START) / (WIPE_END - WIPE_START)));
      const radius = w * 78;
      canvasWrap.style.clipPath = `circle(${radius}% at 50% 50%)`;

      // Canvas stays at full opacity — crossfade between V1/V2 is handled at the draw level.
      canvasWrap.style.opacity = "1";

      // Footer fade-in near the end
      if (footerEl) {
        let fop = 0;
        if (p >= FOOTER_FADE_IN_START && p <= FOOTER_FADE_IN_END) {
          fop = (p - FOOTER_FADE_IN_START) / (FOOTER_FADE_IN_END - FOOTER_FADE_IN_START);
        } else if (p > FOOTER_FADE_IN_END) {
          fop = 1;
        }
        footerEl.style.opacity = fop.toFixed(3);
        footerEl.classList.toggle("is-visible", fop > 0.5);
      }

      // Frame scrub with smooth crossfade in the V1→V2 handoff window.
      if (p < CANVAS_HANDOFF_START) {
        // Pure Video 1
        const t = Math.min(1, Math.max(0, (p - VIDEO1_SCRUB_START) / (VIDEO1_SCRUB_END - VIDEO1_SCRUB_START)));
        const fi = Math.min(Math.floor(t * FRAME_COUNT), FRAME_COUNT - 1);
        if (fi !== currentFrame || frames !== currentSource) {
          currentFrame = fi; currentSource = frames;
          requestAnimationFrame(() => drawFrame(frames, fi));
        }
      } else if (p < CANVAS_HANDOFF_END) {
        // Crossfade: blend last V1 frame into first V2 frame over the handoff window.
        const blend = (p - CANVAS_HANDOFF_START) / (CANVAS_HANDOFF_END - CANVAS_HANDOFF_START);
        currentSource = null; // not a single-source frame
        requestAnimationFrame(() => {
          ctx.globalAlpha = 1;
          drawFrame(frames, FRAME_COUNT - 1);
          ctx.globalAlpha = blend;
          drawFrame(frames2, 0);
          ctx.globalAlpha = 1;
        });
      } else {
        // Pure Video 2
        const t = Math.min(1, Math.max(0, (p - VIDEO2_SCRUB_START) / (VIDEO2_SCRUB_END - VIDEO2_SCRUB_START)));
        const fi = Math.min(Math.floor(t * FRAME_COUNT_2), FRAME_COUNT_2 - 1);
        if (fi !== currentFrame || frames2 !== currentSource) {
          currentFrame = fi; currentSource = frames2;
          requestAnimationFrame(() => drawFrame(frames2, fi));
        }
      }
    },
  });
}

/* ============================================================
   Hero entrance (word-split on loader-complete)
   ============================================================ */
function playHeroEntrance() {
  const words = document.querySelectorAll(".hero-word");
  const eyebrow = document.querySelector(".hero-eyebrow");
  const tagline = document.querySelector(".hero-tagline");
  const cue = document.querySelector(".scroll-cue");

  const tl = gsap.timeline();
  tl.to(eyebrow, { opacity: 1, duration: 0.8, ease: "power2.out" }, 0)
    .to(words, {
      y: "0%",
      duration: 1.1,
      stagger: 0.18,
      ease: "power4.out",
    }, 0.25)
    .to(tagline, { opacity: 1, duration: 0.9, ease: "power2.out" }, 0.9)
    .to(cue, { opacity: 1, duration: 0.8, ease: "power2.out" }, 1.4);
}

/* ============================================================
   Nav smooth-scroll
   ============================================================ */
function setupNav() {
  document.querySelectorAll("[data-scroll-to]").forEach((link) => {
    link.addEventListener("click", (e) => {
      e.preventDefault();
      const target = link.dataset.scrollTo;
      let p = 0;
      if (target === "services") p = 0.14;
      else if (target === "process") p = 0.31;
      else if (target === "case-studies") p = 0.50;
      else if (target === "testimonials") p = 0.73;
      else if (target === "founder") p = 0.86;
      else if (target === "stats") p = 0.93;
      else if (target === "contact") p = 0.97;
      else if (target === "faq") p = 0.99;
      const totalScroll = document.documentElement.scrollHeight - window.innerHeight;
      lenis.scrollTo(window.innerHeight + (totalScroll - window.innerHeight) * p, {
        duration: 1.6,
      });
    });
  });
}

/* ============================================================
   Case Studies carousel — horizontal scroll-snap with arrows + dots
   ============================================================ */
function setupCaseStudiesCarousel() {
  const track = document.querySelector(".case-studies-track");
  if (!track) return;
  const cards = Array.from(track.querySelectorAll(".case-card"));
  const dots  = Array.from(document.querySelectorAll(".case-dots .case-dot"));
  const prev  = document.querySelector(".case-arrow-prev");
  const next  = document.querySelector(".case-arrow-next");
  if (cards.length < 1) return;

  function step() {
    if (cards.length < 2) return cards[0].offsetWidth || 0;
    return cards[1].offsetLeft - cards[0].offsetLeft;
  }
  function activeIndex() {
    const s = step();
    return s ? Math.round(track.scrollLeft / s) : 0;
  }
  function update() {
    const i = Math.max(0, Math.min(activeIndex(), dots.length - 1));
    dots.forEach((d, idx) => d.classList.toggle("is-active", idx === i));
    if (prev) prev.disabled = track.scrollLeft <= 4;
    if (next) next.disabled = track.scrollLeft >= track.scrollWidth - track.clientWidth - 4;
  }

  if (prev) prev.addEventListener("click", () => track.scrollBy({ left: -step(), behavior: "smooth" }));
  if (next) next.addEventListener("click", () => track.scrollBy({ left:  step(), behavior: "smooth" }));
  dots.forEach((d, idx) => {
    d.addEventListener("click", () => track.scrollTo({ left: step() * idx, behavior: "smooth" }));
  });

  let raf = 0;
  track.addEventListener("scroll", () => {
    if (raf) cancelAnimationFrame(raf);
    raf = requestAnimationFrame(update);
  }, { passive: true });

  // Stop horizontal wheel scrolls inside the carousel from being eaten by Lenis
  track.addEventListener("wheel", (e) => {
    if (Math.abs(e.deltaX) > Math.abs(e.deltaY)) e.stopPropagation();
  }, { passive: true });

  window.addEventListener("resize", () => requestAnimationFrame(update));
  update();
}

/* ============================================================
   Testimonials shuffle deck — drag the front card left to cycle
   ============================================================ */
function setupTestimonialDeck() {
  const deck = document.querySelector(".testimonials-deck");
  if (!deck) return;
  const cards = Array.from(deck.querySelectorAll(".testimonial-card"));
  if (cards.length < 1) return;

  const slots = ["is-front", "is-middle", "is-back", "is-hidden"];
  let positions = slots.slice(0, cards.length);

  function render() {
    cards.forEach((c, i) => {
      c.classList.remove("is-front", "is-middle", "is-back", "is-hidden");
      if (positions[i]) c.classList.add(positions[i]);
      // Clear any inline transform left over from a drag
      c.style.transform = "";
      c.style.transition = "";
    });
  }
  function shuffle() {
    if (positions.length < 2) return;
    const last = positions.pop();
    positions.unshift(last);
    render();
  }
  render();

  cards.forEach((card) => {
    let dragging = false;
    let startX = 0;
    let dragX = 0;
    const idxOf = () => cards.indexOf(card);
    const isFront = () => positions[idxOf()] === "is-front";

    card.addEventListener("pointerdown", (e) => {
      if (!isFront()) return;
      dragging = true;
      startX = e.clientX;
      dragX = 0;
      try { card.setPointerCapture(e.pointerId); } catch (_) {}
      card.style.transition = "none";
      e.preventDefault();
    });
    card.addEventListener("pointermove", (e) => {
      if (!dragging) return;
      dragX = e.clientX - startX;
      const rot = -6 + dragX * 0.05;
      const lift = Math.abs(dragX) * 0.12;
      card.style.transform = `rotate(${rot}deg) translate3d(${dragX}px, ${lift}px, 0)`;
    });
    function release() {
      if (!dragging) return;
      dragging = false;
      card.style.transition = "";
      if (dragX < -120) {
        // Trigger cycle — CSS transitions ease the front card to its new "back" slot
        shuffle();
      } else {
        card.style.transform = "";
      }
      dragX = 0;
    }
    card.addEventListener("pointerup", release);
    card.addEventListener("pointercancel", release);
    card.addEventListener("lostpointercapture", release);
  });

  const btn = document.querySelector(".testimonial-next");
  if (btn) btn.addEventListener("click", shuffle);
}

/* ============================================================
   Founder section — zoom-parallax on scroll
   ============================================================ */
function setupFounderParallax() {
  const section = document.querySelector(".founder-section");
  if (!section) return;
  const enter = parseFloat(section.dataset.enter) / 100;
  const leave = parseFloat(section.dataset.leave) / 100;
  const layers = section.querySelectorAll("[data-fp-scale]");

  ScrollTrigger.create({
    trigger: scrollEl,
    start: "top top",
    end: "bottom bottom",
    scrub: true,
    onUpdate: (self) => {
      const p = self.progress;
      let t = (p - enter) / (leave - enter);
      t = Math.max(0, Math.min(1, t));
      layers.forEach((el) => {
        const maxScale = parseFloat(el.dataset.fpScale);
        const scale = 1 + (maxScale - 1) * t;
        el.style.transform = `scale(${scale.toFixed(4)})`;
      });
    },
  });
}

/* ============================================================
   FAQ accordion
   ============================================================ */
function setupFAQ() {
  document.querySelectorAll(".faq-question").forEach((btn) => {
    btn.addEventListener("click", () => {
      const item = btn.closest(".faq-item");
      item.classList.toggle("is-open");
    });
  });
}

/* ============================================================
   Resize handling
   ============================================================ */
let resizeTimer;
window.addEventListener("resize", () => {
  clearTimeout(resizeTimer);
  resizeTimer = setTimeout(() => {
    sizeCanvas();
    document.querySelectorAll(".scroll-section").forEach(positionSection);
    drawFrame(currentSource || frames, currentFrame >= 0 ? currentFrame : 0);
    ScrollTrigger.refresh();
  }, 120);
});

/* ============================================================
   Boot
   ============================================================ */
async function boot() {
  // Wait for fonts to be ready so initial layout is correct
  if (document.fonts && document.fonts.ready) {
    try { await document.fonts.ready; } catch (_) {}
  }

  // Position sections + wire animations early so they're ready when loader fades
  document.querySelectorAll(".scroll-section").forEach(setupSectionAnimation);
  setupHeroTransition();
  setupDarkOverlay();
  setupCounters();
  setupNav();
  setupCaseStudiesCarousel();
  setupTestimonialDeck();
  setupFounderParallax();
  setupFAQ();

  // Run preload + 5s loader animation in parallel — whichever takes longer wins.
  await Promise.all([
    preloadAllFrames(),
    animateLoaderTo100(LOADER_MIN_DURATION_MS),
  ]);

  // Make sure first frame is painted before the wipe
  drawFrame(frames, 0);

  ScrollTrigger.refresh();

  // Hide loader, play hero entrance
  loaderEl.classList.add("is-hidden");
  setTimeout(() => {
    loaderEl.style.display = "none";
    playHeroEntrance();
  }, 580);
}

boot().catch((err) => {
  console.error("Boot failed:", err);
  loaderEl.classList.add("is-hidden");
});
