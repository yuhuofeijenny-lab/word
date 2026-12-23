(function(){
/* ---------- Fresh data: build-versioned URLs + no-cache; reload when a new build is published ---------- */
var BUILD = (document.querySelector('meta[name="build-id"]') || {content: ""}).getAttribute("content") || "";
function vurl(u){ return u + (u.indexOf("?") >= 0 ? "&" : "?") + "v=" + encodeURIComponent(BUILD); }
function getFresh(u, mode){ return fetch(vurl(u), { cache: mode || "no-cache" }); }
var reloading = false;
function checkForUpdate(){
  if (reloading || !BUILD) return;
  fetch("data/index.json?v=" + encodeURIComponent(BUILD) + "&t=" + Date.now(), { cache: "no-store" })
    .then(function(r){ return r.ok ? r.json() : null; })
    .then(function(d){
      if (d && d.build && d.build !== BUILD) {
        // guard against reload loops if index.html itself is still served from the HTTP cache (GitHub Pages: max-age=600)
        var tried = null; try { tried = sessionStorage.getItem("word-reload-for"); } catch (e) {}
        if (tried === d.build) return;
        try { sessionStorage.setItem("word-reload-for", d.build); } catch (e) {}
        reloading = true; location.reload();
      }
    })
    .catch(function(){});
}
document.addEventListener("visibilitychange", function(){ if (document.visibilityState === "visible") checkForUpdate(); });
window.addEventListener("pageshow", function(e){ if (e.persisted) checkForUpdate(); });

var $=function(i){return document.getElementById(i)};
var WD=["日","一","二","三","四","五","六"];
var words=[],cur=null,view=null,sel=null;
function pad(n){return (n<10?"0":"")+n}
function todayStr(){var d=new Date(Date.now()+(8*60+new Date().getTimezoneOffset())*60000);return d.getFullYear()+"-"+pad(d.getMonth()+1)+"-"+pad(d.getDate())}
function esc(s){return String(s).replace(/[&<>"]/g,function(c){return {"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;"}[c]})}
var vocab={tabs:[]};
function isVocab(w){return !!w&&w.type==="vocab"}
function entryHref(w){return "#"+(isVocab(w)?"vocab/":"")+encodeURIComponent(w.word)}
function entryId(w){return w?(isVocab(w)?"v:":"w:")+w.word:""}
function byDate(d){return words.filter(function(w){return w.date===d})}
function renderTabs(active){
  var h='<a class="tab'+(active==="words"?" on":"")+'" href="#">单词</a>';
  vocab.tabs.forEach(function(t){
    h+='<a class="tab'+(active===t.id?" on":"")+'" href="#vocab/'+encodeURIComponent(t.id)+'">'+esc(t.label)+'</a>';
  });
  $("tabs").innerHTML=h;
}
function findGroup(id){
  for(var i=0;i<vocab.tabs.length;i++){var t=vocab.tabs[i];
    for(var j=0;j<t.groups.length;j++){ if(t.groups[j].id===id) return {tab:t,group:t.groups[j]}; }
    if(t.id===id&&t.groups.length) return {tab:t,group:t.groups[0]};
  }
  return null;
}
function cnDate(d){var p=d.split("-");return p[0]+" 年 "+(+p[1])+" 月 "+(+p[2])+" 日"}

function renderCal(){
  var y=view.y,m=view.m;
  $("monthlabel").textContent=y+" 年 "+(m+1)+" 月";
  var h=WD.map(function(w){return '<div class="wd">'+w+'</div>'}).join("");
  var first=new Date(Date.UTC(y,m,1)).getUTCDay(),n=new Date(Date.UTC(y,m+1,0)).getUTCDate(),t=todayStr();
  for(var i=0;i<first;i++)h+="<div></div>";
  for(var d=1;d<=n;d++){
    var ds=y+"-"+pad(m+1)+"-"+pad(d),has=byDate(ds).length>0;
    var c="d"+(has?" has":"")+(ds===sel?" sel":"")+(ds===t?" today":"");
    h+='<div class="'+c+'"'+(has?' data-d="'+ds+'" role="button" tabindex="0"':"")+'>'+d+'</div>';
  }
  $("grid").innerHTML=h;
}
function itemHtml(w,showDate){
  var c="item"+(isVocab(w)?" vocab":"")+(cur&&entryId(cur)===entryId(w)?" cur":"");
  var left=isVocab(w)?esc(w.title):esc(w.word);
  var right=isVocab(w)?"词汇表":esc(w.title);
  if(showDate)right+=" · "+w.date.slice(5);
  return '<a class="'+c+'" href="'+entryHref(w)+'"><span class="w">'+left+'</span><span class="t">'+right+'</span></a>';
}
function renderDay(){
  // default view: only the selected day's entries; while searching, show search results instead
  var el=$("daylist"),q=$("q").value.trim().toLowerCase();
  if(q){
    var rs=words.slice().reverse().filter(function(w){return (w.word+" "+w.title+" "+w.text).toLowerCase().indexOf(q)>=0});
    el.innerHTML='<div class="daytag">搜索结果 · '+rs.length+'</div>'+(rs.length?rs.map(function(w){return itemHtml(w,true)}).join(""):'<div class="muted noresult">没有匹配的词</div>');
    return;
  }
  if(!sel){el.innerHTML="";return}
  var ws=byDate(sel);
  el.innerHTML='<div class="daytag">'+cnDate(sel)+" · "+ws.length+" 条</div>"+ws.map(function(w){return itemHtml(w,false)}).join("");
}
function renderAll(){
  // collapsed "全部词表" (newest first)
  $("all").innerHTML=words.slice().reverse().map(function(w){return itemHtml(w,true)}).join("");
}

/* ---------- Pronunciation: pre-rendered neural voice (audio/us/<hash>.mp3), speechSynthesis (en-US) as fallback ---------- */
var ACCENT = "en-US";
var synth = window.speechSynthesis;
var speechOK = !!(synth && window.SpeechSynthesisUtterance);
var audioOK = typeof Audio !== "undefined";
var speakOK = audioOK || speechOK;
var audioIndex = {};      // hash -> true, from audio/manifest.json
var voices = [];
function loadVoices(){ try { voices = synth.getVoices() || []; } catch (e) {} }
if (speechOK) { loadVoices(); if (synth.addEventListener) synth.addEventListener("voiceschanged", loadVoices); else synth.onvoiceschanged = loadVoices; }
function voiceScore(v){
  var n = (v.name || ""), sc = 0;
  if (/premium|enhanced/i.test(n)) sc += 4;
  if (v.localService) sc += 1;
  return sc;
}
function pickVoice(){
  if (!voices.length) loadVoices();
  var same = voices.filter(function(v){ return (v.lang || "").replace("_", "-").toLowerCase() === "en-us"; });
  if (!same.length) same = voices.filter(function(v){ return /^en/i.test(v.lang || ""); });
  same.sort(function(a, b){ return voiceScore(b) - voiceScore(a); });
  return same[0] || null;
}
// cyrb53 string hash (must match tts/make_audio.py)
function hashText(str){
  var h1 = 0xdeadbeef, h2 = 0x41c6ce57;
  for (var i = 0, ch; i < str.length; i++) {
    ch = str.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  var n = 4294967296 * (2097151 & h2) + (h1 >>> 0);
  var hex = n.toString(16); while (hex.length < 14) hex = "0" + hex;
  return hex;
}
var SPK = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9.5h3.5L12 5.5v13L7.5 14.5H4z"/><path d="M15.5 9a4 4 0 0 1 0 6"/><path d="M18 6.5a7.5 7.5 0 0 1 0 11"/></svg>';
function spkBtn(text, cls){
  var b = document.createElement("button");
  b.type = "button"; b.className = "spk" + (cls ? " " + cls : "");
  b.setAttribute("data-say", text); b.setAttribute("aria-label", "朗读: " + text); b.title = text;
  b.innerHTML = SPK; return b;
}
var curBtn = null, keepAlive = null, curAudio = null;
function clearPlaying(){ if (curBtn) curBtn.classList.remove("playing"); curBtn = null; if (keepAlive) { clearInterval(keepAlive); keepAlive = null; } }
function stopAll(){
  if (curAudio) { try { curAudio.onended = curAudio.onerror = null; curAudio.pause(); } catch (e) {} curAudio = null; }
  if (speechOK && (synth.speaking || synth.pending)) { try { synth.cancel(); } catch (e) {} }
  clearPlaying();
}
function speakSynth(text, btn){
  if (!speechOK) { clearPlaying(); return; }
  var u = new SpeechSynthesisUtterance(text);
  u.lang = ACCENT;
  var v = pickVoice(); if (v) u.voice = v;
  u.rate = 0.95;
  curBtn = btn || null; if (curBtn) curBtn.classList.add("playing");
  u.onend = u.onerror = clearPlaying;
  synth.speak(u);
  // Chrome desktop can stall on long utterances; periodic resume keeps it going (harmless on iOS)
  keepAlive = setInterval(function(){ if (!synth.speaking) { clearPlaying(); } else { try { synth.resume(); } catch (e) {} } }, 8000);
}
function speak(text, btn){
  if (!speakOK || !text) return;
  stopAll();
  var id = hashText(text);
  if (audioOK && audioIndex[id]) {
    // play() is called synchronously inside the tap handler (required by iOS Safari)
    var a = new Audio("audio/us/" + id + ".mp3");
    a.preload = "auto";
    curAudio = a; curBtn = btn || null; if (curBtn) curBtn.classList.add("playing");
    var failed = false;
    var fallback = function(){
      if (failed || curAudio !== a) return; failed = true;
      curAudio = null; clearPlaying(); speakSynth(text, btn);
    };
    a.onended = function(){ if (curAudio === a) { curAudio = null; clearPlaying(); } };
    a.onerror = fallback;
    var pr; try { pr = a.play(); } catch (e) { fallback(); return; }
    if (pr && pr.catch) pr.catch(fallback);
    return;
  }
  speakSynth(text, btn);
}
document.addEventListener("click", function(e){
  var t = e.target.closest ? e.target.closest("button") : null;
  if (!t) return;
  if (t.classList.contains("spk")) { e.preventDefault(); speak(t.getAttribute("data-say"), t); }
});

var CJK = /[\u3000-\u303f\u3400-\u9fff\uf900-\ufaff\uff00-\uffef]/;
var SPEAK_SECTIONS = /原始画面|核心意象|一语道破/;
function cleanSay(s, word){
  s = s.replace(/_{2,}/g, word).replace(/[“”"]/g, "").replace(/\s+/g, " ").trim();
  return s.replace(/^[\s,;:，；：]+/, "").replace(/[\s,;:，；：]+$/, "");
}
function isEnglish(s){
  var letters = (s.match(/[A-Za-z]/g) || []).length, cjk = (s.match(/[\u3400-\u9fff]/g) || []).length;
  return letters >= 2 && cjk === 0;
}
// Split a text node into sentence pieces; returns [{node, text}] where text is piece content.
function splitSentences(node){
  var pieces = [], rest = node;
  var re = /[.!?]["'”’)\]]*\s+(?=[A-Z"“'(])/g, m;
  var text = rest.nodeValue;
  while ((m = re.exec(text))) {
    var cut = m.index + m[0].length;
    var tail = rest.splitText(cut);
    pieces.push(rest); rest = tail; text = rest.nodeValue; re.lastIndex = 0;
  }
  pieces.push(rest);
  return pieces;
}
function addSpeech(body, word){
  if (!speakOK) return;
  // Title: "get｜变成拥有" -> word + speaker + ｜中文
  var h1 = body.querySelector("h1");
  if (h1) {
    var full = h1.textContent, zh = full.indexOf("｜") >= 0 ? full.slice(full.indexOf("｜")) : "";
    h1.textContent = "";
    var w = document.createElement("span"); w.className = "hw"; w.textContent = word; h1.appendChild(w);
    h1.appendChild(spkBtn(word, "big"));
    if (zh) { var z = document.createElement("span"); z.className = "zh"; z.textContent = zh; h1.appendChild(z); }
  }
  // English sentences in target sections
  var section = "", kids = body.children;
  for (var i = 0; i < kids.length; i++) {
    var el = kids[i];
    if (/^H[2-4]$/.test(el.tagName)) { section = el.textContent; continue; }
    var blocks = [];
    if (SPEAK_SECTIONS.test(section) && /^(P|BLOCKQUOTE|UL|OL)$/.test(el.tagName)) {
      blocks = /^(UL|OL)$/.test(el.tagName) ? Array.prototype.slice.call(el.children) : [el];
    } else if (/生活填空/.test(section) && /^(UL|OL)$/.test(el.tagName)) {
      blocks = Array.prototype.slice.call(el.children);
      blocks.forEach(function(b){ annotateFillBlank(b, word); });
      continue;
    }
    blocks.forEach(function(b){ annotateBlock(b, word); });
  }
}
function annotateFillBlank(li, word){
  // only the English clause that contains the blank gets a speaker (blank filled with the headword)
  var tnodes=[]; var w=document.createTreeWalker(li, NodeFilter.SHOW_TEXT); var t;
  while((t=w.nextNode())) tnodes.push(t);
  var flat=[];
  tnodes.forEach(function(tn){
    var s=tn.nodeValue, cur=tn, start=0;
    for(var i=1;i<s.length;i++){
      if(CJK.test(s[i])!==CJK.test(s[i-1])){ var tail=cur.splitText(i-start); flat.push(cur); cur=tail; start=i; }
    }
    flat.push(cur);
  });
  var segs=[], seg=null;
  flat.forEach(function(tn){ var cjk=CJK.test(tn.nodeValue); if(!seg||seg.cjk!==cjk){seg={cjk:cjk,nodes:[]};segs.push(seg);} seg.nodes.push(tn); });
  segs.forEach(function(sg){
    if(sg.cjk) return;
    var st=sg.nodes.map(function(n){return n.nodeValue}).join("");
    if(st.indexOf("______")<0 && st.indexOf("___")<0) return;
    if(!isEnglish(st.replace(/_/g,"x"))) return;
    var say=cleanSay(st, word); if(!say) return;
    var last=sg.nodes[sg.nodes.length-1];
    var trail=last.nodeValue.match(/\s+$/); if(trail) last.splitText(last.nodeValue.length-trail[0].length);
    last.parentNode.insertBefore(spkBtn(say,"sm"), last.nextSibling);
  });
}
function annotateBlock(block, word){
  // runs = groups of child nodes separated by <br>
  var runs = [[]], nodes = Array.prototype.slice.call(block.childNodes);
  nodes.forEach(function(n){ if (n.nodeName === "BR") runs.push([]); else runs[runs.length - 1].push(n); });
  runs.forEach(function(run){
    if (!run.length) return;
    // find where English starts/ends inside the run (by characters)
    var text = run.map(function(n){ return n.textContent; }).join("");
    if (!/[A-Za-z]/.test(text)) return;
    // collect text nodes in order
    var tnodes = [];
    run.forEach(function(n){
      if (n.nodeType === 3) tnodes.push(n);
      else { var w = document.createTreeWalker(n, NodeFilter.SHOW_TEXT); var t; while ((t = w.nextNode())) tnodes.push(t); }
    });
    // cut text nodes at CJK boundaries so each text node is single-script-ish
    var flat = [];
    tnodes.forEach(function(tn){
      var s = tn.nodeValue, cur = tn, start = 0;
      for (var i = 1; i < s.length; i++) {
        if (CJK.test(s[i]) !== CJK.test(s[i - 1])) {
          var tail = cur.splitText(i - start); flat.push(cur); cur = tail; start = i;
        }
      }
      flat.push(cur);
    });
    // group consecutive nodes into segments by script
    var segs = [], seg = null;
    flat.forEach(function(tn){
      var cjk = CJK.test(tn.nodeValue);
      if (!seg || seg.cjk !== cjk) { seg = { cjk: cjk, nodes: [] }; segs.push(seg); }
      seg.nodes.push(tn);
    });
    segs.forEach(function(sg){
      if (sg.cjk) return;
      var stext = sg.nodes.map(function(n){ return n.nodeValue; }).join("");
      if (!isEnglish(stext)) return;
      // a lone English word / fragment inside a Chinese line is not an "English sentence"
      if ((stext.match(/[A-Za-z][A-Za-z'\-]*/g) || []).length < 3) return;
      // split into sentences across the segment's text nodes
      var pieces = [];
      sg.nodes.forEach(function(tn){ splitSentences(tn).forEach(function(p){ pieces.push(p); }); });
      // group pieces into sentences (a new sentence starts after a piece that ends with . ! ?)
      var sentences = [], curs = [];
      pieces.forEach(function(p){
        curs.push(p);
        if (/[.!?]["'”’)\]]*\s*$/.test(p.nodeValue) || p === pieces[pieces.length - 1]) { sentences.push(curs); curs = []; }
      });
      if (curs.length) sentences.push(curs);
      sentences.forEach(function(sn){
        var st = sn.map(function(n){ return n.nodeValue; }).join("");
        if (!isEnglish(st)) return;
        if ((st.match(/[A-Za-z][A-Za-z'\-]*/g) || []).length < 3) return;  // e.g. a lone "AI" left in the Chinese translation
        var say = cleanSay(st, word);
        if (!say) return;
        var last = sn[sn.length - 1];
        var btn = spkBtn(say, "sm");
        // insert after last node, but before trailing whitespace
        var parent = last.parentNode, trail = last.nodeValue.match(/\s+$/);
        if (trail) last.splitText(last.nodeValue.length - trail[0].length);
        parent.insertBefore(btn, last.nextSibling);
      });
    });
  });
}


/* ---------- Vocabulary tabs (data/vocab.json) ---------- */
function vocabParts(parts){
  var h="";
  (parts||[]).forEach(function(p){
    if(p.sep!==undefined){ h+='<span class="sep">'+esc(p.sep)+'</span>'; return; }
    if(p.en!==undefined){
      h+='<span class="vt"><span class="en">'+esc(p.en)+'</span>';
      if(speakOK) h+=spkBtn(p.en,"sm").outerHTML;
      h+='</span>';
      if(p.zh!==undefined) h+=' <span class="zh">'+esc(p.zh)+'</span>';
    } else if(p.zh!==undefined){
      h+='<span class="zh">'+esc(p.zh)+'</span>';
    }
  });
  return h;
}
function showVocab(fg){
  var tab=fg.tab, g=fg.group;
  cur={type:"vocab",word:g.id,date:g.date,title:g.calendar_label||g.title};
  sel=g.date;
  var p=g.date.split("-");view={y:+p[0],m:+p[1]-1};
  renderTabs(tab.id);renderCal();renderDay();renderAll();
  var h='<div class="vocabpage">';
  h+='<div class="meta">'+cnDate(g.date)+' · '+esc(tab.label)+'</div>';
  h+='<h1 class="vtitle"><span>'+esc(g.title)+'</span>';
  h+='</h1>';
  if(tab.groups.length>1){
    h+='<div class="groups">'+tab.groups.map(function(x){return '<a class="glink'+(x.id===g.id?" on":"")+'" href="#vocab/'+encodeURIComponent(x.id)+'">'+esc(x.calendar_label||x.title)+'</a>'}).join("")+'</div>';
  }
  (g.sections||[]).forEach(function(sec){
    h+='<h2>'+esc(sec.heading)+'</h2><ul class="vlist">';
    (sec.items||[]).forEach(function(item){ h+='<li>'+vocabParts(item)+'</li>'; });
    h+='</ul>';
  });
  if(g.tip){
    h+='<h2>'+esc(g.tip.heading||"小窍门")+'</h2><p class="tip">'+vocabParts(g.tip.parts)+'</p>';
  }
  h+='</div>';
  $("main").innerHTML=h;
  document.title=(g.calendar_label||g.title)+" · word";
  $("side").classList.remove("open");$("toggle").setAttribute("aria-expanded","false");
  window.scrollTo(0,0);
}

function show(w){
  cur=w;sel=w.date;
  var p=w.date.split("-");view={y:+p[0],m:+p[1]-1};
  renderTabs("words");renderCal();renderDay();renderAll();
  var main=$("main");
  main.innerHTML='<div class="meta">'+cnDate(w.date)+'</div>'+(w.image?'<img class="hero" src="'+w.image+'" alt="'+esc(w.word)+'">':"")+'<div id="body"></div>';
  document.title=w.word+" · word";
  getFresh(w.html).then(function(r){return r.text()}).then(function(t){$("body").innerHTML=t;addSpeech($("body"),w.word)});
  $("side").classList.remove("open");$("toggle").setAttribute("aria-expanded","false");
  window.scrollTo(0,0);
}
function route(){
  var h=decodeURIComponent(location.hash.replace(/^#/,""));
  if(h.indexOf("vocab/")===0){
    var fg=findGroup(h.slice(6));
    if(fg){showVocab(fg);return}
  }
  var w=null;
  if(h){
    w=words.filter(function(x){return !isVocab(x)&&x.word===h})[0];
    if(!w&&/^\d{4}-\d{2}-\d{2}$/.test(h)){var l=byDate(h);w=l[l.length-1];if(isVocab(w)){showVocab(findGroup(w.word));return}}
  }
  if(!w){var plain=words.filter(function(x){return !isVocab(x)});w=plain[plain.length-1]||words[words.length-1]}
  if(!w){$("main").innerHTML='<p class="muted">还没有单词。</p>';return}
  if(isVocab(w))showVocab(findGroup(w.word));else show(w);
}
$("grid").addEventListener("click",function(e){
  var d=e.target.getAttribute&&e.target.getAttribute("data-d");if(!d)return;
  sel=d;renderCal();renderDay();
  var l=byDate(d);if(l.length===1)location.hash=entryHref(l[0]);
});
$("prev").onclick=function(){view.m--;if(view.m<0){view.m=11;view.y--}renderCal()};
$("next").onclick=function(){view.m++;if(view.m>11){view.m=0;view.y++}renderCal()};
$("q").addEventListener("input",renderDay);
$("toggle").onclick=function(){var o=$("side").classList.toggle("open");this.setAttribute("aria-expanded",o)};
$("home").onclick=function(e){e.preventDefault();location.reload()};  // standalone web app has no reload button
window.addEventListener("hashchange",route);
Promise.all([
  getFresh("data/index.json").then(function(r){return r.json()}),
  getFresh("audio/manifest.json").then(function(r){return r.ok?r.json():{us:[]}}).catch(function(){return {us:[]}}).then(function(m){(m.us||[]).forEach(function(h){audioIndex[h]=true});return 1}),
  getFresh("data/vocab.json").then(function(r){return r.ok?r.json():{tabs:[]}}).catch(function(){return {tabs:[]}})
]).then(function(res){words=res[0].words;vocab=res[2]&&res[2].tabs?res[2]:{tabs:[]};var t=todayStr().split("-");view={y:+t[0],m:+t[1]-1};route()})
 .catch(function(){$("main").innerHTML='<p class="muted">载入失败，请刷新。</p>'});
})();
