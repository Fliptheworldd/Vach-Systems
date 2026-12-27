(() => {
  const story = document.querySelector('.wk-story');
  if (!story) return;
  const canvas = story.querySelector('.wk-drawing');
  const stage = story.querySelector('.wk-stage');
  const firstBeat = story.querySelector('.wk-order');
  const context = canvas?.getContext('2d');
  if (!context || !stage || !firstBeat) return;

  const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
  const clamp = value => Math.max(0, Math.min(1, value));
  const ease = value => value * value * (3 - 2 * value);
  let frame = 0;
  let visible = true;
  let width = 0;
  let height = 0;
  let beatHeight = 1;
  let density = 1;
  let lastDrawing = -1;
  let lastCut = -1;
  let strokes = [];
  let tags = [];

  // The drawing is in model coordinates. A tread, post and handrail share the
  // same rise and radius so the highlighted handrail follows the stairs.
  function prepareDrawing() {
    const mobile = width <= 760 && height > width;
    const scale = mobile
      ? Math.min(width * .32, height * .121)
      : Math.min(width * .184, height * .207);
    const originX = width * (mobile ? .5 : .718);
    const originY = height * (mobile ? .447 : .773);
    const yaw = -.31;
    const cos = Math.cos(yaw);
    const sin = Math.sin(yaw);
    const count = 17;
    const rise = .13;
    const guard = .62;
    const angle = -Math.PI * .07;
    const turn = Math.PI * 2.15 / count;
    const curves = [];
    tags = [];

    function project(x, y, z) {
      return [
        originX + scale * (x * cos - z * sin),
        originY + scale * (-y * .94 + .30 * (z * cos + x * sin))
      ];
    }
    function polar(radius, radians, elevation) {
      return project(radius * Math.cos(radians), elevation, radius * Math.sin(radians));
    }
    function arc(radius, start, end, lower, upper = lower, samples = 24) {
      return Array.from({length: samples + 1}, (_, index) => {
        const part = index / samples;
        return polar(radius, start + (end - start) * part, lower + (upper - lower) * part);
      });
    }
    function line(points, color, weight, at = 0, span = .3, dashed = false) {
      let length = 0;
      const lengths = [0];
      for (let i = 1; i < points.length; i++) {
        length += Math.hypot(points[i][0] - points[i-1][0], points[i][1] - points[i-1][1]);
        lengths.push(length);
      }
      curves.push({points,length,lengths,color,weight,at,span,dashed});
    }
    const layout = 'rgba(126,171,178,.37)';
    const wire = 'rgba(166,198,200,.80)';
    const edge = 'rgba(217,231,225,.93)';
    const accent = '#8ce9f5';
    const yTop = count * rise;
    // Ground ring and a broken center line anchor the axonometry.
    line(arc(1.09,0,Math.PI*2,-.12,-.12,90),layout,.8,.02,.22,true);
    line([project(0,-.25,0),project(0,yTop + guard + .27,0)],layout,.8,.035,.28,true);
    line(arc(.09,0,Math.PI*2,-.015),wire,.85,.06,.22);
    for (const side of [-.055,.055]) {
      line([project(side,0,0),project(side,yTop + .025,0)],wire,.85,.07,.63);
    }
    for (let i = 0; i < count; i++) {
      const t = i / count;
      const a = angle + turn * i;
      const b = a + turn * .985;
      const y = rise * (i + 1);
      const start = .09 + .49*t;
      const nosing = [polar(.075,a,y),polar(.985,a,y)];
      line(nosing,edge,1.04,start,.13);
      line(arc(.985,a,b,y,y,9),wire,1.05,start+.024,.15);
      line([polar(.985,b,y),polar(.075,b,y)],wire,.72,start+.04,.14);
      line([polar(.985,a,y),polar(.985,a,y-.032),polar(.075,a,y-.032)],layout,.7,start+.04,.14);
      if (i % 2 === 0 || i === count - 1) {
        const postAngle = a + .04;
        line([polar(.963,postAngle,y+.015),polar(.963,postAngle,y+guard)],wire,1.35,.24+.46*t,.13);
      }
    }
    const finalAngle = angle + turn*(count-1);
    line(arc(.963,angle,finalAngle,rise+guard-.052,yTop+guard-.052,125),wire,1.1,.38,.50);
    line(arc(.963,angle,finalAngle,rise+guard,yTop+guard,125),accent,2.1,.36,.53);
    line(arc(.934,angle,finalAngle,rise+guard+.014,yTop+guard+.014,125),edge,.85,.40,.49);
    // Diameter is intentionally unlabeled numerically until the site survey.
    const dimY = originY + scale*.50;
    const left = originX - scale*.97;
    const right = originX + scale*.97;
    line([[left,dimY-17],[left,dimY+5]],layout,.85,.73,.11);
    line([[right,dimY-17],[right,dimY+5]],layout,.85,.73,.11);
    line([[left,dimY],[right,dimY]],wire,.85,.73,.17);
    for (const x of [left,right]) {
      line([[x-3,dimY+5],[x+3,dimY-5]],edge,.9,.81,.1);
    }
    tags.push({x:originX,y:dimY+15,text:'Ø  ·  AUFMASS OFFEN',align:'center',at:.84});
    const callout = polar(.963,angle+turn*12,rise*13+guard);
    const elbow = [Math.min(width-43,originX + scale*1.04),callout[1]-scale*.27];
    const end = [Math.min(width-10,elbow[0]+scale*.24),elbow[1]];
    line([callout,elbow,end],layout,.85,.79,.15);
    tags.push({x:end[0],y:end[1]-6,text:'HANDLAUF',align:'right',at:.87});
    strokes = curves;
    lastDrawing = -1;
  }

  function paint(progress) {
    context.clearRect(0,0,width,height);
    context.lineCap = 'round';
    context.lineJoin = 'round';
    for (const s of strokes) {
      const part = clamp((progress-s.at) / s.span);
      if (!part || !s.length) continue;
      const target = s.length * part;
      context.beginPath();
      context.moveTo(s.points[0][0], s.points[0][1]);
      for (let i = 1; i < s.points.length; i++) {
        const a = s.points[i-1], b = s.points[i];
        if (s.lengths[i] <= target) {
          context.lineTo(b[0],b[1]);
        } else {
          const t = (target - s.lengths[i-1]) / (s.lengths[i] - s.lengths[i-1] || 1);
          context.lineTo(a[0]+(b[0]-a[0])*t,a[1]+(b[1]-a[1])*t);
          break;
        }
      }
      context.strokeStyle = s.color;
      context.lineWidth = s.weight;
      context.setLineDash(s.dashed ? [3,5] : []);
      context.stroke();
    }
    context.setLineDash([]);
    context.font = '10px ui-monospace, SFMono-Regular, Consolas, monospace';
    for (const tag of tags) {
      const alpha = clamp((progress-tag.at) / .1);
      if (!alpha) continue;
      context.fillStyle = 'rgba(173,209,211,' + alpha + ')';
      context.textAlign = tag.align;
      context.fillText(tag.text,tag.x,tag.y);
    }
  }

  function update() {
    frame = 0;
    if (motion.matches || !visible) return;
    const top = story.getBoundingClientRect().top;
    const drawing = Math.round(1000 * clamp((height*.97-top) / (height*.98))) / 1000;
    const cut = Math.round(1000 * ease(clamp((-top/beatHeight-.25)/.57))) / 1000;
    if (cut !== lastCut) {
      story.style.setProperty('--wk-cut',((1-cut)*100).toFixed(2)+'%');
      story.style.setProperty('--wk-cutline',String(Math.min(1,cut*15,(1-cut)*15)));
      lastCut = cut;
    }
    if (drawing !== lastDrawing && cut < 1) {
      paint(drawing);
      lastDrawing = drawing;
    }
  }
  function queue() {
    if (!frame && visible && !motion.matches) frame = requestAnimationFrame(update);
  }
  function resize() {
    if (motion.matches) return;
    const box = stage.getBoundingClientRect();
    const nextWidth = Math.round(box.width);
    const nextHeight = Math.round(box.height);
    const nextDensity = Math.min(2,window.devicePixelRatio || 1);
    beatHeight = Math.max(1,firstBeat.offsetHeight);
    if (!nextWidth || !nextHeight) return;
    if (width !== nextWidth || height !== nextHeight || density !== nextDensity) {
      width = nextWidth;
      height = nextHeight;
      density = nextDensity;
      canvas.width = Math.round(width * density);
      canvas.height = Math.round(height * density);
      context.setTransform(density,0,0,density,0,0);
      prepareDrawing();
    }
    queue();
  }
  function applyPreference() {
    story.classList.toggle('wk-enhanced',!motion.matches);
    if (!motion.matches) resize();
  }
  if ('IntersectionObserver' in window) {
    new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting;
      queue();
    },{rootMargin:'180px 0px'}).observe(story);
  }
  if ('ResizeObserver' in window) {
    const bounds = new ResizeObserver(resize);
    bounds.observe(stage);
    bounds.observe(firstBeat);
  }
  window.addEventListener('scroll',queue,{passive:true});
  window.addEventListener('resize',resize,{passive:true});
  window.addEventListener('pageshow',resize);
  if (motion.addEventListener) motion.addEventListener('change',applyPreference);
  else motion.addListener(applyPreference);
  applyPreference();
})();
