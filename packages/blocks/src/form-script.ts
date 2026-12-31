// The script of the Form block: steps, fields that show depending on others, and sending without loading
// the page again. Without it the form is sent as a normal form. No framework

export const FORM_SCRIPT = `(function(){
[].forEach.call(document.querySelectorAll('form[data-pp-form]'),function(form){
if(!form.getAttribute('action')||form.hasAttribute('data-pp-js'))return;
form.setAttribute('data-pp-js','');form.noValidate=true;
function all(sel){return [].slice.call(form.querySelectorAll(sel))}
var fields=all('[data-pp-field]');
function value(name){
var el=form.elements[name];if(!el)return'';
if(el.length!==undefined&&!el.tagName){for(var i=0;i<el.length;i++)if(el[i].checked)return el[i].value;return''}
if(el.type==='checkbox')return el.checked?el.value:'';
return el.value.trim()}
function conditions(){
fields.forEach(function(f){
var other=f.getAttribute('data-pp-show-field');if(!other)return;
var source=form.querySelector('[data-pp-field="'+other.replace(/["\\\\]/g,'')+'"]');
var v=source&&source.hidden?'':value(other),op=f.getAttribute('data-pp-show-operator'),want=f.getAttribute('data-pp-show-value');
var show=op==='filled'?v!=='':op==='empty'?v==='':op==='notEquals'?v!==want:v===want;
f.hidden=!show;[].forEach.call(f.querySelectorAll('input,select,textarea'),function(c){c.disabled=!show;if(f.hasAttribute('data-pp-required'))c.required=show&&c.type!=='radio'||show})})}
function mark(f,message){
var p=f.querySelector('.pp-error'),c=f.querySelector('input,select,textarea');
if(p){p.textContent=message||'';p.hidden=!message}
if(c){if(message)c.setAttribute('aria-invalid','true');else c.removeAttribute('aria-invalid')}}
function focus(f){var c=f.querySelector('input,select,textarea');show(stepOf(f));if(c)c.focus()}
var steps=all('[data-pp-step]'),current=0,bar,nav,back,next;
function stepOf(el){for(var i=0;i<steps.length;i++)if(steps[i].contains(el))return i;return current}
function show(i){
if(steps.length<2)return;current=i;
steps.forEach(function(s,n){s.hidden=n!==i});
bar.value=i+1;bar.textContent=(i+1)+' / '+steps.length;
back.hidden=i===0;next.hidden=i===steps.length-1;
all('[data-pp-submit]').forEach(function(s){s.hidden=i!==steps.length-1})}
function check(step){
var first=null;
fields.forEach(function(f){
if(!step.contains(f)||f.hidden)return;
var bad=[].filter.call(f.querySelectorAll('input,select,textarea'),function(c){return !c.checkValidity()})[0];
mark(f,bad?f.getAttribute('data-pp-error')||bad.validationMessage:'');
if(bad&&!first)first=f});
if(first)focus(first);return !first}
if(steps.length>1){
bar=document.createElement('progress');bar.className='pp-form-progress';bar.max=steps.length;bar.setAttribute('aria-label','Progress');
steps[0].parentNode.insertBefore(bar,steps[0]);
nav=document.createElement('div');nav.className='pp-form-nav';
back=document.createElement('button');back.type='button';back.textContent=form.getAttribute('data-pp-back');
next=document.createElement('button');next.type='button';next.textContent=form.getAttribute('data-pp-next');
nav.appendChild(back);nav.appendChild(next);
var last=steps[steps.length-1];last.parentNode.insertBefore(nav,last.nextSibling);
back.addEventListener('click',function(){show(current-1)});
next.addEventListener('click',function(){if(check(steps[current]))show(current+1)});
form.addEventListener('keydown',function(e){if(e.key==='Enter'&&current<steps.length-1&&e.target.tagName==='INPUT'){e.preventDefault();next.click()}});
show(0)}
form.addEventListener('input',conditions);form.addEventListener('change',conditions);conditions();
var alertBox;
function fail(message){
if(!alertBox){alertBox=document.createElement('p');alertBox.className='pp-form-failure';alertBox.setAttribute('role','alert');form.appendChild(alertBox)}
alertBox.textContent=message}
var sending=false;
form.addEventListener('submit',function(e){
e.preventDefault();if(sending)return;sending=true;if(alertBox)alertBox.textContent='';
fields.forEach(function(f){mark(f,'')});
fetch(form.getAttribute('action'),{method:'POST',body:new FormData(form),headers:{Accept:'application/json'}})
.then(function(r){return r.json()})
.then(function(json){
sending=false;
if(json.success){
if(json.data.redirect){location.assign(json.data.redirect);return}
var p=document.createElement('p');p.className='pp-form-message';p.setAttribute('role','status');p.tabIndex=-1;p.textContent=json.data.message;
form.textContent='';form.appendChild(p);p.focus();return}
if(window.turnstile)window.turnstile.reset();
var first=null;
fields.forEach(function(f){var m=json.errors&&json.errors[f.getAttribute('data-pp-field')];if(m){mark(f,m);if(!first)first=f}});
if(first)focus(first);else fail(json.error||'The message could not be sent.')})
.catch(function(){sending=false;fail('The message could not be sent. Please try again.')})})});
})();`;
