/* Which phone, tablet or watch a product is made for, read from our own product data only.
   One reader for everything: the search, the product page, the cards, the gift box and the bag.
   "iPhone 13", "13 mini", "13 Pro" and "13 Pro Max" are four different models and never stand in for each other.

   CXFit.read(text)     the exact models named in a text, as keys: "iPhone 12 / 12 Pro" -> iphone:12, iphone:12pro
   CXFit.query(text)    the models a customer typed, and the other words. shelf: "samsung" or "apple", the accessories page they typed it on
   CXFit.product(p)     for one product: its options split properly, which one is the model, and the models of every option
   CXFit.name(key), CXFit.list(keys)   how they are written for customers

   A text we can't read for sure gives nothing. Nothing here guesses: such a product says "Ask us on WhatsApp". */
(function(root){
"use strict";
const SUF="pro max|pro|plus|mini|max|air|ultra|fe|edge";
const clean=t=>(" "+String(t==null?"":t).toLowerCase().normalize("NFKC")+" ").replace(/[\u2013\u2014]/g,"-").replace(/[\u201c\u201d\u2033]/g,'"').replace(/\u00a0/g," ")
  .replace(/iphoen|iphnoe|ihpone|i phone/g,"iphone").replace(/pro ?max|promax/g,"pro max").replace(/i pad\b/g,"ipad").replace(/air ?pods?\b/g,"airpods")
  .replace(/(\d|\bpro|\bultra)\s?\+(?=[\s\/,)&|]|$)/g,"$1 plus ").replace(/\s+/g," ");
/* a number is not a model when it is a size, a power or a count: "15W", "13 inch", "12 pcs" */
const UNIT="(?!\\d|\\.\\d|\\s*(?:mm|cm|w|gb|tb|mah|hz|inch|in\\b|pcs|pack|%|v|a|k|\"|-in-|in 1)\\b|\\s*[\"%])";

/* ---------- iPhone ---------- */
const IP_BASE=new RegExp(`(?:iphone\\s*)?(1[0-9]|[5-8]|xs|xr|x|se|duo|air)(?!(?!pro|plus|mini|max|air|e\\b|s\\b)[a-z])${UNIT}`,"y");
const SEP=/\s*(?:\/|\||,|&|\+|\band\b|\bor\b|-(?!in))\s*/y;
const at=(re,s,i)=>{re.lastIndex=i;return re.exec(s)};
const ipKey=(b,s)=>{s=(s||"").trim();
  if(b=="air"||s=="air")return"iphone:air";
  if(b=="xs"||b=="x")return"iphone:"+(s=="max"?"xsmax":b);
  if(b=="xr"||b=="duo")return"iphone:"+b;
  if(b=="se")return"iphone:se"+(s||"");
  if(s=="max")s="pro max";                      // there is no plain "13 Max": people mean the Pro Max
  return"iphone:"+b+s.replace(/ /g,"")};
function iphones(s,i,out,first){       // reads a list of iPhones that starts at i; gives back where it stops
  let group=[],end=i,any=false,sep=null;
  for(;;){
    let m=at(IP_BASE,s,end);
    if(m&&(m[1]=="air"||m[1]=="se"||m[1]=="duo"||/^x/.test(m[1]))&&!any&&!first&&!/iphone/.test(m[0]))m=null;
    if(m&&m[1]=="air"&&!/iphone/.test(m[0])&&!any)m=null;
    if(m){let e=m.index+m[0].length,suf="",b=m[1];
      if(b=="se"){const g=at(/\s*\(?\s*(?:(2|3)(?!\d)\s*(?:nd|rd)?(?:\s*gen\w*)?|(2020|2022))\s*\)?/y,s,e);if(g){suf=g[1]||(g[2]=="2020"?"2":"3");e+=g[0].length}}
      else{const g=at(/(e|s)\b/y,s,e)||at(new RegExp(`\\s*(pro max|pro|plus|mini|max|air)\\b`,"y"),s,e);if(g&&!(b=="duo"||b=="air"||b=="xr"||/^x/.test(b)&&g[1]!="max")){suf=g[1];e+=g[0].length}}
      const x={b,suf},tight=sep=="/";
      if(sep!=null&&!tight)group=[];
      if(tight&&suf&&group.length&&group.every(y=>!y.suf&&y.b!=b))group.forEach(y=>{y.suf=suf});     // "17/18 Pro Max" is both, "12/12 Pro" is the 12 and the 12 Pro
      else if(tight&&group.length&&group.some(y=>y.suf))group=[];
      if(sep=="&"&&suf&&out.list.length&&!out.list[out.list.length-1].suf&&out.list[out.list.length-1].b!=b)out.unsure=true;   // "17 & 18 Pro": is the first one a Pro too?
      if(sep=="-"&&/^\d+$/.test(b)&&out.list.length&&!out.spaced&&+b-+out.list[out.list.length-1].b>1)out.unsure=true;   // "13-17": not a list we can read
      group.push(x);out.list.push(x);any=true;end=e}
    else{const g=sep!=null&&group.length?at(/(pro max|pro|plus|mini|max)\b/y,s,end):null;           // "17 Pro / Pro Max", "12 / Pro"
      if(!g){end=sepAt(end);break}
      group=group.map(y=>({b:y.b,suf:g[1]}));out.list.push(...group);end+=g[0].length}
    const p=at(SEP,s,end);if(!p)break;
    sepLen=p[0].length;out.spaced=/\s/.test(p[0]);sep=p[0]=="/"?"/":p[0].trim()=="/"?" / ":p[0].trim();end+=p[0].length}
  const ser=at(/\s*(?:models?\s*)?series\b/y,s,end);if(ser)out.series=true;
  return any?end:i;
  function sepAt(e){return e-sepLen}}
let sepLen=0;

/* ---------- Galaxy phones ---------- */
const GX=/(?:(?:samsung|galaxy)\s*)*(?:(?:z\s*)?(fold|flip)\s*(\d)|(note)\s*(\d{1,2})|([samf])\s?(\d{2}))(?!\d|\s*mm)(s\b)?/y;
const gxKey=x=>"galaxy:"+(x.k=="fold"||x.k=="flip"?"z"+x.k+x.n:x.k+x.n)+(x.suf||"").replace(/ /g,"");
function galaxies(s,i,out,ok){let end=i,any=false,sep=null,group=[],last=null;
  for(;;){
    let m=at(GX,s,end),x=null,e=end;
    if(m&&m[5]&&!ok(m[5],m[6],m[0]))m=null;
    if(m){x={k:m[1]||m[3]||m[5],n:(m[2]||m[4]||m[6])+(m[7]?"s":""),suf:""};e=end+m[0].length}
    else if(last&&sep){const n=at(/(\d{1,2})(?!\d|\s*(?:mm|w|gb)\b)/y,s,end);if(n&&n[1].length==last.n.replace(/\D/g,"").length){x={k:last.k,n:n[1],suf:""};e=end+n[0].length}}   // "Fold 6/7"
    if(x){const g=at(/\s*(ultra|plus|fe|edge|u)\b/y,s,e);if(g){x.suf=g[1]=="u"?"ultra":g[1];e+=g[0].length}
      const tight=sep=="/";
      if(sep!=null&&!tight)group=[];
      if(tight&&x.suf&&group.length&&group.every(y=>!y.suf&&y.n!=x.n))group.forEach(y=>{y.suf=x.suf});else if(tight&&group.some(y=>y.suf))group=[];
      if(sep=="&"&&x.suf&&last&&!last.suf&&last.n!=x.n)out.unsure=true;
      group.push(x);out.list.push(x);last=x;any=true;end=e}
    else{const g=sep!=null&&group.length?at(/(ultra|plus|fe)\b/y,s,end):null;if(!g){end-=sepLen;break}
      group=group.map(y=>Object.assign({},y,{suf:g[1]}));out.list.push(...group);end+=g[0].length}
    const p=at(SEP,s,end);if(!p)break;sepLen=p[0].length;sep=p[0]=="/"?"/":p[0].trim()=="/"?" / ":p[0].trim();end+=p[0].length}
  if(any&&at(/\s*series\b/y,s,end))out.series=true;
  return any?end:i}

/* ---------- other makers ---------- */
const MAKERS="xiaomi|redmi|poco|infinix|tecno|itel|honor|huawei|oppo|realme|vivo|oneplus|pixel|motorola|nokia";
const OTHER=new RegExp(`\\b(?:google\\s*)?(${MAKERS})\\s+((?:(?:note|hot|smart|spark|camon|pova|nova|mate|magic|reno|find|neo|gt|nord|edge|zero|pro|plus|max|ultra|lite|xl|[a-z]?\\d{1,3}[a-z]{0,2}|x|c)\\b\\s*)+)`,"g");

/* ---------- reading one text ---------- */
const uniq=a=>[...new Set(a)];
/* fam: what the rest of the product already told us ("11 Pro" on an iPhone case). q: a customer typed it */
function read(text,opt){opt=opt||{};const s=clean(text),keys=[],soft=[],spans=[],R={keys,soft,spans,series:false,unsure:false};
  const cut=(a,b)=>spans.push([a,b]);
  const isTab=/\b(galaxy\s*)?tab(let)?\s*[as]?\d|\bgalaxy tab\b/.test(s)||opt.fam=="tab",isPad=/\bipad\b/.test(s)||opt.fam=="ipad";
  /* a customer who writes only "watch 7": a Galaxy Watch in Samsung accessories, an Apple Watch in Apple accessories, and anywhere else it can be either */
  const saysA=/\b(?:apple|iwatch)\b/.test(s),forG=opt.q&&!saysA&&(opt.shelf=="samsung"||opt.shelf!="apple"&&/\b(?:galaxy|samsung)\b/.test(s));
  const isGW=/\b(?:galaxy|samsung)\s*watch\b/.test(s)||opt.fam=="gwatch"||forG&&/\bwatch\b/.test(s);
  const isAW=!isGW&&(/\b(?:apple\s*watch|iwatch)\b/.test(s)||opt.fam=="watch"||opt.q&&!forG&&(/\bwatch\b/.test(s)&&!/smart ?watch/.test(s)||/\b(?:38|4[0-9])\s*mm\b/.test(s)&&/\b(?:band|strap)s?\b/.test(s)));
  const isPods=/\bairpods\b/.test(s)||opt.fam=="airpods",isMac=/\bmac ?book\b/.test(s),isWhoop=/\bwhoop\b/.test(s)||opt.fam=="whoop";
  /* iPad */
  if(isPad){let t=s.replace(/\((?:\d{4}(?:\s*\/\s*\d{4})*)\)/g,m=>" ".repeat(m.length)),line="",re=/([^\/|,&]+?)(?=\s*(?:\/|\||,|&|\s-\s|$))/g,m;
    const a=s.search(/\bipad\b/);if(a>0&&!opt.fam)t=" ".repeat(a)+t.slice(a);
    const stop=t.search(opt.q?/\b(case|cover|glass|screen|keyboard|protector|with|stand|flip|pencil|stylus|pen|charg\w*|cables?|adapt[eo]rs?|power ?banks?|(?:car|phone|wireless|fast|usb)|holders?|mounts?|head(?:phones?|sets?)|ear\w+)\b/:/\b(case|cover|glass|screen|keyboard|protector|with|stand|flip|pencil|stylus|pen)\b/);if(stop>a&&a>=0&&stop>0)t=t.slice(0,stop);
    while((m=re.exec(t))){const g=m[1];if(!g.trim())continue;
      const l=/\b(air|pro|mini)\b/.exec(g);line=l?l[1]:/\bipad\b/.test(g)?"":line;
      const gen=/\b(\d{1,2})(?:st|nd|rd|th)(?:\s*gen\w*)?/.exec(g),num=gen||/(?:^|[^a-z\d.])(\d{1,2}(?:\.\d)?)(?![\d.])(?!\s*(?:gb|tb|w|mm|th)\b)/.exec(g),chip=/\ba16\b/.test(g),n=num?num[1]:chip&&!line?"11":"";
      let k=[];
      if(line=="mini")k=n&&+n<=8?["mini"+n]:/\ba20\b/.test(g)?["minia20"]:[];
      else if(line=="air")k=gen?[]:opt.q&&/^[1-3]$/.test(n)?["air"+n]:n=="4"||n=="5"||n=="10.9"?["air10.9"]:n=="11"||n=="13"?["air"+n]:[];
      else if(line=="pro")k=gen?[]:opt.q&&/^(9\.7|10\.5)$/.test(n)?["pro"+n]:n=="11"||n=="12.9"||n=="13"?["pro"+n]:[];
      else k=n=="10.2"?["7","8","9"]:n=="9.7"?["5","6"]:n=="10.9"||n=="10"?["10"]:/^([5-9]|11)$/.test(n)?[n]:[];
      if(k.length){keys.push(...k.map(x=>"ipad:"+x));
        if(!opt.q)cut(m.index,m.index+g.length);
        else{const at=[/\bipad\b/,/\b(air|pro|mini)\b/,/\ba[12]\d\b/].map(r=>r.exec(g)).concat([num]).filter(Boolean),end=Math.max(...at.map(x=>x.index+x[0].length));   // only the iPad itself: "pencil ipad air 11 black" keeps pencil and black
          cut(m.index+Math.min(...at.map(x=>x.index+x[0].search(/\S/))),m.index+end+(/^(?:\s+(?:inch(?:es)?|in|a16|m\d|20\d\d|wifi|gen\w*)\b)+/.exec(g.slice(end))||[""])[0].length)}}
      else if(l&&!n){soft.push("ipad:"+line);cut(m.index+g.search(/\bipad\b|\b(air|pro|mini)\b/),m.index+l.index+l[0].length)}}
    if(!keys.length&&!soft.length&&/\bipad\b/.test(s))R.any="ipad"}
  /* Galaxy Tab */
  if(isTab){const re=/\b(?:galaxy\s*)?(?:tab(?:let)?\s*)?([as])\s?(\d{1,2})(?!\d)(?:\s*(plus|ultra|fe|lite)\b)?/g;let m;while((m=re.exec(s))){keys.push("tab:"+m[1]+m[2]+(m[3]||""));cut(m.index,m.index+m[0].length)}}
  /* Galaxy Watch */
  if(isGW){const m=/\bwatch\s*((?:\d|ultra|active)(?:\s*(?:\/|&|,|and)\s*(?:watch\s*)?(?:\d|ultra))*)(?!\d|\s*mm)/.exec(s);
    if(m){keys.push(...m[1].match(/\d|ultra|active/g).map(x=>"gwatch:"+x));cut(s.slice(0,m.index).search(/(?:(?:samsung|galaxy)\s*)*$/),m.index+m[0].length)}}
  /* Apple Watch: by case size. The 42 mm of Series 10 and 11 is smaller than the old 42 mm and takes the small bands */
  if(isAW){const new10=/\b(?:s|series)\s*1[01]\b/.test(s),ser=/\b(?:series|s)\s*(\d{1,2})\b/.exec(s)||opt.q&&/\bwatch\s*(\d{1,2})\b(?!\s*(?:\/|mm))/.exec(s);
    const t=s.replace(/\b(?:series|s)\s*\d{1,2}(?:\s*\/\s*s?\d{1,2}(?!\s*mm|\d))*/g,m=>" ".repeat(m.length)),re=/(?:^|[^\d.])(38|40|41|42|44|45|46|49)(?![\d.])(?:\s*mm\b)?/g;let m,n=0;
    while((m=re.exec(t))){n++;if(m[1]=="42"&&opt.q&&!ser)keys.push("watch:42","watch:42n");else keys.push("watch:"+(m[1]=="42"&&(new10||ser&&+ser[1]>=10)?"42n":m[1]));cut(m.index,m.index+m[0].length)}
    if(ser&&(n||opt.q))cut(ser.index,ser.index+ser[0].length);
    const open=opt.q&&!saysA&&opt.shelf!="apple",line=/\bultra\b/.test(s)?"ultra":/\bse\b/.test(s)?"se":"";
    if(!n&&opt.q){const S=ser?+ser[1]:0,z=/\bultra\b(?:\s*\d\b)?/.exec(s),se=/\bse\b(?:\s*\d\b)?/.exec(s);
      const by=z?["49"]:S==10||S==11?["42n","46"]:S>=7&&S<=9?["41","45"]:S>=4&&S<=6||se?["40","44"]:S>=1&&S<=3?["38","42"]:[];
      keys.push(...by.map(x=>"watch:"+x));[z,se].forEach(x=>x&&cut(x.index,x.index+x[0].length));if(S&&!by.length)keys.push("watch:s"+S)}
    if(open&&keys.some(k=>/^watch/.test(k))){const old=ser&&!/^watch/.test(ser[0]);R.watch=["Watch",ser&&(old?"Series ":"")+ser[1],line&&(line=="se"?"SE":"Ultra"),n&&uniq(keys.map(k=>/^watch:(\d+)/.exec(k)).filter(Boolean).map(m=>m[1])).join("/")+"mm"].filter(Boolean).join(" ");
      if(line=="ultra")keys.push("gwatch:ultra");else if(ser&&!old&&ser[1].length==1)keys.push("gwatch:"+ser[1])}
    if(keys.some(k=>/^watch/.test(k))){const w=/\b(?:apple\s*)?i?watch\b/.exec(s);if(w)cut(w.index,w.index+w[0].length);const u=/\bultra\b/.exec(s);if(u&&opt.q)cut(u.index,u.index+5)}}
  /* a watch band by its width */
  {const re=/(?:^|[^\d.])(18|20|22|24)\s*mm\b/g;let m;if(opt.fam=="width"||opt.q&&/\b(band|strap)s?\b/.test(s))while((m=re.exec(s))){keys.push("width:"+m[1]);cut(m.index,m.index+m[0].length)}}
  /* AirPods */
  if(isPods){const t=opt.fam=="airpods"&&!/airpods/.test(s)?"airpods"+s:s,d=t.length-s.length,m=/\bairpods\s*(max|pro\s*\(?(?:(\d)(?:st|nd|rd|th)?(?:\s*gen\w*)?)?\)?|(\d)(?:st|nd|rd|th)?(?:\s*gen\w*)?(?:\s*(?:\/|&)\s*(\d))?)?/.exec(t);
    if(m&&m[1]){const p=/^pro/.test(m[1]);if(m[1]=="max")keys.push("airpods:max");else if(p&&m[2])keys.push("airpods:pro"+m[2]);else if(p)soft.push("airpods:pro");else keys.push(...[m[3],m[4]].filter(Boolean).map(x=>"airpods:"+x));cut(Math.max(0,m.index-d),m.index-d+m[0].length)}}
  /* WHOOP and Fitbit */
  if(isWhoop){const four=/\b4(?:\.0)?\b/.test(s),mg=/\bmg\b/.test(s),five=/\b5(?:\.0)?\b/.test(s),one=/\bone\b|\bpeak\b/.test(s);
    if(four)keys.push("whoop:4");if(five&&(!mg||one||/5(?:\.0)?\s*&\s*mg/.test(s)))keys.push("whoop:5");if(mg)keys.push("whoop:mg");
    [/\bwhoop\b/,/\b[45](?:\.0)?\b/,/\bmg\b/,/\bone\/peak\b|\bpeak\b/].forEach(r=>{const m=r.exec(s);if(m&&keys.length)cut(m.index,m.index+m[0].length)})}
  {const m=/\b(?:google\s*)?fitbit\s*air\b/.exec(s);if(m){keys.push("fitbit:air");cut(m.index,m.index+m[0].length)}}
  if(isMac&&!opt.q){const m=/\bmac ?book\s*(neo|air|pro)\b(?:\s*(1[3-6])\b)?/.exec(s);if(m){(m[2]?keys:soft).push("mac:"+m[1]+(m[2]||""));cut(m.index,m.index+m[0].length)}}
  /* other makers' phones */
  {OTHER.lastIndex=0;let m;while((m=OTHER.exec(s))){if(!/\d/.test(m[2]))continue;keys.push("other:"+m[1]+" "+m[2].trim());cut(m.index,m.index+m[0].length)}}
  const busy=i=>spans.some(([a,b])=>i>=a&&i<b),others=isPad||isTab||isGW||isAW||isPods||isMac||isWhoop||keys.some(k=>/^other/.test(k));
  /* Galaxy phones */
  if(!isTab&&!isGW){const gal=/\b(samsung|galaxy)\b/.test(s)||opt.fam=="galaxy",acc=/\b(case|cover|glass|protector|screen|lens)s?\b/.test(s);
    const jbl=/\b(jbl|speaker)\b/.test(s);
    const ok=(l,n,w)=>/samsung|galaxy/.test(w)||gal||l=="s"&&+n>=20&&+n<=29||opt.q&&!others&&(l=="a"||l=="s"&&+n>=20||acc);
    const re=/\b(?=(?:(?:samsung|galaxy)\s*)*(?:(?:z\s*)?(?:fold|flip)\s*\d|note\s*\d|[samf]\s?\d{2}))/g,o={list:[]};let m;
    while((m=re.exec(s))){if(busy(m.index)){re.lastIndex=m.index+1;continue}if(!gal&&others&&!/^(z\s*)?(fold|flip)/.test(s.slice(m.index)))break;
      if(/^(note|fold|flip)/.test(s.slice(m.index))&&!gal&&(!opt.q||jbl)){re.lastIndex=m.index+1;continue}   // a JBL Flip 7 is a speaker
      const e=galaxies(s,m.index,o,ok);if(e>m.index){cut(m.index,e);re.lastIndex=e}else re.lastIndex=m.index+1}
    keys.push(...o.list.map(gxKey));if(o.series)R.series=true;if(o.unsure)R.unsure=true;
    if(opt.q&&!o.list.length&&!others&&!jbl){const z=/\bz?\s*(fold|flip)\b/.exec(s);if(z){soft.push("galaxy:z"+z[1]);cut(z.index,z.index+z[0].length)}}}
  /* iPhone */
  {const o={list:[]},re=/\biphone(?=\s*(?:\d|x|se\b|duo|air\b))/g;let m;
    while((m=re.exec(s))){const e=iphones(s,m.index,o,true);if(e>m.index){cut(m.index,e);re.lastIndex=Math.max(e,m.index+1)}}
    if(!o.list.length&&opt.fam=="iphone"){const i=s.search(/\S/),e=iphones(s,i,o,true);if(e>i)cut(i,e)}
    if(!o.list.length&&opt.q&&!others&&!keys.length){const acc=/\b(case|cover|glass|protector|screen|lens|camera)s?\b/.test(s);
      const f=/(?:^|[^\d.])(?:1[0-9]\s*\/\s*)?(?:1[0-9]|[678])\s*(?:pro max|pro|plus|mini|max|e\b)|(?:^|[^\d.])17\s*air\b|\bxs(?: max)?\b|\bxr\b/.exec(s)||(acc||/^\s*\d+\s*$/.test(s))&&new RegExp(`(?:^|[^\\d.a-z])(?:1[1-8]\\s*\\/\\s*)?(?:1[1-8])${UNIT}(?![a-z])`).exec(s)||acc&&/(?:^|[^a-z])x(?= (?:case|cover|glass|screen))/.exec(s);
      if(f){const i=f.index+(/^[a-z\d]/.test(f[0])?0:1),e=iphones(s,i,o,true);if(e>i)cut(i,e)}}
    keys.push(...o.list.map(x=>ipKey(x.b,x.suf)));if(o.series)R.series=true;if(o.unsure)R.unsure=true;R.ip=o.list;
    /* "iPhone 16 series" is every iPhone 16 */
    if(o.series&&opt.q){const n=uniq(o.list.filter(x=>!x.suf).map(x=>"iphone:"+x.b));if(n.length){n.forEach(k=>soft.push(k));keys.length=0;const z=/\bseries\b/.exec(s);if(z)cut(z.index,z.index+6)}}}
  R.keys=uniq(keys);R.soft=uniq(soft);
  let left=s.split("");spans.forEach(([a,b])=>{for(let i=Math.max(0,a);i<b;i++)left[i]=" "});R.rest=left.join("").replace(/\b(iphone|galaxy|samsung)\b/g,m=>R.keys.length||R.soft.length?" ":m).replace(/[()\/|,&]/g," ").replace(/\s+/g," ").trim();
  return R}

/* ---------- names ---------- */
const cap=w=>w.charAt(0).toUpperCase()+w.slice(1);
const suf=s=>s.replace(/promax$/," Pro Max").replace(/([^ ])pro$/,"$1 Pro").replace(/plus$/," Plus").replace(/mini$/," mini").replace(/ultra$/," Ultra").replace(/fe$/," FE").replace(/edge$/," Edge").replace(/lite$/," Lite");
function name(k){const i=k.indexOf(":"),f=k.slice(0,i),r=k.slice(i+1);
  if(f=="iphone")return"iPhone "+(r=="air"?"Air":r=="duo"?"Duo":r=="xsmax"?"XS Max":/^x/.test(r)?r.toUpperCase():/^se/.test(r)?"SE"+(r[2]=="2"?" (2nd gen)":r[2]=="3"?" (3rd gen)":""):suf(r));
  if(f=="galaxy"){const z=/^z(fold|flip)(\d)(.*)$/.exec(r);return"Galaxy "+(z?"Z "+cap(z[1])+z[2]+suf(z[3]):suf(r.replace(/^(note)(\d+)/,"Note $2").replace(/^[samf]\d+s?/,m=>m.toUpperCase().replace(/S$/,"s"))).replace(/ Plus$/,"+"))}
  if(f=="tab")return"Galaxy Tab "+suf(r.replace(/^[as]\d+/,m=>m.toUpperCase())).replace(/ Plus$/,"+");
  if(f=="ipad")return r=="10"?"iPad 10.9 (10th gen)":r=="11"?"iPad 11 (A16)":/^\d$/.test(r)?`iPad ${r}th gen`:r=="minia20"?"iPad mini A20 Pro":"iPad "+r.replace(/^mini/,"mini ").replace(/^air/,"Air ").replace(/^pro/,"Pro ");
  if(f=="watch")return r=="42n"?"Apple Watch 42mm (Series 10/11)":/^s/.test(r)?"Apple Watch Series "+r.slice(1):"Apple Watch "+r+"mm";
  if(f=="gwatch")return"Galaxy Watch "+(r=="ultra"?"Ultra":cap(r));
  if(f=="width")return r+"mm watch bands";
  if(f=="airpods")return"AirPods "+(r=="max"?"Max":/^pro/.test(r)?"Pro"+(r[3]?" "+r[3]:""):r);
  if(f=="whoop")return r=="mg"?"WHOOP MG":"WHOOP "+r+".0";
  if(f=="fitbit")return"Fitbit Air";
  if(f=="mac")return"MacBook "+cap(r.replace(/\d+$/,""))+(/(\d+)$/.test(r)?" "+/(\d+)$/.exec(r)[1]+"-inch":"");
  return r.split(" ").map(w=>/\d/.test(w)&&/^[a-z]/.test(w)?w.toUpperCase():cap(w)).join(" ").replace(/ Plus$/,"+")}
/* "iPhone 17 Pro, 17 Pro Max, 18 Pro": the family is written once */
const HEAD=/^(iPhone|Galaxy Tab|Galaxy Watch|Galaxy|iPad|Apple Watch|AirPods|WHOOP) /;
function list(keys,max){const n=uniq(keys).map(name);let h="";const out=[];
  (max&&n.length>max+1?n.slice(0,max):n).forEach(x=>{const m=HEAD.exec(x),f=m?m[1]:"";out.push(f&&f==h?x.slice(m[0].length):x);h=f});
  return out.join(", ")+(max&&n.length>max+1?` +${n.length-max}`:"")}

/* ---------- one product ---------- */
const SPECIFIC=/^(Phone cases|Screen protectors|Camera lens protectors|AirPods cases|Watch bands|Watch protection)$/;
const MADE=/\b(case|cover|protector|tempered|hydrogel|skin|band|strap|folio|lens filters?|converter|stand case|glass)\b/i;
const DEVICE=/^(Phones|iPads|Galaxy Tab)$/;
/* checked one by one: these are filed with the cases, or name a phone, but they aren't made for one model */
const ANY=new Set(["ph7745437106243","ph7651933126723","ph7512075141187","ph15437440516163","ph7512087199811"]);
const NAMES=/iphone|iphoen|ipad|galaxy|samsung|watch|airpods?|air pods|whoop|fitbit|mac ?book|fold|flip|\bs\d\d|\btab\b|xiaomi|redmi|poco|infinix|tecno|itel|honor|huawei|oppo|realme|vivo|oneplus|pixel|motorola|nokia/i;   // anything else names no device
const famOf=k=>k.slice(0,k.indexOf(":"));
function family(p){const n=clean(p.name)+" "+clean((p.opts||[]).join(" "));
  if(/\bipad\b/.test(n))return"ipad";if(/\btab\b/.test(n))return"tab";if(/\bairpods\b/.test(n))return"airpods";if(/\bwhoop\b/.test(n))return"whoop";
  if(/\b(galaxy|samsung) watch\b/.test(n)&&!/&.*huawei|huawei|xiaomi/.test(n))return"gwatch";
  const all=(p.vars||[]).map(v=>clean(v.t)).join(";");
  if(/\b(18|20|22|24)\s*mm/.test(all+n)&&/\b(band|strap)\b/.test(n))return"width";
  if(/\bapple\s*watch\b|\bapple (?:\w+ )*band\b/.test(n)||/^(Watch bands|Watch protection)$/.test(p.sub))return"watch";
  if(/iphone/.test(n))return"iphone";if(/\b(galaxy|samsung)\b/.test(n)&&!/iphone/.test(all))return"galaxy";
  return/^(Phone cases|Screen protectors|Camera lens protectors)$/.test(p.sub)?"phone":""}
/* a short option ("11 Pro", "15pro", "S25") is read with what the product is about */
const OPTS=new Map();   // the same option texts come back on hundreds of products: each is read once
function readOpt(t,fam){const id=fam+"|"+t;let r=OPTS.get(id);if(!r)OPTS.set(id,r=readOpt1(t,fam));return r}
function readOpt1(t,fam){let r=read(t,{fam:fam=="phone"?"":fam});if(!r.keys.length&&!r.soft.length&&(fam=="phone"||fam=="iphone"||fam=="galaxy")){r=read(t,{fam:"galaxy"});if(!r.keys.length)r=read(t,{fam:"iphone"})}return r}
const BARE=/^\s*(pro max|promax|pro|plus|mini|ultra)\s*$/i;
const MODELDIM=/^\s*(device\s*)?(model|phone|device)|\(model\)/i;
/* "iPhone 12 / 12 Pro / Black" is a model and a colour, not three things */
function split(p,t,fam){const T=String(t||"").split(" / "),n=(p.opts||[]).length;
  if(!T[0])return[];if(!n)return DEVICE.test(p.sub)?T:[T.join(" / ")];if(T.length<=n)return T;
  let extra=T.length-n;const out=[],like=x=>{if(BARE.test(x))return true;const r=readOpt(x,fam);return!!(r.keys.length||r.soft.length)};
  const col=p.opts.findIndex(o=>/colou?r|colot/i.test(o)),many=g=>readOpt(g.join(" / "),fam).keys.length;   // "iPad Pro 12.9 / 13"
  for(let i=0,d=0;d<n;d++){const g=[T[i++]];
    while(extra>0&&d!=col&&like(g[0])&&i<T.length&&(like(T[i])||many(g.concat(T[i]))>many(g))){g.push(T[i++]);extra--}
    if(d==(col>=0?col:n-1))while(extra>0&&i<T.length){g.push(T[i++]);extra--}
    out.push(g.join(" / "))}
  return out}
function product(p){
  const fam=family(p),device=DEVICE.test(p.sub)||/^\s*(apple\s+)?mac ?book\b/i.test(p.name||""),vars=p.vars||[];
  const F={fam,device,k:-1,parts:[],v:[],keys:[],spec:false,clear:true};
  const plain=!device&&!SPECIFIC.test(p.sub)&&!NAMES.test(p.name+" "+(vars.length?vars[0].t+" "+vars[vars.length-1].t:""));
  if(plain&&!(p.id in FIX)){F.parts=vars.map(v=>split(p,v.t,""));F.v=vars.map(()=>[]);return F}
  F.parts=vars.map(v=>device?String(v.t||"").split(" / ").filter(Boolean):split(p,v.t,fam));
  const nm=ANY.has(p.id)||!SPECIFIC.test(p.sub)&&!DEVICE.test(p.sub)&&!NAMES.test(p.name)?{keys:[],soft:[]}:read(p.name);
  if(ANY.has(p.id)||device&&/mac ?book/i.test(p.name)){F.v=vars.map(()=>[]);return F}
  if(device){const base=nm.keys.length?nm.keys:[],line=nm.soft.find(x=>/^ipad:(air|pro)/.test(x));
    F.v=F.parts.map(a=>{const m=line&&/^(\d\d)-inch/.exec(a[0]||"");return m?[line+m[1]]:base});
    if(line&&F.v.some(x=>x.length))F.k=0;F.keys=uniq(F.v.flat());return F}
  /* the option that says the model */
  const n=Math.max(0,...F.parts.map(a=>a.length)),dims=Array.from({length:n},(_,d)=>uniq(F.parts.map(a=>a[d]).filter(Boolean)));
  const seen=new Map(),ro=t=>{if(!seen.has(t))seen.set(t,readOpt(t,fam));return seen.get(t)};
  const score=dims.map((vals,d)=>/colou?r|colot/i.test((p.opts||[])[d]||"")&&!/\(model\)/i.test(p.opts[d])?0:vals.filter(t=>{const r=ro(t);return r.keys.length||r.soft.length}).length/vals.length);
  let k=score.findIndex(x=>x==Math.max(...score)&&x>.5);if(k<0)k=(p.opts||[]).findIndex((o,d)=>MODELDIM.test(o)&&dims[d]);
  const fix=p.id in FIX?FIX[p.id]:null;
  if(fix!=null){F.v=vars.map((v,i)=>fix?read(fix).keys:[]);if(k>=0&&dims[k].length<2)k=-1}
  else if(k>=0){F.v=F.parts.map(a=>{const r=ro(a[k]);
      if(r.keys.length&&!r.unsure&&!r.series)return r.keys;
      if(r.soft.length){const m=nm.keys.filter(x=>r.soft.some(y=>x.startsWith(y)));if(m.length)return m}   // "AirPods Pro" on a product named "AirPods Pro 1st gen"
      return[]})}
  else{const sure=nm.keys.length&&!nm.unsure&&!nm.series;F.v=vars.map(()=>sure?nm.keys:[])}
  F.k=k;F.keys=uniq(F.v.flat());
  F.spec=fix!=null||SPECIFIC.test(p.sub)||!!(F.keys.length&&MADE.test(p.name))||fam=="ipad"&&MADE.test(p.name)&&!/pencil|stylus|\bpen\b(?! holder)|holder$/i.test(p.name);
  F.clear=!F.spec||F.v.every(x=>x.length);
  return F}
/* read by hand: "" means our own data doesn't agree with itself, so the page says "Ask us on WhatsApp" until the owner tells us.
   The day the owner answers, write the models here ("Galaxy Z Fold 8, Galaxy Z Fold 8 Ultra") or correct the product */
const FIX={
  ph15515112669251:"",   // Grip Strap Case: the name and options say Fold 7 and Fold 8, the description says Fold 8 and Fold 8 Ultra
  ph7809568112707:""};   // Slim Clear PC Magnetic Case: the name says Fold 8 Ultra, the description says Fold 8

/* ---------- what a customer typed ---------- */
function near(a,b){if(a==b)return 0;const d=[];for(let i=0;i<=a.length;i++){d[i]=[i];for(let j=1;j<=b.length;j++)d[i][j]=i?Math.min(d[i-1][j]+1,d[i][j-1]+1,d[i-1][j-1]+(a[i-1]!=b[j-1]),i>1&&j>1&&a[i-1]==b[j-2]&&a[i-2]==b[j-1]?d[i-2][j-2]+1:99):j}return d[a.length][b.length]}
/* the word after a model number, written with one slip: "13 minni", "s26 ulta", "17 por max". known: a word the shop uses ("mint") */
function mend(q,known){const W=clean(q).trim().split(" "),good=["pro","max","mini","plus","ultra"];
  return W.map((w,i,a)=>{if(/\dpm$/.test(w)||w=="pm"&&/^\d+$/.test(a[i-1]||""))return w.replace(/pm$/," pro max").trim();if(/^\d+p$/.test(w)||w=="p"&&/^1\d$/.test(a[i-1]||""))return w.replace(/p$/," pro").trim();return w}).map((w,i)=>{if(!i||!/\d$|^(pro|z|fold|flip)$/.test(W[i-1])&&!good.includes(W[i-1])||!/^[a-z]{3,6}$/.test(w)||good.includes(w)||known&&known(w)||/^(for|and|new|red|pen|the|case|gen|air)$/.test(w))return w;
    return good.find(g=>near(w,g)==1&&w.length>2)||w}).join(" ")}
/* known: words the shop uses (so "mint" stays mint). all: every model the shop has anything for. shelf: see the top.
   either: a watch typed without its maker, on neither shelf. Its label is what was typed, "Watch 7" */
function query(q,known,all,shelf){const r=read(mend(q,known),{q:1,shelf});
  /* "iPhone SE" without its year, or "iPhone 18" when only the 18 Pro and Pro Max exist: any of them, so the customer picks */
  r.keys=r.keys.filter(k=>{const m=/^iphone:(se|\d+)$/.exec(k)||/^galaxy:([sa]\d+)$/.exec(k);if(!m||all&&all.has(k)||m[1]!="se"&&!(all&&[...all].some(x=>x.startsWith(k)&&!/\d/.test(x[k.length]))))return true;r.soft.push(k);return false});
  const has=k=>r.keys.length?r.keys.includes(k):r.soft.some(s=>k==s||k.startsWith(s)&&(!/\d$/.test(s)||!/^\d/.test(k.slice(s.length))));
  const label=r.watch?[list(r.keys.filter(k=>!/^g?watch:/.test(k))),r.watch].filter(Boolean).join(", "):r.keys.length?list(r.keys):r.soft.map(k=>/^galaxy:z(fold|flip)$/.test(k)?"Galaxy Z "+cap(k.slice(8)):name(k).trim()).join(", ");
  return{keys:r.keys,soft:r.soft,rest:r.rest,named:!!(r.keys.length||r.soft.length),exact:r.keys.length>0,either:!!r.watch,has,label}}

/* ---------- chargers, cables, power banks, holders, headphones: not made for one model ----------
   A search such as "iPhone 13 charger" may show them, but never as made for that phone. What our own data does say is the plug: the end that goes in the phone.
   CXFit.general(Q)     what such a search asks for, or null (a case, a protector and a band stay strict)
   CXFit.plugs(p)       for each option: the plugs it has for a phone, [] when our data doesn't agree with itself, null when it says nothing or needs none
   CXFit.suits(p, G)    the options that don't have the wrong plug, or null */
const KIND=/^(charg(?:er|ers|ing|e)|cables?|cords?|adapt[eo]rs?|plugs?|power ?banks?|powerbank|bank|holders?|mounts?|stands?|tripods?|selfie|gimbals?|head(?:phones?|sets?)|ear(?:phones?|buds?|pods)|airpods|speakers?|mic|mics|microphones?|pens?|pencils?|stylus(?:es)?)$/;
const STRICT=/^(cases?|covers?|protectors?|protection|glass|tempered|hydrogel|screen|lens|lenses|film|skins?|bands?|straps?|bumpers?|folios?|sleeves?|pouch|wallet)$/;
const GSUBS=/^(Cables|Chargers|Wireless chargers|Car chargers|Watch chargers|Power banks|Car holders|Car accessories|Moto & bike|Phone holders & stands|Tripods & selfie sticks|Gimbals & rigs|Earbuds|Headphones|Speakers|Microphones)$/;
/* filed with them, but for something else than a phone */
const APART=/router|whoop|fitbit|passport|tissue|tray\b|handgrip|\bpop\b|extension pole|jump ?starter|action cameras?\b(?!.*phone)|neck action|mini ups|polarizer|fill light|softbox|organizer|storage box|cup holder zhuse|lanyard|wrist strap|flower grip|button triggers|\bdash cam|6\.5 ?mm/i;
/* the plug a device has. Lightning: every iPhone up to the 14 and the SE. USB-C: from the iPhone 15 on */
function port(k){const f=famOf(k),r=k.slice(f.length+1),n=+(/\d+/.exec(r)||[0])[0];
  if(f=="iphone")return/^(air|duo)$/.test(r)||n>=15?"usbc":"lightning";
  if(f=="galaxy")return/^z/.test(r)||/^s\d/.test(r)&&n>=8||/^note/.test(r)&&n>=8||/^a\d/.test(r)&&(n>10||/^a0[4-9]/.test(r))?"usbc":"";
  if(f=="tab")return/^s/.test(r)&&n>=3||/^a/.test(r)&&n>=7?"usbc":"";
  if(f=="ipad")return/^[5-9]$|^mini[1-5]$|^air[1-3]$|^pro(9\.7|10\.5)$/.test(r)?"lightning":/^(10|11|air\d.*|mini\d.*|minia20|pro11|pro13)$/.test(r)?"usbc":"";
  if(f=="airpods")return/^(1|2|3|pro1)$/.test(r)?"lightning":/^(4|pro3)$/.test(r)?"usbc":"";
  return f=="other"&&/^pixel/.test(r)?"usbc":""}
/* no round headphone jack: every iPhone from the 7 on, Galaxy S20, Note 10, Z and newer */
const noJack=k=>{const f=famOf(k),r=k.slice(f.length+1),n=+(/\d+/.exec(r)||[0])[0];return f=="iphone"?!/^(5|6)/.test(r):f=="galaxy"?/^z/.test(r)||/^s/.test(r)&&n>=20||/^note/.test(r)&&n>=10:f=="tab"?/^s/.test(r):f=="ipad"&&port(k)=="usbc"};
const PC="(?:usb ?-?c|type ?-?c|\\bc)(?![a-z])",PL="(?:lightning|\\bip\\b|iphone(?= (?:cable|aux)))";
const rx=s=>new RegExp(s),HASC=rx(PC),HASL=rx(PL),HASM=/micro(?: ?-?usb\b| ?&|,)|, micro\b|\bmicro usb/,HASJ=/3\.5 ?mm|\baux\b|\bjack\b/;
const CTOL=rx(PC+"[^a-z]*(?:cable |male )?(?:\\(?c\\)?)? ?to "+PL),LTOC=rx(PL+"[^a-z]*(?:female |male )?to "+PC),MANY=/\b[2-9] ?-? ?in ?-? ?1\b|&| \+ |lightning \/|\/ ?lightning/;
/* the plugs a cable (or the cable of a charger) has, read from its words */
function ends(t){const c=HASC.test(t),l=HASL.test(t),m=HASM.test(t),j=HASJ.test(t),o=[];
  if(c&&l&&!/\d-?in-?1/.test(t)){if(rx(PL+" female to "+PC+" male").test(t))return["usbc"];if(rx(PL+" male to").test(t)||CTOL.test(t)&&!/female/.test(t))return["lightning"];
    if(!MANY.test(t))return[]}   // "USB-C male to Lightning female": which end goes in the phone isn't clear
  if(l)o.push("lightning");if(c)o.push("usbc");if(m)o.push("micro");if(!o.length&&j)o.push("jack");return o.length?o:null}
const AUDIO=/^(Earbuds|Headphones)$/,POWER=/^(Chargers|Wireless chargers|Car chargers|Watch chargers|Power banks)$/;
function plugs1(sub,t){t=clean(t).replace(/[\u2010\u2011\u2012]/g,"-");
  if(sub=="Cables"||sub=="Microphones"||POWER.test(sub)&&/^[^+]*\b(charger|extension) cable\b/.test(t)&&!/(with|built).*cable/.test(t))return ends(t);
  if(POWER.test(sub)){const i=t.search(/built-? ?in|\bwith\b|retractable|telescopic|\bset\b|foldable usb-c plug| \+ (?=type|usb-c to)/);if(i<0)return null;
    const r=t.slice(i);return/cable|usb-c plug|\bc to (c|ip)\b/.test(r)?ends(r):null}
  if(AUDIO.test(sub))return/wireless|bluetooth|\btws\b|air ?pods|buds pro|buds \d|earplugs/.test(t)?null:ends(t);
  return null}
function plugs(p){const F=p._fit||null;if(F&&F.plugs)return F.plugs;let r;
  const vs=p.vars&&p.vars.length?p.vars:[{t:""}];
  if(p.id in PLUG){const w=PLUG[p.id];r=vs.map(()=>w)}
  else{const all=plugs1(p.sub,p.name||""),own=vs.map(v=>/^(Cables|Microphones|Earbuds|Headphones)$/.test(p.sub)?ends(clean(v.t)):null);r=vs.map((v,i)=>own[i]&&own[i].length?own[i]:all)}
  if(F)F.plugs=r;return r}
/* read by hand from the product's own description, where the name doesn't say it. [] = our data doesn't agree with itself: it is left out of these searches until the owner tells us */
const C=["usbc"],L=["lightning"],CL=["lightning","usbc"],CLM=["lightning","usbc","micro"],PC_ONLY=["usb"];
const PLUG={
  /* cables */
  ph15559175209027:CLM,ph10266495516739:CLM,ph7798394912835:CLM,ph7621873500227:CLM,ph7784049082435:CL,ph7538961219651:CL,
  ph7640363139139:[],                       // HOCO UA36D: the description says Lightning iPhones, the specifications a USB-C plug
  ph7374054850627:null,ph15559166853187:null,   // Apple 35W and HOCO AC35: chargers, filed with the cables
  /* built-in cables */
  ph15448028643395:CLM,ph7735367663683:CLM,ph7626731487299:CLM,ph7382669328451:CLM,
  ph7665128702019:CL,ph7809000112195:CL,ph7780452630595:CL,ph7752654716995:CL,ph7685379391555:CL,ph7623809400899:CL,ph7723652153411:CL,ph7644755525699:CL,
  ph7721386836035:C,ph7762305548355:C,ph7846303432771:C,ph7665958584387:C,ph7658138468419:C,ph7646416011331:C,ph7708647587907:C,ph7685339086915:C,ph7520066666563:C,ph7625866903619:L,
  ph7712094158915:[],ph7752653865027:[],ph7551288213571:[],ph7643440971843:[],   // a built-in cable, but no word on its plug
  /* microphones */
  ph7835059421251:CL,ph7817630318659:CL,ph7649641070659:CL,ph7634525519939:CL,ph7585079263299:CL,ph7574964404291:CL,ph7740797354051:C,
  ph7621812420675:[],                       // ACEFAST R3: "USB-C and Lightning outputs" in one line, a USB-C receiver in another
  ph7643423178819:PC_ONLY,ph7837600841795:PC_ONLY,ph7712080724035:PC_ONLY};
/* pens. When the first and the last iPad of each name came out, and what each pen's own description says: the years it works with (no end: later ones too), or ALLT: any touchscreen.
   A pen is shown only if nothing in its description rules out an iPad of that name. A new pen without its line here is shown for iPads only */
const PENW=/^(pens?|pencils?|stylus(?:es)?)$/,PENN=/\b(pens?|pencils?|stylus)\b/,ALLT=[0,9999];
const PADS={5:[2017,2017],6:[2018,2018],7:[2019,2019],8:[2020,2020],9:[2021,2021],10:[2022.8,2022.8],11:[2025,2025],mini4:[2015,2015],mini5:[2019,2019],mini6:[2021,2021],mini7:[2024,2024],minia20:[2026,2026],air2:[2014,2014],air3:[2019,2019],"air10.9":[2020,2022.2],air11:[2024,9999],air13:[2024,9999],"pro9.7":[2016,2016],"pro10.5":[2017,2017],pro11:[2018,9999],"pro12.9":[2015,2022.8],pro13:[2024,9999]};
const PEN={ph15429162860611:ALLT,ph7672522702915:ALLT,ph7643446280259:ALLT,ph7605370323011:ALLT,ph7457542340675:ALLT,ph7406531280963:ALLT,ph7402930274371:ALLT,
  ph7516356214851:[2018,9999],ph7497381249091:[2018,9999],   // "2018+ iPads", "iPad 2018 and later"
  ph7479613456451:[2022.8,9999],                            // "iPad 10 and above": the iPad 10 came out in October 2022
  ph7384289476675:[2018,2021]};                             // "iPad Pro 2018-2021, iPad 2018-2021, iPad mini 5/6, iPad Air 3/4"
function penSuits(p,G){const n=clean(p.name);if(p.sub!="iPad & tablet"||!PENN.test(n)||/\b(case|cover|holder|tips?|nibs?)\b/.test(n))return null;const y=PEN[p.id];
  const ok=y===ALLT||(G.fam=="ipad"&&(!y||G.keys.every(k=>{const a=PADS[k.slice(5)]||[0,9999];return a[0]>=y[0]&&a[1]<=y[1]})));
  return ok?(p.vars&&p.vars.length?p.vars:[0]).map((_,i)=>i):null}
function general(Q){if(!Q||!Q.named)return null;const W=String(Q.rest||"").split(" ").filter(Boolean);if(!W.some(w=>KIND.test(w))||W.some(w=>STRICT.test(w)))return null;
  const ks=Q.keys.length?Q.keys:Q.soft,fam=famOf(ks[0]);if(!/^(iphone|galaxy|tab|ipad|airpods|watch|gwatch|other)$/.test(fam))return null;
  /* "charging cable" is a cable, "car phone holder" is a car holder, "apple" goes with "iPhone" */
  const cable=W.some(w=>/^(cables?|cords?)$/.test(w)),drop=w=>cable&&/^(charg(er|ers|ing|e))$/.test(w)||/^(phones?|mobile|apple)$/.test(w)||fam=="ipad"&&/^(m[1-9]|20\d\d|wifi)$/.test(w);
  const pen=W.some(w=>PENW.test(w));if(pen&&(W.some(w=>/^(holders?|tips?|nibs?)$/.test(w))||!/^(ipad|tab|iphone|galaxy|other)$/.test(fam)))return null;   // a "pen holder" is a case
  const ports=ks.map(port);return{fam,either:Q.either,keys:ks,pen,words:W.filter(w=>!drop(w)),ports:ports.every(Boolean)?uniq(ports):[],jack:!ks.every(noJack)}}
function suits(p,G,F){if(G.pen)return penSuits(p,G);if(!GSUBS.test(p.sub)||APART.test(p.name))return null;F=F||product(p);const n=clean(p.name);if(F.spec||F.device||F.keys.some(k=>!/^airpods/.test(famOf(k))))return null;
  const watch=/\bwatch(es)?\b/.test(n);
  if(G.fam=="watch"||G.fam=="gwatch"){if(!watch||!POWER.test(p.sub)&&p.sub!="Cables")return null;const a=/apple watch/.test(n),s=/(samsung|galaxy) watch/.test(n);return!G.either&&(G.fam=="watch"?s&&!a:a&&!s)?null:(p.vars||[]).map((_,i)=>i)}
  if(watch&&!/phone|in-1|magnetic & apple|flash/.test(n)||G.fam=="airpods"&&!POWER.test(p.sub)&&p.sub!="Cables")return null;
  const all=plugs(p).map((l,i)=>{
    if(!l)return p.sub=="Cables"?-1:i;                                           // a cable that doesn't say its plug is no answer to "which cable"
    if(!l.length)return-1;
    if(!G.ports.length)return l.some(x=>x!="jack")||p.sub!="Cables"?i:-1;
    return l.some(x=>G.ports.includes(x))||G.jack&&p.sub!="Cables"&&l.includes("jack")?i:-1}).filter(i=>i>=0);
  return all.length?all:null}

root.CXFit={read,query,product,name,list,split,FIX,famOf,general,plugs,suits,port,PLUG,PEN};
})(typeof window!="undefined"?window:globalThis);
