'use strict';
(() => {
  const $=id=>document.getElementById(id);
  const state={aspectW:1,aspectH:1,shape:'square',count:4,frame:true,inside:'circle',outside:4,
               ratio:48,feather:true,width:7,selected:'i0'};
  const photos=new Map(), slots=new Map();
  const canvas=$('artwork'), board=$('board');
  let layout,db,drag,nextFrame,noticeTimer,saveTimer,choosing,exporting=false;
  const clamp=(n,min,max)=>Math.max(min,Math.min(max,n));
  // Store crop values by value and share immutable image data between revisions.
  const undo=[], redo=[], urls=new Set(), stored=new Map();
  let lastAction='',lastTime=0,photoGeneration=0;
  let channel;
  function snapshot() {
    return {settings:{...state}, images:[...photos].map(([id,p])=>[id,{...p}])};
  }
  function historyButtons() {
    $('undo').disabled=!undo.length;
    $('redo').disabled=!redo.length;
    const used=new Set([...photos.values()].map(p=>p.url));
    for(const entry of [...undo,...redo]) for(const [,p] of entry.images) used.add(p.url);
    for(const url of urls) if(!used.has(url)) {
      URL.revokeObjectURL(url);
      urls.delete(url);
    }
  }
  function checkpoint(action='') {
    const now=performance.now();
    if(!action || action!==lastAction || now-lastTime>450) {
      undo.push(snapshot());
      if(undo.length>35) undo.shift();
      redo.length=0;
      historyButtons();
    }
    lastAction=action;
    lastTime=now;
  }
  function travel(from,to) {
    if(!from.length || drag) return;
    lastAction='';
    customAspect=false;
    to.push(snapshot());
    const {settings,images}=from.pop();
    Object.assign(state,settings);
    photos.clear();
    for(const [key,p] of images) photos.set(key,p);
    refresh();
    historyButtons();
    save();
  }
  function styleRange(input) {
    const percent=(Number(input.value)-Number(input.min))*100/(Number(input.max)-Number(input.min));
    input.style.setProperty('--pos',percent+'%');
  }
  function notify(message) {
    clearTimeout(noticeTimer);
    $('message').textContent=message;
    $('message').hidden=false;
    noticeTimer=setTimeout(()=>$('message').hidden=true,4200);
  }
  function storageError() {
    if(!$('storage').classList.contains('error')) notify('Local saving is unavailable. Download your PNG before closing this page.');
    $('storage').classList.add('error');
    $('storage').textContent='Local saving unavailable';
  }
  function openDatabase() {
    return new Promise((resolve,reject)=>{
      const request=indexedDB.open('collage-studio',1);
      request.onupgradeneeded=()=>request.result.createObjectStore('studio');
      request.onsuccess=()=>resolve(request.result);
      request.onerror=request.onblocked=()=>reject(request.error);
    });
  }
  function save() {
    clearTimeout(saveTimer);
    if(!db) return;
    try {
      const tx=db.transaction('studio','readwrite');
      tx.onabort=()=>{stored.clear();storageError();};
      const store=tx.objectStore('studio');
      store.put(state,'layout');
      const current=new Map([...photos].map(([id,p])=>[id,p.blob]));
      for(const id of stored.keys()) if(!current.has(id)) {
        store.delete(id);store.delete('crop-'+id);
      }
      for(const [id,file] of current) if(stored.get(id)!==file) store.put(file,id);
      stored.clear();
      for(const [id,file] of current) stored.set(id,file);
      for(const [id,p] of photos) {
        store.put({x:p.x,y:p.y,zoom:p.zoom},'crop-'+id);
      }
    } catch { storageError(); }
  }
  function saveSoon() {
    clearTimeout(saveTimer);
    saveTimer=setTimeout(save,180);
  }
  function loadPhoto(blob,crop={}) {
    return new Promise((resolve,reject)=>{
      const url=URL.createObjectURL(blob), image=new Image();
      image.onload=()=>resolve({image,url,blob,x:0,y:0,zoom:100,...crop});
      image.onerror=()=>{URL.revokeObjectURL(url);reject(new Error('Invalid image'));};
      image.src=url;
    });
  }
  async function restore() {
    db=await openDatabase();
    const saved=await new Promise((resolve,reject)=>{
      const tx=db.transaction('studio','readonly'), store=tx.objectStore('studio');
      const keys=store.getAllKeys(), values=store.getAll();
      tx.oncomplete=()=>resolve(new Map(keys.result.map((key,i)=>[key,values.result[i]])));
      tx.onabort=reject;
    });
    if(saved.has('layout')) Object.assign(state,saved.get('layout'));
    await Promise.all([...saved].filter(([key])=>/^[oi]\d$/.test(key)).map(async ([id,file])=>{
      try { photos.set(id,await loadPhoto(file,saved.get('crop-'+id)));urls.add(photos.get(id).url);stored.set(id,file); }
      catch {notify('A saved photo could not be opened. Please select it again.');}
    }));
  }
  function paint() {
    if(nextFrame) return;
    nextFrame=requestAnimationFrame(()=>{
      nextFrame=0;
      Renderer.paint(canvas,state,layout,photos);
    });
  }
  // Only selection and layout are saved. Switching tools is not an edit.
  let panel='layout',customAspect=false;
  const tabs=['layout','photos'];
  function switchPanel(next,focusTab=false) {
    if(next!=='photos') cancelTransfer();
    const changed=panel!==next;
    panel=next;
    for(const name of tabs) {
      const current=name===panel,button=$(name+'-tab');
      button.setAttribute('aria-selected',String(current));
      button.tabIndex=current?0:-1;
      $(name+'-panel').hidden=!current;
      if(current && focusTab) button.focus();
    }
    if(changed) {
      if(next==='layout') $('layout-panel').scrollTop=0;
      else revealCrop();
    }
    updateSelection();
  }
  function revealCrop() {
    const pane=$('photos-panel');
    if(pane.hidden) return;
    if(window.matchMedia('(max-width:800px)').matches || !photos.has(state.selected) || pane.scrollHeight<=pane.clientHeight) pane.scrollTop=0;
    else pane.scrollTop=Math.max(0,pane.scrollHeight-pane.clientHeight);
  }
  function updateSelection() {
    const editing=panel==='photos';
    for(const [key,entry] of slots) entry.marker?.classList.toggle('active',editing&&key===state.selected);
    const slot=slots.get(state.selected)?.slot;
    if(!slot) return;
    Renderer.selection($('outline'),state,layout,editing?slot:null);
    const touch=window.matchMedia('(pointer:coarse)').matches;
    const filled=photos.has(state.selected);
    const count=layout.slots.filter(s=>photos.has(s.id)).length;
    $('hint').textContent=editing && filled ?
      (touch?'Drag to move · Pinch to zoom':'Drag to move · Scroll to zoom') :
      count<slots.size ? (touch?'Tap + to add a photo':'Click + or drop photos here') :
      (touch?'Tap a photo to edit':'Click a photo to edit');
  }
  function bindPanels() {
    for(const name of tabs) {
      const tab=$(name+'-tab');
      tab.onclick=()=>switchPanel(name);
      tab.onkeydown=e=>{
        if(!['ArrowLeft','ArrowRight','Home','End'].includes(e.key)) return;
        e.preventDefault();
        switchPanel(e.key==='Home'?'layout':e.key==='End'?'photos':name==='layout'?'photos':'layout',true);
      };
    }
    for(const button of document.querySelectorAll('[data-step]')) {
      button.onclick=()=>{
        const select=$(button.dataset.key);
        select.value=Number(select.value)+Number(button.dataset.step);
        select.dispatchEvent(new Event('change'));
      };
    }
  }
  function updateCrop() {
    const photo=photos.get(state.selected);
    $('choose').querySelector('span').textContent=photo?'Replace photo':'Add photo';
    $('reset').hidden=!photo;
    $('crop').hidden=!photo;
    $('empty-photo').hidden=!!photo;
    $('remove').hidden=!photo;
    for(const key of ['zoom','x','y']) {
      $(key).disabled=!photo;
      $(key).value=photo ? Math.round(photo[key]) : key==='zoom'?100:0;
    }
    for(const key of ['zoom','x','y']) styleRange($(key));
    for(const key of ['x','y']) $(key+'-value').textContent=$(key).value+'%';
    $('zoom-value').textContent=$('zoom').value+'%';
  }
  function select(id) {
    state.selected=slots.has(id)?id:'i0';
    for(const [key,entry] of slots) {
      const active=key===state.selected;
      entry.button.setAttribute('aria-pressed',String(active));
      if(active) $('selected').textContent=entry.slot.name;
    }
    updateCrop();
    updateSelection();
    saveSoon();
  }
  // Move whole photo records so zoom and offsets travel with their images.
  function swapSlots(from,to) {
    if(from===to || !slots.has(from) || !slots.has(to) || !photos.has(from)) return;
    const source=photos.get(from), target=photos.get(to);
    const before=slots.get(to).button.getBoundingClientRect().top;
    checkpoint();
    photos.set(to,source);
    if(target) photos.set(from,target);
    else photos.delete(from);
    state.selected=to;
    buildPicker();
    const destination=slots.get(to).button;
    // Keep the drop location stable if the crop panel changes height on mobile.
    $('photos-panel').scrollTop+=destination.getBoundingClientRect().top-before;
    destination.focus({preventScroll:true});
    paint();
    save();
  }

  let transfer=null;
  function cancelTransfer() {
    if(!transfer) return;
    const {button,pointer,ghost,target,scrollFrame}=transfer;
    if(ghost) button.dataset.dragged='true';
    transfer=null;
    cancelAnimationFrame(scrollFrame);
    if(button.hasPointerCapture(pointer)) button.releasePointerCapture(pointer);
    button.classList.remove('drag-source');
    target?.classList.remove('drop-target');
    ghost?.remove();
    $('picker').classList.remove('dragging');
    if(ghost) updateSelection();
  }
  function bindTransfers() {
    const picker=$('picker'), pane=$('photos-panel');
    function underPointer() {
      const {x,y,button}=transfer;
      const slot=document.elementFromPoint(x,y)?.closest('.slot');
      return slot && slot!==button && picker.contains(slot)?slot:null;
    }
    function previewTarget() {
      const target=underPointer();
      if(target===transfer.target) return;
      transfer.target?.classList.remove('drop-target');
      transfer.target=target;
      target?.classList.add('drop-target');
      Renderer.selection($('outline'),state,layout,slots.get(target?.dataset.id)?.slot);
    }
    function scrollAtEdge() {
      if(!transfer?.ghost) return;
      const rect=pane.getBoundingClientRect(), {x,y}=transfer;
      const delta=x<rect.left || x>rect.right || y<rect.top || y>rect.bottom?0:
        Math.min(0,y-rect.top-34)+Math.max(0,y-rect.bottom+34);
      const top=pane.scrollTop;
      pane.scrollTop+=Math.sign(delta)*Math.ceil(Math.abs(delta)/3);
      if(top!==pane.scrollTop) previewTarget();
      transfer.scrollFrame=requestAnimationFrame(scrollAtEdge);
    }
    picker.addEventListener('pointerdown',e=>{
      const button=e.target.closest('.slot.filled');
      if(!button || e.button!==0 || !e.isPrimary || transfer || drag || slots.size<2) return;
      delete button.dataset.dragged;
      button.setPointerCapture(e.pointerId);
      transfer={button,pointer:e.pointerId,x:e.clientX,y:e.clientY,target:null};
    });
    picker.addEventListener('pointermove',e=>{
      const t=transfer;
      if(!t || t.pointer!==e.pointerId) return;
      if(!t.ghost) {
        if(Math.hypot(e.clientX-t.x,e.clientY-t.y)<6) return;
        t.ghost=t.button.querySelector('.slot-mark').cloneNode();
        t.ghost.className='drag-photo';
        t.ghost.setAttribute('aria-hidden','true');
        document.body.append(t.ghost);
        t.button.classList.add('drag-source');
        picker.classList.add('dragging');
        t.scrollFrame=requestAnimationFrame(scrollAtEdge);
      }
      t.x=e.clientX;t.y=e.clientY;
      t.ghost.style.left=t.x+'px';
      t.ghost.style.top=t.y+'px';
      previewTarget();
    });
    picker.addEventListener('pointerup',e=>{
      const t=transfer;
      if(!t || t.pointer!==e.pointerId) return;
      t.x=e.clientX;t.y=e.clientY;
      const destination=t.ghost && underPointer();
      cancelTransfer();
      if(destination) swapSlots(t.button.dataset.id,destination.dataset.id);
    });
    for(const event of ['pointercancel','lostpointercapture']) {
      picker.addEventListener(event,e=>{if(transfer?.pointer===e.pointerId) cancelTransfer();});
    }
    document.addEventListener('keydown',e=>{if(e.key==='Escape') cancelTransfer();});
    window.addEventListener('blur',cancelTransfer);
  }
  function buildPicker() {
    cancelTransfer();
    $('picker').replaceChildren();
    $('markers').replaceChildren();
    slots.clear();
    for(const outer of layout.hasOuter?[false,true]:[false]) {
      const band=document.createElement('div'), label=document.createElement('p'), group=document.createElement('div');
      band.className='picker-band';
      label.className='picker-label';
      label.textContent=outer?'Outer frame':state.frame?'Inner sections':'Sections';
      group.className='slot-picker';
      group.setAttribute('role','group');
      group.setAttribute('aria-label',label.textContent);
      if(state.frame) band.append(label);
      band.append(group);
      $('picker').append(band);
      for(const slot of layout.slots.filter(item=>item.outer===outer)) {
        const button=document.createElement('button'), thumb=document.createElement('span');
        button.className='slot';
        button.dataset.id=slot.id;
        button.setAttribute('aria-label',slot.name);
        button.title=slot.name;
        thumb.className='slot-mark';
        thumb.style.backgroundColor=slot.color;
        const photo=photos.get(slot.id);
        let marker;
        if(photo) {
          thumb.style.backgroundImage='url("'+photo.url+'")';
          if(layout.slots.length>1) {
            button.classList.add('filled');
            button.title=slot.name+' · Drag to another section';
          }
        }
        else {
          marker=document.createElement('span');
          marker.className='marker';
          marker.setAttribute('aria-hidden','true');
          marker.style.left=100*slot.marker.x+'%';
          marker.style.top=100*slot.marker.y+'%';
          marker.style.width='clamp(14px,'+Math.min(9,slot.space*67)+'%,42px)';
          $('markers').append(marker);
        }
        button.append(thumb,String(slot.i+1));
        group.append(button);
        button.onclick=e=>{
          if(e.detail && button.dataset.dragged) return;
          select(slot.id);
          revealCrop();
        };
        slots.set(slot.id,{slot,button,marker});
      }
    }
    const used=[...slots.keys()].filter(key=>photos.has(key)).length;
    $('swap-tip').hidden=!used || slots.size<2;
    $('progress').textContent=used+'/'+slots.size;
    $('progress').setAttribute('aria-label',used+' of '+slots.size+' filled');
    $('import').disabled=used===slots.size;
    select(state.selected);
  }
  function showAspect() {
    const {width,height}=layout, aspect=width/height;
    const value=state.aspectW+':'+state.aspectH;
    const preset=[...$('aspect').options].some(opt=>opt.value===value);
    $('aspect').value=preset && !customAspect?value:'custom';
    document.querySelector('.aspect-inputs').hidden=$('aspect').value!=='custom';
    for(const key of ['aspectW','aspectH']) {
      if(document.activeElement!==$(key)) $(key).value=state[key];
    }
    $('dimensions').textContent=width+' × '+height+' px';
    const preview=Geometry.dimensions(state,800);
    if(canvas.width!==preview.width) canvas.width=preview.width;
    if(canvas.height!==preview.height) canvas.height=preview.height;
    if($('outline').width!==preview.width) $('outline').width=preview.width;
    if($('outline').height!==preview.height) $('outline').height=preview.height;
    board.style.aspectRatio=width+' / '+height;
    board.style.setProperty('--aspect',aspect);
    const square=width===height;
    $('shape').classList.toggle('oblong',!square);
    for(const btn of $('shape').children) {
      const round=btn.dataset.shape==='circle';
      btn.lastChild.textContent=round?(square?'Circle':'Ellipse'):(square?'Square':'Rectangle');
    }
    const measure=state.inside==='circle'?'diameter':state.shape==='circle'?'diagonal':'side';
    $('ratio-label').textContent='Inner '+measure;
    $('ratio-label').title='Percentage of the '+(square?'canvas width':'shorter canvas side');
  }
  function changeAspect(w,h,group='') {
    if(w!==state.aspectW || h!==state.aspectH) {
      checkpoint(group);
      state.aspectW=w;
      state.aspectH=h;
      refresh();
    } else showAspect();
  }
  function bindAspect() {
    $('aspect').onchange=()=>{
      customAspect=$('aspect').value==='custom';
      if(customAspect) {
        showAspect();
        $('aspectW').focus();$('aspectW').select();
      } else changeAspect(...$('aspect').value.split(':').map(Number));
    };
    $('swap').onclick=()=>changeAspect(state.aspectH,state.aspectW);
    const inputs=[$('aspectW'),$('aspectH')];
    function valid() {
      const [w,h]=inputs.map(el=>el.valueAsNumber);
      return inputs.every(el=>el.validity.valid && el.value) && w/h>=.1 && w/h<=10;
    }
    for(const input of inputs) {
      input.onfocus=()=>input.select();
      input.oninput=()=>{
        if(valid()) changeAspect(...inputs.map(el=>el.valueAsNumber),'aspect-'+input.id);
        else $('aspect').value='custom';
      };
      input.onkeydown=e=>{
        if(e.key==='Enter') input.blur();
      };
    }
    document.querySelector('.aspect-inputs').addEventListener('focusout',e=>{
      if(inputs.includes(e.relatedTarget)) return;
      if(!valid()) notify('Use positive values with a ratio between 1:10 and 10:1.');
      showAspect();
    });
  }
  function refresh() {
    layout=Geometry.layout(state);
    board.classList.toggle('circle',state.shape==='circle');
    for(const key of ['shape','inside']) {
      for(const btn of $(key).children) btn.setAttribute('aria-pressed',String(btn.dataset.shape===state[key]));
    }
    for(const el of document.querySelectorAll('.frame-only')) el.hidden=!state.frame;
    $('count-label').textContent=state.frame?'Inner sections':'Section count';
    showAspect();
    for(const key of ['frame','feather']) $(key).checked=state[key];
    for(const key of ['count','outside','ratio','width']) $(key).value=state[key];
    for(const key of ['ratio','width']) $(key+'-value').textContent=state[key]+'%';
    styleRange($('ratio'));styleRange($('width'));
    for(const button of document.querySelectorAll('[data-step]')) {
      const {key,step}=button.dataset;
      const label=$(key+'-label').textContent.toLowerCase();
      button.setAttribute('aria-label',(step==='1'?'Increase ':'Decrease ')+label);
      button.disabled=step==='1'?state[key]>=10:state[key]<=1;
    }
    $('transition').hidden=!state.feather;
    $('feather-note').textContent=state.feather?'Blend edges between all photos.':'Section edges are sharp.';
    buildPicker();
    paint();
  }
  // Discard all sections, including those hidden by a change in the layout.
  function discardPhotos() {
    photoGeneration++;
    cancelTransfer();
    for(const id of pointers.keys()) if(canvas.hasPointerCapture(id)) canvas.releasePointerCapture(id);
    pointers.clear();
    pinch=drag=choosing=null;
    $('file').value='';
    photos.clear();
    stored.clear();
    undo.length=redo.length=0;
    lastAction='';
    historyButtons(); // Revokes all unreferenced blob URLs.
    state.selected='i0';
    buildPicker();
    clearTimeout(saveTimer);
    $('photos-panel').scrollTop=0;
    paint();
  }
  function bindClear() {
    const dialog=$('clear-dialog');
    // Keep an older open tab from restoring the cleared draft on pagehide.
    if(location.origin!=='null' && typeof BroadcastChannel==='function') {
      channel=new BroadcastChannel('collage-studio-photos');
      channel.onmessage=e=>{
        if(e.data!=='clear') return;
        dialog.close();
        discardPhotos();
        notify('Photos cleared in another tab.');
      };
    }
    $('clear').onclick=()=>dialog.showModal();
    $('cancel-clear').onclick=()=>dialog.close();
    $('confirm-clear').onclick=()=>{
      dialog.close();
      discardPhotos();
      channel?.postMessage('clear');
      const failed=()=>{
        $('clear').disabled=false;
        storageError();
        notify('Canvas cleared. Could not verify deletion of the local photo cache.');
      };
      if(!db) return failed();
      $('clear').disabled=true;
      try {
        const tx=db.transaction('studio','readwrite');
        tx.onabort=failed;
        tx.oncomplete=()=>{
          $('clear').disabled=false;
          notify('Photos and local cache cleared. Layout kept.');
        };
        // One transaction drops old blobs and crops, including unreadable entries.
        const store=tx.objectStore('studio');
        store.clear();
        store.put(state,'layout');
      } catch { failed(); }
    };
  }
  function choose(id) {
    choosing=id;
    $('file').multiple=!photos.has(id);
    $('file').value='';
    $('file').click();
  }
  async function insert(id,files) {
    if($('clear-dialog').open) return;
    const generation=photoGeneration;
    const list=Array.from(files).filter(f=>!f.type || f.type.startsWith('image/'));
    if(!list.length) return notify('Choose an image file to continue.');
    const keys=[...slots.keys()];
    const start=Math.max(0,keys.indexOf(id));
    const targets=keys.slice(start).concat(keys.slice(0,start)).filter(key=>key===id || !photos.has(key));
    if(!targets.length) return notify('All sections are filled. Select a section to replace its photo.');
    const loaded=[];
    for(const file of list) {
      if(loaded.length>=targets.length) break;
      try {loaded.push(await loadPhoto(file));} catch { /* Continue with other valid images. */ }
      if(generation!==photoGeneration) {
        for(const photo of loaded) URL.revokeObjectURL(photo.url);
        return;
      }
    }
    if(!loaded.length) return notify('Could not open this image. Try a PNG, JPEG or WebP file.');
    checkpoint();
    loaded.forEach((photo,i)=>{
      urls.add(photo.url);
      photos.set(targets[i],photo);
    });
    state.selected=targets[0];
    buildPicker();
    switchPanel('photos');
    revealCrop();
    paint();
    save();
    if(loaded.length!==list.length) notify('Added '+loaded.length+' of '+list.length+' photos. Check free sections and file types.');
    else if(loaded.length>1) notify('Added '+loaded.length+' photos.');
  }
  function position(event) {
    const rect=canvas.getBoundingClientRect();
    return {x:(event.clientX-rect.left)/rect.width,y:(event.clientY-rect.top)/rect.height};
  }
  function hit(event) {
    const {x,y}=position(event);
    return layout.hit(x,y);
  }
  const pointers=new Map();
  let pinch=null, hover;
  function span() {
    const [a,b]=[...pointers.values()];
    return Math.max(.001,Math.hypot((a.x-b.x)*layout.width/layout.height,a.y-b.y));
  }
  function zoomAt(photo,slot,p,target) {
    const previous=photo.zoom;
    photo.zoom=clamp(Math.round(target),25,400);
    const factor=photo.zoom/previous;
    for(const axis of ['x','y']) {
      const size=axis==='x'?slot.w:slot.h;
      const offset=100*((p[axis]-slot[axis])/size-.5);
      photo[axis]=clamp(offset+(photo[axis]-offset)*factor,-100,100);
    }
    updateCrop();paint();saveSoon();
  }
  function endDrag(event) {
    if(!pointers.delete(event.pointerId)) return;
    if(canvas.hasPointerCapture(event.pointerId)) canvas.releasePointerCapture(event.pointerId);
    if(pinch) {pinch=null;drag=null;}
    if(!drag || drag.pointer!==event.pointerId) return;
    const {slot,photo}=drag;
    drag=null;
    canvas.style.cursor=photo?'grab':'pointer';
    if(event.type==='pointerup' && !photo && hit(event)?.id===slot.id) choose(slot.id);
    saveSoon();
  }
  function gestures() {
    canvas.onpointerdown=e=>{
      if(e.button!==0) return;
      if(drag && drag.photo && pointers.size===1 && e.pointerType==='touch') {
        pointers.set(e.pointerId,position(e));
        canvas.setPointerCapture(e.pointerId);
        if(!drag.saved) {checkpoint();drag.saved=true;}
        const [a,b]=[...pointers.values()];
        pinch={distance:span(),photo:{...drag.photo},center:{x:(a.x+b.x)/2,y:(a.y+b.y)/2}};
        return;
      }
      if(!e.isPrimary || drag) return;
      const slot=hit(e);
      if(!slot) return;
      select(slot.id);
      switchPanel('photos');
      revealCrop();
      const photo=photos.get(slot.id);
      pointers.set(e.pointerId,position(e));
      drag={slot,photo,pointer:e.pointerId,start:position(e),x:photo?.x,y:photo?.y};
      canvas.setPointerCapture(e.pointerId);
      canvas.style.cursor=photo?'grabbing':'pointer';
    };
    canvas.onpointermove=e=>{
      if(!drag) {
        const slot=hit(e);
        canvas.style.cursor=!slot?'default':photos.has(slot.id)?'grab':'pointer';
        const marker=slots.get(slot?.id)?.marker;
        if(hover!==marker) {
          hover?.classList.remove('hover');hover=marker;
          hover?.classList.add('hover');
        }
        return;
      }
      if(!drag.photo || !pointers.has(e.pointerId)) return;
      const p=position(e);
      pointers.set(e.pointerId,p);
      if(pinch) {
        Object.assign(drag.photo,pinch.photo);
        zoomAt(drag.photo,drag.slot,pinch.center,pinch.photo.zoom*span()/pinch.distance);
        return;
      }
      if(!drag.saved) {checkpoint();drag.saved=true;}
      drag.photo.x=clamp(drag.x+(p.x-drag.start.x)*100/drag.slot.w,-100,100);
      drag.photo.y=clamp(drag.y+(p.y-drag.start.y)*100/drag.slot.h,-100,100);
      updateCrop();paint();saveSoon();
    };
    canvas.onpointerleave=()=>{hover?.classList.remove('hover');hover=null;};
    canvas.onpointerup=canvas.onpointercancel=canvas.onlostpointercapture=endDrag;
    canvas.addEventListener('wheel',e=>{
      const slot=hit(e),photo=photos.get(slot?.id);
      if(!photo || drag || e.ctrlKey || e.metaKey) return;
      e.preventDefault();
      if(state.selected!==slot.id) select(slot.id);
      if(panel!=='photos') switchPanel('photos');
      checkpoint('wheel-'+slot.id);
      zoomAt(photo,slot,position(e),photo.zoom*Math.exp(-clamp(e.deltaY*(e.deltaMode?16:1),-120,120)*.0015));
    },{passive:false});
    const area=document.querySelector('.workspace');
    area.ondragover=e=>{e.preventDefault();area.classList.add('over');};
    area.ondragleave=e=>{if(!area.contains(e.relatedTarget))area.classList.remove('over');};
    area.ondrop=e=>{
      e.preventDefault();area.classList.remove('over');
      const slot=hit(e);
      insert(e.dataTransfer.files.length>1 && photos.has(slot?.id)?null:slot?.id,e.dataTransfer.files);
    };
    document.addEventListener('paste',e=>{
      if(e.clipboardData?.files.length) insert(state.selected,e.clipboardData.files);
    });
    document.addEventListener('keydown',e=>{
      if(e.target.type==='number' || $('clear-dialog').open) return;
      if(e.ctrlKey||e.metaKey) {
        const key=e.key.toLowerCase();
        if(key==='z'||key==='y') {
          e.preventDefault();
          $(key==='y'||e.shiftKey?'redo':'undo').click();
        }
      }
    });
  }
  async function download() {
    if(exporting) return;
    exporting=true;
    const button=$('export'), label=button.querySelector('span');
    button.disabled=true;
    label.textContent='Exporting…';
    const result=document.createElement('canvas');
    try {
      await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
      result.width=layout.width;
      result.height=layout.height;
      Renderer.paint(result,state,layout,photos,false);
      const blob=await new Promise(resolve=>result.toBlob(resolve,'image/png'));
      if(!blob) throw new Error('Empty PNG');
      const link=document.createElement('a');
      link.href=URL.createObjectURL(blob);
      link.download='collage.png';
      document.body.append(link);
      link.click();
      link.remove();
      setTimeout(()=>URL.revokeObjectURL(link.href),60000);
    } catch { notify('Export failed. Free some memory and try again.'); }
    finally {
      result.width=0;
      exporting=false;
      button.disabled=false;
      label.textContent='Download PNG';
    }
  }
  function bind() {
    bindPanels();
    bindTransfers();
    bindClear();
    bindAspect();
    for(const key of ['shape','inside']) {
      for(const btn of $(key).children) btn.onclick=()=>{if(state[key]!==btn.dataset.shape){checkpoint();state[key]=btn.dataset.shape;refresh();}};
    }
    for(const key of ['frame','feather']) $(key).onchange=()=>{checkpoint();state[key]=$(key).checked;refresh();};
    for(const key of ['count','outside']) {
      for(let i=1;i<=10;i++) $(key).add(new Option(i,i));
      $(key).onchange=()=>{checkpoint();state[key]=Number($(key).value);refresh();};
    }
    for(const key of ['ratio','width']) $(key).oninput=()=>{
      checkpoint(key);
      state[key]=Number($(key).value);
      styleRange($(key));
      if(key==='ratio') refresh();
      else {
        $('width-value').textContent=state.width+'%';
        paint();saveSoon();
      }
    };
    for(const key of ['zoom','x','y']) $(key).oninput=()=>{
      const photo=photos.get(state.selected);
      if(!photo) return;
      checkpoint(state.selected+key);
      photo[key]=Number($(key).value);
      updateCrop();paint();saveSoon();
    };
    $('reset').onclick=()=>{
      checkpoint();
      const photo=photos.get(state.selected);
      if(photo) Object.assign(photo,{x:0,y:0,zoom:100});
      updateCrop();paint();saveSoon();
    };
    $('choose').onclick=()=>choose(state.selected);
    $('file').onchange=()=>insert(choosing,$('file').files);
    $('import').onclick=()=>choose(null);
    $('undo').onclick=()=>travel(undo,redo);
    $('redo').onclick=()=>travel(redo,undo);
    $('remove').onclick=()=>{
      checkpoint();photos.delete(state.selected);
      buildPicker();paint();save();
    };
    $('export').onclick=download;
    gestures();
    window.addEventListener('pagehide',save);
    document.addEventListener('visibilitychange',()=>{if(document.hidden)save();});
  }
  async function start() {
    try { await restore(); } catch {storageError();}
    bind();refresh();
    new ResizeObserver(()=>updateSelection()).observe(board);
  }
  start();
})();
