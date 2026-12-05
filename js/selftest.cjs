/* Pruebas de humo ejecutables opcionalmente con `node js/selftest.cjs`.
 * Se usan dobles de DOM para comprobar las reglas sin navegador.
 */
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
class FakeEl{
 constructor(){this._html='';this._children=[];this.textContent='';this.style={};this.className='';this.checked=false;this.value='';this.dataset={};this.handlers={};this.classList={toggle:()=>{},add:()=>{},remove:()=>{}};}
 set innerHTML(s){this._html=s;if(this===dom.floorButtons){this._children=Array.from({length:5},(_,i)=>{let el=new FakeEl();el.dataset.floor=i+1;return el;});}}
 get innerHTML(){return this._html;}
 get children(){return this._children;}
 addEventListener(type,cb){this.handlers[type]=cb;}
 setAttribute(k,v){this[k]=v;}
 click(){this.handlers.click?.({target:this});}
}
const ids=[...fs.readFileSync(__dirname+'/../index.html','utf8').matchAll(/id="([^"]+)"/g)].map(x=>x[1]);
const dom=Object.fromEntries(ids.map(id=>[id,new FakeEl()]));
const sandbox={document:{getElementById:id=>dom[id]??null,addEventListener:()=>{},createElement:()=>new FakeEl()},performance:{now:()=>0},requestAnimationFrame:()=>{},confirm:()=>true,URL:{createObjectURL:()=>'',revokeObjectURL:()=>{}},Blob:class{},setTimeout:()=>{},console};
vm.createContext(sandbox);
vm.runInContext(fs.readFileSync(__dirname+'/app.js','utf8'),sandbox);
const evalState=expr=>vm.runInContext(expr,sandbox);
assert.equal(evalState('parking.count'),0);
dom.carEnter.click();assert.equal(evalState('parking.count'),1);
dom.parkingFill.click();assert.equal(evalState('parking.count'),12);
dom.carEnter.click();assert.equal(evalState('parking.count'),12);
dom.carExit.click();assert.equal(evalState('parking.count'),11);
dom.parkingFault.checked=true;dom.parkingFault.handlers.change({target:dom.parkingFault});dom.carEnter.click();assert.equal(evalState('parking.count'),11);
dom.doorApproach.click();assert.equal(evalState('door.state'),'opening');
vm.runInContext('advance(1.2)',sandbox);assert.equal(evalState('door.state'),'open');
dom.doorObstacle.checked=true;dom.doorObstacle.handlers.change({target:dom.doorObstacle});dom.doorForceClose.click();assert.equal(evalState('door.state'),'open');
dom.liftStop.checked=false;dom.floorButtons.handlers.click({target:{closest:()=>({dataset:{floor:'4'}})}});assert.equal(evalState('lift.queue.length'),1);
vm.runInContext('advance(2)',sandbox);assert.equal(evalState('lift.mode'),'moving');
dom.liftStop.checked=true;dom.liftStop.handlers.change({target:dom.liftStop});const saved=evalState('lift.pos');vm.runInContext('advance(3)',sandbox);assert.equal(evalState('lift.pos'),saved);
dom.serviceHvac.checked=true;dom.serviceHvac.handlers.change({target:dom.serviceHvac});assert.ok(Math.abs(evalState('services.power')-3.6)<1e-9);
assert.equal(evalState('services.power > services.limit'),true);
console.log('OK: estacionamiento, capacidad, fallos, puerta, obstáculo, cola de elevador, emergencia y energía.');
