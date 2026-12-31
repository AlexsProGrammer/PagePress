// The script that the slide-in panels of the Nav Menu and Offcanvas blocks share: a dialog that keeps the
// focus inside, closes with Escape and locks scrolling behind it. No framework

export const OVERLAY_SCRIPT = `window.ppOverlay=window.ppOverlay||function(panel,label,onClose){
var trigger=null,locked='';
function items(){return [].filter.call(panel.querySelectorAll('a[href],button,input,select,textarea,summary,[tabindex]:not([tabindex="-1"])'),function(el){return !el.disabled&&el.getClientRects().length>0&&getComputedStyle(el).visibility!=='hidden'})}
function key(e){
if(e.key==='Escape'){e.preventDefault();close();return}
if(e.key!=='Tab')return;
var all=items();if(!all.length){e.preventDefault();return}
var first=all[0],last=all[all.length-1],at=document.activeElement;
if(!panel.contains(at)){e.preventDefault();first.focus()}
else if(e.shiftKey&&at===first){e.preventDefault();last.focus()}
else if(!e.shiftKey&&at===last){e.preventDefault();first.focus()}}
function close(){if(!trigger)return;
document.removeEventListener('keydown',key);
panel.removeAttribute('role');panel.removeAttribute('aria-modal');panel.removeAttribute('aria-label');
document.documentElement.style.overflow=locked;
var from=trigger;trigger=null;onClose();from.focus()}
function open(from){if(trigger)return;trigger=from;
panel.setAttribute('role','dialog');panel.setAttribute('aria-modal','true');panel.setAttribute('aria-label',label);
locked=document.documentElement.style.overflow;document.documentElement.style.overflow='hidden';
document.addEventListener('keydown',key);
var all=items();if(all[0])all[0].focus()}
return{open:open,close:close}};`;
