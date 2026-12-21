const {readFileSync} = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const assert = require('node:assert/strict');

function harness() {
 const surface = new EventTarget(), window = new EventTarget();
 let time = 0, playing = true, count = 0;
 const src = readFileSync(path.join(__dirname, '../src/mouse-dash'), 'utf8');
 const bind = vm.runInNewContext(src + '\nbindMouseDash', {window, performance:{now:()=>time}});
 bind(surface, ()=>playing, ()=>count++);
 return {
  emit(type, fields={}) {
   const event = Object.assign(new Event(type,{cancelable:true}), {button:2}, fields);
   const target = ['pointerup','mouseup','blur','pointercancel'].includes(type) ? window : surface;
   target.dispatchEvent(event);
   return event;
  },
  wait(ms) { time += ms; },
  pause() { playing = false; },
  get count() { return count; }
 };
}

for (const sequence of [
 ['pointerdown','mousedown','contextmenu','pointerup','mouseup'],
 ['pointerdown','mousedown','pointerup','mouseup','contextmenu'],
 ['mousedown','contextmenu','mouseup'], ['contextmenu'], ['pointerdown','pointerup']
]) {
 const test = harness();
 for (const event of sequence) test.emit(event);
 assert.equal(test.count, 1, sequence.join(' '));
}
{
 const test = harness();
 assert.equal(test.emit('pointerdown',{button:0,ctrlKey:true,pointerType:'mouse'}).defaultPrevented,true);
 test.emit('mousedown',{button:0,ctrlKey:true});
 test.wait(4000); test.emit('contextmenu'); test.emit('mouseup',{buttons:0});
 assert.equal(test.count,1,'No second dash on a long hold');
 test.emit('pointerdown');
 assert.equal(test.count,2,'Next press works immediately after release');
}
{
 const test = harness();
 test.emit('pointerdown',{button:0,pointerType:'touch'});test.emit('contextmenu',{button:0});
 assert.equal(test.count,0,'Touch and long-press keep their own controls');
 test.emit('pointerdown',{button:2,pointerType:'mouse'});
 test.wait(1000);test.emit('pointerdown',{button:2,pointerType:'mouse'});
 assert.equal(test.count,2,'A missing release cannot lock the next gesture');
 test.emit('blur');test.pause();test.emit('mousedown');test.emit('contextmenu');
 assert.equal(test.count,2,'No new dash while paused');
}
console.log('Secondary click, Mac Control-click, context menu, touch and release cases passed');
