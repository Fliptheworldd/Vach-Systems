export const byId = id => document.getElementById(id);
export function node(tag, text, cls) {
  const el = document.createElement(tag);
  if (text !== undefined) el.textContent = text;
  if (cls) el.className = cls;
  return el;
}
export function action(text, cls, handler) {
  const el = node("button", text, cls);
  el.type = "button";
  el.addEventListener("click", handler);
  return el;
}
export function modal(title) {
  byId("modalHeading").textContent = title;
  byId("modalContent").replaceChildren();
  if (!byId("dialog").open) byId("dialog").showModal();
  return byId("modalContent");
}
export function closeModal() {
  if (byId("dialog").open) byId("dialog").close();
}
export function options(select, choices, current) {
  select.replaceChildren(...choices.map(([value, label]) => {
    const option = node("option", label);
    option.value = value;
    option.selected = value === current;
    return option;
  }));
}
const metrics = {
  reps: {short:"Wdh.", long:"Wiederholungen", mode:"numeric"},
  sec: {short:"s", long:"Sekunden", mode:"numeric"},
  min: {short:"min", long:"Minuten", mode:"decimal"}
};
export const metric = unit => metrics[unit] || metrics.reps;
function checkIcon() {
  const mark = node("i", undefined, "check-icon");
  mark.setAttribute("aria-hidden", "true");
  return mark;
}
function targetFor(exercise, index) {
  const entry = exercise.setTargets?.[index];
  if (entry && typeof entry === "object") return entry.target ?? entry.reps ?? entry.value ?? exercise.target;
  return entry ?? exercise.target;
}
function targetLabel(exercise, index) {
  const unit = metric(exercise.unit);
  if (exercise.unprescribed) return "Dauer frei erfassen";
  const target = targetFor(exercise, index);
  if (target === "max") return "So viele " + unit.long + " wie möglich";
  return target === undefined || target === null ? "" : "Soll " + target + " " + unit.short;
}
function pauseLabel(pause, scope) {
  if (pause === undefined || pause === null) return "";
  const scopeText = {
    between_sides:" beim Seitenwechsel", between_intervals:" zwischen Intervallen",
    between_rounds:" zwischen Runden", after_pair:" nach dem Übungspaar"
  }[String(scope || "").replaceAll("-", "_")] || "";
  return pause + " s Pause" + scopeText;
}
export function issue(row) {
  const unit = metric(row.unit);
  const valid = row.unit === "min" ? /^\d{1,4}(?:[.,]\d{1,2})?$/.test(row.value) : /^\d{1,4}$/.test(row.value);
  if (!valid || Number(row.value.replace(",", ".")) <= 0) return "Bitte gültige " + unit.long + " eintragen.";
  if (row.weight && !/^\d{1,4}(?:[.,]\d{1,3})?$/.test(row.weight)) return "Bitte ein gültiges Gewicht eintragen, zum Beispiel 22,5.";
  return "";
}
export function result(row) {
  if (!row?.value) return "–";
  const value = row.value + " " + metric(row.unit).short;
  return row.weight ? row.weight + " kg × " + value : value;
}
export function showNavigation({exercises,index,rows,choose}) {
  const done = rows.filter(r=>r.done).length;
  byId("progress").textContent = done + " / " + rows.length + " Sätze";
  byId("mobileProgress").textContent = done + " von " + rows.length + " Sätzen";
  const complete = ex => rows.some(r=>r.exerciseId === ex.id) && rows.filter(r=>r.exerciseId === ex.id).every(r=>r.done);
  function makeButton(ex,i) {
    const btn = action("", "navrow" + (i===index ? " selected" : ""), () => { closeModal(); choose(i); });
    if (i===index) btn.setAttribute("aria-current","step");
    btn.append(node("span",String(i+1).padStart(2,"0"),"ord"), node("span",ex.name,"n"));
    if (complete(ex)) {
      const marker=node("span",undefined,"ok"); marker.setAttribute("aria-label","Abgeschlossen"); marker.append(checkIcon()); btn.append(marker);
    }
    return btn;
  }
  byId("nav").replaceChildren(...exercises.map(makeButton));
  for (const id of ["track","mobileTrack"]) byId(id).replaceChildren(...exercises.map((ex,i)=>node("span",undefined,complete(ex) ? "hit" : i===index ? "current" : "")));
  byId("switch").onclick = () => modal("Übungen der Einheit").append(...exercises.map(makeButton));
}
function field(value,label,mode,locked,onInput) {
  const input=node("input",undefined,"field");
  input.type="text"; input.inputMode=mode; input.maxLength=8; input.autocomplete="off";
  input.placeholder="–"; input.value=value; input.disabled=locked; input.setAttribute("aria-label",label);
  input.addEventListener("input",()=>onInput(input.value));
  return input;
}
export function showExercise({exercise,rows,prior,locked,onChange,hasWeight}) {
  const unit=metric(exercise.unit);
  byId("exercise").textContent=exercise.name;
  const instructions=[exercise.technique,exercise.note].filter(t=>typeof t==="string" && t.trim());
  byId("note").textContent=[...new Set(instructions)].join(" ");
  const hasTargets=Array.isArray(exercise.setTargets) && exercise.setTargets.length>0;
  const summary=exercise.unprescribed ? "Dauer frei erfassen" :
    hasTargets ? exercise.sets+" Sätze · "+exercise.setTargets.map((_,i)=>targetFor(exercise,i)).join(" / ")+" "+unit.short :
    exercise.sets+" × "+exercise.target+" "+unit.short;
  const methods={pyramid:"Pyramide",superset:"Supersatz","21s":"21er-Satz",partial_reps:"Teilwiederholungen"};
  const details=[methods[exercise.method],summary].filter(Boolean);
  if(exercise.percent) details.push(exercise.percent+" % 1RM");
  else if(Array.isArray(exercise.percentRange) && exercise.percentRange.length===2) details.push(exercise.percentRange.join("–")+" % 1RM");
  if(exercise.holdAtTopSec) details.push(exercise.holdAtTopSec+" s oben halten");
  const pause=pauseLabel(exercise.pause,exercise.pauseScope);
  if(pause) details.push(pause);
  else if(exercise.pauseScope==="paired_exercise") details.push("Satzpause während der Partnerübung");
  if(Array.isArray(exercise.segments)){
    const segments=exercise.segments.map(part=>part.target+" "+part.range).join(" · ");
    details.push(segments);
  }
  byId("spec").replaceChildren(...details.map(t=>node("span",t)));
  byId("metricLabel").textContent=unit.short;
  byId("weightLabel").textContent=hasWeight ? "kg" : "–";
  byId("rows").replaceChildren(...rows.map(row=>{
    const line=node("div",undefined,"setline");
    const check=action("","tick",()=>{
      const error=row.done ? "" : issue(row);
      if(error){byId("error").textContent="Satz "+row.number+" · "+error;return;}
      row.done=!row.done; pressed(); onChange();
    });
    const circle=node("span");circle.append(checkIcon());check.append(circle);check.disabled=locked;
    function pressed(){
      line.classList.toggle("done",row.done);check.setAttribute("aria-pressed",String(row.done));
      check.setAttribute("aria-label","Satz "+row.number+(row.done ? " als offen markieren" : " bestätigen"));
    }
    function edit(key,value){row[key]=value;if(row.done && issue(row))row.done=false;pressed();onChange();}
    line.append(node("span",String(row.number).padStart(2,"0"),"num"));
    line.append(hasWeight ? field(row.weight,"Kilogramm, Satz "+row.number,"decimal",locked,v=>edit("weight",v)) : node("span","–","mini"));
    const target=targetLabel(exercise,row.number-1);
    const current=field(row.value,unit.long+", Satz "+row.number,unit.mode,locked,v=>edit("value",v));
    const perSet=exercise.setTargets?.[row.number-1];
    const instruction=perSet && typeof perSet==="object" ? [perSet.technique,pauseLabel(perSet.pause,perSet.pauseScope)].filter(Boolean).join(" · ") : "";
    const guide=node("small",[target,instruction].filter(Boolean).join(" · "),"set-guide");
    guide.id="set-target-"+row.number;
    current.setAttribute("aria-describedby",guide.id);
    line.append(current,node("span",result(prior(row)),"prev"),check,guide);
    pressed();return line;
  }));
}
export function showHistory(members,sessions,userId) {
  const content=modal("Trainingsverlauf");
  const picker=node("select",undefined,"history-picker"); picker.setAttribute("aria-label","Verlauf ansehen von");
  options(picker,members.map(m=>[m.user_id,m.display_name]),userId);
  picker.onchange=()=>showHistory(members,sessions,picker.value);content.append(picker);
  const entries=sessions.filter(s=>s.user_id===userId && s.status==="completed").sort((a,b)=>b.completed_at.localeCompare(a.completed_at));
  if(!entries.length){content.append(node("p","Bisher keine abgeschlossene Einheit.","empty"));return;}
  const date=new Intl.DateTimeFormat("de-DE",{dateStyle:"medium",timeStyle:"short"});
  for(const entry of entries){
    const p=entry.payload, detail=node("details",undefined,"history-entry");
    const when=Date.parse(entry.completed_at);
    detail.append(node("summary",(Number.isFinite(when) ? date.format(when)+" · " : "")+(p.title || "Training")));
    const records=Array.isArray(p.sets) ? p.sets.filter(r=>r.done) : [];
    for(const id of new Set(records.map(r=>r.exerciseId))){
      const matching=records.filter(r=>r.exerciseId===id);
      const line=node("p");line.append(node("strong",matching[0].name || id),node("br"),document.createTextNode(matching.map(r=>"S"+r.number+" · "+result(r)).join(" / ")));detail.append(line);
    }
    content.append(detail);
  }
}
