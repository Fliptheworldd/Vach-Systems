(() => {
  const page = document.querySelector('.svc');
  if (!page) return;

  // Without scripting these links jump to three ordinary, fully readable sections.
  page.querySelectorAll('[data-service-tabs]').forEach(group => {
    const list = group.querySelector('.svc-tabs');
    const tabs = Array.from(list.querySelectorAll('a[href^="#"]'));
    const panels = tabs.map(tab => document.getElementById(tab.hash.slice(1)));
    if (!tabs.length || panels.some(panel => !panel)) return;
    list.setAttribute('role', 'tablist');
    function activate(position) {
      tabs.forEach((tab, index) => {
        const chosen = index === position;
        tab.setAttribute('role', 'tab');
        tab.setAttribute('aria-selected', String(chosen));
        tab.setAttribute('aria-controls', panels[index].id);
        tab.tabIndex = chosen ? 0 : -1;
        panels[index].setAttribute('role', 'tabpanel');
        panels[index].tabIndex = 0;
        panels[index].hidden = !chosen;
      });
    }
    function hashIndex() {
      return tabs.findIndex(tab => location.hash === tab.hash || location.hash === '#' + tab.id);
    }
    tabs.forEach((tab, index) => {
      tab.addEventListener('click', event => {
        if (event.ctrlKey || event.shiftKey || event.metaKey || event.altKey) return;
        event.preventDefault();
        activate(index);
      });
      tab.addEventListener('keydown', event => {
        const destinations = {ArrowRight:(index + 1) % tabs.length, ArrowLeft:(index - 1 + tabs.length) % tabs.length, Home:0, End:tabs.length - 1};
        if (!(event.key in destinations)) return;
        event.preventDefault();
        activate(destinations[event.key]);
        tabs[destinations[event.key]].focus();
      });
    });
    activate(Math.max(0, hashIndex()));
    window.addEventListener('hashchange', () => {
      const match = hashIndex();
      if (match >= 0) activate(match);
    });
  });

  const proof = page.querySelector('[data-site-demo]');
  if (proof) {
    const controls = proof.querySelector('[data-format-controls]');
    const frame = proof.querySelector('.svc-proof-frame');
    controls.hidden = false;
    controls.querySelectorAll('button').forEach(button => button.addEventListener('click', () => {
      frame.dataset.format = button.dataset.formatChoice;
      controls.querySelectorAll('button').forEach(choice => choice.setAttribute('aria-pressed',String(choice === button)));
    }));
  }

  const book = page.querySelector('[data-workbench]');
  if (book) {
    const button = book.querySelector('[data-callback]');
    let recorded = false;
    button.hidden = false;
    button.addEventListener('click', () => {
      recorded = !recorded;
      book.querySelector('[data-office-state]').textContent = recorded ? 'Rückruf dokumentiert' : 'Rückruf offen';
      book.querySelector('[data-office-next]').textContent = recorded ? 'Aufmaß abstimmen' : 'Terminwunsch abfragen';
      book.querySelector('[data-client-state]').textContent = recorded ? 'Rückruf erfolgt' : 'Anfrage eingegangen';
      button.textContent = recorded ? 'Beispiel zurücksetzen' : 'Rückruf vermerken';
      book.querySelector('[data-call-message]').textContent = recorded ? 'Der neue Stand ist auch im Kundenbereich sichtbar.' : 'Das Beispiel steht wieder am Anfang.';
    });
  }

  // Pixel density is bounded. An illustration is redrawn only when it has a size
  // or when a visitor selects a different path.
  function illustration(canvas, painter) {
    if (!canvas) return () => {};
    const ctx = canvas.getContext('2d');
    if (!ctx) return () => {};
    function redraw() {
      const width = canvas.clientWidth, height = canvas.clientHeight;
      if (width < 2 || height < 2) return;
      const ratio = Math.min(window.devicePixelRatio || 1, 2);
      const physicalWidth = Math.round(ratio * width), physicalHeight = Math.round(ratio * height);
      if (canvas.width !== physicalWidth || canvas.height !== physicalHeight) {
        canvas.width = physicalWidth;
        canvas.height = physicalHeight;
      }
      ctx.setTransform(physicalWidth / width,0,0,physicalHeight / height,0,0);
      ctx.clearRect(0,0,width,height);
      painter(ctx,width,height);
    }
    if ('ResizeObserver' in window) new ResizeObserver(redraw).observe(canvas);
    else window.addEventListener('resize',redraw,{passive:true});
    redraw();
    return redraw;
  }

  // Axonometric workshop drawing of a handrail saddle, stud and base flange.
  const rail = page.querySelector('[data-rail]');
  if (rail) illustration(rail, (ctx,w,h) => {
    const scale = Math.min(w * .25,h * .275);
    const originX = w * .53, originY = h * .75;
    function project(x,y,z) {
      return [originX + (x * .81 - y * .61) * scale, originY + (x * .28 + y * .36 - z) * scale];
    }
    function curve(points, color, weight = 1, dashed = false) {
      ctx.strokeStyle = color;
      ctx.lineWidth = weight;
      ctx.setLineDash(dashed ? [3,5] : []);
      ctx.beginPath();
      points.forEach((point,index) => {
        const [px,py] = project(...point);
        if (index) ctx.lineTo(px,py); else ctx.moveTo(px,py);
      });
      ctx.stroke();
    }
    const cool = '#95c1c5', dim = '#4d737b', clear = '#bdf1ed';
    function ring(x,y,z,r,color,weight) {
      curve(Array.from({length:81},(_,i) => {
        const angle=i*Math.PI/40;
        return [x+Math.cos(angle)*r,y+Math.sin(angle)*r,z];
      }),color,weight);
    }
    for (let i=-3;i<=3;i++) {
      curve([[i*.45,-1.34,.005],[i*.45,1.34,.005]],'#30484e',.6);
      curve([[-1.35,i*.45,.005],[1.35,i*.45,.005]],'#30484e',.6);
    }
    ring(0,0,.03,.77,dim,1.6); ring(0,0,.17,.77,clear,1.4);
    ring(0,0,.17,.44,dim,.7);
    for(let i=0;i<4;i++) {
      const a=i*Math.PI/2+.24, x=Math.cos(a)*.59,y=Math.sin(a)*.59;
      ring(x,y,.173,.077,cool,1);ring(x,y,.17,.052,dim,.7);
      curve([[x,y,.22],[x,y,.38]],dim,.7,true);
    }
    const axle=.153;
    ring(0,0,.40,axle,dim,1);
    ring(0,0,1.48,axle,cool,1);
    for(const dir of [-1,1]) {
      const x=dir*axle*.61,y=dir*axle*.81;
      curve([[x,y,.40],[x,y,1.48]],cool,1.1);
    }
    for(let n=0;n<6;n++)ring(0,0,.42+n*.044,axle+.016,dim,.8);
    ring(0,0,1.52,.24,dim,1);ring(0,0,1.61,.24,cool,1);
    for(const side of [-.39,.39]) {
      const arc=Array.from({length:55},(_,i) => {
        const a=Math.PI+(i/54)*Math.PI;
        return [side,Math.cos(a)*.43,2.38+Math.sin(a)*.43];
      });
      curve(arc,cool,1.3);
    }
    for(const angle of [1,1.23,1.52,1.78,2]) {
      const a=Math.PI*angle;
      curve([[-.39,Math.cos(a)*.43,2.38+Math.sin(a)*.43],[.39,Math.cos(a)*.43,2.38+Math.sin(a)*.43]],dim,.8);
    }
    const r=.34,z=2.61,l=1.09;
    for(const side of [-l,l]) {
      const circle=Array.from({length:73},(_,i) => [side,Math.cos(i*Math.PI/36)*r,z+Math.sin(i*Math.PI/36)*r]);
      curve(circle,cool,1.2);
    }
    for(const a of [-2.8,-1.6,-.64,.35,1.3,2.65])curve([[-l,Math.cos(a)*r,z+Math.sin(a)*r],[l,Math.cos(a)*r,z+Math.sin(a)*r]],a===1.3?clear:dim,.9);
    curve([[0,0,-.17],[0,0,3.16]],dim,.8,true);
    curve([[-1.27,0,z],[1.31,0,z]],dim,.8,true);
  });

  const automation = page.querySelector('[data-routing]');
  if (automation) {
    const board = automation.querySelector('[data-route-board]');
    const controls = automation.querySelector('[data-route-controls]');
    const output = automation.querySelector('[data-route-result]');
    let progress = 1, pending = 0;
    const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
    const redraw = illustration(board.querySelector('canvas'),(ctx,w,h) => {
      function stroke(points, color, weight, dashed = false) {
        ctx.beginPath();ctx.setLineDash(dashed ? [2,5] : []);
        ctx.strokeStyle=color;ctx.lineWidth=weight;ctx.lineJoin='round';
        points.forEach(([x,y],i)=>{if(i)ctx.lineTo(w*x,h*y);else ctx.moveTo(w*x,h*y)});
        ctx.stroke();
      }
      function socket(x,y,r,color) {
        ctx.setLineDash([]);ctx.beginPath();ctx.arc(w*x,h*y,r,0,2*Math.PI);
        ctx.strokeStyle=color;ctx.lineWidth=1;ctx.stroke();
      }
      ctx.fillStyle='#324a4d';
      for(let x=8;x<w;x+=16)for(let y=10;y<h;y+=16)ctx.fillRect(x,y,1,1);
      const head=[[.1,.52],[.265,.52],[.31,.45],[.43,.45]];
      const yes=[[.43,.45],[.54,.45],[.61,.27],[.81,.27]];
      const no=[[.43,.45],[.54,.45],[.65,.78],[.81,.78]];
      const pass=board.dataset.branch==='pass';
      const route=[...head,...(pass?yes:no).slice(1)];
      const signal=pass?'#92edf2':'#f1bc8f';
      for(const path of [head,yes,no]) {
        for(const y of [-.035,.035])stroke(path.map(p=>[p[0],p[1]+y]),'#36545c',.75);
        stroke(path,'#45676e',1.2);
      }
      stroke(route,signal,2);
      for(const [x,y] of [[.1,.52],[.43,.45],[.81,.27],[.81,.78]]) {
        const active=x!==.81||(pass?y===.27:y===.78);
        socket(x,y,Math.min(w,h)*.039,active?signal:'#527178');
        socket(x,y,Math.min(w,h)*.02,active?signal:'#527178');
      }
      const ring=Math.min(w,h)*.114;
      for(let i=0;i<28;i++) {
        const a=(i/28)*Math.PI*2;
        const major=i%4===0;
        ctx.beginPath();ctx.setLineDash([]);ctx.strokeStyle=major?'#739499':'#36535a';
        ctx.moveTo(w*.43+Math.cos(a)*ring,h*.45+Math.sin(a)*ring);
        ctx.lineTo(w*.43+Math.cos(a)*(ring+(major?5:3)),h*.45+Math.sin(a)*(ring+(major?5:3)));ctx.stroke();
      }
      if(progress>=1)return;
      const lengths=route.slice(1).map(([x,y],i)=>Math.hypot((x-route[i][0])*w,(y-route[i][1])*h));
      let distance=lengths.reduce((sum,n)=>sum+n,0)*progress;
      for(let i=0;i<lengths.length;i++){
        if(distance>lengths[i]){distance-=lengths[i];continue;}
        const part=distance/lengths[i];
        const cx=w*(route[i][0]+(route[i+1][0]-route[i][0])*part);
        const cy=h*(route[i][1]+(route[i+1][1]-route[i][1])*part);
        ctx.beginPath();ctx.fillStyle=signal;ctx.arc(cx,cy,3.2,0,2*Math.PI);ctx.fill();
        break;
      }
    });
    controls.hidden=false;
    controls.querySelectorAll('button').forEach(choice=>choice.addEventListener('click',()=>{
      const next=choice.dataset.branch;
      board.dataset.branch=next;
      controls.querySelectorAll('button').forEach(button=>button.setAttribute('aria-pressed',String(button===choice)));
      output.textContent=next==='pass'?'Die Bestellnummer ist vorhanden. Die Rechnung liegt mit ihrer Quelle zur fachlichen Freigabe bereit.':'Die Bestellnummer fehlt. Der Einkauf erhält die Originalrechnung zur Klärung. Die Buchung bleibt offen.';
      cancelAnimationFrame(pending);
      if(motion.matches){progress=1;redraw();return;}
      const start=performance.now();
      function tick(time){progress=Math.min(1,(time-start)/820);redraw();if(progress<1)pending=requestAnimationFrame(tick);}
      pending=requestAnimationFrame(tick);
    }));
  }
})();
