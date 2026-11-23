let rendering=false, modal=false, stack=[], session=null, toastTimer;
const style=document.createElement('style'), pageStyle=document.createElement('style');
style.textContent=`
html{font-size:calc(100vw / 750)}body{margin:0;font:16px/1.45 "PingFang SC","Microsoft YaHei",sans-serif}
view,scroll-view,letter-card,cover-photo,picker,checkbox-group{display:block}
.main-swiper{touch-action:pan-y}.sheet__drag,.diy-board__hit,.cover-frame__drag{touch-action:none}
root-portal{display:contents}img{display:block}input,textarea,button,select{font:inherit;color:inherit}
input:not([type=checkbox]):not([type=range]),textarea{border:0;outline:0;background:transparent;min-width:0}textarea{resize:none}
button,[role=button],[role=tab],[tabindex]{cursor:pointer}button:focus-visible,[tabindex]:focus-visible{outline:2px solid #38749a;outline-offset:-2px}
picker{position:relative}.native-picker{position:absolute;inset:0;width:100%;height:100%;opacity:0;cursor:pointer}.native-picker::-webkit-calendar-picker-indicator{position:absolute;inset:0;width:100%;height:100%;cursor:pointer}scroll-view{scrollbar-width:none;overscroll-behavior:contain}
#toast{position:fixed;z-index:9999;bottom:13%;left:50%;transform:translateX(-50%);padding:9px 15px;color:white;background:#352f29ef;border-radius:9px;max-width:90%;width:max-content;font:14px/1.5 sans-serif;pointer-events:none}#toast:empty{display:none}
dialog{color:#3d312b;background:#fffcf4;border:1px solid #b5a992;border-radius:14px;padding:18px;width:min(88%,350px);box-shadow:0 12px 40px #0003;font:14px/1.55 sans-serif}
dialog h3{margin:0 0 10px;font-family:Georgia,"Songti SC",serif}dialog p{white-space:pre-wrap}
dialog::backdrop{background:#312b255e}dialog .choices{display:flex;flex-wrap:wrap;gap:8px;margin-top:12px}dialog button{padding:6px 12px;background:#efe7d8;border:1px solid #d4c5ad;border-radius:8px}
dialog input{width:100%;padding:8px;border:1px solid #bbb!important}dialog img{width:100%;max-height:65vh;object-fit:contain}
.demo-back{border:0;background:var(--bg);color:var(--ink);padding:5px 12px;font-size:14px;display:flex;align-items:center;gap:5px}
.demo-back img{width:16px;height:16px}
`+bundle.styles.app+bundle.styles['letter-card']+bundle.styles['cover-photo'];
document.head.append(style,pageStyle);
function toast(title) {
  const output=document.getElementById('toast');output.textContent=title || '';clearTimeout(toastTimer);
  toastTimer=setTimeout(()=>output.textContent='',1900);
}
function dialog(title,content,labels,editable=false,placeholder='') {
  return new Promise(resolve=>{
    const d=document.createElement('dialog'), h=document.createElement('h3');
    h.textContent=title;d.append(h);
    if(typeof content==='string' && content){const p=document.createElement('p');p.textContent=content;d.append(p);}
    else if(content instanceof Node)d.append(content);
    const input=editable?document.createElement('input'):null;
    if(input){input.placeholder=placeholder;d.append(input);}
    const actions=document.createElement('div');actions.className='choices';d.append(actions);
    let choice=-1;
    labels.forEach((name,i)=>{const b=document.createElement('button');b.textContent=name;b.onclick=()=>{choice=i;d.close();};actions.append(b);});
    d.onclose=()=>{d.remove();resolve({choice,content:input?.value || ''});};
    d.onclick=e=>{if(e.target===d && (e.offsetX<0 || e.offsetY<0 || e.offsetX>d.clientWidth || e.offsetY>d.clientHeight))d.close();};
    document.body.append(d);d.showModal();
  });
}
async function chooseMedia(opts) {
  const input=document.createElement('input');input.type='file';input.accept='image/*';input.multiple=opts.count>1;
  try {
    const files=await new Promise((resolve,reject)=>{
      input.onchange=()=>resolve([...input.files].slice(0,opts.count || 1));
      input.oncancel=()=>reject({errMsg:'chooseMedia:fail cancel'});input.click();
    });
    const tempFiles=await Promise.all(files.map(file=>new Promise((resolve,reject)=>{
      const reader=new FileReader();reader.onerror=reject;
      reader.onload=()=>resolve({tempFilePath:reader.result,size:file.size,fileType:'image'});reader.readAsDataURL(file);
    })));
    const res={tempFiles};opts.success?.(res);return res;
  } catch(error) {if(opts.fail)opts.fail(error);else throw error;}
}
function canvasImage() {
  const img=new Image();
  const descriptor=Object.getOwnPropertyDescriptor(HTMLImageElement.prototype,'src');
  Object.defineProperty(img,'src',{get(){return descriptor.get.call(img)},set(src){descriptor.set.call(img,assets(src))}});
  return img;
}
function previewImage({urls,current}) {
  const img=new Image();let i=Math.max(0,urls.indexOf(current));
  async function show(){
    img.src=assets(urls[i]);img.alt='照片';
    const labels=urls.length>1?['上一张','下一张','关闭']:['关闭'];
    const {choice}=await dialog((i+1)+' / '+urls.length,img,labels);
    if(urls.length>1 && (choice===0 || choice===1)){i=(i+(choice?1:-1)+urls.length)%urls.length;show();}
  }
  show();
}
const info=()=>({windowWidth:innerWidth,windowHeight:innerHeight,pixelRatio:Math.min(devicePixelRatio,2),platform:'web'});
window.wx={
  getStorageSync:demo.read,setStorageSync:demo.write,removeStorageSync:demo.remove,
  navigateTo:({url})=>navigate(url),redirectTo:({url})=>navigate(url,false),reLaunch:({url})=>{stack=[];navigate(url,false);},navigateBack:()=>back(),
  nextTick:cb=>requestAnimationFrame(cb),getWindowInfo:info,getSystemInfoSync:info,getAppBaseInfo:info,
  setNavigationBarTitle(){},setNavigationBarColor(){},hideKeyboard(){document.activeElement?.blur();},
  vibrateShort(){},stopPullDownRefresh(){},showToast:({title})=>toast(title==='已保存到相册'?'已导出 PNG':title),showLoading(){},hideLoading(){},
  showModal:async o=>{const labels=o.showCancel===false?[o.confirmText || '确定']:[o.cancelText || '取消',o.confirmText || '确定'];
    const r=await dialog(o.title,o.content,labels,o.editable,o.placeholderText);const confirm=r.choice===labels.length-1;
    const result={confirm,cancel:!confirm,content:r.content};o.success?.(result);return result;},
  showActionSheet:async o=>{const r=await dialog('',null,[...o.itemList,'取消']);if(r.choice>=0 && r.choice<o.itemList.length)o.success?.({tapIndex:r.choice});else o.fail?.({errMsg:'cancel'});},
  chooseMedia,previewImage,createSelectorQuery:()=>query(),
  getFileSystemManager:()=>({saveFile:o=>o.success({savedFilePath:o.tempFilePath}),removeSavedFile:o=>o.success?.({})}),
  canvasToTempFilePath:o=>{try{o.success({tempFilePath:o.canvas.toDataURL('image/png')});}catch(e){o.fail(e);}},
  saveImageToPhotosAlbum:o=>{const link=document.createElement('a');link.download='With-ME.png';link.href=o.filePath;link.click();o.success?.({});},
  setClipboardData:async o=>{try{await navigator.clipboard.writeText(o.data);toast('已复制');o.success?.({});}catch{await dialog('匹配码',o.data,['关闭']);}}
};
const store=load('utils/store.js'), theme=load('utils/theme.js'), time=load('utils/time.js');
store.setLocalBypass(true);
const localSession=store.ensureSession;
store.ensureSession=async()=>page?.name==='pair' || session ? {
  cloudReady:true,paired:!!session,partnerJoined:!!session?.partnerJoined,inviteCode:session?.code || '',coupleId:session?'demo':'',profile:await store.loadProfile()
} : {...await localSession(),cloudError:'本地演示'};
store.createSpace=async()=>{session={code:'WM'+Math.random().toString(36).slice(2,6).toUpperCase()};return store.ensureSession();};
store.joinSpace=async code=>{
  if(code!=='WITHME' && code!==session?.code)throw Error('演示匹配码为 WITHME');
  session={code,partnerJoined:true};return store.ensureSession();
};
store.regenerateCode=async()=>{await store.createSpace();return session.code;};
store.getCoupleId=()=>session?'demo':'';
store.leaveSpace=async()=>{session=null;store.clearSpaceEntered('demo');};
window.getCurrentPages=()=>[...stack,page].filter(Boolean);
function paintTheme() {
  const profile=demo.read('couple_local_state').profile;
  app.globalData.profile={...(app.globalData.profile || {}),...profile};
  const t=theme.applyFromProfile(profile);
  return {...t,conceptLayout:theme.hasConceptLayout(t.skinKey)};
}
function schedule(){if(!queue)queue=requestAnimationFrame(()=>{queue=0;render();});}
function render() {
  if(!page)return;
  rendering=true;childKeys=new Set();
  try {
    const d=page.data, isTab=!!page.tab;
    let nodes=renderNodes(bundle.trees[page.name],d,page,page.name);
    appNode.className='';appNode.style.cssText=d.themeStyle || '';
    if(isTab) {
      const now=new Date(), prof=app.globalData.profile;
      const shell={...d,coverNames:prof.momoName+' & '+prof.taName,
        coverDate:d.skinKey==='press'?time.formatDate(now).replace(/-/g,'.')+'　'+time.weekdayText(now):time.monthDayText(time.formatDate(now))+' · '+time.weekdayText(now),
        activeTab:bundle.tabs.indexOf(page.tab),tabs:bundle.tabs.map((key,i)=>({key,text:['首页','日子','时光','相册','课表'][i]})),tabBarHidden:modal};
      appNode.className='main-shell app-skin skin-'+d.skinKey+' tone-'+d.myTint+(d.conceptLayout?' concept-phone '+(d.skinKey==='press'?'press-paper':d.skinKey):'');
      nodes=[...renderNodes(bundle.trees['concept-header'],shell,page,'concept-header'),
        {tag:'view',attrs:{class:'main-swiper'},inside:nodes},...renderNodes(bundle.trees.tabbar,shell,page,'tabbar')];
    } else if(!d.conceptLayout) {
      nodes.unshift({tag:'button',attrs:{class:'demo-back','aria-label':'返回'},inside:[{tag:'img',attrs:{src:assets('/images/ic/chevron-left-ink.png'),alt:''},inside:[]},'返回'],owner:page,events:{tap:{method:'demoBack'}},dataset:{}});
    }
    patchTree(appNode,nodes);
    for(const key of children.keys())if(!childKeys.has(key))children.delete(key);
  } finally {rendering=false;}
}
function destroy() {
  if(!page)return;
  page.disposed=true;page.onHide?.();page.onUnload?.();page.cfg.lifetimes?.detached?.call(page);
  children.clear();modal=false;appNode.replaceChildren();
  toast('');
  document.querySelectorAll('dialog[open]').forEach(d=>d.close());
}
function enter(name, args={}, route=name) {
  destroy();
  const tab=bundle.tabs.includes(name)?name:null;
  const id=tab?'tab-'+name:name;
  page=instance(id,{...paintTheme(),active:true});
  page.tab=tab;page.args=args;page.route=route;
  page.demoBack=back;page.demoTab=e=>{
    const next=bundle.tabs[Number(e.currentTarget.dataset.index)];
    if(page.tab===next){document.querySelector('.tab-scroll')?.scrollTo({top:0,behavior:'smooth'});return;}
    go(next);
  };
  page.triggerEvent=(event,data)=>{
    if(event==='switchtab')go(bundle.tabs[data.index]);
    if(event==='modalchange'){modal=data.open;schedule();}
    if(event==='profilechange'){Object.assign(page.data,paintTheme());schedule();}
  };
  pageStyle.textContent=(tab?bundle.styles.main:'')+bundle.styles[id];
  document.body.style.overflow=tab?'hidden':'';
  window.scrollTo(0,0);
  if(tab)page.cfg.lifetimes.attached.call(page);
  else {
    // 相册页自己解码名称。保留一次编码，用户取名时可正常使用 % 和 &。
    const options=name==='album-detail' ? {...args,id:encodeURIComponent(args.id || ''),name:encodeURIComponent(args.name || '')} : args;
    page.onLoad?.(options);
    page.onShow?.();
  }
  if(route==='footprints')page.setData({footprintView:true});
  if(name==='pair' && !session)page.setData({joinCode:'WITHME'});
  demo.routed(route);schedule();
}
function navigate(url,push=true) {
  const parsed=new URL(url,'https://local.invalid'),name=parsed.pathname.split('/').pop(),args=Object.fromEntries(parsed.searchParams);
  if(push && page)stack.push({name:page.tab || page.name,args:page.args,route:page.tab==='timeline' && page.data.footprintView?'footprints':page.route});
  if(name==='main'){stack=[];enter(bundle.tabs[Number(args.tab) || 0]);}
  else enter(name,args,name==='letter' && args.mode==='compose'?(args.kind==='footprint'?'trip':'compose'):name);
}
function back() {
  const prev=stack.pop();if(prev)enter(prev.name,prev.args,prev.route);else go(page?.name==='letter'?'timeline':'home');
}
function go(route) {
  stack=[];
  const local=demo.read('couple_local_state');
  if(bundle.tabs.includes(route)){enter(route);return;}
  if(route==='footprints'){enter('timeline',{},route);return;}
  let name=route,args={},origin='home';
  if(['compose','trip','letter'].includes(route)) {
    name='letter';origin='timeline';
    const entry=local.timeline.find(i=>i.kind!=='footprint' && i.visibility!=='self') || local.timeline[0];
    args=route==='letter' && entry?{id:entry._id}:{mode:'compose',kind:route==='trip'?'footprint':''};
  } else if(route==='album-detail') {
    const album=local.album[0];args={id:album?._id || '__unfiled__',name:album?.name || '未分类'};origin='album';
  } else if(route==='status-history')origin='mine';
  stack.push({name:origin,args:{},route:route==='trip'?'footprints':origin});
  if(route==='pair'){session=null;store.clearSpaceEntered('demo');}
  enter(name,args,route);
}
function appearance() {
  if(!page)return;
  const t=paintTheme();page.setData(t);
  if(page.name==='mine')page.refresh();
  if(page.name==='pair')page.setData({pairArt:bundle.skins.find(s=>s.key===card.skin).art});
}
card.api={go,appearance,refresh:()=>{if(page?.tab && !modal)page.refresh?.();else if(page?.name==='message')page.refresh(true);}};
go('home');
