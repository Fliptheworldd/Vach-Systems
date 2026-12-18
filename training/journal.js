import {SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY} from "./config.js";
import {createApi} from "./api.js";
import {createSessionWriter} from "./sync.js";
import {byId as $, node, action, modal, closeModal, options, issue, result, showNavigation, showExercise} from "./view.js";
import {showTeam, showShared, showOwnHistory} from "./community.js";

const memberQuery = "training_members?select=user_id,profile_key,display_name";
const fields = "user_id,session_key,status,payload,version,updated_at,completed_at";
const order = "order=updated_at.desc";
let api, identity, members=[], member, weeks=[], sessions=[];
let weekIndex=0, dayIndex=0, exerciseIndex=0, rows=[], writer, remote, conflict=false;
let finishing=false, dirty=false, navigating=false, authGeneration=0, recoveryVersion=0;
let skipped=new Set();
let sheetSequence=0;
let sharedRefresh;
let passwordLink;
// Hash fragments never form part of the HTTP request to the static host.
// Consume the value once, before starting Auth, and scrub legacy callback data too.
function takePasswordLink() {
  if(!window.location?.href) return null;
  const url=new URL(window.location.href);
  const fragment=new URLSearchParams(url.hash.slice(1));
  const credentialFields=["token_hash","access_token","refresh_token","code","error","error_code"];
  const isCallback=params=>credentialFields.some(key=>params.has(key)) || ["invite","recovery"].includes(params.get("type"));
  if(!isCallback(fragment) && !isCallback(url.searchParams))return null;
  window.history.replaceState(null,"",url.origin+url.pathname);
  const type=fragment.get("type"), hash=fragment.get("token_hash");
  if(isCallback(url.searchParams) || fragment.size!==2 || fragment.getAll("type").length!==1 ||
     !["invite","recovery"].includes(type) || !/^[A-Za-z0-9._~-]{16,512}$/.test(hash || "")){
    return {invalid:true};
  }
  return {type,hash};
}
const week=()=>weeks[weekIndex];
const day=()=>week().days[dayIndex];
const exercises=()=>day().exercises || [];
const sessionKey=(w,d)=>"bt12:"+w.number+":"+d.id;
const selectedKey=()=>sessionKey(week(),day());
const stashKey=()=> "vachsystems.pending.bt12."+identity.id;
const signature=obj=>JSON.stringify(obj, Object.keys(obj || {}).sort());
function samePayload(a,b) {
  if (!a || !b || a.title!==b.title || a.exerciseIndex!==b.exerciseIndex || a.sets.length!==b.sets.length) return false;
  return a.sets.every((r,i)=>signature(r)===signature(b.sets[i]));
}
function getStash(){try{return JSON.parse(sessionStorage.getItem(stashKey()) || "null");}catch{return null;}}
function removeStash(){try{sessionStorage.removeItem(stashKey());}catch{}}
function snapshot() {
  return {format:1,title:week().title+" · "+day().title,exerciseIndex,
    sets:rows.filter(r=>r.done || r.value || r.weight).map(r=>({...r}))};
}
function cachePending() {
  try {sessionStorage.setItem(stashKey(), JSON.stringify({key:selectedKey(),version:recoveryVersion,status:finishing ? "completed" : "draft",payload:snapshot()}));}
  catch {notice("Die offene Änderung ist bisher nur im Arbeitsspeicher. Lass diesen Tab bis zur Speicherbestätigung geöffnet.");}
}
function notice(text) {$("notice").textContent=text || ""; $("notice").hidden=!text;}
function allowEdit(){return !conflict && !finishing && !navigating && !skipped.has(selectedKey()) && remote?.status!=="completed";}
function paintStatus(kind,message){
  $("saveState").textContent=message;
  $("saveState").classList.toggle("error",kind==="error" || kind==="conflict");
  $("retry").hidden=kind!=="error";
  $("resolve").hidden=kind!=="conflict";
}
function stopWriter(){writer?.stop();writer=null;}
function sessionRows(payload) {
  const saved=new Map((payload?.sets || []).map(r=>[r.exerciseId+":"+r.number,r]));
  return exercises().flatMap(ex=>Array.from({length:ex.sets},(_,i)=>{
    const r=saved.get(ex.id+":"+(i+1));
    return {exerciseId:ex.id,name:ex.name,unit:ex.unit || "reps",number:i+1,
      value:String(r?.value ?? ""),weight:String(r?.weight ?? ""),done:r?.done===true};
  }));
}
function ownRecord(key){
  return sessions.find(s=>s.user_id===identity.id && s.session_key===key);
}
function remember(row){
  const index=sessions.findIndex(s=>s.user_id===row.user_id && s.session_key===row.session_key);
  if(index<0) sessions.unshift(row); else sessions[index]=row;
}
function enterDay(){
  stopWriter();notice("");$("error").textContent="";conflict=false;finishing=false;dirty=false;
  const key=selectedKey(), tmp=getStash();
  remote=ownRecord(key); recoveryVersion=remote?.version || 0;
  let payload=remote?.payload;
  let recover=tmp?.key===key && tmp?.payload?.format===1;
  if(recover && remote?.status===tmp.status && samePayload(tmp.payload,remote.payload)){removeStash();recover=false;}
  if(recover){
    payload=tmp.payload;
    dirty=true;
    recoveryVersion=tmp.version;
    finishing=tmp.status==="completed";
    conflict=(remote?.version || 0)!==tmp.version;
  }
  if(remote && remote.payload?.format!==1) {
    conflict=true;notice("Dieses Protokoll hat ein anderes Datenformat. Der gespeicherte Stand ist vor Änderungen geschützt.");
  }
  rows=sessionRows(payload);exerciseIndex=Math.max(0,Math.min(Number(payload?.exerciseIndex)||0,exercises().length-1));
  if(conflict){
    paintStatus("conflict","Abgleich erforderlich");
    if(recover)notice("Dieser Tab und der Server haben unterschiedliche Einträge. Prüfe beide Stände.");
  }else if(remote?.status==="completed"){paintStatus("saved","Abgeschlossen");}
  else if(skipped.has(key)){paintStatus("saved","Bewusst übersprungen");}
  else{
    writer=createSessionWriter({
      sessionKey:key,version:remote?.version || 0, send:args=>api.saveSession(args),
      onState:({kind,message})=>{
        paintStatus(kind,message);
        if(kind==="error") notice("Der Server hat die Änderung noch nicht bestätigt. Prüfe deine Verbindung und versuche es erneut.");
      },
      onConflict:()=>{conflict=true;notice("Ein anderes Gerät hat diese Einheit geändert. Deine Eingaben bleiben zum Vergleich hier sichtbar.");render();},
      onCommitted:record=>{
        remote=record;recoveryVersion=record.version;remember(record);
        dirty=!(samePayload(record.payload,snapshot()) && (record.status==="completed")===finishing);
        if(dirty) cachePending(); else removeStash();
        if(!dirty) notice("");
        if(record.status==="completed"){finishing=false;dirty=false;render();}
      }
    });
    paintStatus("saved",remote ? "Auf dem Server gespeichert" : "Bereit");
    if(recover) writer.enqueue(snapshot(),tmp.status);
  }
  render();
}
function queueChange(){
  if(!allowEdit() || !writer) return;
  $("error").textContent="";dirty=true;cachePending(); writer.enqueue(snapshot());
  navigation();$("next").textContent=nextAction().label;
}
function chooseExercise(i){
  exerciseIndex=i;$("error").textContent="";render();
  if(allowEdit() && (dirty || rows.some(r=>r.done || r.value || r.weight)))queueChange();
}
function navigation(){
  showNavigation({exercises:exercises(),index:exerciseIndex,rows,choose:chooseExercise});
}
function previousValue(row){
  for(const entry of sessions.filter(s=>s.user_id===identity.id && s.status==="completed" && s.session_key!==selectedKey())
      .sort((a,b)=>b.completed_at.localeCompare(a.completed_at))){
    const match=entry.payload?.sets?.find(r=>r.done && r.exerciseId===row.exerciseId && r.number===row.number && r.unit===row.unit);
    if(match) return match;
  }
}
function nextAction() {
  const list=exercises(), ex=list[exerciseIndex];
  if(ex?.supersetGroup){
    const pair=list.map((item,index)=>({item,index})).filter(({item})=>item.supersetGroup===ex.supersetGroup);
    const partner=pair.find(({index})=>index!==exerciseIndex);
    const partnerOpen=partner && rows.some(r=>r.exerciseId===partner.item.id && !r.done);
    if(partnerOpen)return {label:"Zur Partnerübung",index:partner.index};
    const ownOpen=rows.some(r=>r.exerciseId===ex.id && !r.done);
    const next=pair.at(-1)?.index+1;
    if(!ownOpen && next<list.length)return {label:"Nächste Übung",index:next};
  }
  return exerciseIndex<list.length-1 ? {label:"Nächste Übung",index:exerciseIndex+1} : {label:"Übungen ansehen"};
}
function render(){
  const w=week(), d=day(), ex=exercises()[exerciseIndex];
  options($("week"),weeks.map((item,i)=>[String(i),item.label || item.title || "Woche "+item.number]),String(weekIndex));
  options($("day"),w.days.map((item,i)=>[String(i),item.label+(item.title && item.title!==item.label ? " · "+item.title : "")]),String(dayIndex));
  $("phase").textContent="12-Wochen-Programm · "+w.title;
  $("subtitle").textContent=d.title+" · "+d.label;
  const isSkipped=skipped.has(selectedKey());
  $("archiveNotice").hidden=remote?.status!=="completed" && !isSkipped;
  $("archiveNotice").textContent=isSkipped ? "Diesen Trainingstag hast du bewusst übersprungen." :
    "Einheit abgeschlossen · "+rows.filter(r=>r.done).length+" von "+rows.length+" Sätzen erfasst";
  $("exerciseHint").textContent=[w.note,d.note].filter(Boolean).join(" ");
  $("exerciseHint").hidden=!$("exerciseHint").textContent;
  $("trainingTable").hidden=!ex;
  $("finish").hidden=!ex || isSkipped || remote?.status==="completed";
  $("finish").disabled=!allowEdit();
  $("next").hidden=exercises().length<2;
  $("switch").disabled=!ex;
  $("week").disabled=navigating;
  $("day").disabled=navigating;
  $("finish").textContent=d.complete===false ? "Erfasste Übungen abschließen" : "Einheit abschließen";
  $("skip").hidden=!ex || d.kind==="rest" || remote?.status==="completed";
  $("skip").disabled=conflict || navigating || finishing;
  $("skip").textContent=isSkipped ? "Überspringen zurücknehmen" : "Trainingstag überspringen";
  $("exerciseCount").textContent=ex ? "Übung "+String(exerciseIndex+1).padStart(2,"0")+" / "+String(exercises().length).padStart(2,"0") : d.label;
  navigation();
  if(!ex){
    $("exercise").textContent=d.title;
    $("note").textContent=d.kind==="rest" ? "Für diesen Tag ist eine Trainingspause vorgesehen." : !d.note ? "Für diese Einheit liegen noch keine vollständigen Übungsvorgaben vor." : "";
    $("rows").replaceChildren();$("spec").replaceChildren(); return;
  }
  $("next").textContent=nextAction().label;
  showExercise({exercise:ex,rows:rows.filter(r=>r.exerciseId===ex.id),prior:previousValue,locked:!allowEdit(),
    hasWeight:!["bodyweight","time_only"].includes(ex.loadMode) && (!ex.unit || ex.unit==="reps"),onChange:queueChange});
}
async function changeDay(wi,di){
  if(navigating)return;
  navigating=true;render();
  try{
    if(conflict && dirty)throw new Error("Klär zuerst den Versionskonflikt für die aktuelle Einheit.");
    if(dirty && writer)await writer.flush();
    weekIndex=wi;dayIndex=di;navigating=false;enterDay();
  }catch(e){notice(e.message || "Die Einheit konnte noch nicht gespeichert werden.");}
  finally{navigating=false;render();}
}
function confirmComplete(){
  if(!allowEdit() || !writer)return;
  const entered=rows.filter(r=>r.done || r.weight || r.value);
  if(!entered.length){$("error").textContent="Trage zuerst einen Satz ein.";return;}
  for(const row of entered){
    const message=issue(row);
    if(message){chooseExercise(exercises().findIndex(ex=>ex.id===row.exerciseId));$("error").textContent="Satz "+row.number+" · "+message;return;}
  }
  const panel=modal("Einheit abschließen?");
  panel.append(node("p",entered.length+" von "+rows.length+" Sätzen werden in deinem privaten Verlauf gespeichert. Im Teamvergleich zählt dieser Trainingstag einmal."));
  if(entered.length<rows.length) panel.append(node("p","Leere Sätze bleiben ausgelassen."));
  const buttons=node("div",undefined,"actions");buttons.append(action("Weitertrainieren","soft",closeModal),action("Abschließen","confirm",async()=>{
    closeModal(); finishing=true; dirty=true;
    for(const row of entered) row.done=true;
    cachePending();writer.enqueue(snapshot(),"completed");render();
    try {await writer.flush();}catch{} // The writer displays its error and preserves the snapshot.
  }));panel.append(buttons);
}
function loadOwnSessions(){
  const uid=identity.id;
  return api.get("training_sessions?select="+fields+"&user_id=eq."+encodeURIComponent(uid)+"&"+order)
    .then(records=>records.filter(r=>r.user_id===uid));
}
function openSheet(title) {
  clearTimeout(sharedRefresh);
  const generation=authGeneration, request=++sheetSequence;
  const body=modal(title);
  body.append(node("p","Wird geladen …","empty"));
  const active=()=>generation===authGeneration && request===sheetSequence && $("dialog").open && $("modalHeading").textContent===title;
  return {active,failed:()=>{if(active())body.replaceChildren(node("p","Die Daten konnten gerade nicht geladen werden. Öffne die Ansicht erneut.","err"));}};
}
async function openHistory(){
  const uid=identity.id, sheet=openSheet("Mein Verlauf");
  try{
    const [fresh,grants,skipRows]=await Promise.all([loadOwnSessions(),api.sentGrants(uid),api.skippedDays(uid)]);
    if(!sheet.active())return;
    for(const row of fresh){const old=ownRecord(row.session_key);if(!old || row.version>=old.version) remember(row);}
    const mutate=(key,recipient,enabled)=>{
      if(!identity || identity.id!==uid || ownRecord(key)?.status!=="completed" || recipient===uid || !members.some(m=>m.user_id===recipient))
        throw new Error("Die Freigabe passt nicht zu diesem Profil.");
      return api.shareSession(key,recipient,enabled);
    };
    const excluded=new Set(skipRows.map(r=>r.session_key));
    const history=sessions.filter(s=>s.user_id===uid && !excluded.has(s.session_key));
    for(const mark of skipRows){
      for(const w of weeks){
        const d=w.days.find(day=>sessionKey(w,day)===mark.session_key);
        if(d){
          history.push({user_id:uid,session_key:mark.session_key,status:"skipped",updated_at:mark.skipped_at || mark.updated_at,
            payload:{title:w.title+" · "+d.label+" · "+d.title,sets:[]}});
          break;
        }
      }
    }
    showOwnHistory({owner:uid,members,sessions:history,grants:grants.filter(g=>g.owner_id===uid),
      onShare:(key,recipient)=>mutate(key,recipient,true),onRevoke:(key,recipient)=>mutate(key,recipient,false),
      onRefresh:()=>{if(identity?.id===uid && $("dialog").open)return openHistory();}});
  }catch{sheet.failed();}
}
async function openTeam(){
  const sheet=openSheet("Teamvergleich");
  try{
    const summary=await api.teamSummary();
    if(sheet.active())showTeam(members,summary);
  }catch{sheet.failed();}
}
async function openShared(){
  const expanded=$("modalContent").querySelectorAll?.("details[data-shared-session][open]");
  const openKeys=new Set(Array.from(expanded || [],item=>item.getAttribute("data-shared-session")));
  const sheet=openSheet("Mit mir geteilt"), uid=identity.id;
  try{
    const shared=await api.receivedSessions(uid);
    // Keep received payloads out of the training model and browser storage.
    // The modal owns the only display of these records.
    if(sheet.active()){
      showShared(shared.filter(s=>s.user_id!==uid && s.status==="completed"),members);
      for(const detail of $("modalContent").querySelectorAll?.("details[data-shared-session]") || [])
        detail.open=openKeys.has(detail.getAttribute("data-shared-session"));
      sharedRefresh=setTimeout(()=>{if(sheet.active() && !document.hidden)openShared();},30000);
    }
  }catch{sheet.failed();}
}
function confirmSkip(){
  const key=selectedKey(), undo=skipped.has(key), d=day(), gen=authGeneration;
  if(navigating || finishing || conflict || !d.exercises?.length || d.kind==="rest" || remote?.status==="completed")return;
  const title=undo ? "Überspringen zurücknehmen?" : "Trainingstag überspringen?";
  const content=modal(title);
  content.append(node("p",week().title+" · "+d.label+" · "+d.title));
  content.append(node("p",undo ? "Der Tag wird wieder offen. Die Markierung entfällt im Teamvergleich." :
    "Dieser Tag zählt im Teamvergleich als bewusst übersprungen. Du kannst diese Markierung später zurücknehmen."));
  const buttons=node("div",undefined,"actions");
  const commit=action(undo ? "Zurücknehmen" : "Tag überspringen","confirm",async()=>{
    if(navigating)return;
    navigating=true;commit.disabled=true;render();
    try {
      if(dirty && writer)await writer.flush();
      await api.markSkipped(key,!undo,remote?.version || 0);
      if(gen!==authGeneration)return;
      if(undo)skipped.delete(key);else skipped.add(key);
      closeModal();navigating=false;enterDay();
    }catch(error){
      if(gen===authGeneration) {
        notice(error.status===409 ? "Ein anderes Gerät hat diesen Tag geändert. Lade den aktuellen Stand." :
          "Der Server hat die Änderung nicht bestätigt. Prüfe deine Verbindung und versuche es erneut.");
        closeModal();
        if(error.status===409 || error.status===0) {
          try{
            const [own,skips]=await Promise.all([loadOwnSessions(),api.skippedDays(identity.id)]);
            if(gen===authGeneration && !dirty){sessions=own;skipped=new Set(skips.map(s=>s.session_key));navigating=false;enterDay();}
          }catch{}
        }
      }
    }finally{if(gen===authGeneration){navigating=false;render();}}
  });
  buttons.append(action("Abbrechen","soft",closeModal),commit);content.append(buttons);
}
async function resolveConflict(){
  if(!conflict || !identity)return;
  const key=selectedKey(), uid=identity.id, gen=authGeneration;
  const content=modal("Serverstand prüfen");content.append(node("p","Lade Serverstand …"));
  try{
    const [found,currentSkips]=await Promise.all([
      api.get("training_sessions?select="+fields+"&user_id=eq."+encodeURIComponent(uid)+"&session_key=eq."+encodeURIComponent(key)),
      api.skippedDays(uid)
    ]);
    if(authGeneration!==gen || selectedKey()!==key || !$("dialog").open)return;
    const latest=found[0];content.replaceChildren();
    if(remote?.payload?.format!==1 && !dirty) {content.append(node("p","Der bestehende Eintrag kann mit dieser Version nicht bearbeitet werden."));return;}
    content.append(node("p","Vergleiche deine Änderungen mit dem zuletzt bestätigten Stand."));
    if(currentSkips.some(mark=>mark.session_key===key))content.append(node("p","Dieser Tag ist auf dem Server als übersprungen markiert.","mini"));
    const other=latest?.payload?.sets || [];
    for(const local of rows){
      const theirs=other.find(r=>r.exerciseId===local.exerciseId && r.number===local.number);
      if((local.value||"")===(theirs?.value||"") && (local.weight||"")===(theirs?.weight||"") && local.done===Boolean(theirs?.done))continue;
      const line=node("p");line.append(node("strong",local.name+" · Satz "+local.number),node("br"),
        document.createTextNode("Hier "+result(local)+" · Server "+result(theirs)));content.append(line);
    }
    const buttons=node("div",undefined,"actions");
    buttons.append(action("Zurück","soft",closeModal),action("Serverstand übernehmen","confirm",()=>{
      if(latest)remember(latest);
      else sessions=sessions.filter(s=>!(s.user_id===uid && s.session_key===key));
      skipped=new Set(currentSkips.map(mark=>mark.session_key));removeStash();closeModal();enterDay();
    }));content.append(buttons);
  }catch{if(authGeneration===gen)content.replaceChildren(node("p","Der Serverstand konnte nicht geladen werden. Deine Eingaben bleiben hier erhalten.","err"));}
}
function chooseStart(){
  const pending=getStash();
  const owned=sessions.filter(r=>r.user_id===identity.id).sort((a,b)=>b.updated_at.localeCompare(a.updated_at));
  const wanted=pending?.key || owned.find(r=>r.status==="draft" && !skipped.has(r.session_key))?.session_key;
  const choices=weeks.flatMap((w,wi)=>w.days.map((d,di)=>({key:sessionKey(w,d),wi,di,hasWork:Boolean(d.exercises?.length)})));
  const selection=choices.find(c=>c.key===wanted) || choices.find(c=>c.hasWork && !skipped.has(c.key) && !ownRecord(c.key)) || choices[0];
  if(!selection) throw new Error("Im zugewiesenen Plan sind noch keine Trainingstage vorhanden.");
  weekIndex=selection.wi;dayIndex=selection.di;
}
function clearScreen(){
  stopWriter();closeModal();
  $("app").hidden=true;$("access").hidden=false;$("account").hidden=true;
  $("rows").replaceChildren();$("nav").replaceChildren();$("modalContent").replaceChildren();
  sessions=[];members=[];weeks=[];skipped=new Set();sheetSequence++;member=null;identity=null;dirty=false;finishing=false;conflict=false;
}
function accessMessage(text,{retry=false,login=true}={}){
  $("app").hidden=true;$("access").hidden=false;$("login").hidden=!login;
  $("activateLink").hidden=true;$("choosePassword").hidden=true;$("accessTitle").textContent="Trainingsjournal";
  $("accessMessage").textContent=text || "";$("accessRetry").hidden=!retry;
}
function choosePassword(type, message="") {
  accessMessage(message,{login:false});
  $("accessTitle").textContent=type==="recovery" ? "Passwort erneuern" : "Passwort festlegen";
  $("choosePassword").hidden=false;
}
function showPasswordLink(message="") {
  accessMessage(message || "Öffne deinen persönlichen Zugang, um dein Passwort zu wählen.",{login:false});
  const recovery=passwordLink.type==="recovery";
  $("accessTitle").textContent=recovery ? "Passwort erneuern" : "Deine Einladung";
  $("activateLink").textContent=recovery ? "Wiederherstellung starten" : "Einladung öffnen";
  $("activateLink").hidden=false;
}
async function openMember(user){
  const gen=++authGeneration;
  identity=user; accessMessage("Dein Trainingsplan wird geladen.",{login:false});
  $("account").hidden=false;$("memberName").textContent="";
  const [roster,plans,records,skips]=await Promise.all([api.get(memberQuery),api.myPlan(),loadOwnSessions(),api.skippedDays(user.id)]);
  if(gen!==authGeneration)return;
  member=roster.find(m=>m.user_id===user.id);
  if(!member)throw new Error("Diesem Konto ist noch kein Trainingsprofil zugeordnet.");
  const plan=plans[0]?.payload;
  const variant=plan?.variants?.[plan.profiles?.[member.profile_key]];
  if(!variant?.weeks?.length) throw new Error("Für dein Profil ist noch kein Trainingsplan hinterlegt.");
  weeks=variant.weeks;members=roster;sessions=records;skipped=new Set(skips.map(s=>s.session_key));
  chooseStart();enterDay();
  $("memberName").textContent=member.display_name;
  $("footerText").textContent="VACHSYSTEMS · "+member.display_name+" · "+variant.label;
  $("app").hidden=false;$("access").hidden=true;
}
async function start(){
  try{
    if(passwordLink?.invalid){passwordLink=null;accessMessage("Dieser Link ist ungültig. Bitte öffne eine neue persönliche Einladung oder melde dich mit deinem Passwort an.");return;}
    if(passwordLink){showPasswordLink();return;}
    const pending=api.pendingPasswordSetup();
    if(pending){choosePassword(pending);return;}
    accessMessage("Sitzung wird geprüft.",{login:false});
    const user=await api.resume();
    if(user) await openMember(user);
    else {clearScreen();accessMessage("");}
  }catch(e){accessMessage(e.message || "Der Mitgliederbereich ist gerade nicht erreichbar.",{retry:true,login:!identity});}
}
async function leave(){
  if(dirty){
    try {if(conflict || !writer) throw new Error();await writer.flush();}
    catch {
      const box=modal("Vor dem Abmelden speichern");
      box.append(node("p","Es gibt noch einen unbestätigten Eintrag. Bleib angemeldet, um ihn zu sichern, oder verwirf nur diese lokale Änderung."));
      box.append(action("Zurück zur Einheit","soft",closeModal), action("Lokal verwerfen und abmelden","main-btn",signOut));
      return;
    }
  }
  await signOut();
}
async function signOut(){
  ++authGeneration;
  if(identity) removeStash();
  clearScreen();accessMessage("Abmeldung läuft.",{login:false});
  try{await api.signOut();accessMessage("");}
  catch{accessMessage("Du bist auf diesem Gerät abgemeldet. Die Bestätigung vom Server steht noch aus.");}
}
function wire(){
  $("activateLink").onclick=async()=>{
    const button=$("activateLink");
    if(!passwordLink || button.disabled)return;
    button.disabled=true;
    try {
      await api.verifyPasswordLink(passwordLink.type,passwordLink.hash);
      passwordLink=null;
      choosePassword(api.pendingPasswordSetup());
    }catch(error){
      if([400,401,403,410,422].includes(error.status)) {
        passwordLink=null;accessMessage("Dieser Link ist abgelaufen oder wurde bereits verwendet. Bitte fordere einen neuen persönlichen Link an.");
      }else showPasswordLink(error.message || "Dieser Link konnte noch nicht überprüft werden.");
    }finally{button.disabled=false;}
  };
  $("choosePassword").addEventListener("submit",async e=>{
    e.preventDefault();
    const form=e.currentTarget, submit=form.querySelector("button");
    if(submit.disabled)return;
    const password=form.elements.newPassword.value;
    if(Array.from(password).length<8 || new TextEncoder().encode(password).length>72){
      $("accessMessage").textContent="Wähle mindestens 8 Zeichen und höchstens 72 UTF-8-Bytes. Umlaute und Emojis zählen als mehrere Bytes.";
      return;
    }
    if(password!==form.elements.confirmation.value){$("accessMessage").textContent="Die beiden Passwörter stimmen nicht überein.";return;}
    submit.disabled=true;
    try{
      const account=await api.submitSetupPassword(password);
      form.reset();await openMember(account);
    }catch(error){
      const pending=api.pendingPasswordSetup();
      if(pending)choosePassword(pending,error.message || "Das Passwort konnte nicht gespeichert werden.");
      else if(identity)accessMessage(error.message || "Dein Plan konnte nicht geladen werden.",{retry:true,login:false});
      else {form.reset();accessMessage("Die Sitzung zur Passwortvergabe ist abgelaufen. Melde dich an oder öffne einen neuen persönlichen Link.");}
    }finally{submit.disabled=false;}
  });
  $("login").addEventListener("submit",async e=>{
    e.preventDefault();
    const form=e.currentTarget, submit=form.querySelector("button");
    submit.disabled=true;$("accessMessage").textContent="Anmeldung läuft.";
    try{
      const account=await api.signIn(form.elements.email.value.trim(),form.elements.password.value);
      form.reset();await openMember(account);
    }catch(error){accessMessage(error.message || "Anmeldung fehlgeschlagen.",{retry:Boolean(identity),login:!identity});}
    finally{submit.disabled=false;}
  });
  $("accessRetry").onclick=start;$("logout").onclick=leave;
  $("week").onchange=()=>changeDay(Number($("week").value),0);
  $("day").onchange=()=>changeDay(weekIndex,Number($("day").value));
  $("history").onclick=openHistory;$("close").onclick=closeModal;
  $("team").onclick=openTeam;$("shared").onclick=openShared;$("skip").onclick=confirmSkip;
  $("dialog").addEventListener("close",()=>{if(!$("dialog").open){clearTimeout(sharedRefresh);sheetSequence++;$("modalContent").replaceChildren();}});
  const sharedOpen=()=>identity && $("dialog").open && $("modalHeading").textContent==="Mit mir geteilt";
  window.addEventListener("focus",()=>{if(sharedOpen())openShared();});
  document.addEventListener("visibilitychange",()=>{
    if(sharedOpen()){
      if(document.hidden){sheetSequence++;$("modalContent").replaceChildren();}
      else openShared();
    }
  });
  $("finish").onclick=confirmComplete;
  $("next").onclick=()=>{const {index}=nextAction();if(index!==undefined)chooseExercise(index);else $("switch").click();};
  $("resolve").onclick=resolveConflict;
  $("retry").onclick=async()=>{
    try{await writer?.retry();}
    catch(e){
      if(e.status===401){
        cachePending();++authGeneration;clearScreen();
        accessMessage("Deine Sitzung ist abgelaufen. Melde dich erneut an, um den Entwurf zu sichern.");
      }
    }
  };
  window.addEventListener("online",()=>{if(dirty && !conflict)writer?.retry().catch(()=>{});});
  window.addEventListener("beforeunload",e=>{if(dirty){e.preventDefault();e.returnValue="";}});
  document.addEventListener("visibilitychange",()=>{if(document.visibilityState==="hidden" && dirty && !conflict)writer?.flush().catch(()=>{});});
}
try {
  passwordLink=takePasswordLink();
  wire();
  if(!SUPABASE_URL || !SUPABASE_PUBLISHABLE_KEY) throw new Error("Der Mitgliederbereich ist noch nicht mit dem Trainingsserver verbunden.");
  api=createApi(SUPABASE_URL,SUPABASE_PUBLISHABLE_KEY);start();
}catch(e){accessMessage(e.message,{login:false});}
