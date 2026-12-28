const ICON={search:'<circle cx="11" cy="11" r="6.5"/><path d="m16 16 5 5"/>',plus:'<path d="M12 4v16M4 12h16"/>',filter:'<path d="M4 7h16M7 12h10M10 17h4"/>',x:'<path d="m6 6 12 12M18 6 6 18"/>',check:'<path d="m5 12 5 5 9-10"/>',right:'<path d="m9 5 7 7-7 7"/>',left:'<path d="m15 5-7 7 7 7"/>',
closet:'<path d="M12 9V7.6a2.3 2.3 0 1 0-2.3-2.3M12 9 3 15.6c-.9.7-.4 2.4.8 2.4h16.4c1.2 0 1.7-1.7.8-2.4z"/>',outfits:'<path d="M8 4 3 7l2 4 2-1v10h10V10l2 1 2-4-5-3c-1 2-7 2-8 0z"/>',trips:'<rect x="4" y="8" width="16" height="12" rx="2"/><path d="M9 8V5a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v3M9 12v4M15 12v4"/>',stack:'<rect x="4" y="8" width="12" height="12" rx="2"/><path d="M8 4h10a2 2 0 0 1 2 2v10"/>'};
const icon=n=>`<svg class="i" viewBox="0 0 24 24" aria-hidden="true">${ICON[n]}</svg>`;
const CATS=['Tops','Layers','Bottoms','Shoes'];
const SW={White:'#fff',Black:'#111',Navy:'#25304a',Blue:'#5b83b5',Gray:'#8f9193',Green:'#6a6f4c',Brown:'#7a5230',Tan:'#c0a37a'};
const I=[['whitetee','White T-shirt','Tops','White','M',2],['camelcoat','Camel coat','Layers','Tan','M',3],['bluejeans','Straight jeans','Bottoms','Blue','32',2],['stripetee','Striped long sleeve','Tops','White','M',1],['sneakers','White sneakers','Shoes','White','10',2],['blackblazer','Black blazer','Layers','Black','40R',2],['oxford','Oxford shirt','Tops','Blue','M',1],['chinos','Chinos','Bottoms','Tan','',1],['navycrew','Navy sweater','Tops','Navy','M',2],['boots','Chelsea boots','Shoes','Brown','10',3],['overshirt','Overshirt','Layers','Green','M',2],['blacktrousers','Black trousers','Bottoms','Black','32',1],['grayhoodie','Hoodie','Tops','','L',1],['loafers','Loafers','Shoes','Black','10',2],['blacktee','Black T-shirt','Tops','Black','M',1],['grayshorts','Gray shorts','Bottoms','Gray','',1]]
 .map(([id,name,cat,color,size,photos])=>({id,name,cat,color,size,photos}));
const params=new URLSearchParams(location.search);
const S={look:+params.get('look')||1,dark:params.has('dark')?params.get('dark')==='1':matchMedia('(prefers-color-scheme:dark)').matches,cat:'All',q:'',searching:false,colors:[],missing:false,picking:false,picked:[],cols:3};
const $=s=>document.querySelector(s);
const missing=i=>!i.color||!i.size;
const match=(i,o={})=>{const f={...S,...o};const q=f.q.trim().toLowerCase();
 return (f.cat==='All'||i.cat===f.cat)&&(!f.colors.length||f.colors.includes(i.color))&&(!f.missing||missing(i))&&(!q||q.split(/\s+/).every(w=>`${i.name} ${i.cat} ${i.color} ${i.size}`.toLowerCase().includes(w)))};
const shown=o=>I.filter(i=>match(i,o));
const count=n=>`${n} ${n===1?'item':'items'}`;
const filters=()=>S.colors.length+(S.missing?1:0);

function card(i,lead){const on=S.picked.includes(i.id);const line=[i.color,i.size].filter(Boolean).join(', ');
 return `<button class="item${lead?' lead':''}" data-item="${i.id}" ${S.picking?`aria-pressed="${on}"`:''}><span class="pic"><img src="img/${i.id}.webp" alt="" draggable="false">${S.picking?`<span class="tick">${icon('check')}</span>`:''}${i.photos>1?`<span class="photos">${icon('stack')}${i.photos}<span hidden> photos</span></span>`:''}</span><span class="cap"><b>${i.name}</b>${line?`<span>${line}</span>`:''}</span></button>`}
const search=()=>`<label class="search">${icon('search')}<input id="q" type="search" enterkeyhint="search" autocomplete="off" aria-label="Search your closet" placeholder="Search your closet" value="${S.q.replace(/"/g,'&quot;')}">${S.q||(S.look===1)?`<button class="icon" data-do="clear" aria-label="Clear search">${icon('x')}</button>`:''}</label>`;
const chips=()=>filters()?`<div class="chips" aria-label="Filters in use">${S.colors.map(c=>`<button class="chip" data-color="${c}" aria-label="Remove ${c} filter">${c}${icon('x')}</button>`).join('')}${S.missing?`<button class="chip" data-do="missing" aria-label="Remove missing details filter">Missing details${icon('x')}</button>`:''}<button class="text" data-do="reset">Clear all</button></div>`:'';
const cats=(cls='')=>`<div class="cats" role="group" aria-label="Type">${['All',...CATS].map(c=>`<button class="${cls}${S.cat===c&&cls?' on':''}" data-cat="${c}" aria-pressed="${S.cat===c}">${c}</button>`).join('')}</div>`;
const empty=()=>`<div class="empty"><p>Nothing in your closet matches.</p><button data-do="reset">Show everything</button></div>`;
const pickBtn=()=>`<button class="text" data-do="pick">${S.picking?'Cancel':'Select'}</button>`;
const addBtn=()=>S.picking?'':`<button class="icon" data-do="add" aria-label="Add photos">${icon('plus')}</button>`;
const filterBtn=()=>`<button class="icon" data-do="filter" aria-label="Filter${filters()?`, ${filters()} on`:''}">${icon('filter')}</button>`;

const LOOK={
1(){const l=shown();return `<div class="top"><span class="gap"></span>${pickBtn()}<button class="icon" data-do="search" aria-label="Search">${icon('search')}</button>${filterBtn()}${addBtn()}</div>
 <h1><span>${S.cat==='All'?'Closet':S.cat}</span><small aria-label="${count(l.length)}">${l.length}</small></h1>${S.searching?search():''}${cats()}${chips()}${l.length?`<div class="grid">${l.map((i,n)=>card(i,n===0&&(l.length%2===1||l.length>4))).join('')}</div>`:empty()}`},
2(){const l=shown();return `<div class="top"><h1>Closet</h1><span class="gap"></span>${pickBtn()}${addBtn()}</div>
 <div class="bar">${search()}<button data-do="filter" class="${filters()?'on':''}">${icon('filter')}Filter${filters()?` ${filters()}`:''}</button></div>${cats()}${chips()}
 <div class="meta"><p>${count(l.length)}</p><div class="size" role="group" aria-label="Items per row">${[2,3,4].map(n=>`<button data-cols="${n}" aria-pressed="${S.cols===n}" aria-label="${n} per row">${n}</button>`).join('')}</div></div>
 ${l.length?CATS.map(c=>[c,l.filter(i=>i.cat===c)]).filter(([,x])=>x.length).map(([c,x])=>`<section><h2 class="sec">${c}<span>${x.length}</span></h2><div class="grid cols${S.cols}" style="--cols:${S.cols}">${x.map(i=>card(i)).join('')}</div></section>`).join(''):empty()}`},
3(){const l=shown();const one=S.cat!=='All';return `<div class="top">${one?`<button class="icon" style="margin-left:-14px" data-cat="All" aria-label="Back to all types">${icon('left')}</button>`:''}<h1>Closet</h1><span class="gap"></span>${pickBtn()}${filterBtn()}${addBtn()}</div>${search()}${chips()}
 ${l.length?CATS.map(c=>[c,l.filter(i=>i.cat===c)]).filter(([,x])=>x.length).map(([c,x])=>`<section class="paper g-${c.toLowerCase()}"><header><h2>${c}<small>${x.length}</small></h2>${one?'':`<button class="text" data-cat="${c}" aria-label="See all ${c}">See all${icon('right')}</button>`}</header><div class="${one||S.picking?'grid':'rail'}">${x.map(i=>card(i)).join('')}</div></section>`).join(''):empty()}`}};

function render(){
 document.body.className=`look${S.look}${S.dark?' dark':''}`;
 $('#compare').innerHTML=[1,2,3].map(n=>`<button data-look="${n}" aria-pressed="${S.look===n}">Look ${n}</button>`).join('')+`<button data-do="dark">${S.dark?'Light':'Dark'} mode</button>`;
 const q=document.activeElement?.id==='q';const rails=[...document.querySelectorAll('.rail')].map(r=>r.scrollLeft);const cx=$('.cats')?.scrollLeft;
 $('#app').innerHTML=LOOK[S.look]();
 document.querySelectorAll('.rail').forEach((r,i)=>r.scrollLeft=rails[i]||0);if($('.cats')&&cx)$('.cats').scrollLeft=cx;
 if(q){const e=$('#q');if(e){e.focus();e.setSelectionRange(S.q.length,S.q.length)}}
 $('#tabs').hidden=S.picking;$('#tabs').innerHTML=[['closet','Closet'],['outfits','Outfits'],['trips','Trips']].map(([i,t],n)=>`<button data-tab="${t}" ${n?'':'aria-current="page"'}>${icon(i)}${t}</button>`).join('');
 const n=S.picked.length;$('#actions').hidden=!S.picking;
 $('#actions').innerHTML=`<button class="danger" data-do="mock" ${n?'':'disabled'}>Delete</button><button data-do="mock" ${n?'':'disabled'}>Edit</button><button class="main" data-do="mock" ${n>1?'':'disabled'}>Same item${n?` (${n})`:''}</button>`;
 const u=new URL(location);u.searchParams.set('look',S.look);u.searchParams.set('dark',S.dark?1:0);history.replaceState(null,'',u);
}
let t;function toast(m){const e=$('#toast');e.textContent=m;e.classList.add('show');clearTimeout(t);t=setTimeout(()=>e.classList.remove('show'),2200)}
const head=x=>`<div class="sheet-top"><h2 id="sheet-title">${x}</h2><button class="icon" data-do="close" aria-label="Close">${icon('x')}</button></div>`;
function filterSheet(){const opt=(label,on,data,n,sw='')=>`<button class="opt" ${n||on?'':'disabled'} aria-pressed="${on}" ${data}>${sw}${label} <small>${n}</small></button>`;
 $('#sheet').innerHTML=`${head('Filter')}<div class="sheet-body"><h3>Color</h3><div class="opts">${Object.keys(SW).map(c=>opt(c,S.colors.includes(c),`data-color="${c}"`,shown({colors:[c]}).length,`<span class="sw" style="background:${SW[c]}"></span>`)).join('')}</div><h3>Details</h3><div class="opts">${opt('Missing details',S.missing,'data-do="missing"',shown({missing:true}).length)}</div></div><div class="sheet-foot"><button data-do="reset">Clear all</button><button class="main" data-do="close">Show ${count(shown().length)}</button></div>`}
function open(html,cls=''){const d=$('#sheet');d.className=cls;if(html)d.innerHTML=html;if(!d.open)d.showModal();d.scrollTop=0}
let kind='';
document.addEventListener('click',e=>{
 if(e.target===$('#sheet')){$('#sheet').close();return}
 const b=e.target.closest('button');if(!b)return;const d=b.dataset;
 if(d.look){S.look=+d.look;S.picking=false;S.picked=[];S.searching=false;scrollTo(0,0)}
 else if(d.cat){S.cat=d.cat;const y=scrollY;render();scrollTo(0,S.look===3?0:Math.min(y,$('.cats')?.offsetTop??0));return}
 else if(d.cols)S.cols=+d.cols;
 else if(d.color)S.colors=S.colors.includes(d.color)?S.colors.filter(c=>c!==d.color):[...S.colors,d.color];
 else if(d.tab){if(d.tab!=='Closet')toast(`${d.tab} comes in a later step`);return}
 else if(d.item){if(S.picking)S.picked=S.picked.includes(d.item)?S.picked.filter(x=>x!==d.item):[...S.picked,d.item];
  else{const i=I.find(x=>x.id===d.item);kind='item';const row=(k,v)=>`<dt>${k}</dt><dd${v?'':' class="none"'}>${v||'Not added'}</dd>`;
   open(`<div class="g-${i.cat.toLowerCase()}">${head('')}<span class="pic"><img src="img/${i.id}.webp" alt=""></span><div class="sheet-body"><h2 class="name">${i.name}</h2><dl>${row('Type',i.cat)}${row('Color',i.color)}${row('Size',i.size)}${row('Brand','')}${row('Photos',String(i.photos))}</dl></div></div>`,'detail');return}}
 else switch(d.do){
  case'dark':S.dark=!S.dark;break;case'pick':S.picking=!S.picking;S.picked=[];break;
  case'search':S.searching=!S.searching;if(!S.searching)S.q='';render();$('#q')?.focus();return;
  case'clear':S.q='';if(S.look===1)S.searching=false;break;
  case'missing':S.missing=!S.missing;break;case'reset':S.colors=[];S.missing=false;S.q='';if(!$('#sheet').open)S.cat='All';break;
  case'filter':kind='filter';filterSheet();open();return;case'close':$('#sheet').close();return;
  case'add':toast('This is where you add photos');return;case'mock':toast('Just a preview, nothing changes');return;default:return}
 render();if($('#sheet').open&&kind==='filter')filterSheet();
});
document.addEventListener('input',e=>{if(e.target.id==='q'){S.q=e.target.value;render()}});
render();
