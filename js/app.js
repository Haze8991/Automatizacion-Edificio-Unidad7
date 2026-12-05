/* Simulador didáctico de automatización de edificios · Unidad 7
 * Sin dependencias externas. Los datos son simulados; no se controla hardware real.
 */
const $ = id => document.getElementById(id);
const CAPACITY = 12;
const duration = {barrier: 3, door: 4, liftDoor: 4, floor: 2.5};
let simulationSeconds = 0;
let paused = false;
let parking, door, lift, services, events, lastClock = performance.now();

function initialState() {
  parking = { count: 0, entryUntil: 0, exitUntil: 0, auto: true, fault: false, entrySensor: false, exitSensor: false, last: 'Listo para recibir vehículos.' };
  door = { state: 'closed', openedAt: 0, fraction: 0, obstacle: false, locked: false, approach: false, last: 'Acerca una persona para activar el sensor.' };
  lift = { pos: 1, target: null, queue: [], mode: 'idle', doorUntil: 0, obstacle: false, emergency: false, last: 'Selecciona un piso distinto del actual.' };
  services = { presence: true, lights: true, hvac: false, water: false, eco: true, limit: 3, energy: 0, liters: 0, power: 0, trend: Array(36).fill(0), sampleTime: 0, last: 'Cambia las cargas para observar el consumo.' };
  events = [];
}
function timestamp() { const t=Math.floor(simulationSeconds);return `${String(Math.floor(t/60)).padStart(2,'0')}:${String(t%60).padStart(2,'0')}`; }
function log(module, message) { events.unshift({time:timestamp(), module, message});events=events.slice(0,120); renderLog(); }
function report(id, message, kind = '') { const el=$(id);el.textContent=message;el.className='notice'+(kind?' '+kind:''); }
function signal(id, entries) {$(id).innerHTML=entries.map(([name,active,warning])=>`<span class="signal ${warning?'warning':active?'active':''}">${name}: ${active?'1':'0'}</span>`).join(''); }
function status(id,text,kind='ok'){const el=$(id);el.textContent=text;el.className='status status-'+kind;}
function positionLift(){return Math.max(1,Math.min(5,lift.pos));}
function showClock() {$('timeLabel').textContent=timestamp()+' simulado';$('clockState').textContent=paused?'Reloj en pausa':'Simulación en ejecución';$('pauseAll').textContent=paused?'Reanudar reloj':'Pausar reloj';}

function enterCar() {
  if(parking.fault){parking.last='No se puede entrar: fallo simulado del sensor I1.';log('Estacionamiento','Entrada rechazada: sensor averiado');render();return;}
  if(parking.count>=CAPACITY){parking.last='Acceso denegado: estacionamiento completo.';log('Estacionamiento','Entrada rechazada: aforo completo');render();return;}
  if(!parking.auto){parking.last='Control automático deshabilitado: se rechazó la entrada.';log('Estacionamiento','Entrada rechazada: modo automático desactivado');render();return;}
  parking.count++;parking.entryUntil=simulationSeconds+duration.barrier; parking.entrySensor=true;
  parking.last=`Entrada registrada. Ocupación: ${parking.count} de ${CAPACITY}. La barrera cerrará en 3 s.`;
  log('Estacionamiento',`Vehículo ingresó (${parking.count}/${CAPACITY})`);render();
}
function exitCar() {
  if(parking.count<=0){parking.last='No hay vehículos que puedan salir.';log('Estacionamiento','Salida rechazada: estacionamiento vacío');render();return;}
  parking.count--;parking.exitUntil=simulationSeconds+duration.barrier;parking.exitSensor=true;
  parking.last=`Salida registrada. Quedan ${parking.count} vehículos. Barrera abierta 3 s.`;
  log('Estacionamiento',`Vehículo salió (${parking.count}/${CAPACITY})`);render();
}
function renderParking(){
  $('parkingSpots').innerHTML=Array.from({length:CAPACITY},(_,i)=>`<div class="parking-spot ${i<parking.count?'full':''}" title="Cajón ${i+1}: ${i<parking.count?'ocupado':'libre'}"><span>${String(i+1).padStart(2,'0')}</span><b>${i<parking.count?'🚘':'·'}</b></div>`).join('');
  const entry=parking.entryUntil>simulationSeconds,exit=parking.exitUntil>simulationSeconds;
  $('entryBarrier').classList.toggle('open',entry);$('exitBarrier').classList.toggle('open',exit);
  $('entryGateLabel').textContent=entry?'Barrera abierta':'Barrera cerrada';$('exitGateLabel').textContent=exit?'Barrera abierta':'Barrera cerrada';
  $('occupiedLabel').textContent=`${parking.count} de ${CAPACITY} ocupados`;
  $('freeLabel').textContent=`${CAPACITY-parking.count} libres`;$('occupancyBar').style.width=`${100*parking.count/CAPACITY}%`;
  status('parkingStatus', parking.fault?'Fallo de sensor':parking.count===CAPACITY?'COMPLETO':!parking.auto?'Control desactivado':'Disponible',parking.fault?'bad':parking.count===CAPACITY?'warn':'ok');
  signal('parkingSignals',[['I1 Entrada',parking.entrySensor],['I2 Salida',parking.exitSensor],['Q1 Abrir entrada',entry],['Q2 Abrir salida',exit],['Q3 Completo',parking.count===CAPACITY]]);
  report('parkingMessage',parking.last,parking.fault?'bad':parking.count===CAPACITY?'':'good');
}

function openDoor(reason='Sensor de presencia activado.'){
  if(door.locked){door.last='Puerta fuera de servicio: no se ejecuta apertura automática.';log('Acceso','Apertura bloqueada');return;}
  door.state='opening';door.fraction=0;door.openedAt=0;door.approach=true;
  door.last=reason;log('Acceso','Orden de apertura por presencia');
}
function approachDoor(){if(door.state==='open'||door.state==='opening'){door.openedAt=simulationSeconds;door.approach=true;door.last='Nueva detección: se reinicia el tiempo de espera.';}else openDoor();render();}
function closeDoor(){if(door.locked){door.last='Puerta fuera de servicio: el cierre manual está bloqueado.';render();return;}if(door.obstacle){door.last='Cierre impedido por obstrucción en la fotocelda.';log('Acceso','Cierre impedido por obstrucción');if(door.state==='closing')door.state='opening';render();return;}
if(door.state==='open'){door.state='closing';door.last='Cierre solicitado: comprobando sensor de obstrucción.';log('Acceso','Orden de cierre');}else{door.last='No se puede cerrar: la puerta no está abierta.';}render();}
function updateDoor(dt){
  const speed=1/1.1;
  if(door.obstacle && door.state==='closing'){door.state='opening';door.last='Protección activa: obstáculo detectado, se reabre la puerta.';log('Acceso','Protección: reapertura por obstáculo');}
  if(door.state==='opening'){door.fraction=Math.min(1,door.fraction+dt*speed);if(door.fraction>=1){door.state='open';door.openedAt=simulationSeconds;door.last='Puerta abierta; temporizador de cierre en espera.';log('Acceso','Puerta abierta');}}
  if(door.state==='open'&&!door.obstacle&&!door.locked&&simulationSeconds-door.openedAt>=duration.door){door.state='closing';door.last='Temporizador T2 cumplido: cierre automático.';log('Acceso','Cierre automático iniciado');}
  if(door.state==='closing'){door.fraction=Math.max(0,door.fraction-dt*speed);if(door.fraction<=0){door.state='closed';door.approach=false;door.last='Puerta cerrada. Esperando nueva presencia.';log('Acceso','Puerta cerrada');}}
}
function renderDoor(){$('doorLeft').style.transform=`translateX(${-90*door.fraction}%)`;$('doorRight').style.transform=`translateX(${90*door.fraction}%)`;
 $('doorObject').classList.toggle('visible',door.approach||door.obstacle);$('doorSensorGraphic').style.color=door.approach?'#098849':'#31566d';
 status('doorStatus',door.locked?'Fuera de servicio':({closed:'Cerrada',open:'Abierta',opening:'Abriendo',closing:'Cerrando'}[door.state]),door.locked?'warn':door.obstacle?'warn':'ok');
 $('doorProgress').textContent=door.state==='open'&&!door.obstacle?`Cierre en ${Math.max(0,Math.ceil(duration.door-(simulationSeconds-door.openedAt)))} s si el área sigue libre.`:door.last;
 signal('doorSignals',[['I4 Presencia',door.approach],['I5 Obstrucción',door.obstacle],['I6 Bloqueo',door.locked],['Q4 Abrir',door.state==='opening'],['Q5 Cerrar',door.state==='closing']]);
 report('doorMessage',door.last,door.obstacle?'bad':'good');
}

function callFloor(floor){
 if(!Number.isInteger(floor)||floor<1||floor>5)return;
 if(lift.queue.includes(floor)||lift.target===floor){lift.last=`Piso ${floor} ya solicitado.`;render();return;}
 if(Math.abs(lift.pos-floor)<.01&&(lift.mode==='idle'||lift.mode==='doors')){lift.last=`Ya estamos en el piso ${floor}.`;if(lift.mode==='idle')openLiftDoors();render();return;}
 lift.queue.push(floor);lift.last=`Solicitud para piso ${floor} en cola.`;log('Elevador',`Llamada al piso ${floor}`);render();
}
function openLiftDoors(){
 if(lift.emergency){lift.last='En paro de emergencia: operación normal suspendida.';return;}
 if(lift.mode==='moving'){lift.last='No es posible abrir las puertas durante el movimiento.';return;}
 lift.mode='doors';lift.doorUntil=simulationSeconds+duration.liftDoor;lift.last=`Puertas abiertas en el piso ${Math.round(lift.pos)}.`;log('Elevador',`Puertas abiertas en piso ${Math.round(lift.pos)}`);
}
function closeLiftDoors(){
 if(lift.obstacle){lift.last='La fotocelda detecta una obstrucción. No se cierran las puertas.';log('Elevador','Cierre bloqueado por fotocelda');return;}
 if(lift.emergency){lift.last='Modo de emergencia: no hay apertura/cierre automático.';return;}
 if(lift.mode!=='doors'){lift.last='Las puertas ya están cerradas.';return;}
 lift.mode='idle';lift.last='Puertas cerradas. Cabina preparada.';log('Elevador','Puertas cerradas');
}
function updateLift(dt){
 if(lift.emergency)return;
 if(lift.mode==='doors'){if(!lift.obstacle&&simulationSeconds>=lift.doorUntil){closeLiftDoors();}return;}
 if(lift.mode==='idle'&&lift.queue.length){let next=lift.queue.shift();if(Math.abs(lift.pos-next)<.01){openLiftDoors();return;}lift.target=next;lift.mode='moving';lift.last=`En desplazamiento al piso ${next}.`;log('Elevador',`Movimiento iniciado hacia piso ${next}`);}
 if(lift.mode==='moving'){
  const step=dt/duration.floor;
  const delta=lift.target-lift.pos;
  if(Math.abs(delta)<=step){lift.pos=lift.target;const arrived=lift.target;lift.target=null;lift.mode='idle';lift.last=`Cabina llegó al piso ${arrived}.`;log('Elevador',`Llegada al piso ${arrived}`);openLiftDoors();}
  else{lift.pos+=Math.sign(delta)*step;}
 }
}
function renderLift(){
 const f=positionLift(),intFloor=Math.round(f);
 $('liftCar').style.bottom=`${(f-1)*20}%`;$('carFloor').textContent=String(intFloor);$('liftFloorLarge').textContent=String(intFloor);
 $('liftCar').classList.toggle('doors-open',lift.mode==='doors');$('carDoors').textContent=lift.mode==='doors'?'Puertas abiertas':'Puertas cerradas';
 $('liftDirection').textContent=lift.emergency?'Detenido por emergencia':lift.mode==='moving'?(lift.target>lift.pos?'Subiendo':'Bajando'):lift.mode==='doors'?'Puertas abiertas':'En reposo';
 status('liftStatus',lift.emergency?'EMERGENCIA':lift.mode==='moving'?'En movimiento':lift.mode==='doors'?'Puertas abiertas':'Disponible',lift.emergency?'bad':lift.mode==='moving'?'warn':'ok');
 $('liftQueue').textContent=[...(lift.target!==null?[lift.target]:[]),...lift.queue].join(' → ')||'Ninguna';
 Array.from($('floorButtons').children).forEach(b=>{let fl=Number(b.dataset.floor);b.classList.toggle('current',intFloor===fl);b.classList.toggle('selected',lift.target===fl||lift.queue.includes(fl));});
 const motor=lift.mode==='moving'&&!lift.emergency;
 signal('liftSignals',[['I12 Obstáculo',lift.obstacle],['I13 Emergencia',lift.emergency],['Q6 Subir',motor&&lift.target>lift.pos],['Q7 Bajar',motor&&lift.target<lift.pos],['Q8 Puertas',lift.mode==='doors']]);
 report('liftMessage',lift.last,lift.emergency?'bad':'good');
}

function actualLights(){return services.lights&&(!services.eco||services.presence);}
function servicePower(){return (actualLights()?1.2:0)+(services.hvac?2.4:0);}
function updateServices(dt){services.power=servicePower();services.energy+=services.power*dt/3600;services.liters+=services.water*6*dt/60;if(simulationSeconds-services.sampleTime>=1){services.trend.shift();services.trend.push(services.power);services.sampleTime=simulationSeconds;}}
function renderServices(){
 services.power=servicePower();$('powerNow').textContent=services.power.toFixed(2)+' kW';$('energyTotal').textContent=services.energy.toFixed(3)+' kWh';$('waterTotal').textContent=services.liters.toFixed(1)+' L';$('servicePresenceLabel').textContent=services.presence?'Detectada':'Sin presencia';
 const max=Math.max(4,...services.trend,services.limit+1);const points=services.trend.map((v,i)=>`${30+i*555/(services.trend.length-1)},${145-v*125/max}`).join(' ');$('powerTrendLine').setAttribute('points',points);
 let alert=services.power>services.limit;
 services.last=alert?`Alarma: ${services.power.toFixed(1)} kW supera el umbral de ${services.limit.toFixed(1)} kW.`:!services.presence&&services.eco&&services.lights?'Modo ahorro: iluminación desactivada por ausencia.':'Servicios operando dentro del umbral.';
 signal('serviceSignals',[['I14 Presencia',services.presence],['Q9 Luces',actualLights()],['Q10 Clima',services.hvac],['Q11 Alarma',alert],['Agua',services.water]]);
 report('serviceMessage',services.last,alert?'bad':'good');
}
function renderDashboard(){$('dashParking').textContent=`${parking.count} / ${CAPACITY}`;$('dashParkingSub').textContent=`${CAPACITY-parking.count} lugares libres`;$('dashDoor').textContent=door.locked?'Bloqueada':({closed:'Cerrada',open:'Abierta',opening:'Abriendo',closing:'Cerrando'}[door.state]);$('dashDoorSub').textContent=door.obstacle?'Obstrucción detectada':'Control de proximidad';$('dashLift').textContent=`Piso ${Math.round(lift.pos)}`;$('dashLiftSub').textContent=lift.emergency?'Parada de emergencia':lift.mode==='moving'?'En movimiento':lift.mode==='doors'?'Puertas abiertas':'Disponible';$('dashPower').textContent=`${services.power.toFixed(1)} kW`;$('dashPowerSub').textContent=services.power>services.limit?'Sobre umbral':'Consumo ilustrativo';}
function renderLog(){const target=$('logEntries');if(!target)return;target.innerHTML=events.length?events.slice(0,45).map(e=>`<div class="event-row"><time>${escapeHtml(e.time)}</time><b>${escapeHtml(e.module)}</b><span>${escapeHtml(e.message)}</span></div>`).join(''):'<p class="muted">Todavía no hay eventos. Utiliza alguno de los controles.</p>';}
function escapeHtml(str){return String(str).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));}
function render(){showClock();renderParking();renderDoor();renderLift();renderServices();renderDashboard();}
function advance(dt){simulationSeconds+=dt;
 if(parking.entrySensor&&simulationSeconds>=parking.entryUntil)parking.entrySensor=false;
 if(parking.exitSensor&&simulationSeconds>=parking.exitUntil)parking.exitSensor=false;
 updateDoor(dt);updateLift(dt);updateServices(dt);
 render();
}
function resetAll(){simulationSeconds=0;paused=false;initialState();
 for(const [id,value] of Object.entries({parkingAuto:true,parkingFault:false,doorObstacle:false,doorLock:false,liftObstacle:false,liftStop:false,servicePresence:true,serviceLights:true,serviceHvac:false,serviceWater:false,serviceEco:true}))$(id).checked=value;
 $('powerLimit').value='3.0';log('Sistema','Simulación inicializada');render();}
function wire(){
 $('carEnter').addEventListener('click',enterCar);$('carExit').addEventListener('click',exitCar);
 $('parkingFill').addEventListener('click',()=>{parking.count=CAPACITY;parking.entryUntil=0;parking.exitUntil=0;parking.entrySensor=false;parking.exitSensor=false;parking.last='Estacionamiento completo: entrada bloqueada.';log('Estacionamiento','Capacidad ajustada a máximo (prueba)');render();});
 $('parkingClear').addEventListener('click',()=>{parking.count=0;parking.entryUntil=0;parking.exitUntil=0;parking.entrySensor=false;parking.exitSensor=false;parking.last='Estacionamiento vacío.';log('Estacionamiento','Aforo restablecido a cero (prueba)');render();});
 $('parkingAuto').addEventListener('change',e=>{parking.auto=e.target.checked;parking.last=parking.auto?'Control automático habilitado.':'Control automático deshabilitado.';log('Estacionamiento',parking.last);render();});
 $('parkingFault').addEventListener('change',e=>{parking.fault=e.target.checked;parking.last=parking.fault?'Fallo de sensor activado.':'Fallo de sensor resuelto.';log('Estacionamiento',parking.last);render();});
 $('doorApproach').addEventListener('click',approachDoor);$('doorForceClose').addEventListener('click',closeDoor);
 $('doorObstacle').addEventListener('change',e=>{door.obstacle=e.target.checked;if(door.obstacle){door.last='Obstáculo detectado. El cierre se impide.';if(door.state==='closing')door.state='opening';}else if(door.state==='open'){door.openedAt=simulationSeconds;door.last='Obstáculo despejado. Se reinicia espera de cierre.';}log('Acceso',door.obstacle?'Obstáculo detectado':'Obstáculo retirado');render();});
 $('doorLock').addEventListener('change',e=>{door.locked=e.target.checked;if(door.locked&&door.state==='closing'){door.state='opening';}door.last=door.locked?'Puerta en modo fuera de servicio.':'Puerta nuevamente disponible.';log('Acceso',door.last);render();});
 $('floorButtons').innerHTML=[1,2,3,4,5].map(n=>`<button type="button" class="floor-btn" data-floor="${n}" aria-label="Solicitar piso ${n}">${n}</button>`).join('');
 $('floorButtons').addEventListener('click',e=>{let b=e.target.closest('[data-floor]');if(b)callFloor(Number(b.dataset.floor));});
 $('liftDoorOpen').addEventListener('click',()=>{openLiftDoors();render();});$('liftDoorClose').addEventListener('click',()=>{closeLiftDoors();render();});
 $('liftObstacle').addEventListener('change',e=>{lift.obstacle=e.target.checked;lift.last=lift.obstacle?'Fotocelda obstruida: no se cierran puertas.':'Fotocelda despejada.';if(!lift.obstacle&&lift.mode==='doors')lift.doorUntil=simulationSeconds+duration.liftDoor;log('Elevador',lift.last);render();});
 $('liftStop').addEventListener('change',e=>{lift.emergency=e.target.checked;lift.last=lift.emergency?'Paro de emergencia activado. Movimiento suspendido.':'Emergencia liberada: se reanuda la simulación.';log('Elevador',lift.last);render();});
 for(const [id,field] of [['servicePresence','presence'],['serviceLights','lights'],['serviceHvac','hvac'],['serviceWater','water'],['serviceEco','eco']]){$(id).addEventListener('change',e=>{services[field]=e.target.checked;log('Servicios',`${field}: ${services[field]?'activado':'desactivado'}`);render();});}
 $('powerLimit').addEventListener('change',e=>{const val=Number(e.target.value);services.limit=Number.isFinite(val)?Math.max(.5,Math.min(10,val)):3;e.target.value=services.limit.toFixed(1);log('Servicios',`Umbral de alarma ajustado a ${services.limit} kW`);render();});
 $('pauseAll').addEventListener('click',()=>{paused=!paused;log('Sistema',paused?'Reloj de simulación pausado':'Reloj de simulación reanudado');render();});
 $('resetAll').addEventListener('click',()=>{if(confirm('¿Reiniciar todos los módulos, contadores y registros de la simulación?'))resetAll();});
 $('clearLog').addEventListener('click',()=>{events=[];renderLog();});
 $('exportCsv').addEventListener('click',()=>{const rows=[['Tiempo simulado','Módulo','Evento'],...events.slice().reverse().map(e=>[e.time,e.module,e.message])];const csv='\ufeff'+rows.map(row=>row.map(v=>'"'+String(v).replace(/"/g,'""')+'"').join(',')).join('\r\n');const url=URL.createObjectURL(new Blob([csv],{type:'text/csv;charset=utf-8;'}));const a=document.createElement('a');a.href=url;a.download='registro-automatizacion-edificio.csv';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);});
}
function loop(now){const dt=Math.min(0.1,Math.max(0,(now-lastClock)/1000));lastClock=now;if(!paused)accumulator+=dt*SIM_SPEED;while(accumulator>=STEP){advance(STEP);accumulator-=STEP;}requestAnimationFrame(loop);}
const SIM_SPEED=2,STEP=.1;let accumulator=0;
// Evita hacer avanzar enormes intervalos cuando la pestaña no está visible.
document.addEventListener('visibilitychange',()=>{lastClock=performance.now();accumulator=0;});
initialState();wire();resetAll();requestAnimationFrame(loop);
