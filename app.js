
const $ = s => document.querySelector(s);
const enc = new TextEncoder(), dec = new TextDecoder();
let key = null, docs = [], editingId = null, viewingId = null;

function b64(bytes){ return btoa(String.fromCharCode(...bytes)); }
function unb64(s){ return Uint8Array.from(atob(s), c => c.charCodeAt(0)); }

async function deriveKey(pin, salt){
  const base = await crypto.subtle.importKey("raw", enc.encode(pin), "PBKDF2", false, ["deriveKey"]);
  return crypto.subtle.deriveKey(
    {name:"PBKDF2",salt,iterations:180000,hash:"SHA-256"},
    base,{name:"AES-GCM",length:256},false,["encrypt","decrypt"]
  );
}
async function encryptData(data){
  const iv=crypto.getRandomValues(new Uint8Array(12));
  const ct=await crypto.subtle.encrypt({name:"AES-GCM",iv},key,enc.encode(JSON.stringify(data)));
  return {iv:b64(iv),data:b64(new Uint8Array(ct))};
}
async function decryptData(obj){
  const pt=await crypto.subtle.decrypt({name:"AES-GCM",iv:unb64(obj.iv)},key,unb64(obj.data));
  return JSON.parse(dec.decode(pt));
}
async function save(){
  const blob=await encryptData(docs);
  localStorage.setItem("idwallet.vault",JSON.stringify(blob));
}
function maskNumber(n){
  if(!n) return "";
  const s=n.replace(/\s/g,"");
  return s.length<=4 ? "••••" : "•••• •••• " + s.slice(-4);
}
function escapeHtml(s=""){
  return s.replace(/[&<>"']/g,m=>({"&":"&amp;","<":"&lt;",">":"&gt;","\"":"&quot;","'":"&#039;"}[m]));
}
function render(){
  const cards=$("#cards"); cards.innerHTML="";
  $("#empty").style.display=docs.length?"none":"block";
  docs.forEach(d=>{
    const div=document.createElement("button");
    div.className="card"; div.style.textAlign="left"; div.style.color="inherit"; div.style.width="100%";
    div.innerHTML=`
      <div class="cardTop"><div class="cardType">${escapeHtml(d.type)}</div><div class="cardCountry">BGR</div></div>
      <div class="cardHolder">${escapeHtml(d.holder)}</div>
      <div class="cardNumber">${escapeHtml(maskNumber(d.number))}</div>
      <div class="cardExpiry">${d.expiry?`Валиден до ${escapeHtml(d.expiry)}`:"Без въведена валидност"}</div>`;
    div.onclick=()=>openView(d.id);
    cards.appendChild(div);
  });
}
async function fileToDataURL(file){
  if(!file) return null;
  return await new Promise((res,rej)=>{
    const r=new FileReader(); r.onload=()=>res(r.result); r.onerror=rej; r.readAsDataURL(file);
  });
}
function resetForm(){
  editingId=null; $("#docForm").reset(); $("#dialogTitle").textContent="Добави документ";
}
$("#addBtn").onclick=()=>{resetForm();$("#docDialog").showModal();};

$("#saveBtn").onclick=async e=>{
  e.preventDefault();
  const old=docs.find(x=>x.id===editingId);
  const front=await fileToDataURL($("#front").files[0]) || old?.front || null;
  const back=await fileToDataURL($("#back").files[0]) || old?.back || null;
  const d={
    id:editingId || crypto.randomUUID(),
    type:$("#type").value,holder:$("#holder").value.trim(),number:$("#number").value.trim(),
    issued:$("#issued").value,expiry:$("#expiry").value,issuer:$("#issuer").value.trim(),
    notes:$("#notes").value.trim(),front,back
  };
  if(!d.holder||!d.number){alert("Попълни име и номер на документа.");return;}
  if(editingId) docs=docs.map(x=>x.id===editingId?d:x); else docs.unshift(d);
  await save(); render(); $("#docDialog").close();
};

function openView(id){
  const d=docs.find(x=>x.id===id); if(!d)return;
  viewingId=id; $("#viewTitle").textContent=d.type;
  const parts=[
    ["Притежател",d.holder],["Номер",d.number],["Издаден на",d.issued],["Валиден до",d.expiry],
    ["Издаден от",d.issuer],["Бележка",d.notes]
  ];
  $("#viewBody").innerHTML=parts.filter(x=>x[1]).map(x=>`<div class="detail"><b>${x[0]}</b>${escapeHtml(x[1])}</div>`).join("")
    +(d.front?`<div class="detail"><b>Отпред</b><img class="preview" src="${d.front}"></div>`:"")
    +(d.back?`<div class="detail"><b>Отзад</b><img class="preview" src="${d.back}"></div>`:"");
  $("#viewDialog").showModal();
}
$("#closeView").onclick=()=>$("#viewDialog").close();
$("#deleteBtn").onclick=async()=>{
  if(!viewingId||!confirm("Да изтрия ли документа?"))return;
  docs=docs.filter(x=>x.id!==viewingId); await save(); render(); $("#viewDialog").close();
};
$("#editBtn").onclick=()=>{
  const d=docs.find(x=>x.id===viewingId); if(!d)return;
  editingId=d.id;
  $("#type").value=d.type; $("#holder").value=d.holder; $("#number").value=d.number;
  $("#issued").value=d.issued||""; $("#expiry").value=d.expiry||""; $("#issuer").value=d.issuer||"";
  $("#notes").value=d.notes||""; $("#dialogTitle").textContent="Редактирай документ";
  $("#viewDialog").close(); $("#docDialog").showModal();
};

async function unlock(){
  const pin=$("#pin").value;
  if(!/^\d{6,12}$/.test(pin)){alert("Кодът трябва да е между 6 и 12 цифри.");return;}
  let salt=localStorage.getItem("idwallet.salt");
  if(!salt){ const s=crypto.getRandomValues(new Uint8Array(16)); salt=b64(s); localStorage.setItem("idwallet.salt",salt); }
  key=await deriveKey(pin,unb64(salt));
  const stored=localStorage.getItem("idwallet.vault");
  try{
    docs=stored?await decryptData(JSON.parse(stored)):[];
    if(!stored) await save();
    $("#locked").classList.add("hidden"); $("#wallet").classList.remove("hidden"); $("#pin").value=""; render();
  }catch{ key=null; alert("Грешен код или повреден архив."); }
}
$("#unlockBtn").onclick=unlock;
$("#pin").addEventListener("keydown",e=>{if(e.key==="Enter")unlock();});
$("#lockBtn").onclick=()=>{key=null;docs=[];$("#wallet").classList.add("hidden");$("#locked").classList.remove("hidden");};

$("#exportBtn").onclick=()=>{
  const vault=localStorage.getItem("idwallet.vault"), salt=localStorage.getItem("idwallet.salt");
  if(!vault||!salt)return;
  const blob=new Blob([JSON.stringify({version:1,salt,vault:JSON.parse(vault)},null,2)],{type:"application/json"});
  const a=document.createElement("a");a.href=URL.createObjectURL(blob);a.download="IDWallet-backup.json";a.click();URL.revokeObjectURL(a.href);
};

if("serviceWorker" in navigator){ navigator.serviceWorker.register("sw.js"); }
