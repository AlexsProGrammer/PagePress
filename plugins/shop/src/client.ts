// The script of the cart, checkout and buy button on the public site. It builds everything with
// textContent, never with HTML, and gets all numbers from the server

export const SHOP_SCRIPT = `(function(){
if(window.ppShop)return;window.ppShop=true;
var API='/pp-admin/api/x/shop';
function all(s,r){return [].slice.call((r||document).querySelectorAll(s))}
function el(tag,attrs){var e=document.createElement(tag);for(var k in attrs||{}){var v=attrs[k];if(k==='text')e.textContent=v;else if(typeof v==='function')e.addEventListener(k,v);else if(v!==false&&v!=null)e.setAttribute(k,v===true?'':v)}
for(var i=2;i<arguments.length;i++){var c=arguments[i];if(c)[].concat(c).forEach(function(n){if(n)e.appendChild(typeof n==='string'?document.createTextNode(n):n)})}return e}
function api(method,path,body){return fetch(API+path,{method:method,credentials:'same-origin',headers:body?{'Content-Type':'application/json'}:{},body:body?JSON.stringify(body):undefined})
.then(function(r){return r.json().then(function(j){if(!r.ok){var e=new Error(j.error||'');e.status=r.status;throw e}return j.data})})}
function config(node){return JSON.parse(node.getAttribute('data-shop-config'))}
function setCount(n){all('[data-shop-count]').forEach(function(e){e.textContent=n})}
function refreshCount(){if(all('[data-shop-count]').length)api('GET','/cart/count').then(function(d){setCount(d.count)},function(){})}
function message(box,text){box.textContent=text;box.hidden=!text}

function lines(data,t,onChange){
return el('ul',{class:'pp-shop-lines'},data.lines.map(function(line){
var title=line.title+(line.label?' ('+line.label+')':'');
return el('li',{'data-variant':line.variantId},
line.image?el('img',{src:line.image,alt:''}):null,
el('div',{},line.url?el('a',{href:line.url,text:title}):el('span',{text:title}),
el('p',{class:'pp-shop-note',text:line.available?t.unitPrice+': '+line.unitText:t.unavailable})),
onChange?el('input',{type:'number',min:1,max:999,value:line.quantity,'aria-label':t.quantity+' '+title,change:function(){var n=Math.floor(Number(this.value));if(n>=1)onChange(line.variantId,n)}}):el('span',{text:line.quantity+' \\u00d7'}),
el('span',{class:'pp-shop-total',text:line.available?line.totalText:''}),
onChange?el('button',{type:'button','aria-label':t.remove+' '+title,text:t.remove,click:function(){onChange(line.variantId,0)}}):null)}))}

function sums(data,t){var methods=data.shippingMethods.filter(function(m){return m.id===data.shipping});
var taxes=[];data.taxLines.forEach(function(x){taxes.push(el('dt',{text:x.label}),el('dd',{text:x.text}))});
return el('dl',{class:'pp-shop-sums'},
el('dt',{text:t.subtotal}),el('dd',{text:data.subtotalText}),
data.discountText?el('dt',{text:t.discount}):null,data.discountText?el('dd',{text:data.discountText}):null,
data.needsShipping?el('dt',{text:methods.length?methods[0].label:t.shipping}):null,data.needsShipping?el('dd',{text:data.shippingText}):null,
el('dt',{text:t.total}),el('dd',{class:'pp-shop-grand',text:data.totalText}),taxes)}
function taxNote(data){return data.note?el('p',{class:'pp-shop-note',text:data.note}):null}

function change(variantId,quantity){return api('PUT','/cart/items',{variantId:variantId,quantity:quantity}).then(function(d){setCount(d.count)})}

function cartView(box,c,small){
var t=c.texts;
return api('GET','/cart').then(function(data){
setCount(data.count);box.textContent='';
if(data.changes.length)box.appendChild(el('div',{class:'pp-shop-changes',role:'status'},data.changes.map(function(x){return el('p',{text:x})})));
if(!data.lines.length){box.appendChild(el('p',{text:t.emptyCart}));return}
var update=function(id,n){change(id,n).then(function(){cartView(box,c,small)})};
box.appendChild(lines(data,t,update));
if(!small){box.appendChild(sums(data,t));var n=taxNote(data);if(n)box.appendChild(n)}
else box.appendChild(el('p',{text:t.subtotal+': '+data.subtotalText}));
box.appendChild(el('p',{class:'pp-shop-actions'},small?el('a',{href:c.cartPath,text:t.viewCart}):null,el('a',{href:c.checkoutPath,class:'pp-shop-button',text:t.toCheckout})))},
function(){box.textContent=t.failed})}

all('[data-shop-cart]').forEach(function(box){var c=config(box);cartView(box.querySelector('.pp-shop-content'),c,false)});

all('[data-shop-minicart]').forEach(function(box){
var c=config(box),dialog=box.querySelector('dialog'),content=box.querySelector('.pp-shop-content');
box.querySelector('.pp-shop-open').addEventListener('click',function(){cartView(content,c,true);dialog.showModal()});
box.querySelector('.pp-shop-close').addEventListener('click',function(){dialog.close()});
dialog.addEventListener('click',function(e){if(e.target===dialog)dialog.close()})});

all('button[data-shop="buy"]').forEach(function(button){
var c=config(button),status=el('span',{class:'pp-shop-added',role:'status'});
button.disabled=button.getAttribute('data-purchasable')!=='true';
button.parentNode.insertBefore(status,button.nextSibling);
button.addEventListener('click',function(){button.disabled=true;
api('POST','/cart/items',{productId:button.getAttribute('data-product'),variantId:button.getAttribute('data-variant')}).then(function(d){
setCount(d.count);status.textContent=' '+c.texts.added+' ';status.appendChild(el('a',{href:c.cartPath,text:c.texts.viewCart}))},
function(e){status.textContent=' '+(e.message||c.texts.failed)}).then(function(){button.disabled=button.getAttribute('data-purchasable')!=='true'})})});

function newKey(){var a=new Uint8Array(16);crypto.getRandomValues(a);return [].map.call(a,function(x){return x.toString(16).padStart(2,'0')}).join('')}
function storedKey(){var k=sessionStorage.getItem('ppShopKey');if(!k){k=newKey();sessionStorage.setItem('ppShopKey',k)}return k}
function forgetKey(){sessionStorage.removeItem('ppShopKey')}

all('[data-shop-checkout]').forEach(function(root){
var c=config(root),t=c.texts,box=root.querySelector('.pp-shop-content'),params=new URLSearchParams(location.search);

function done(token,tries){
api('GET','/orders/status?token='+encodeURIComponent(token)).then(function(o){
box.textContent='';
box.appendChild(el('div',{class:'pp-shop-done',role:'status'},el('h2',{text:t.thanks}),
el('p',{text:t.orderNumber+': '+o.number}),el('p',{text:t.total+': '+o.totalText}),el('p',{text:t.status+': '+o.statusText}),
o.status==='pending'&&!o.manual?el('p',{text:t.waiting}):null,o.status==='paid'?el('p',{text:t.paid}):null,
o.instructions.map(function(x){return el('p',{text:x})})));
refreshCount();
if(o.status==='pending'&&!o.manual&&tries<15)setTimeout(function(){done(token,tries+1)},2000)},
function(){box.textContent=t.failed})}

function form(notice){
var error=el('p',{class:'pp-shop-error',role:'alert'}),changes=el('div',{class:'pp-shop-changes',role:'status'});
var shippingBox=el('div'),paymentBox=el('div'),overview=el('div'),current=null,shipping='',loads=0;
var couponNote=el('p',{class:'pp-shop-note',role:'status'}),consentBox=el('input',{type:'checkbox',name:'consent'});
var consent=el('label',{class:'pp-shop-radio',hidden:true},consentBox,c.consent);
message(error,notice||'');
function field(name,label,type,required,auto,change){return el('label',{},label,el(type==='textarea'?'textarea':'input',{name:name,type:type==='textarea'?null:type,required:required,autocomplete:auto,maxlength:type==='textarea'?1000:254,change:change}))}
function reload(){load()}
function value(name){var i=f.querySelector('[name="'+name+'"]');return i?i.value.trim():''}
function address(p,auto,change){return [field(p+'street',t.street,'text',true,auto+'street-address'),field(p+'zip',t.zip,'text',true,auto+'postal-code',change),field(p+'city',t.city,'text',true,auto+'address-level2'),el('label',{},t.country,el('input',{name:p+'country',required:true,pattern:'[A-Za-z]{2}',maxlength:2,autocomplete:auto+'country',change:change}))]}
var billingFields=el('fieldset',{disabled:true,hidden:true},field('billing.name',t.name,'text',true,'billing name'),address('billing.','billing '));
var button=el('button',{type:'submit',class:'pp-shop-button pp-shop-order',text:c.order,disabled:true});
function radios(target,name,list,chosen,onChange){target.textContent='';list.forEach(function(m,i){
target.appendChild(el('label',{class:'pp-shop-radio'},el('input',{type:'radio',name:name,value:m.id,required:true,checked:chosen?m.id===chosen:i===0,change:onChange}),m.label+(m.priceText?' ('+m.priceText+')':'')))})}
function load(){var q=new URLSearchParams(),mine=++loads;if(shipping)q.set('shipping',shipping);
[['country','country'],['zip','postcode'],['vatId','vatId'],['coupon','coupon'],['email','email']].forEach(function(p){var v=value(p[0]);if(v&&(p[0]!=='country'||/^[A-Za-z]{2}$/.test(v)))q.set(p[1],v)});
button.disabled=true;
return api('GET','/cart'+(q.toString()?'?'+q:'')).then(function(data){
if(mine!==loads)return;
current=data;couponNote.textContent=value('coupon')?data.couponMessage:'';consent.hidden=!data.digital;consentBox.required=data.digital;shipping=data.shipping;setCount(data.count);
if(!data.lines.length){box.textContent='';box.appendChild(el('p',{text:notice||t.emptyCart}));return}
if(data.changes.length){changes.textContent='';data.changes.forEach(function(x){changes.appendChild(el('p',{text:x}))})}
radios(shippingBox,'shipping',data.shippingMethods,data.shipping,function(){shipping=this.value;load()});
var picked=paymentBox.querySelector('input:checked');
radios(paymentBox,'payment',data.paymentMethods,picked&&picked.value);
overview.textContent='';overview.appendChild(lines(data,t,null));overview.appendChild(sums(data,t));var n=taxNote(data);if(n)overview.appendChild(n);
shippingBox.parentNode.hidden=!data.needsShipping;
if(data.problem)message(error,data.problem);
button.disabled=!data.canOrder},function(){message(error,t.failed)})}
var f=el('form',{class:'pp-shop-checkout',submit:function(e){e.preventDefault();if(!current)return;button.disabled=true;message(error,'');
var d=new FormData(f),get=function(n){return String(d.get(n)||'')};
var body={key:storedKey(),email:get('email'),name:get('name'),phone:get('phone'),note:get('note'),
address:{street:get('street'),zip:get('zip'),city:get('city'),country:get('country')},
shipping:get('shipping'),payment:get('payment'),seenTotal:current.total,
company:get('company'),vatId:get('vatId'),coupon:get('coupon'),consent:consentBox.checked};
if(!billingFields.disabled)body.billing={name:get('billing.name'),street:get('billing.street'),zip:get('billing.zip'),city:get('billing.city'),country:get('billing.country')};
api('POST','/orders',body).then(function(o){
if(o.redirect){location.assign(o.redirect);return}
forgetKey();history.replaceState(null,'','?shop_order='+encodeURIComponent(o.token));done(o.token,0);window.scrollTo(0,0)},
function(x){if(x.status===409){forgetKey()}message(error,x.message||t.failed);load()})}},
changes,
el('fieldset',{},el('legend',{text:t.contact}),field('email',t.email,'email',true,'email'),field('name',t.name,'text',true,'name'),field('phone',t.phone,'tel',false,'tel'),
field('company',t.company,'text',false,'organization'),field('vatId',t.vatId,'text',false,'off',reload)),
el('fieldset',{},el('legend',{text:t.address}),address('','',reload),
el('label',{class:'pp-shop-radio'},el('input',{type:'checkbox',change:function(){billingFields.disabled=billingFields.hidden=!this.checked}}),t.billing),billingFields,
field('note',t.note,'textarea',false,'off')),
el('fieldset',{},el('legend',{text:t.delivery}),shippingBox),
el('fieldset',{},el('legend',{text:t.payment}),paymentBox),
el('fieldset',{},el('legend',{text:t.overview}),field('coupon',t.coupon,'text',false,'off',reload),el('button',{type:'button',text:t.apply,click:reload}),couponNote,overview,consent),
el('p',{class:'pp-shop-legal',text:c.legal}),
c.links.length?el('p',{class:'pp-shop-links'},c.links.map(function(l){return el('a',{href:l.href,target:'_blank',rel:'noopener',text:l.label})})):null,
error,button);
box.textContent='';box.appendChild(f);load()}

if(params.get('shop_order'))done(params.get('shop_order'),0);
else if(params.get('shop_cancel')){var token=params.get('shop_cancel');history.replaceState(null,'',location.pathname);forgetKey();
api('POST','/orders/cancel',{token:token}).then(function(d){form(d.cancelled?t.cancelled:'')},function(){form('')})}
else form('')});

all('[data-shop-withdrawal]').forEach(function(root){
var c=config(root),w=c.texts.withdraw,box=root.querySelector('.pp-shop-content'),values={};
function input(name,label,type,required){return el('label',{},label,el(type==='textarea'?'textarea':'input',{name:name,type:type==='textarea'?null:type,required:required,maxlength:type==='textarea'?1000:254,value:type==='textarea'?null:values[name]}))}
function show(notice){
var error=el('p',{class:'pp-shop-error',role:'alert'});message(error,notice||'');
var reason=input('reason',w.reason,'textarea',false),f=el('form',{class:'pp-shop-checkout',submit:function(e){e.preventDefault();
new FormData(f).forEach(function(v,k){values[k]=String(v)});check()}},
el('p',{text:w.intro}),input('number',w.number,'number',true),input('email',w.email,'email',true),input('name',w.name,'text',true),reason,error,
el('button',{type:'submit',class:'pp-shop-button',text:w.next}));
reason.querySelector('textarea').value=values.reason||'';
box.textContent='';box.appendChild(f)}
function check(){
var button=el('button',{type:'button',class:'pp-shop-button',text:w.confirm,click:function(){button.disabled=true;
api('POST','/withdrawals',{number:Number(values.number),email:values.email,name:values.name,reason:values.reason}).then(function(){
box.textContent='';box.appendChild(el('p',{role:'status',text:w.done}))},function(x){show(x.message||c.texts.failed)})}});
box.textContent='';box.appendChild(el('div',{class:'pp-shop-checkout'},el('p',{text:w.check}),
el('p',{text:w.number+': '+values.number}),el('p',{text:w.email+': '+values.email}),el('p',{text:w.name+': '+values.name}),values.reason?el('p',{text:w.reason+': '+values.reason}):null,
button,el('button',{type:'button',text:w.back,click:function(){show('')}})))}
show('')});

window.addEventListener('pageshow',function(e){if(e.persisted)location.reload()});
refreshCount();
})();`;
