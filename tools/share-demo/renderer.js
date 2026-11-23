const { bundle, card } = demo;
const appNode = document.getElementById('app');
const assets = src => bundle.images[src] || (/^(data:image\/|blob:)/.test(src) ? src : '');
const clone = value => value === undefined ? undefined : JSON.parse(JSON.stringify(value));
const camel = key => key.replace(/-([a-z])/g, (_, c) => c.toUpperCase());
const configs = {}, cache = {}, expressions = new Map();
const scopes = new WeakMap();
const app = { globalData: {} };
let registering = '', page = null, queue = 0, children = new Map(), childKeys = new Set();
window.Page = window.Component = cfg => { configs[registering] = cfg; };
window.Behavior = cfg => cfg;
window.getApp = () => app;
function load(file) {
  if (cache[file]) return cache[file].exports;
  const m = cache[file] = {exports:{}};
  const resolve = relative => {
    const path = new URL(relative,'https://local.invalid/' + file).pathname.slice(1);
    return load(path);
  };
  new Function('require','module','exports',bundle.modules[file])(resolve,m,m.exports);
  return m.exports;
}
function config(name) {
  if (!configs[name]) {
    registering = name;
    const prefix = name.startsWith('tab-') || ['letter-card','cover-photo'].includes(name) ? 'components' : 'pages';
    load(prefix + '/' + name + '/' + name + '.js');
  }
  return configs[name];
}
function query(scope) {
  let selector, many, callback, fields;
  const q = {
    in() { return q; }, select(s) { selector=s;many=false;return q; }, selectAll(s) {selector=s;many=true;return q;},
    boundingClientRect(cb) {callback=cb;return q;}, fields(opts, cb) {fields=opts;callback=cb;return q;},
    exec(cb) {
      requestAnimationFrame(() => {
        const nodes = Array.from((scope?.host || document).querySelectorAll(selector));
        const results = nodes.map(el => Object.assign(el.getBoundingClientRect().toJSON(),
          {dataset:el._dataset || {},node:fields?.node ? el : undefined}));
        const result = many ? results : results[0] || null;
        callback?.(result); cb?.([result]);
      });
    }
  };
  return q;
}
function instance(name, props={}) {
  const cfg = config(name), layers = [...(cfg.behaviors || []),cfg];
  const inst = {name, data:{}, cfg, props:{}, createSelectorQuery(){return query(this);},
    selectComponent(selector){return [...children.values()].find(c => c.host?.matches(selector));},
    setData(patch, cb) {
      for (const [key,value] of Object.entries(patch)) {
        const parts = key.replace(/\[(\d+)\]/g,'.$1').split('.');
        let obj = this.data;
        for (const part of parts.slice(0,-1)) obj = obj[part] ??= {};
        obj[parts.at(-1)] = value;
      }
      observe(this,Object.keys(patch));
      if (!this.disposed && !rendering) schedule();
      if (cb) cb.call(this);
    }
  };
  for (const layer of layers) {
    Object.assign(inst,layer.methods || {});
    if (!layer.methods) Object.assign(inst,layer);
    Object.assign(inst.props,layer.properties || {});
  }
  inst.data = Object.assign({}, ...layers.map(l => clone(l.data || {})));
  for (const [key,prop] of Object.entries(inst.props)) inst.data[key] = clone(prop.value);
  Object.assign(inst.data,props);
  observe(inst,Object.keys(inst.props));
  return inst;
}
function observe(inst, keys) {
  for (const [names, fn] of Object.entries(inst.cfg.observers || {})) {
    const list = names.split(',').map(s=>s.trim());
    if (list.some(n=>keys.includes(n))) fn.apply(inst,list.map(n=>inst.data[n]));
  }
}
function evaluate(code, ctx) {
  if (!expressions.has(code)) expressions.set(code,new Function('ctx','with(ctx){return ('+code+')}'));
  if (!scopes.has(ctx)) scopes.set(ctx,new Proxy(ctx,{
    has:()=>true,
    get:(target,key)=>key===Symbol.unscopables ? undefined : target[key]
  }));
  try { return expressions.get(code)(scopes.get(ctx)); } catch { return undefined; }
}
function value(raw, ctx) {
  if (typeof raw !== 'string' || !raw.includes('{{')) return raw;
  const whole = /^\{\{((?:(?!\}\})[\s\S])*)\}\}$/.exec(raw);
  if (whole) return evaluate(whole[1],ctx);
  return raw.replace(/\{\{([\s\S]*?)\}\}/g,(_,expr)=>evaluate(expr,ctx) ?? '');
}
const templates = {};
for (const [name,tree] of Object.entries(bundle.trees)) {
  templates[name] = {};
  function collect(nodes) {
    for (const n of nodes) {
      if (n.tag==='template' && n.attrs.name) templates[name][n.attrs.name]=n.children;
      if (n.children) collect(n.children);
    }
  }
  collect(tree);
}
function renderNodes(nodes, ctx, owner, group, path='') {
  const out = [];
  let matched=false;
  for (const [i,n] of nodes.entries()) {
    if (n.type==='text') {out.push(String(value(n.text,ctx) ?? ''));continue;}
    const a=n.attrs;
    if (n.tag==='wxs' || n.tag==='template' && a.name) continue;
    if ('wx:if' in a) {matched=!!value(a['wx:if'],ctx);if(!matched)continue;}
    else if ('wx:elif' in a) {if(matched)continue;matched=!!value(a['wx:elif'],ctx);if(!matched)continue;}
    else if ('wx:else' in a && matched) continue;
    const pos=path+'/'+i;
    if ('wx:for' in a) {
      const list=value(a['wx:for'],ctx) || [];
      Array.from(list).forEach((item,index)=>{
        const sub=Object.assign(Object.create(ctx),{[a['wx:for-item'] || 'item']:item,[a['wx:for-index'] || 'index']:index});
        out.push(...renderOne(n,sub,owner,group,pos+':'+index));
      });
    } else out.push(...renderOne(n,ctx,owner,group,pos));
  }
  return out;
}
function renderOne(n, ctx, owner, group, pos) {
  let tag=n.tag;
  if (tag==='template') {
    const raw=String(n.attrs.data || '{{}}').slice(2,-2);
    const sub=Object.assign(Object.create(ctx),evaluate('({'+raw+'})',ctx));
    return renderNodes(templates[group][n.attrs.is] || [],sub,owner,group,pos);
  }
  if (tag==='block') return renderNodes(n.children,ctx,owner,group,pos);
  const attrs={},events={},dataset={};
  for (const [k,v] of Object.entries(n.attrs)) {
    if (k.startsWith('wx:') || k.startsWith('change:')) continue;
    const val = v === '{{tabAnim.onTapTab}}' ? 'demoTab' : value(v,ctx);
    const ev=/^(bind|catch):?(\w+)$/.exec(k);
    if (ev) { if (val) events[ev[2]]={method:val,stop:ev[1]==='catch'}; }
    else if (k.startsWith('data-')) dataset[camel(k.slice(5))]=val;
    else attrs[k]=val;
  }
  let inside;
  if (tag==='letter-card' || tag==='cover-photo') {
    const props={};
    for (const [key,val] of Object.entries(attrs)) if (camel(key) in config(tag).properties) props[camel(key)]=val;
    const id=tag+pos;
    childKeys.add(id);
    let child=children.get(id);
    if (!child) {child=instance(tag,props);children.set(id,child);}
    else {
      const changed=Object.keys(props).filter(k=>props[k]!==child.data[k]);
      Object.assign(child.data,props); observe(child,changed);
    }
    child.triggerEvent=(event,detail)=>{if(events[event]) owner[events[event].method]?.({detail,currentTarget:{dataset}});};
    inside=renderNodes(bundle.trees[tag],child.data,child,tag,pos);
    return [{tag,attrs:{class:attrs.class,id:attrs.id},inside,owner,events:{},dataset,child}];
  }
  inside=renderNodes(n.children,ctx,owner,group,pos);
  if (tag==='image') {
    tag='img';attrs.src=assets(attrs.src);attrs.alt=attrs['aria-label'] || '';
    attrs.style=(attrs.style || '')+';object-fit:'+({aspectFit:'contain',scaleToFill:'fill',widthFix:'contain'}[attrs.mode] || 'cover');
  }
  if (tag==='picker') {
    const selector=attrs.mode==='selector';
    const inputAttrs={class:'native-picker','aria-label':attrs['aria-label'] || (selector?'选择':attrs.mode==='date'?'日期':'时间'),value:attrs.value};
    if (!selector) Object.assign(inputAttrs,{type:attrs.mode,min:attrs.start,max:attrs.end});
    const options=selector ? attrs.range.map((s,i)=>({tag:'option',attrs:{value:i},inside:[String(s)]})) : [];
    inside.push({tag:selector?'select':'input',attrs:inputAttrs,inside:options,owner,events:{},dataset:{}});
  }
  if (tag==='checkbox' || tag==='slider') {attrs.type=tag==='slider'?'range':'checkbox';tag='input';}
  if (events.tap || events.longpress) { attrs.role=attrs['aria-role'] || attrs.role || 'button'; if(!['button','input','textarea'].includes(tag)) attrs.tabindex=0; }
  if (tag==='scroll-view') attrs.style=(attrs.style || '')+(attrs['scroll-y']?';overflow-y:auto':'')+(attrs['scroll-x']?';overflow-x:auto':'');
  return [{tag,attrs,inside,owner,events,dataset}];
}
const attributePattern=/^(class|id|style|type|role|tabindex|alt|src|min|max|step|maxlength|placeholder|hidden|disabled|checked|aria-[\w-]+)$/;
function patchTree(parent, list) {
  for (let i=0;i<list.length;i++) {
    const v=list[i]; let el=parent.childNodes[i];
    if (typeof v==='string') {
      if (el?.nodeType!==3) {const t=document.createTextNode(v);el?el.replaceWith(t):parent.append(t);}
      else if(el.data!==v) el.data=v;
      continue;
    }
    if (el?.localName!==v.tag) {
      const fresh=document.createElement(v.tag);
      if (el) el.replaceWith(fresh); else parent.append(fresh);
      el=fresh;
    }
    const before=el._attrs || {}, a=v.attrs, oldKeys=Object.keys(before);
    for (const key of new Set([...oldKeys,...Object.keys(a)])) {
      if (a[key]===before[key] || !attributePattern.test(key)) continue;
      const val=a[key];
      if (val==null || (val===false && !key.startsWith('aria-'))) el.removeAttribute(key);
      else el.setAttribute(key,key==='style'?String(val).replace(/([\d.]+)rpx/g,'$1rem'):val);
    }
    el._attrs=a;el._owner=v.owner;el._events=v.events;el._dataset=v.dataset || {};
    if (v.child) v.child.host=el;
    if (v.tag==='canvas' && !el.createImage) el.createImage=canvasImage;
    patchTree(el,v.inside || []);
    if (['input','textarea','select','option'].includes(v.tag) && a.value!=null && el.value!==String(a.value) && !el._composing) el.value=a.value;
    if (a.type==='checkbox') el.checked=!!a.checked;
    if (a['scroll-into-view'] && a['scroll-into-view']!==before['scroll-into-view'])
      requestAnimationFrame(()=>{
        const target=document.getElementById(a['scroll-into-view']);
        if(!target || !el.contains(target))return;
        const rect=target.getBoundingClientRect(), box=el.getBoundingClientRect();
        if(a['scroll-x'])el.scrollLeft+=rect.left-box.left;
        if(a['scroll-y'])el.scrollTop+=rect.top-box.top;
      });
    if (a['scroll-top']!=null && before['scroll-top']!==a['scroll-top']) el.scrollTop=a['scroll-top'];
  }
  while(parent.childNodes.length>list.length) parent.lastChild.remove();
}
function dispatch(target,type,detail={},native={}) {
  for (let el=target;el && el!==document;el=el.parentNode) {
    const binding=el._events?.[type];
    if (!binding) continue;
    const ev={type,detail,currentTarget:{dataset:el._dataset,id:el.id},target:{dataset:target._dataset || {}},
      touches:native.touches || [],changedTouches:native.changedTouches || [],timeStamp:performance.now()};
    el._owner[binding.method]?.(ev);
    if (binding.stop) break;
  }
}
let gesture,hold,suppressClick=false;
document.addEventListener('pointerdown',e=>{
  const t=e.target; if(!appNode.contains(t))return;
  suppressClick=false;
  gesture={el:t,x:e.clientX,y:e.clientY,horizontal:t.closest('scroll-view[style*="overflow-x:auto"]')};
  let long=t;while(long && !long._events?.longpress)long=long.parentElement;
  if(long)hold=setTimeout(()=>{suppressClick=true;dispatch(t,'longpress');},550);
  if(e.pointerType==='mouse')dispatch(t,'touchstart',{}, {touches:[e]});
});
document.addEventListener('pointermove',e=>{
  if(!gesture)return;
  if(Math.hypot(e.clientX-gesture.x,e.clientY-gesture.y)>8)clearTimeout(hold);
  if(e.pointerType==='mouse')dispatch(gesture.el,'touchmove',{}, {touches:[e]});
});
document.addEventListener('pointerup',e=>{
  clearTimeout(hold);if(!gesture)return;
  const g=gesture;gesture=null;
  if(e.pointerType==='mouse')dispatch(g.el,'touchend',{}, {changedTouches:[e]});
  const dx=e.clientX-g.x,dy=e.clientY-g.y;
  if(!g.horizontal && !modal && page?.tab && Math.abs(dx)>65 && Math.abs(dx)>2*Math.abs(dy)) {
    const next=bundle.tabs[bundle.tabs.indexOf(page.tab)+(dx<0?1:-1)];
    if(next){suppressClick=true;go(next);}
  }
  const grip=findDataset(g.el,'close');
  if(grip && dy>65 && Math.abs(dx)<dy)grip._owner?.[grip._dataset.close]?.();
});
function findDataset(el,key){while(el && !el._dataset?.[key])el=el.parentElement;return el;}
document.addEventListener('pointercancel',()=>{clearTimeout(hold);gesture=null;});
for(const type of ['touchstart','touchmove','touchend','touchcancel']) document.addEventListener(type,e=>dispatch(e.target,type,{},e),{passive:true});
document.addEventListener('contextmenu',e=>{
  let el=e.target;while(el && !el._events?.longpress)el=el.parentElement;
  if(el){e.preventDefault();clearTimeout(hold);if(!suppressClick)dispatch(el,'longpress');suppressClick=true;}
});
document.addEventListener('click',e=>{
  if(!appNode.contains(e.target))return;
  if(suppressClick){suppressClick=false;e.preventDefault();return;}
  const button=e.target.closest('button');
  if(button?._attrs?.['open-type']==='chooseAvatar') {
    wx.chooseMedia({count:1,success:r=>dispatch(button,'chooseavatar',{avatarUrl:r.tempFiles[0].tempFilePath})});return;
  }
  dispatch(e.target,'tap');
});
document.addEventListener('input',e=>dispatch(e.target,e.target.type==='range'?'changing':'input',{value:e.target.value}));
document.addEventListener('change',e=>{
  const group=e.target.closest('checkbox-group');
  const value=group?Array.from(group.querySelectorAll(':checked'),el=>el.value):e.target.value;
  dispatch(e.target,'change',{value});
});
document.addEventListener('keydown',e=>{
  if(e.key==='Enter' && e.target.matches('input:not([type=checkbox])'))dispatch(e.target,'confirm',{value:e.target.value});
  else if(['Enter',' '].includes(e.key) && e.target.hasAttribute('tabindex')){e.preventDefault();e.target.click();}
  else if(e.key==='Escape' && !document.querySelector('dialog[open]')) back();
});
document.addEventListener('compositionstart',e=>e.target._composing=true);
document.addEventListener('compositionend',e=>e.target._composing=false);
document.addEventListener('blur',e=>dispatch(e.target,'blur',{value:e.target.value}),true);
document.addEventListener('scroll',e=>dispatch(e.target,'scroll',{scrollTop:e.target.scrollTop}),true);
document.addEventListener('load',e=>{if(e.target.localName==='img')dispatch(e.target,'load',{width:e.target.naturalWidth,height:e.target.naturalHeight});},true);
