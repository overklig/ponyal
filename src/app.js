if(location.protocol==='file:'){
  const config=document.createElement('script')
  config.src='./src/local.js'
  document.head.append(config)
}
let db={lessons:[]}
function makeCode(){let code;do{const letters=Array.from({length:3},()=>String.fromCharCode(65+Math.floor(Math.random()*26))).join('');const digits=String(Math.floor(Math.random()*1000)).padStart(3,'0');code=letters+digits}while(db&&db.lessons.some(x=>x.code===code));return code}
let cloudActive=false, activeCode='', selectedLevel='', toastTimer
const $=s=>document.querySelector(s);const esc=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
function active(){return db.lessons.find(x=>x.code===activeCode)||db.lessons[0]}
function notify(msg){const t=$('#toast');t.textContent=msg;t.classList.add('show');clearTimeout(toastTimer);toastTimer=setTimeout(()=>t.classList.remove('show'),2200)}
function render(){const lesson=active();if(!lesson)return;const required=['#stat-responses','#stat-lessons','#stat-help','#active-subject','#active-title','#active-class','#active-code','#chart-total','#lesson-select','#bar-chart','#lesson-list','#empty-question','#question-list','#student-subject','#feedback-title'];if(required.some(selector=>!$(selector)))return;activeCode=lesson.code;renderStats();$('#active-subject').textContent=lesson.subject;$('#active-title').textContent=lesson.title;$('#active-class').textContent=lesson.className+' · '+lesson.created;$('#active-code').textContent=lesson.code;$('#chart-total').textContent=lesson.responses.length;$('#lesson-select').innerHTML=db.lessons.map(x=>`<option value="${esc(x.code)}" ${x.code===lesson.code?'selected':''}>${esc(x.title)}</option>`).join('');
$('#bar-chart').innerHTML=feedback(lesson)
$('#lesson-list').innerHTML=lessonList(db.lessons.slice(0,5));questions(db.lessons,true)}
let activeRole=''
let switchingRole=false
async function switchRole(name){
  const account=accountProfile
  if(!account)return
  {
    if(!account.can_switch_roles||switchingRole||activeRole===name)return
    switchingRole=true
    const previousRole=activeRole
    activeRole=name
    const layout=$('.layout')
    layout.inert=true
    document.querySelectorAll('.mode-button').forEach(button=>button.disabled=true)
    try{
      await loadCloudData(account)
      if(account!==accountProfile)return
      studentLesson=''
      clearPhoto()
      field.value=''
      field.oninput()
    }catch{
      if(account===accountProfile)activeRole=previousRole
      notify('Не удалось открыть режим. Попробуй ещё раз.')
      return
    }finally{
      switchingRole=false
      layout.inert=false
      document.querySelectorAll('.mode-button').forEach(button=>button.disabled=false)
    }
  }
  showView(name)
  if(name==='teacher')setTeacherTab(tab,true,detail)
  else if(location.hash.startsWith('#tab='))history.replaceState(null,'',location.pathname+location.search)
}
function displayName(fallback='Аккаунт'){
  return accountProfile?.display_name?.trim()||fallback
}
function updateAccountHeader(role){
  const name=displayName(role==='student'?'Ученик':'Пользователь')
  const label=$('#account-name')
  label.hidden=!accountProfile
  label.textContent=accountProfile?name:''
  $('.topbar .avatar').textContent=Array.from(name)[0].toUpperCase()
}
function showView(name){if(accountProfile)name=activeRole
closeProfile()
if(location.hash==='#tab=profile')history.replaceState(null,'',returnHash||'#tab=overview')
updateAccountHeader(name)
const student=name==='student';document.body.classList.toggle('student-session',student);$('#teacher-view').hidden=student;$('#student-view').hidden=!student;document.querySelectorAll('.mode-button').forEach(b=>b.classList.toggle('active',b.dataset.view===name));$('.mode-switch').hidden=!!accountProfile&&!accountProfile.can_switch_roles
$('#student-answers-hint').hidden=!cloudActive
if(student){
showStudentPanel('respond')
resetFeedbackSlider()
$('#join-form').hidden=false;$('#feedback-form').hidden=true;$('#success-card').hidden=true;$('#lesson-code').value=location.hash.startsWith('#lesson=')?location.hash.slice(8,14):'';if($('#lesson-code').value)joinLesson($('#lesson-code').value)}}
document.querySelectorAll('.mode-button').forEach(b=>b.addEventListener('click',()=>switchRole(b.dataset.view)))

let joinRequest=0
async function joinLesson(rawCode){
  const code=rawCode.trim().toUpperCase()
  const request=++joinRequest
  const account=accountProfile
  const isCurrent=()=>request===joinRequest&&account===accountProfile&&!$('#student-view').hidden
  const err=$('#code-error')
  function fail(message){
    if(isCurrent()){err.textContent=message;err.hidden=false}
    return false
  }
  if(!/^[A-Z]{3}[0-9]{3}$/.test(code))return fail('Введи три латинские буквы и три цифры.')
  let lesson
  if(!account)return false
    const result=await supabaseClient.rpc('join_lesson_by_code',{input_code:code})
    if(!isCurrent())return false
    if(result.error||!result.data?.length)return fail('Этот урок не найден или закрыт. Проверь код у учителя.')
    await loadCloudData(account)
    if(!isCurrent())return false
    lesson=db.lessons.find(item=>item.dbId===result.data[0].lesson_id)
  if(!lesson)return fail('Не нашли открытый урок с таким кодом. Проверь его у учителя.')
  studentLesson=activeCode=lesson.code
  err.hidden=true
  $('#student-subject').textContent=lesson.subject
  $('#feedback-title').textContent=lesson.title
  $('#join-form').hidden=true
  $('#feedback-form').hidden=false
  return true
}
$('#join-form').addEventListener('submit',async e=>{e.preventDefault();try{if(await joinLesson($('#lesson-code').value))resetFeedbackSlider()}catch{notify('Не удалось подключиться к уроку')}});$('#change-code').addEventListener('click',()=>{$('#feedback-form').hidden=true;$('#join-form').hidden=false;field.value='';field.oninput();clearPhoto();selectedLevel='';document.querySelectorAll('.answers button').forEach(x=>x.classList.remove('selected'));$('#send-answer').disabled=true});
let answerSubmitting=false,pendingCloudSubmission=null;
$('#feedback-form').addEventListener('submit',async e=>{
  e.preventDefault();
  if(answerSubmitting||!selectedLevel)return;
  if(processing)return notify('Подожди, пока загрузится фото')

  const button=$('#send-answer'),lesson=db.lessons.find(l=>l.code===studentLesson)
  if(!lesson)return notify('Введи код урока заново')
  snap()
  answerSubmitting=true;
  if(button){button.disabled=true;button.textContent='Отправляем…'}
  let submitted=false;
  $('#feedback-form').inert=true;
  try{
    const question=await composeQuestion(lesson)
    if(cloudActive){
      const level=Number($('#understanding-slider').value)/25+1;
      const pending=pendingCloudSubmission?.lessonId===lesson.dbId&&pendingCloudSubmission?.studentId===accountProfile.id?pendingCloudSubmission:(pendingCloudSubmission={lessonId:lesson.dbId,studentId:accountProfile.id,responseSaved:false,questionSaved:false});
      if(!pending.responseSaved){
        const response=await supabaseClient.from('responses').insert({lesson_id:lesson.dbId,student_id:accountProfile.id,understanding:level});
        if(response.error)throw response.error;
        pending.responseSaved=true
      }
      if(question&&!pending.questionSaved){
        const inserted=await supabaseClient.from('questions').insert({lesson_id:lesson.dbId,student_id:accountProfile.id,body:question,understanding:level});
        if(inserted.error)throw inserted.error;
        pending.questionSaved=true
      }
      pendingCloudSubmission=null;
      submitted=true;
      try{await loadCloudData(accountProfile)}catch(refreshError){console.error('Ответ сохранён, но данные урока не обновились:',refreshError)}
    }
    submitted=true
  }catch(error){
    notify(pendingCloudSubmission?.responseSaved?'Оценка сохранена. Нажми ещё раз, чтобы отправить вопрос.':(error.message||'Не удалось отправить ответ. Попробуй ещё раз.'))
  }finally{
    $('#feedback-form').inert=false
    answerSubmitting=false;
    if(submitted){
      $('#feedback-form').hidden=true;
      $('#success-card').hidden=false;
      $('#student-question').value='';
      clearPhoto();field.oninput();selectedLevel='';
      if(button)button.textContent='Ответ отправлен';
      notify('Ответ отправлен')
    }else{
      if(button){button.disabled=!selectedLevel;button.textContent='Отправить ответ →'}
    }
  }
});
$('#another-answer').addEventListener('click',()=>{
  if(answerSubmitting)return;
  $('#success-card').hidden=true;
  $('#feedback-form').hidden=false;
  $('#student-question').value='';
  resetFeedbackSlider()
});
$('#scan-qr').addEventListener('click',()=>$('#qr-file').click())
$('#qr-file').addEventListener('change',async event=>{
  const input=event.target
  const file=input.files[0]
  if(!file)return
  const button=$('#scan-qr')
  button.disabled=true
  try{
    if(file.size>12000000)throw Error('Выбери фото до 12 МБ')
    if(!window.jsQR)throw Error('Не загрузился сканер QR. Введи код вручную.')
    const bitmap=await createImageBitmap(file)
    let result
    try{
      const canvas=document.createElement('canvas')
      const scale=Math.min(1,1800/Math.max(bitmap.width,bitmap.height))
      canvas.width=Math.max(1,Math.round(bitmap.width*scale))
      canvas.height=Math.max(1,Math.round(bitmap.height*scale))
      const ctx=canvas.getContext('2d',{willReadFrequently:true})
      ctx.fillStyle='#fff'
      ctx.fillRect(0,0,canvas.width,canvas.height)
      ctx.drawImage(bitmap,0,0,canvas.width,canvas.height)
      const pixels=ctx.getImageData(0,0,canvas.width,canvas.height)
      result=window.jsQR(pixels.data,pixels.width,pixels.height)
    }finally{bitmap.close()}
    if(!result)throw Error('На фото не найден QR-код')
    const value=result.data.trim()
    let code=value
    try{code=new URL(value).hash.match(/^#lesson=([A-Z]{3}[0-9]{3})$/i)?.[1]||''}catch{}
    code=code.toUpperCase()
    if(!/^[A-Z]{3}[0-9]{3}$/.test(code))throw Error('В этом QR нет кода урока')
    $('#lesson-code').value=code
    $('#join-form').requestSubmit()
  }catch(error){notify(error.message||'Не удалось прочитать фото')}
  finally{input.value='';button.disabled=false}
})

const field=$('#student-question')
const studentAttachments=$('#student-attachments')
let selectedFiles=[],processing=false

function clearPhoto(){
  selectedFiles=[]
  studentAttachments.replaceChildren()
  $('#photo-file').value=''
}
$('#attach-photo').onclick=()=>$('#photo-file').click()

async function compressPhoto(file){
  if(file.size>12000000)throw Error('Выбери фото до 12 МБ')
  const bitmap=await createImageBitmap(file)
  const canvas=document.createElement('canvas')
  const context=canvas.getContext('2d',{willReadFrequently:true})
  function draw(maxSize){
    const scale=Math.min(1,maxSize/Math.max(bitmap.width,bitmap.height))
    canvas.width=Math.max(1,Math.round(bitmap.width*scale))
    canvas.height=Math.max(1,Math.round(bitmap.height*scale))
    context.drawImage(bitmap,0,0,canvas.width,canvas.height)
  }
  try{
    draw(1200)
    const pixels=context.getImageData(0,0,canvas.width,canvas.height).data
    for(let alpha=3;alpha<pixels.length;alpha+=4){
      if(pixels[alpha]===255)continue
      const png=canvas.toDataURL('image/png')
      // Base64 uses four characters for every three bytes.
      if(png.length<4000000)return png
      draw(800)
      return canvas.toDataURL('image/png')
    }
    return canvas.toDataURL('image/jpeg',.78)
  }finally{bitmap.close()}
}
const documentFormats={
  pdf:'application/pdf',txt:'text/plain',csv:'text/csv',
  docx:'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xlsx:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  pptx:'application/vnd.openxmlformats-officedocument.presentationml.presentation'
}
async function addAttachments(existing,files){
  const items=[...existing]
  if(items.length+files.length>8)throw Error('Можно прикрепить до 8 файлов и фото.')
  for(const file of files){
    const name=file.name.slice(0,100)
    if(file.type.startsWith('image/')||/\.(?:jpe?g|png|webp|gif|bmp|avif|heic|heif)$/i.test(file.name)){
      const preview=await compressPhoto(file)
      const blob=await (await fetch(preview)).blob()
      items.push({name,preview,blob,kind:'photo',extension:blob.type==='image/png'?'png':'jpg'})
    }else{
      const extension=file.name.split('.').pop().toLowerCase()
      if(!Object.hasOwn(documentFormats,extension))throw Error('Поддерживаются PDF, TXT, CSV, DOCX, XLSX и PPTX.')
      if(file.size>10000000)throw Error('Размер файла должен быть не больше 10 МБ.')
      items.push({name,kind:'file',extension,blob:new Blob([file],{type:documentFormats[extension]})})
    }
  }
  return items
}
{
  const input=$('#photo-file')
  input.onchange=async()=>{
    if(processing||answerSubmitting){input.value='';return}
    processing=true
    try{
      selectedFiles=await addAttachments(selectedFiles,[...input.files])
      studentAttachments.innerHTML=attachmentItems(selectedFiles,true)
    }catch(error){notify(error.message||'Не удалось открыть вложение')}
    finally{processing=false;input.value=''}
  }
}
studentAttachments.onclick=event=>{
  const button=event.target.closest('[data-remove-attachment]')
  if(!button||processing||answerSubmitting)return
  selectedFiles.splice(Number(button.dataset.removeAttachment),1)
  studentAttachments.innerHTML=attachmentItems(selectedFiles,true)
}
document.querySelectorAll('[data-format]').forEach(b=>b.onclick=()=>formatSelection(field,b.dataset.format))
function formatSelection(field,mark){
  const start=field.selectionStart,end=field.selectionEnd
  const word=field.value.slice(start,end)||'текст'
  if(field.value.length+mark.length*2+(start===end?word.length:0)>field.maxLength)return
  field.setRangeText(mark+word+mark,start,end)
  field.focus()
  field.setSelectionRange(start+mark.length,start+mark.length+word.length)
  field.dispatchEvent(new Event('input',{bubbles:true}))
}
function formatted(value){
  return esc(value).replace(/\*\*([^*\n]+)\*\*/g,'<strong>$1</strong>').replace(/_([^_\n]+)_/g,'<em>$1</em>').replace(/~~([^~\n]+)~~/g,'<s>$1</s>')
}
field.oninput=()=>{
  $('#format-preview').innerHTML=formatted(field.value)
  $('#format-preview').hidden=!/\*\*|_|~~/.test(field.value)
}
function unpack(value=''){
  if(value.startsWith('{')){
    try{
      const parsed=JSON.parse(value)
      if(typeof parsed.body==='string'){
        if(parsed.ponyal===1&&typeof parsed.path==='string')
          return {body:parsed.body,files:[{path:parsed.path,kind:'photo',name:'Фото',legacy:true}]}
        if(parsed.ponyal===2&&Array.isArray(parsed.files))
          return {body:parsed.body,files:parsed.files.slice(0,8).filter(item=>item&&typeof item.path==='string')}
      }
    }catch{}
  }
  return {body:value,files:[]}
}
function attachmentItems(files,editable=false,site=false){
  return files.map((item,index)=>{
    const name=esc(String(item.name||'Вложение').slice(0,100))
    const legacy=item.legacy&&/^[a-f0-9-]{36}\/[a-f0-9-]{36}\/[a-f0-9-]{36}\.(jpg|png)$/.test(item.path)
    const current=/^[a-f0-9-]{36}\/[a-f0-9-]{36}\/[a-f0-9-]{36}\/[a-f0-9-]{36}\.(jpg|png|pdf|txt|csv|docx|xlsx|pptx)$/.test(item.path)
    const reviewFile=site&&/^[a-f0-9-]{36}\/[a-f0-9-]{36}\.(jpg|png|pdf|txt|csv|docx|xlsx|pptx)$/.test(item.path)
    const attrs=reviewFile||(!site&&(legacy||current))?` data-attachment="${item.path}" data-bucket="${reviewFile?'site-feedback':legacy?'question-photos':'classroom-files'}"`:''
    const canPreview=item.kind==='photo'&&(item.preview||/\.(jpg|png)$/.test(item.path))
    let content=name
    if(canPreview&&(attrs||item.preview)){
      content=`<img class="question-photo" alt="${name}" role="button" tabindex="0" ${attrs} ${item.preview?`src="${esc(item.preview)}"`:''}>`
    }else if(attrs){
      content=`<a${attrs} class="file-download" aria-disabled="true">${name}</a>`
    }
    return `<span class="message-attachment">${content}${editable?`<button class="back" type="button" data-remove-attachment="${index}">Убрать</button>`:''}</span>`
  }).join('')
}
function questionHTML(value,showFiles=true,site=false){
  const {body,files}=unpack(value)
  return formatted(body)+(files.length?(showFiles?`<span class="message-attachments">${attachmentItems(files,false,site)}</span>`:`<small class="attachment-count">Вложений · ${files.length}</small>`):'')
}
function loadPhotos(){
  document.querySelectorAll('[data-attachment]:not([data-link-loading])').forEach(async element=>{
    if(element.matches('img[src],a[href]'))return
    element.dataset.linkLoading=''
    const isPhoto=element.matches('img')
    const {data}=await supabaseClient.storage.from(element.dataset.bucket).createSignedUrl(element.dataset.attachment,600,isPhoto?undefined:{download:element.textContent})
    delete element.dataset.linkLoading
    if(data){
      if(isPhoto)element.src=data.signedUrl
      else{element.href=data.signedUrl;element.removeAttribute('aria-disabled')}
    }else if(isPhoto)element.alt='Фото недоступно'
    else element.title='Файл недоступен'
  })
}
async function packMessage(body,files,lessonId,studentId){
  const site=!lessonId
  if(!files.length)return body
  const prefix=site?accountProfile.id+'/':[lessonId,studentId,accountProfile.id].join('/')+'/'
  const stored=[]
  for(const item of files){
    if(!item.path&&(!item.remote||!item.remote.startsWith(prefix))){
      const path=prefix+crypto.randomUUID()+'.'+item.extension
      const {error}=await supabaseClient.storage.from(site?'site-feedback':'classroom-files').upload(path,item.blob)
      if(error)throw Error('Не удалось загрузить вложение «'+item.name+'».')
      item.remote=path
    }
    stored.push({name:item.name,kind:item.kind,path:item.path||item.remote,...(item.legacy?{legacy:true}:{})})
  }
  return JSON.stringify({ponyal:2,body,files:stored})
}
async function composeQuestion(lesson){
  return packMessage(field.value.trim(),selectedFiles,lesson.dbId,accountProfile.id)
}
const photoDialog=$('#attachment-dialog')
function openAttachmentPhoto(element){
  if(!element.getAttribute('src'))return
  const image=$('#attachment-full')
  image.src=element.src
  image.alt=element.alt
  photoDialog.showModal()
}
document.addEventListener('click',event=>{
  if(event.target.matches('.question-photo[role=button]'))openAttachmentPhoto(event.target)
})
document.addEventListener('keydown',event=>{
  if(['Enter',' '].includes(event.key)&&event.target.matches('.question-photo[role=button]')){
    event.preventDefault()
    openAttachmentPhoto(event.target)
  }
})
$('#close-attachment').onclick=()=>photoDialog.close()
photoDialog.addEventListener('click',event=>{if(event.target===photoDialog)photoDialog.close()})
photoDialog.addEventListener('close',()=>$('#attachment-full').removeAttribute('src'))

const slider=$('#understanding-slider'),face=$('#mood-face'),body=face.querySelector('.face-body'),eyes=face.querySelector('.face-eyes'),mouth=face.querySelector('.face-mouth');const shell=document.createElement('div');shell.className='range-shell';slider.parentNode.insertBefore(shell,slider);shell.appendChild(slider);const knob=document.createElement('span');knob.className='range-knob';knob.setAttribute('aria-hidden','true');shell.appendChild(knob);const moodNames=['Не понял совсем','Почти не понял','Понял частично','Почти всё понял','Всё понял'];const levels=['help','help','almost','almost','understood'];const colors=['#e47d79','#e9a05d','#e6bd5d','#a8c875','#67b887'];const darks=['#923f48','#9b542e','#86672d','#536e37','#285a40'];let knobAnimation=null;function mixColor(a,b,t){const x=a.match(/[\da-f]{2}/gi).map(v=>parseInt(v,16)),y=b.match(/[\da-f]{2}/gi).map(v=>parseInt(v,16));return '#'+x.map((v,i)=>Math.round(v+(y[i]-v)*t).toString(16).padStart(2,'0')).join('')}function paintFace(value,commit=false,site=false){const face=site?$('#site-mood-face'):$('#mood-face'),body=face.querySelector('.face-body'),eyes=face.querySelector('.face-eyes'),mouth=face.querySelector('.face-mouth');const p=Math.max(0,Math.min(100,value)),at=p/25,lo=Math.min(3,Math.floor(at)),t=at-lo,stop=Math.min(4,Math.round(at)),fill=mixColor(colors[lo],colors[Math.min(4,lo+1)],t),dark=mixColor(darks[lo],darks[Math.min(4,lo+1)],t);body.style.fill=fill;body.style.stroke=dark;eyes.style.fill=dark;mouth.style.stroke=dark;const d=`M35 62 Q50 ${(38+p*.48).toFixed(1)} 65 62`;mouth.setAttribute('d',d);mouth.style.d=`path('${d}')`;face.dataset.level=String(stop+1);const moodLabel=$(site?'#site-mood-label':'#mood-label');if(moodLabel)moodLabel.textContent=site?ratingLabels[stop]:moodNames[stop];if(commit&&!site){selectedLevel=levels[stop];const sendButton=$('#send-answer');if(sendButton&&!answerSubmitting)sendButton.disabled=false}}
function resetFeedbackSlider(){
  knobAnimation?.cancel()
  slider.value='50'
  knob.style.left='50%'
  $('#send-answer').textContent='Отправить ответ →'
  paintFace(50,true)
}
slider.step='any'
slider.oninput=()=>{
  knobAnimation?.cancel()
  knob.style.left=slider.value+'%'
  paintFace(+slider.value)
}
function snap(){
  const from=+slider.value,to=Math.round(from/25)*25
  slider.value=String(to)
  paintFace(to,true)
  slider.setAttribute('aria-valuetext',moodNames[to/25])
  knob.style.left=to+'%'
  if(from===to||matchMedia('(prefers-reduced-motion: reduce)').matches)return
  knobAnimation=knob.animate(Array.from({length:121},(_,i)=>{
    const t=i/120,offset=(from-to)*(1-t)**3*(Math.cos(19*t)+3/19*Math.sin(19*t))
    return {left:(to+offset)+'%'}
  }),{duration:820})
}
slider.onchange=snap
slider.onpointercancel=snap
slider.onkeydown=e=>{
  const dir={ArrowLeft:-1,ArrowDown:-1,ArrowRight:1,ArrowUp:1}[e.key]
  if(!dir)return
  e.preventDefault()
  knobAnimation?.cancel()
  slider.value=String(+slider.value+dir*25)
  snap()
}
resetFeedbackSlider()

function copyCodeButton(target){
  return `<button type="button" class="copy-code" data-copy-code="${target}" aria-label="Скопировать код урока">
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round" stroke-linecap="round" aria-hidden="true">
      <rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2"/>
    </svg><span>Скопировать</span>
  </button>`
}
$('#active-code').closest('.code').insertAdjacentHTML('beforeend',copyCodeButton('active-code'))
const teacherContent=$('.teacher-content'), overviewMarkup=teacherContent.innerHTML
const drafts=new Map()
function replyEditor(q){
  const {body,files}=drafts.get(q.id)||unpack(q.reply?.body||q.answer)
  return `<div class="reply-editor">
    <div class="editor-tools">
      <button type="button" data-mark="**" aria-label="Жирный"><b>Ж</b></button>
      <button type="button" data-mark="_" aria-label="Курсив"><i>К</i></button>
      <button type="button" data-mark="~~" aria-label="Зачёркнутый"><s>З</s></button>
      <button type="button" data-attach>＋ Прикрепить</button>
      <input hidden class="reply-file" type="file" accept="image/*,.pdf,.txt,.csv,.docx,.xlsx,.pptx" multiple>
    </div>
    <textarea class="teacher-reply" aria-label="Ответ учителя" maxlength="2000" rows="2" placeholder="Ответ учителя…">${esc(body)}</textarea>
    <p class="reply-preview">${formatted(body)}</p>
    <div class="reply-picture">${attachmentItems(files,true)}</div>
    <button type="button" class="secondary reply-send" ${(q.answer||q.reply?.status==='pending')&&!drafts.has(q.id)?'data-state="saved" disabled':''}>${(q.answer||q.reply?.status==='pending')&&!drafts.has(q.id)?'✓ Сохранено':'Сохранить ответ'}</button>
    <span class="reply-status" role="status"></span>
  </div>`
}
function replyState(row,state,message=''){
  const button=row.querySelector('.reply-send')
  button.dataset.state=state
  button.disabled=state==='saving'||state==='saved'
  const labels={saving:'Сохраняем…',saved:'✓ Сохранено',error:'Повторить сохранение'}
  button.textContent=labels[state]||'Сохранить ответ'
  row.querySelector('.reply-status').textContent=message
}
function updateDraft(row,files){
  replyState(row,'idle')
  const id=row.dataset.q
  const original=db.lessons.flatMap(l=>l.questions).find(q=>q.id===id)
  const body=row.querySelector('textarea').value
  drafts.set(id,{body,files:files??drafts.get(id)?.files??unpack(original?.reply?.body||original?.answer).files})
  row.querySelector('.reply-preview').innerHTML=formatted(body)
  if(files!==undefined){row.querySelector('.reply-picture').innerHTML=attachmentItems(files,true);loadPhotos()}
}
teacherContent.onchange=async e=>{
  if(!e.target.matches('.reply-file'))return
  const row=e.target.closest('[data-q]')
  const original=db.lessons.flatMap(lesson=>lesson.questions).find(q=>q.id===row.dataset.q)
  const existing=drafts.get(row.dataset.q)?.files??unpack(original?.reply?.body||original?.answer).files
  row.inert=true
  try{updateDraft(row,await addAttachments(existing,[...e.target.files]))}
  catch(error){notify(error.message||'Не удалось открыть вложение')}
  finally{row.inert=false;e.target.value=''}
}
let tab='overview',detail='',studentLesson=''
function renderStats(){
  const today=new Date(), yesterday=new Date()
  yesterday.setDate(today.getDate()-1)
  const responses=db.lessons.flatMap(l=>l.responses)
  const count=date=>responses.filter(r=>r.time&&new Date(r.time).toDateString()===date.toDateString()).length
  const now=count(today),prev=count(yesterday),trend=$('#response-trend')
  $('#stat-responses').textContent=now
  $('#stat-lessons').textContent=db.lessons.filter(l=>l.open!==false).length
  $('#stat-help').textContent=responses.filter(r=>r.level==='help').length
  trend.textContent=!prev||prev===now?'—':now>prev?'↑':'↓'
  trend.dataset.direction=trend.textContent
  trend.title=prev?'Вчера — '+prev:'Нет данных за вчера'
}
function feedback(lesson,mini=false){
  const counts=[0,0,0,0,0]
  let low=0,mid=0
  for(const r of lesson.responses){
    if(r.score>=1&&r.score<=5)counts[r.score-1]++
    else if(r.level==='understood')counts[4]++
    else if(r.level==='help')low++
    else mid++
  }
  const max=Math.max(...counts,1)
  const legacy=low+mid?`Старые ответы без точной оценки · 1–2: ${low} · 3–4: ${mid}`:''
  const summary=counts.map((n,i)=>moodNames[i]+': '+n).join(', ')
  const bars=counts.map((n,i)=>`<span class="score-column" title="${moodNames[i]} · ${n}">
    <span class="score-track"><i style="--fill:${colors[i]};height:${n/max*100}%"></i></span>
    <b>${n}</b>${mini?'':`<span>${moodNames[i]}</span>`}</span>`).join('')
  const help=counts[0]+counts[1]+low
  return `<span class="scores${mini?' mini':''}" role="img" aria-label="${summary} ${legacy}">${bars}</span>`+
    (legacy?`<span class="old-scores">${legacy}</span>`:'')+
    (mini?'':`<p class="score-note">${lesson.responses.length?'Нужна помощь · '+help:'Пока нет ответов'}</p>`)
}
function lessonList(items){
  return items.map(l=>`<button type="button" class="lesson-item lesson-open" data-lesson="${esc(l.code)}"><span><b>${esc(l.title)}</b><small>${esc(l.subject)} · ${esc(l.className)} · ${esc(l.created)}</small></span>${tab==='lessons'?`<span class="mini-wrap">${feedback(l,true)}</span>`:''}<strong>${l.responses.length} отв.</strong></button>`).join('')||'<p>Пока нет уроков</p>'
}
const questionControls={
  field:{label:'Сортировать',options:{question:'По вопросу',answer:'По ответу'}},
  order:{label:'Порядок',options:{new:'Сначала новые',old:'Сначала старые'}},
  status:{label:'Статус',options:{all:'Все вопросы',answered:'Отвеченные',unanswered:'Неотвеченные'}}
}
const questionPreferences={teacher:readQuestionPreferences('teacher'),student:readQuestionPreferences('student')}

function readQuestionPreferences(role){
  const defaults={field:'question',order:'new',status:'all'}
  try{
    const saved=localStorage.getItem('ponyal-sort-'+role)
    if(!saved)return defaults
    let values
    if(/^(question|answer)-(new|old)$/.test(saved)){
      const [field,order]=saved.split('-')
      values={field,order}
    }else values=JSON.parse(saved)
    for(const key of Object.keys(defaults)){
      if(Object.hasOwn(questionControls[key].options,values?.[key]))defaults[key]=values[key]
    }
  }catch{}
  return defaults
}

function questionFilters(role){
  return `<div class="question-filters" data-question-filters="${role}">
    ${Object.entries(questionControls).map(([key,{label,options}])=>`<label class="question-sort">${label}
      <select data-question-control="${key}">
        ${Object.entries(options).map(([value,text])=>`<option value="${value}" ${questionPreferences[role][key]===value?'selected':''}>${text}</option>`).join('')}
      </select></label>`).join('')}
  </div>`
}

function matchesQuestionStatus(question,status){
  if(status==='all')return true
  return Boolean(question.answer)===(status==='answered')
}

function emptyQuestionMessage(status){
  if(status==='answered')return 'Пока нет вопросов с ответом.'
  if(status==='unanswered')return 'Нет вопросов без ответа.'
  return 'Пока нет вопросов.'
}

function timeValue(value){
  const stamp=value?Date.parse(value):NaN
  return Number.isFinite(stamp)?stamp:null
}

function compareQuestionTime(a,b,preferences){
  const field=preferences.field==='answer'?'answeredAt':'created'
  const direction=preferences.order==='old'?1:-1
  if(field==='answeredAt'&&Boolean(a.answer)!==Boolean(b.answer))return a.answer?-1:1
  const first=timeValue(a[field]),second=timeValue(b[field])
  if(first!==second){
    if(first===null)return 1
    if(second===null)return -1
    return direction*(first-second)
  }
  return (timeValue(b.created)??0)-(timeValue(a.created)??0)||String(a.id).localeCompare(String(b.id))
}

const questionDateFormat=new Intl.DateTimeFormat('ru-RU',{dateStyle:'medium',timeStyle:'short'})
function questionDates(q){
  const asked=timeValue(q.created),answered=timeValue(q.answeredAt)
  return `${asked===null?'Дата вопроса неизвестна':'Вопрос · '+questionDateFormat.format(asked)}
    ${q.answer?' · '+(answered===null?'Дата ответа неизвестна':'Ответ · '+questionDateFormat.format(answered)):''}`
}

function understandingLabel(score){
  return moodNames[score-1]?'Понимание · '+score+'/5 · '+moodNames[score-1]:'Понимание не указано'
}
let deletingQuestions=false
const selectedQuestions=new Set()
function renderDeleteToolbar(brief){
  const old=$('#questions .bulk-toolbar')
  if(old||brief)return
  $('#question-list').insertAdjacentHTML('beforebegin',
    '<div class="bulk-toolbar dialog-actions"><button type="button" class="secondary" data-delete-mode>Режим удаления</button><button type="button" class="secondary" data-select-visible hidden>Выбрать видимые</button><button type="button" class="danger-outline" data-bulk-delete hidden>Удалить выбранные</button></div>')
}
function syncDeleteSelection(){
  const mode=$('[data-delete-mode]')
  if(!mode)return
  mode.textContent=deletingQuestions?'Выйти из режима удаления':'Режим удаления'
  mode.setAttribute('aria-pressed',String(deletingQuestions))
  $('[data-select-visible]').hidden=!deletingQuestions
  const bulk=$('[data-bulk-delete]')
  bulk.hidden=!deletingQuestions
  bulk.disabled=!selectedQuestions.size
  bulk.textContent='Удалить выбранные'+(selectedQuestions.size?' · '+selectedQuestions.size:'')
  teacherContent.querySelectorAll('[data-question-selection]').forEach(input=>{
    input.closest('label').hidden=!deletingQuestions
    input.checked=selectedQuestions.has(input.closest('[data-q]').dataset.q)
  })
}
document.addEventListener('change',event=>{
  if(!event.target.matches('[data-question-selection]'))return
  const id=event.target.closest('[data-q]').dataset.q
  if(event.target.checked)selectedQuestions.add(id)
  else selectedQuestions.delete(id)
  syncDeleteSelection()
})
async function archiveQuestions(ids){
  if(!ids.length||!confirm('Удалить '+ids.length+' вопрос(а)? Записи останутся в истории Admin.'))return
  const {data,error}=await supabaseClient.rpc('archive_classroom_questions',{question_keys:ids})
  if(error){notify('Не удалось удалить вопросы');return}
  for(const lesson of db.lessons)lesson.questions=lesson.questions.filter(question=>!ids.includes(question.id))
  for(const id of ids){drafts.delete(id);selectedQuestions.delete(id)}
  setTeacherTab(tab,false,detail)
  notify('Удалено вопросов: '+data)
}
function questions(items,brief=false){
  const preferences=questionPreferences.teacher
  const list=items.flatMap(l=>l.questions.map(q=>({q,l})))
    .sort((a,b)=>compareQuestionTime(a.q,b.q,preferences))
  const matching=list.filter(({q})=>matchesQuestionStatus(q,preferences.status))
  renderDeleteToolbar(brief)
  const filters=$('#questions .question-filters')
  if(!filters)$('#question-list').insertAdjacentHTML('beforebegin',questionFilters('teacher'))
  $('#question-count').textContent=matching.length
  $('#empty-question').textContent=emptyQuestionMessage(preferences.status)
  $('#empty-question').hidden=!!matching.length
  $('#question-list').innerHTML=(brief?matching.slice(0,5):list).map(({q,l})=>`
    <article class="question" data-q="${esc(q.id)}" ${brief?'data-overview-question':''} ${matchesQuestionStatus(q,preferences.status)?'':'hidden'}>
      <div class="question-copy">
        ${brief?`<button type="button" class="overview-question-open">${questionHTML(q.text,false)}</button>`:`<p>${questionHTML(q.text)}</p>`}
        <small>${esc(l.title)} · ${esc(l.className)}</small><small class="question-dates">${questionDates(q)}</small>
        <small class="question-understanding">${understandingLabel(q.score)}</small>
        ${brief?'':replyEditor(q)}
      </div>

      <label class="delete-select" hidden><input type="checkbox" data-question-selection aria-label="Выбрать вопрос"></label>
      <button class="question-delete" type="button" aria-label="Удалить вопрос"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16M9 7V4h6v3m3 0-1 13H7L6 7m4 4v5m4-5v5"/></svg></button>
    </article>`).join('')+(brief&&matching.length?'<button class="back" data-all>Все вопросы и ответы →</button>':'')
  syncDeleteSelection()
  loadPhotos()
}
function reorderTeacherQuestions(){
  const list=$('#question-list')
  if(!list||tab==='overview')return
  const byId=new Map(db.lessons.flatMap(lesson=>lesson.questions.map(q=>[q.id,q])))
  const rows=Array.from(list.children).filter(row=>byId.has(row.dataset.q))
  const preferences=questionPreferences.teacher
  rows.sort((a,b)=>compareQuestionTime(byId.get(a.dataset.q),byId.get(b.dataset.q),preferences))
  let visible=0
  rows.forEach((row,index)=>{
    if(list.children[index]!==row)list.insertBefore(row,list.children[index])
    row.hidden=!matchesQuestionStatus(byId.get(row.dataset.q),preferences.status)
    if(!row.hidden)visible++
  })
  $('#question-count').textContent=visible
  $('#empty-question').textContent=emptyQuestionMessage(preferences.status)
  $('#empty-question').hidden=visible>0
  syncDeleteSelection()
}

document.addEventListener('change',event=>{
  const key=event.target.dataset.questionControl
  if(!key)return
  const role=event.target.closest('[data-question-filters]').dataset.questionFilters
  const preferences=questionPreferences[role]
  preferences[key]=event.target.value
  try{localStorage.setItem('ponyal-sort-'+role,JSON.stringify(preferences))}catch{}
  if(role==='student')drawAnswers()
  else if(tab==='overview')questions(db.lessons,true)
  else reorderTeacherQuestions()
})

function highlight(group){
  const active=group.querySelector('.active')
  group.classList.toggle('selected',!!active)
  if(!active||!active.offsetWidth)return
  for(const [key,value] of Object.entries({x:active.offsetLeft,y:active.offsetTop,w:active.offsetWidth,h:active.offsetHeight})){
    group.style.setProperty('--'+key,value+'px')
  }
}
const observer=new ResizeObserver(entries=>entries.forEach(e=>highlight(e.target)))
for(const group of [$('.sidebar nav'),$('.student-tabs')])observer.observe(group)
function reveal(node){
  if(!matchMedia('(prefers-reduced-motion: reduce)').matches)
    node.animate([{opacity:0,transform:'translateY(10px)'},{opacity:1,transform:'none'}],{duration:300,easing:'ease-out'})
}
const profile=$('#profile-view')
let returnHash=''
function closeProfile(){
  if(profile.hidden)return
  profile.hidden=true
  const student=document.body.classList.contains('student-session')
  $('#teacher-view').hidden=student
  $('#student-view').hidden=!student
  $('.school').classList.remove('active')
  highlight($('.sidebar nav'))
}
const editIcon='<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m14 6 4 4M5 19l4-.8L20 7a2.8 2.8 0 0 0-4-4L5 14z"/></svg>'
function attachPasswordToggle(input){
  if(input.parentElement.classList.contains('password-field'))return
  const wrapper=document.createElement('span')
  wrapper.className='password-field'
  input.before(wrapper)
  wrapper.append(input)
  const button=document.createElement('button')
  button.type='button'
  button.className='password-peek'
  const icon='<svg viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 12s3.5-6 10-6 10 6 10 6-3.5 6-10 6S2 12 2 12Z"/><circle cx="12" cy="12" r="2.5"/><path class="peek-slash" d="m4 4 16 16"/></svg>'
  button.innerHTML=icon
  wrapper.append(button)
  function setVisible(show){
    input.type=show?'text':'password'
    button.setAttribute('aria-label',show?'Скрыть пароль':'Показать пароль')
    button.setAttribute('aria-pressed',String(show))
  }
  button.onclick=()=>setVisible(input.type==='password')
  input.form?.addEventListener('reset',()=>setVisible(false))
  setVisible(false)
}
document.querySelectorAll('#auth-modal input[type=password]').forEach(attachPasswordToggle)

function isReservedName(value){
  return value.trim().toLowerCase()==='admin'
}
async function confirmAccountPassword(account,password){
  const verifier=window.supabase.createClient(backendConfig.url,backendConfig.publishableKey,{
    auth:{storageKey:'ponyal-password-check',persistSession:false,autoRefreshToken:false,detectSessionInUrl:false}
  })
  const {data,error}=await verifier.auth.signInWithPassword({email:accountEmail,password})
  if(error?.status===429)throw Error('Слишком много попыток. Попробуй позже.')
  if(error||data.user?.id!==account.id)throw Error('Текущий пароль не подтверждён.')
  // End only the short-lived verification session. The app session stays active.
  await verifier.auth.signOut({scope:'local'})
}
function profileField(id,label,value,type,autocomplete){
  return `<section class="profile-field">
    <div class="profile-field-row">
      <div><h2>${label}</h2><p>${esc(value)}</p></div>
      ${accountProfile?`<button type="button" class="secondary profile-edit" data-edit-profile="${id}" aria-label="Изменить · ${label}" aria-expanded="false">${editIcon}</button>`:''}
    </div>
    ${accountProfile?`<div class="profile-edit-region" inert><div>
      <form data-profile-field="${id}" class="profile-edit-form">
      <label>Текущий пароль<input name="currentPassword" type="password" autocomplete="current-password" required></label>
      <label>${{name:'Новое имя',email:'Новая почта',password:'Новый пароль'}[id]}
        <input name="value" type="${type}" autocomplete="${autocomplete}" ${id==='name'?`maxlength="60" value="${esc(value)}"`:id==='password'?'minlength="8"':''} required>
      </label>
      ${id==='password'?'<label>Повтори новый пароль<input name="confirmation" type="password" autocomplete="new-password" minlength="8" required></label>':''}
      <div class="dialog-actions"><button class="primary" type="submit">Сохранить</button><button class="secondary" type="button" data-cancel-profile>Отмена</button></div>
    </form></div></div>`:''}
  </section>`
}

function toggleProfileEdit(form,open){
  const region=form.closest('.profile-edit-region')
  region.inert=!open
  region.classList.toggle('open',open)
  const button=form.closest('.profile-field').querySelector('[data-edit-profile]')
  button.setAttribute('aria-expanded',String(open))
  if(open)form.elements.currentPassword.focus({preventScroll:true})
  else{form.reset();button.focus({preventScroll:true})}
}
profile.addEventListener('click',event=>{
  const edit=event.target.closest('[data-edit-profile]')
  const cancel=event.target.closest('[data-cancel-profile]')
  if(!edit&&!cancel)return
  const form=(edit||cancel).closest('.profile-field').querySelector('form')
  if(form.querySelector('[type=submit]').disabled)return
  $('#profile-status').textContent=''
  toggleProfileEdit(form,!!edit&&form.closest('.profile-edit-region').inert)
})
profile.addEventListener('submit',async event=>{
  const form=event.target.closest('[data-profile-field]')
  if(!form||!accountProfile)return
  event.preventDefault()
  const status=$('#profile-status')
  const field=form.dataset.profileField
  const value=field==='password'?form.elements.value.value:form.elements.value.value.trim()
  if(!value){status.textContent='Заполни поле.';return}
  if(field==='password'&&value!==form.elements.confirmation.value){
    status.textContent='Пароли не совпадают.'
    return
  }
  const button=form.querySelector('[type=submit]')
  if(button.disabled)return
  const account=accountProfile
  if(field==='name'&&!account.can_switch_roles&&isReservedName(value)){
    status.textContent='Имя Admin зарезервировано.'
    return
  }
  const currentPassword=form.elements.currentPassword.value
  button.disabled=true
  status.textContent=''
  try{
    await confirmAccountPassword(account,currentPassword)
    if(account!==accountProfile)return
    if(field==='name'){
      const {data,error}=await supabaseClient.from('profiles').update({display_name:value})
        .eq('id',account.id).select('display_name').single()
      if(error)throw error
      if(account!==accountProfile)return
      account.display_name=data.display_name
      form.elements.value.defaultValue=data.display_name
      form.closest('.profile-field').querySelector('.profile-field-row p').textContent=data.display_name
      $('#overview h1').textContent='Добрый день, '+data.display_name
      $('#profile-display-name').textContent=data.display_name
      updateAccountHeader(activeRole)
    }else{
      const attributes=field==='password'?{password:value,current_password:currentPassword}:{email:value}
      const {data,error}=await supabaseClient.auth.updateUser(attributes,{emailRedirectTo:authReturnUrl()})
      if(error)throw error
      if(account!==accountProfile)return
      if(field==='email'){
        accountEmail=data.user.email||accountEmail
        if(account.can_switch_roles&&accountEmail)localStorage.setItem('ponyal-teacher',accountEmail)
        form.closest('.profile-field').querySelector('.profile-field-row p').textContent=accountEmail[0]+'••••••••'
        status.textContent=accountEmail.toLowerCase()===value.toLowerCase()?'Почта обновлена.':'Подтверди смену почты по ссылкам из писем.'
      }
    }
    toggleProfileEdit(form,false)
    if(field!=='email')status.textContent=field==='name'?'Имя обновлено.':'Пароль обновлён.'
  }catch(error){
    status.textContent=/rate limit/i.test(error.message)?'Лимит писем исчерпан. Попробуй позже.':error.message||'Не удалось сохранить изменения.'
  }finally{button.disabled=false}
})

function openProfile(){
  if(!profile.hidden||!authModal.hidden)return
  const student=!$('#student-view').hidden
  const name=displayName(student?'Ученик':'Пользователь')
  returnHash=location.hash
  location.hash='tab=profile'
  $('#teacher-view').hidden=$('#student-view').hidden=true
  $('.school').classList.add('active')
  const maskedEmail=accountEmail?accountEmail[0]+'••••••••':'••••••••'
  profile.innerHTML=`<button class="back" type="button">← Вернуться</button>
    <p class="eyebrow">ЛИЧНЫЙ КАБИНЕТ</p><h1 id="profile-display-name">${esc(name)}</h1>
    <p class="muted">${student?'Ученик':'Учитель'} · Моя школа</p>
    <div class="profile-fields">
      ${profileField('name','Имя',name,'text','nickname')}
      ${profileField('email','Почта',maskedEmail,'email','email')}
      ${profileField('password','Пароль','••••••••','password','new-password')}
    </div>
    <p class="auth-error" id="profile-status" role="status"></p>
    ${accountProfile?'':'<p class="muted">Войди в аккаунт, чтобы изменить данные.</p>'}`
  profile.querySelectorAll('input[type=password]').forEach(attachPasswordToggle)
  profile.querySelector('button').onclick=()=>{closeProfile();location.hash=returnHash}
  profile.hidden=false
  window.scrollTo({top:0,behavior:'instant'})
  reveal(profile)
}
document.querySelectorAll('[data-profile]').forEach(b=>b.onclick=openProfile)
function setTeacherTab(section,update=true,code=''){
  if(accountProfile&&activeRole!=='teacher')return
  closeProfile()
  if(section!==tab||detail!==code){
    deletingQuestions=false
    selectedQuestions.clear()
    if(!slot.inert)toggleCreate(false)
    reveal(teacherContent)
  }
  tab=section
  detail=code
  const overview=tab==='overview'
  document.querySelectorAll('[data-admin-nav]').forEach(button=>button.hidden=!accountProfile?.can_switch_roles)
  if(update)location.hash='tab='+tab+(code?'&lesson='+code:'')
  document.querySelectorAll('.nav-link').forEach(b=>b.classList.toggle('active',b.dataset.section===tab))
  highlight($('.sidebar nav'))
  for(const s of ['.metric-rail','.crumb','#overview'])$(s).hidden=!overview
  if(['history-lessons','history-questions','suggestions'].includes(section)){
    if(accountProfile?.can_switch_roles){
      if(section==='suggestions')renderSuggestions()
      else renderAdminSection(section,code)
    }
    return
  }
  if(!overview&&tab!=='join')teacherContent.innerHTML=overviewMarkup
  if(section==='join'){teacherContent.innerHTML=`<section class="join-screen"><div class="join-layout"><div class="join-left"><div class="join-controls"><label for="join-lesson-select">Урок</label><select id="join-lesson-select">${db.lessons.map(lesson=>`<option value="${esc(lesson.code)}">${esc(lesson.title)} · ${esc(lesson.className)}</option>`).join('')}</select><button class="primary" id="join-create-lesson">＋ Создать урок</button></div><div class="join-code"><small>КОД УРОКА</small><b id="join-code-value"></b>${copyCodeButton('join-code-value')}</div></div><div class="join-qr" aria-live="polite"></div></div></section>`;initJoin();return}
  if(overview){
    teacherContent.innerHTML=overviewMarkup
    renderStats()

    $('.chart-card').hidden=$('.active-card').hidden=!db.lessons.length


    $('#join-screen-link').onclick=()=>setTeacherTab('join')
    $('#lesson-select').onchange=e=>{activeCode=e.target.value;render()}
    if(db.lessons.length)render()
    else {$('#lesson-list').innerHTML=lessonList([]);questions([],true)}
    return
  }
  const panel=$('#questions')
  const lesson=db.lessons.find(l=>l.code===code)
  teacherContent.innerHTML='<section class="card teacher-tab-page"></section>'
  const page=teacherContent.firstChild
  if(tab==='lessons'&&!lesson){
    page.innerHTML=`<div class="card-head"><h2>Уроки</h2><button class="primary" data-create aria-expanded="${!slot.inert}">＋ Создать урок</button></div><div class="lesson-list">${lessonList(db.lessons)}</div>`
    return
  }
  if(lesson)page.innerHTML=`<button class="back" data-back>← Все уроки</button><div class="lesson-detail"><div><h1 class="lesson-detail-title">${esc(lesson.title)}</h1><p class="lesson-detail-class">Класс ${esc(lesson.className)} · ${esc(lesson.subject)}</p><div class="code"><span><small>КОД УРОКА</small><b id="detail-code">${esc(lesson.code)}</b></span>${copyCodeButton('detail-code')}</div><button type="button" class="danger-outline" data-delete-lesson="${esc(lesson.code)}">Удалить урок</button></div><section class="detail-feedback"><p class="eyebrow">ОБРАТНАЯ СВЯЗЬ</p><h2>Как класс понял тему</h2><div class="chart-total"><b>${lesson.responses.length}</b> ответов</div>${feedback(lesson)}</section></div>`
  page.append(panel)
  questions(lesson?[lesson]:db.lessons)
}
const archiveNames={'history-lessons':'История уроков','history-questions':'История вопросов'}
let archiveRequest=0
function archiveIdentity(role,name,uid){
  return `<div><dt>${role}</dt><dd>${esc(name||'Имя не указано')}<small>UID Supabase · <code>${esc(uid)}</code></small></dd></div>`
}
function archiveMessage(q){
  const states={pending:'Скрыто',approved:'Опубликовано',rejected:'Скрыто'}
  return `<article class="archive-message" data-archive-question="${esc(q.id)}" data-reply-submitted="${esc(q.replySubmittedAt||'')}">
    <h3>${esc(q.title)} · ${esc(q.className)}</h3>
    <p><small>${questionDates(q)} · ${understandingLabel(q.score)}</small></p>
    ${q.studentUid?`<dl class="archive-identities">${archiveIdentity('Ученик',q.studentName,q.studentUid)}${archiveIdentity('Учитель',q.teacherName,q.teacherUid)}</dl>`:''}
    ${q.deleted?'<strong class="moderation-tag">Удалено</strong>':''}
    <div><strong>Вопрос · ${states[q.status]||'Без статуса'}</strong><p>${questionHTML(q.text)}</p>
      </div>
    ${q.answer?`<div><strong>Опубликованный ответ</strong><p>${questionHTML(q.answer)}</p></div>`:''}
    ${q.reply&&(q.reply!==q.answer||q.replyStatus==='pending')?`<div><strong>Ответ · ${states[q.replyStatus]||'Без статуса'}</strong>
      <p>${questionHTML(q.reply)}</p></div>`:''}
  </article>`
}
async function renderAdminSection(section,id=''){
  const request=++archiveRequest
  const account=accountProfile
  const listLessons=section==='history-lessons'&&!id
  const view=listLessons?'lessons':'questions'
  teacherContent.innerHTML=`<section class="card teacher-tab-page"><div class="card-head">
    <h2>${archiveNames[section]}</h2><button type="button" class="secondary" data-admin-refresh>Обновить</button>
    </div>${id?'<button type="button" class="back" data-archive-back>← История уроков</button>':''}
    <div class="admin-results" aria-live="polite">Загрузка…</div></section>`
  const {data,error}=await supabaseClient.rpc('admin_classroom_history',{view_name:view,lesson_key:id||null})
  if(request!==archiveRequest||account!==accountProfile||tab!==section||detail!==id)return
  const results=$('.admin-results')
  if(!results)return
  if(error){results.textContent='Не удалось загрузить данные.';return}
  results.innerHTML=data.length?data.map(row=>listLessons
    ?`<button type="button" class="lesson-item lesson-open" data-archive-lesson="${esc(row.id)}"><span>
      <b>${esc(row.title)}</b><small>${esc(row.class_name)} · ${esc(row.join_code)}</small><small class="archive-teacher">Учитель · ${esc(row.teacherName||'Имя не указано')}<br>UID Supabase · <code>${esc(row.owner_id)}</code></small></span>
      ${row.deleted_at?'<strong class="moderation-tag">Удалено</strong>':''}</button>`
    :archiveMessage(row)).join(''):'<p class="empty">Пока нет записей.</p>'
  loadPhotos()
}

async function renderSuggestions(){
  if(!accountProfile?.can_switch_roles)return
  const owner=accountProfile
  teacherContent.innerHTML='<section class="card teacher-tab-page"><div class="card-head"><h2>Предложения</h2><button type="button" class="secondary" data-admin-refresh>Обновить</button></div><div id="site-feedback-list" aria-live="polite">Загрузка…</div></section>'
  const list=$('#site-feedback-list')
  const {data,error}=await supabaseClient.from('site_feedback').select('author_id,author_name,author_role,rating,message,created_at').order('created_at',{ascending:false})
  if(!list.isConnected||owner!==accountProfile)return
  if(error){list.textContent='Не удалось загрузить предложения.';return}
  list.innerHTML=data.length?data.map(entry=>`<article class="archive-message">
    <h3>${esc(entry.author_name)} · ${entry.author_role==='teacher'?'Учитель':'Ученик'}</h3>
    <small>UID · <code>${esc(entry.author_id)}</code> · ${questionDateFormat.format(new Date(entry.created_at))}</small>
    <p><b>${ratingLabels[entry.rating-1]}</b></p>
    <p>${entry.message?questionHTML(entry.message,true,true):'Без комментария'}</p>
  </article>`).join(''):'<p class="empty">Отзывов пока нет.</p>'
  loadPhotos()
}

function route(){
  const params=new URLSearchParams(location.hash.slice(1)), section=params.get('tab')||'overview'
  if(section==='profile')return openProfile()
  closeProfile()
  if(!$('#teacher-view').hidden&&(['overview','lessons','questions','join'].includes(section)||accountProfile?.can_switch_roles&&['history-lessons','history-questions','suggestions'].includes(section))&&(section!==tab||detail!==(params.get('lesson')||'')))setTeacherTab(section,false,params.get('lesson')||'')
}
window.addEventListener('hashchange',route)
document.querySelectorAll('.nav-link').forEach(b=>b.onclick=()=>setTeacherTab(b.dataset.section))
teacherContent.oninput=e=>{
  if(e.target.matches('.teacher-reply'))updateDraft(e.target.closest('[data-q]'))
}
function openQuestion(id){
  setTeacherTab('questions')
  const row=Array.from($('#question-list').children).find(item=>item.dataset.q===id)
  if(!row)return
  row.tabIndex=-1
  row.focus({preventScroll:true})
  const reducedMotion=matchMedia('(prefers-reduced-motion: reduce)').matches
  row.scrollIntoView({block:'center',behavior:reducedMotion?'instant':'smooth'})
  row.classList.add('question-highlight')
  setTimeout(()=>row.classList.remove('question-highlight'),1000)
}

const deleteLessonDialog=$('#delete-lesson-dialog')
const deleteLessonButton=$('#confirm-delete-lesson')
let lessonToDelete=''
function confirmLessonDeletion(code){
  const lesson=db.lessons.find(item=>item.code===code)
  if(!lesson)return
  lessonToDelete=code
  $('#delete-lesson-text').textContent=`Удалить урок «${lesson.title}» и все его вопросы и оценки?`
  $('#delete-lesson-error').textContent=''
  deleteLessonDialog.showModal()
}
deleteLessonDialog.addEventListener('cancel',event=>{
  if(deleteLessonButton.disabled)event.preventDefault()
})
$('#cancel-delete-lesson').onclick=()=>deleteLessonDialog.close()
deleteLessonButton.onclick=async()=>{
  const code=lessonToDelete
  const account=accountProfile
  const cloud=cloudActive

  const lesson=db.lessons.find(item=>item.code===code)
  if(!lesson){deleteLessonDialog.close();setTeacherTab('lessons');return}
  deleteLessonButton.disabled=$('#cancel-delete-lesson').disabled=true
  $('#delete-lesson-error').textContent=''
  try{
    if(cloud){
      const result=await supabaseClient.rpc('archive_classroom_lesson',{lesson_key:lesson.dbId})
      if(result.error||!result.data)throw result.error||Error('Урок недоступен')
    }
    if(account!==accountProfile||cloud!==cloudActive)return

    db.lessons=db.lessons.filter(item=>item.code!==code)

    for(const question of lesson.questions)drafts.delete(question.id)
    if(activeCode===code)activeCode=db.lessons[0]?.code||''
    deleteLessonDialog.close()
    setTeacherTab('lessons')
    notify('Урок удалён')
  }catch{
    $('#delete-lesson-error').textContent='Не удалось удалить урок. Попробуй ещё раз.'
  }finally{
    deleteLessonButton.disabled=$('#cancel-delete-lesson').disabled=false
  }
}

teacherContent.onclick=async e=>{
  const b=e.target.closest('button')
  const overviewRow=e.target.closest('[data-overview-question]')
  if(overviewRow&&(!b||b.matches('.overview-question-open'))){
    openQuestion(overviewRow.dataset.q)
    return
  }
  if(!b)return
  if(b.dataset.archiveLesson)return setTeacherTab('history-lessons',true,b.dataset.archiveLesson)
  if(b.hasAttribute('data-archive-back'))return setTeacherTab('history-lessons')
  if(b.hasAttribute('data-admin-refresh'))return tab==='suggestions'?renderSuggestions():renderAdminSection(tab,detail)
  if(b.hasAttribute('data-delete-mode')){deletingQuestions=!deletingQuestions;selectedQuestions.clear();syncDeleteSelection();return}
  if(b.hasAttribute('data-select-visible')){teacherContent.querySelectorAll('[data-q]:not([hidden])').forEach(row=>selectedQuestions.add(row.dataset.q));syncDeleteSelection();return}
  if(b.hasAttribute('data-bulk-delete'))return archiveQuestions([...selectedQuestions])
  if(b.dataset.deleteLesson)return confirmLessonDeletion(b.dataset.deleteLesson)
  if(b.dataset.copyCode){
    const code=document.getElementById(b.dataset.copyCode)
    try{
      await navigator.clipboard.writeText(code.textContent)
      notify('Код скопирован')
    }catch{
      const range=document.createRange()
      range.selectNodeContents(code)
      const selection=window.getSelection()
      selection.removeAllRanges()
      selection.addRange(range)
      notify('Код выделен. Нажми Ctrl+C, чтобы скопировать.')
    }
    return
  }
  if(b.dataset.lesson)return setTeacherTab('lessons',true,b.dataset.lesson)
  if(b.hasAttribute('data-create'))return $('#open-create').click()
  if(b.hasAttribute('data-all'))return setTeacherTab('questions')
  if(b.hasAttribute('data-back'))return setTeacherTab('lessons')
  const row=b.closest('[data-q]')
  if(!row)return
  if(b.dataset.mark)return formatSelection(row.querySelector('textarea'),b.dataset.mark)
  if(b.hasAttribute('data-attach'))return row.querySelector('.reply-file').click()
  if(b.hasAttribute('data-remove-attachment')){
    const original=db.lessons.flatMap(l=>l.questions).find(q=>q.id===row.dataset.q)
    const files=[...(drafts.get(row.dataset.q)?.files??unpack(original?.reply?.body||original?.answer).files)]
    files.splice(Number(b.dataset.removeAttachment),1)
    return updateDraft(row,files)
  }
  if(!b.matches('.reply-send,.question-delete'))return

  const id=row.dataset.q,l=db.lessons.find(l=>l.questions.some(q=>q.id===id)),q=l?.questions.find(q=>q.id===id)
  if(b.matches('.question-delete'))return archiveQuestions([id])
  if(!q)return notify('Вопрос уже удалён')
  const body=row.querySelector('textarea').value.trim()
  const files=drafts.get(id)?.files??unpack(q.reply?.body||q.answer).files
  if(!body&&!files.length)return replyState(row,'idle','Напиши ответ или добавь вложение')
  replyState(row,'saving')
  row.inert=true
  try{
    const answer=await packMessage(body,files,l.dbId,q.authorId)
    const {error}=await supabaseClient.rpc('submit_reply_for_review',{question_key:id,reply_body:answer})
    if(error)throw error
    q.reply={body:answer}
    drafts.delete(id)
    replyState(row,'saved')
  }catch(error){
    replyState(row,'error','Не удалось отправить ответ. '+error.message)
  }finally{row.inert=false}
}

async function renderStudentAnswers(){if(!accountProfile)return;await loadCloudData(accountProfile);drawAnswers()}
const hiddenDuringSession=new Set()
const hidingAnswers=new Set()
const studentAnswersList=$('#student-answers-list')
studentAnswersList.insertAdjacentHTML('beforebegin',questionFilters('student'))


function drawAnswers(){
  if(!accountProfile)return
  const preferences=questionPreferences.student
  const entries=db.lessons.flatMap(lesson=>lesson.questions.map(question=>({lesson,question})))
    .filter(({question})=>!question.hiddenForStudent&&!hiddenDuringSession.has(accountProfile.id+'/'+question.id))
    .filter(({question})=>matchesQuestionStatus(question,preferences.status))
    .sort((a,b)=>compareQuestionTime(a.question,b.question,preferences))
  studentAnswersList.innerHTML=entries.length?entries.map(({lesson,question})=>{
    const key=accountProfile.id+'/'+question.id
    return `<article class="student-qa">
      <div class="student-qa-head"><strong>Ваш вопрос</strong><small>${esc(lesson.title)} · ${esc(lesson.subject)} · ${esc(lesson.className)}</small></div>
      <small class="question-dates">${questionDates(question)}</small>

      <p class="student-qa-question">${questionHTML(question.text)}</p>
      <div class="student-qa-answer"><b>Ответ учителя${question.answer&&lesson.teacherName?' · '+esc(lesson.teacherName):''}</b><p>${question.answer?questionHTML(question.answer):'Пока ожидает ответа учителя.'}</p></div>
      ${question.answer?`<button type="button" class="back student-hide-answer" data-hide-answer="${esc(question.id)}" ${hidingAnswers.has(key)?'disabled':''}>Удалить у себя</button>`:''}
    </article>`
  }).join(''):`<p class="empty">${emptyQuestionMessage(preferences.status)}</p>`
  loadPhotos()
}

studentAnswersList.addEventListener('click',async event=>{
  const button=event.target.closest('[data-hide-answer]')
  if(!button)return
  const id=button.dataset.hideAnswer
  const student=accountProfile
  if(!student)return
  const key=student.id+'/'+id
  if(hidingAnswers.has(key))return
  hidingAnswers.add(key)
  button.disabled=true
  try{
    if(student){
      const result=await supabaseClient.from('hidden_student_answers')
        .upsert({student_id:student.id,question_id:id},{onConflict:'student_id,question_id',ignoreDuplicates:true})
      if(result.error)throw result.error
      hiddenDuringSession.add(key)
    }
  }catch{
    notify('Не удалось убрать ответ. Попробуй ещё раз.')
  }finally{
    hidingAnswers.delete(key)
    if(accountProfile===student&&!$('#student-answers-panel').hidden)drawAnswers()
  }
})

function showStudentPanel(name){const answers=name==='answers';$('#student-response-panel').hidden=answers;$('#student-answers-panel').hidden=!answers;document.querySelectorAll('.student-tab').forEach(button=>button.classList.toggle('active',button.dataset.studentPanel===name));highlight($('.student-tabs'));reveal($(answers?'#student-answers-panel':'#student-response-panel'));if(answers)renderStudentAnswers().catch(()=>notify('Не удалось обновить ответы'))}document.querySelectorAll('.student-tab').forEach(button=>button.addEventListener('click',()=>showStudentPanel(button.dataset.studentPanel)));

const authButton=$('#account-button'),authModal=$('#auth-modal'),authForm=$('#auth-form');let authMode='login',supabaseClient=null,accountProfile=null,accountEmail='';const backendConfig=window.PONYAL_BACKEND_CONFIG||{};if(backendConfig.url&&backendConfig.publishableKey&&window.supabase?.createClient){supabaseClient=window.supabase.createClient(backendConfig.url,backendConfig.publishableKey)}backendConfig.teacherEmail=localStorage.getItem('ponyal-teacher')||backendConfig.teacherEmail;function setAuthMode(mode){authMode=mode;$('#forgot-password').hidden=mode!=='login';const signup=mode==='signup';document.querySelectorAll('[data-auth-mode]').forEach(button=>button.classList.toggle('active',button.dataset.authMode===mode));$('#auth-title').textContent=signup?'Создать аккаунт':'Войти в ПОНЯЛ?';$('#auth-name').hidden=!signup;$('#auth-name-label').hidden=!signup;$('#auth-name').required=signup;$('#auth-role-field').hidden=!signup;$('#auth-role').disabled=!signup;$('#auth-password').autocomplete=signup?'new-password':'current-password';$('#auth-submit').textContent=signup?'Создать аккаунт':'Войти';$('#auth-error').textContent=''}document.querySelectorAll('[data-auth-mode]').forEach(button=>button.addEventListener('click',()=>setAuthMode(button.dataset.authMode)));authButton.addEventListener('click',async()=>{if(accountProfile&&supabaseClient){await supabaseClient.auth.signOut();closeProfile();inlineForm.reset();profile.replaceChildren();accountProfile=null;accountEmail='';activeRole='';updateAccountHeader();resetSiteRating();drafts.clear();clearPhoto();field.value='';field.oninput();studentLesson='';pendingCloudSubmission=null;cloudActive=false;db={lessons:[]};activeCode='';authButton.textContent='Войти';document.querySelectorAll('.mode-button').forEach(button=>button.hidden=true);$('#teacher-view').hidden=true;$('#student-view').hidden=true;authModal.hidden=false;notify('Вы вышли из аккаунта');return}authModal.hidden=false;if(!supabaseClient)$('#auth-error').textContent='Вход временно недоступен.'});$('#auth-close').addEventListener('click',()=>authModal.hidden=true);authModal.addEventListener('click',event=>{if(event.target===authModal)authModal.hidden=true});async function applyAccount(user){if(!supabaseClient||!user)return;const result=await supabaseClient.from('profiles').select('id,display_name,role,can_switch_roles').eq('id',user.id).single();if(result.error)throw result.error;accountProfile=result.data;accountEmail=user.email||'';activeRole=accountProfile.can_switch_roles&&/^#lesson=/.test(location.hash)?'student':accountProfile.role;drafts.clear();clearPhoto();field.value='';field.oninput();studentLesson='';activeCode='';await loadCloudData(accountProfile);
  if(accountProfile.can_switch_roles&&user.email)localStorage.setItem('ponyal-teacher',user.email)
  const name=accountProfile.display_name||'Учитель'
  $('#overview h1').textContent='Добрый день, '+name
  if(activeRole==='teacher'){setTeacherTab('overview',false)}
authButton.textContent='Выйти';document.querySelectorAll('.mode-button').forEach(button=>button.hidden=!accountProfile.can_switch_roles);showView(activeRole);authModal.hidden=true;authForm.reset();route();notify('Вход выполнен')}authForm.addEventListener('submit',async event=>{event.preventDefault();$('#auth-error').textContent='';if(!supabaseClient){$('#auth-error').textContent='Сначала подключите Supabase в src/backend-config.js. Откройте supabase/README.md.';return}const email=$('#auth-email').value.trim(),password=$('#auth-password').value;if($('#auth-submit').disabled)return;$('#auth-submit').disabled=true;try{if(authMode==='signup'){if(isReservedName($('#auth-name').value))throw Error('Имя Admin зарезервировано.');const result=await supabaseClient.auth.signUp({email,password,options:{emailRedirectTo:authReturnUrl(),data:{display_name:$('#auth-name').value.trim(),signup_role:$('#auth-role').value}}});if(result.error)throw result.error;if(!result.data.session){$('#auth-error').textContent='Проверь почту и подтверди аккаунт, затем войди.';return}await applyAccount(result.data.user)}else{const result=await supabaseClient.auth.signInWithPassword({email,password});if(result.error)throw result.error;await applyAccount(result.data.user)}}catch(error){$('#auth-error').textContent=/rate limit/i.test(error.message)?'Лимит писем исчерпан. Попробуй позже.':error.message||'Не удалось войти.'}finally{$('#auth-submit').disabled=false}});if(supabaseClient){document.querySelectorAll('.mode-button').forEach(button=>button.hidden=true);$('#teacher-view').hidden=true;$('#student-view').hidden=true;authModal.hidden=false;$('#auth-note').textContent='Войди в аккаунт, чтобы открыть сохранённые уроки и ответы.';supabaseClient.auth.getSession().then(({data})=>{if(data.session&&!recovering)applyAccount(data.session.user).catch(error=>{$('#auth-error').textContent=error.message})})}

async function loadCloudData(profile){const role=activeRole;cloudActive=true;let rows=[];if(role==='teacher'){const result=await supabaseClient.from('lessons').select('id,title,subject,class_name,join_code,is_open,created_at,questions(id,student_id,body,teacher_answer,answered_at,created_at,question_status,understanding,question_reply_reviews(body,status)),responses(id,understanding,created_at)').eq('owner_id',profile.id).order('created_at',{ascending:false});if(result.error)throw result.error;rows=result.data||[]}else{const result=await supabaseClient.from('lesson_members').select('lesson:lessons(id,title,subject,lesson_teacher_name,class_name,join_code,is_open,created_at,questions(id,student_id,body,teacher_answer,answered_at,created_at,question_status,hidden_student_answers(question_id)),responses(id,understanding,created_at))').eq('student_id',profile.id);if(result.error)throw result.error;rows=(result.data||[]).map(row=>row.lesson).filter(Boolean)}if(profile!==accountProfile||role!==activeRole)return;db={lessons:rows.map(row=>({id:row.id,dbId:row.id,open:row.is_open,code:row.join_code,title:row.title,subject:row.subject,teacherName:row.lesson_teacher_name,className:row.class_name,created:new Date(row.created_at).toLocaleDateString('ru-RU'),responses:(role==='teacher'?row.responses||[]:[]).map(response=>({time:response.created_at,score:response.understanding,dbId:response.id,level:response.understanding<=2?'help':response.understanding<=4?'almost':'understood'})),questions:(row.questions||[]).filter(question=>role==='teacher'?question.question_status==='approved':question.student_id===profile.id).map(question=>({id:question.id,dbId:question.id,text:question.body,answer:question.teacher_answer||'',answeredAt:question.answered_at,hiddenForStudent:!!question.hidden_student_answers?.length,authorId:question.student_id,created:question.created_at,status:question.question_status,score:question.understanding,reply:Array.isArray(question.question_reply_reviews)?question.question_reply_reviews[0]:question.question_reply_reviews}))}))};activeCode=active()?.code||''}

const resetForm=$('#reset-password-form')
const recoveryForm=$('#new-password-form')
const authError=$('#auth-error')
const initialAuthHash=new URLSearchParams(location.hash.slice(1))
let recovering=initialAuthHash.get('type')==='recovery'

function authReturnUrl(){
  const url=new URL(location.href)
  url.search=''
  url.hash=''
  if(url.protocol==='file:')return 'https://ponyal.pages.dev/'
  return url.href
}

function showAuthFlow(flow){
  const normal=flow==='normal'
  authForm.hidden=$('.auth-switch').hidden=$('#auth-note').hidden=!normal
  $('#forgot-password').hidden=!normal||authMode!=='login'
  resetForm.hidden=flow!=='request'
  recoveryForm.hidden=flow!=='recovery'
  $('#auth-title').textContent=normal?(authMode==='signup'?'Создать аккаунт':'Войти в ПОНЯЛ?'):'Сбросить пароль'
  authError.textContent=''
  authModal.hidden=false
}

$('#forgot-password').onclick=()=>{
  const address=$('#auth-email').value.trim()
  showAuthFlow('request')
  if(address.includes('@'))resetForm.elements.email.value=address
  resetForm.elements.email.focus()
}
$('#cancel-reset-password').onclick=()=>showAuthFlow('normal')

resetForm.onsubmit=async event=>{
  event.preventDefault()
  if(!supabaseClient){authError.textContent='Почта временно недоступна.';return}
  const button=resetForm.querySelector('[type=submit]')
  if(button.disabled)return
  button.disabled=true
  authError.textContent=''
  try{
    const {error}=await supabaseClient.auth.resetPasswordForEmail(resetForm.elements.email.value.trim(),{redirectTo:authReturnUrl()})
    if(error)throw error
    authError.textContent='Если аккаунт существует, письмо со ссылкой придёт на указанную почту.'
  }catch(error){
    authError.textContent=/rate limit/i.test(error.message)?'Лимит писем исчерпан. Попробуй позже.':'Не удалось отправить письмо. Попробуй позже.'
  }finally{button.disabled=false}
}

recoveryForm.onsubmit=async event=>{
  event.preventDefault()
  if(!recovering)return
  const {password,confirmation}=recoveryForm.elements
  if(password.value!==confirmation.value){authError.textContent='Пароли не совпадают.';return}
  const button=recoveryForm.querySelector('[type=submit]')
  if(button.disabled)return
  button.disabled=true
  authError.textContent=''
  try{
    const {data,error}=await supabaseClient.auth.updateUser({password:password.value})
    if(error)throw error
    recoveryForm.reset()
    recovering=false
    showAuthFlow('normal')
    await applyAccount(data.user)
    notify('Пароль обновлён')
  }catch(error){
    authError.textContent=error.message||'Не удалось изменить пароль.'
  }finally{button.disabled=false}
}
if(supabaseClient){
  supabaseClient.auth.onAuthStateChange((event)=>{
    if(event==='PASSWORD_RECOVERY'){
      recovering=true
      showAuthFlow('recovery')
      recoveryForm.elements.password.focus()
    }
  })
  if(initialAuthHash.get('error')){
    authError.textContent='Ссылка недействительна или истекла. Запроси новое письмо.'
    if(location.hash===('#'+initialAuthHash.toString()))history.replaceState(null,'',location.pathname+location.search)
  }
}
const authEmailInput=$('#auth-email');
authEmailInput.type='text';
authEmailInput.inputMode='email';
authEmailInput.autocomplete='username';
authEmailInput.placeholder='Почта или логин';
$('label[for="auth-email"]').textContent='Почта или логин';
document.querySelectorAll('[data-auth-mode]').forEach(button=>button.addEventListener('click',()=>{
  const signup=button.dataset.authMode==='signup';
  $('label[for="auth-email"]').textContent=signup?'Электронная почта':'Почта или логин';
  authEmailInput.placeholder=signup?'name@example.com':'Почта или логин'
}));
authForm.addEventListener('submit',event=>{
  const value=authEmailInput.value.trim();
  if(authMode==='login'&&backendConfig.teacherEmail&&value.toLowerCase()==='admin'){
    authEmailInput.value=backendConfig.teacherEmail;
    return
  }
  if(value.toLowerCase()==='admin'&&!backendConfig.teacherEmail){
    event.preventDefault()
    event.stopImmediatePropagation()
    $('#auth-error').textContent='На этом устройстве сначала войди по почте учителя. Затем будет доступен логин admin.'
    return
  }
  if(!/^[^ @]+@[^ @]+[.][^ @]+$/.test(value)){
    event.preventDefault();
    event.stopImmediatePropagation();
    $('#auth-error').textContent='Введи почту аккаунта.';
    return
  }
  authEmailInput.value=value
},true);
authModal.classList.remove('backdrop');
authModal.classList.add('auth-page');
$('#auth-close').hidden=true;
document.querySelectorAll('.mode-button').forEach(button=>button.hidden=true);
$('#teacher-view').hidden=true;
$('#student-view').hidden=true;
authModal.hidden=false;
$('#auth-note').textContent=supabaseClient?'Войди в аккаунт, чтобы открыть уроки и ответы.':'Вход временно недоступен.';
authModal.addEventListener('click',event=>{if(event.target===authModal&&!accountProfile)authModal.hidden=false});

document.querySelectorAll('.brand').forEach(link=>link.onclick=e=>{
  e.preventDefault()
  if(!accountProfile)return
  if(activeRole==='student'){location.hash='';showView('student')}
  else{showView('teacher');setTeacherTab('overview')}
})

let refreshing=false
async function refreshData(button){
  if(!profile.hidden||teacherContent.querySelector(".question[inert]")||refreshing||!authModal.hidden)return
  refreshing=true
  button?.classList.add('is-refreshing')
  try{
    const previous=JSON.stringify(db)
    if(cloudActive)await loadCloudData(accountProfile)

    if(button||previous!==JSON.stringify(db)){
      if(!$('#student-view').hidden){
        if(!$('#student-answers-panel').hidden)drawAnswers()
      }else if(tab==='overview')setTeacherTab(tab,false)
      else if(tab!=='join'&&!document.activeElement.matches('.teacher-reply'))setTeacherTab(tab,false,detail)
    }
    if(button)notify('Данные обновлены')
  }catch(error){if(button)notify(error.message)}
  finally{refreshing=false;button?.classList.remove('is-refreshing')}
}
document.addEventListener('click',e=>{
  const b=e.target.closest('[data-refresh-questions],#refresh-student-answers')
  if(b)refreshData(b)
})
setInterval(()=>{
  if(document.hidden||!cloudActive||document.activeElement.matches('.teacher-reply'))return
  if(!switchingRole&&(activeRole==='teacher'&&tab!=='join'||activeRole==='student'&&!$('#student-answers-panel').hidden))refreshData()
},5000)

function lessonForm(prefix){
  const form=document.createElement('form')
  form.className='join-inline-create'
  form.id=prefix+'-inline-create'
  form.innerHTML=`<div class="join-inline-head"><div><p class="eyebrow">НОВЫЙ УРОК</p><h2>Создать урок</h2></div><button class="close join-inline-cancel" type="button" aria-label="Закрыть">×</button></div><p class="muted">После создания появится короткий код для учеников.</p><label for="join-new-title">Тема урока</label><input id="join-new-title" name="title" maxlength="70" placeholder="Например, Клетка и её строение" required><div class="form-row"><div><label for="join-new-subject">Предмет</label><input id="join-new-subject" name="subject" maxlength="30" placeholder="Биология" required></div><div><label for="join-new-class">Класс</label><input id="join-new-class" name="className" maxlength="12" placeholder="7Б" required></div></div><button class="primary full" type="submit">Создать код урока →</button>`.replaceAll("join-new-",prefix+"-new-")
  form.inert=true
  return form
}
const slot=$('#create-slot'),inlineForm=lessonForm('dashboard')
slot.firstElementChild.append(inlineForm)
function toggleCreate(open){
  slot.inert=inlineForm.inert=!open
  slot.classList.toggle('open',open)
  const trigger=tab==='overview'?$('#open-create'):$('[data-create]')
  trigger?.setAttribute('aria-expanded',String(open))
  if(open){
    inlineForm.elements.title.focus({preventScroll:true})
    if(slot.getBoundingClientRect().top<0)slot.scrollIntoView({block:'start'})
  }else{
    trigger?.focus({preventScroll:true})
    inlineForm.reset()
  }
}
$('#open-create').onclick=()=>toggleCreate(slot.inert)
inlineForm.querySelector('.join-inline-cancel').onclick=()=>toggleCreate(false)
inlineForm.onkeydown=e=>{if(e.key==='Escape'&&!inlineForm.querySelector('[type=submit]').disabled)toggleCreate(false)}
inlineForm.onsubmit=e=>createLesson(e,()=>{
  toggleCreate(false)
  setTeacherTab(tab,false,detail)
})
function renderLessonQr(code){
  const box=$('.join-qr')
  box.textContent=code?'Не удалось создать QR-код':'Нет активных уроков'
  if(!code||!window.qrcode)return
  const url=new URL(location.protocol==='file:'?'https://ponyal.pages.dev/':location.href)
  url.search=''
  url.hash='lesson='+code
  const qr=window.qrcode(0,'M')
  qr.addData(url.href)
  qr.make()
  const image=new Image()
  image.src=qr.createDataURL(8,32)
  image.alt='QR-код подключения к уроку '+code
  box.replaceChildren(image)
}

function initJoin(){
  const left=$('.join-left'), controls=$('.join-controls'), pick=$('#join-lesson-select')
  const form=lessonForm('join')
  left.append(form)
  function toggle(open){
    left.classList.toggle('creating-lesson',open)
    controls.inert=open
    form.inert=!open
    const focus=open?$('#join-new-title'):$('#join-create-lesson')
    focus.focus({preventScroll:true})
    if(!open)form.reset()
  }
  $('#join-create-lesson').onclick=()=>toggle(true)
  form.querySelector('.join-inline-cancel').onclick=()=>toggle(false)
  form.onkeydown=e=>{if(e.key==='Escape'&&!form.querySelector('[type=submit]').disabled)toggle(false)}
  form.onsubmit=e=>createLesson(e,code=>{
    syncPicker(code)
    toggle(false)
  })
  function syncPicker(code){
    pick.replaceChildren(...db.lessons.filter(l=>l.open!==false).map(l=>new Option(l.title+' · '+l.className,l.code)))
    if([...pick.options].some(o=>o.value===code))pick.value=code
    pick.disabled=!pick.length
    pick.onchange()
  }
  pick.onchange=()=>{
    if(pick.value)activeCode=pick.value
    $('#join-code-value').textContent=pick.value||'—'
    $('.join-code .copy-code').hidden=!pick.value
    renderLessonQr(pick.value)
  }
  syncPicker(activeCode)
}

async function createLesson(event,done){
  event.preventDefault()
  const form=event.currentTarget, button=form.querySelector('[type=submit]')
  if(button.disabled)return
  const [title,subject,className]=['title','subject','className'].map(k=>form.elements[k].value.trim())
  if(!title||!subject||!className)return notify('Заполни все поля урока')
  const code=makeCode(),cancel=form.querySelector('.join-inline-cancel')
  button.disabled=true
  if(cancel)cancel.disabled=true
  button.textContent='Создаём урок…'
  try{
    const lesson={id:code,code,title,subject,className,created:'Сегодня',createdAt:Date.now(),responses:[],questions:[]}
    if(cloudActive){
      const profile=accountProfile
      const result=await supabaseClient.from('lessons').insert({owner_id:profile.id,title,subject,class_name:className,join_code:code}).select('id').single()
      if(profile!==accountProfile)return
      if(result.error)throw result.error
      lesson.id=lesson.dbId=result.data.id
    }
    db.lessons.unshift(lesson)

    activeCode=code
    form.reset()
    if(form.isConnected)done(code)
    notify('Урок создан · код '+code)
  }catch(error){notify(error.message)}
  finally{button.disabled=false;button.textContent='Создать код урока →';if(cancel)cancel.disabled=false}
}
const siteRatingDialog=$('#site-rating-dialog')
const ratingForm=$('#site-feedback-form')
const ratingLabels=['1 из 5 · Плохо','2 из 5 · Ниже среднего','3 из 5 · Нормально','4 из 5 · Хорошо','5 из 5 · Отлично']
const ratingSlider=$('#site-understanding-slider')
const ratingField=$('#site-student-question')
const ratingInput=$('#site-photo-file')
const ratingFiles=$('#site-student-attachments')
const ratingSubmit=$('#site-send-answer')
const ratingError=$('#site-rating-error')
const ratingTrack=document.createElement('div')
ratingTrack.className='range-shell'
ratingSlider.before(ratingTrack)
const ratingThumb=document.createElement('span')
ratingThumb.className='range-knob'
ratingTrack.append(ratingSlider,ratingThumb)
let siteFiles=[],ratingBusy=false
function drawSiteRating(commit){
  const value=+ratingSlider.value
  const score=Math.round(value/25)
  if(commit)ratingSlider.value=String(score*25)
  const position=+ratingSlider.value
  ratingThumb.style.left=position+'%'
  ratingSlider.setAttribute('aria-valuetext',ratingLabels[score])
  paintFace(position,false,true)
  if(commit&&position!==value&&!matchMedia('(prefers-reduced-motion:reduce)').matches){
    ratingThumb.animate([{left:value+'%'},{left:position+(position-value)*.15+'%',offset:.55},{left:position+'%'}],{duration:400})
  }
}
ratingSlider.step='any'
ratingSlider.oninput=()=>drawSiteRating(false)
ratingSlider.onchange=()=>drawSiteRating(true)
ratingSlider.onkeydown=event=>{
  const delta={ArrowLeft:-1,ArrowDown:-1,ArrowRight:1,ArrowUp:1}[event.key]
  if(!delta)return
  event.preventDefault()
  ratingSlider.value=String(+ratingSlider.value+delta*25)
  drawSiteRating(true)
}
document.querySelectorAll('[data-rate-site]').forEach(button=>button.onclick=()=>{
  if(!accountProfile)return
  ratingError.textContent=''
  drawSiteRating(true)
  siteRatingDialog.showModal()
  reveal(ratingForm)
})
$('#site-change-code').onclick=()=>siteRatingDialog.close()
siteRatingDialog.oncancel=event=>{if(ratingBusy)event.preventDefault()}
ratingForm.querySelectorAll('[data-site-format]').forEach(button=>button.onclick=()=>formatSelection(ratingField,button.dataset.siteFormat))
ratingField.oninput=()=>{
  $('#site-format-preview').innerHTML=formatted(ratingField.value)
  $('#site-format-preview').hidden=!/\*\*|_|~~/.test(ratingField.value)
}
$('#site-attach-photo').onclick=()=>ratingInput.click()
ratingInput.onchange=async()=>{
  if(ratingBusy)return
  ratingBusy=true
  ratingSubmit.disabled=true
  try{
    siteFiles=await addAttachments(siteFiles,[...ratingInput.files])
    ratingFiles.innerHTML=attachmentItems(siteFiles,true,true)
  }catch(error){ratingError.textContent=error.message}
  finally{ratingBusy=false;ratingSubmit.disabled=false;ratingInput.value=''}
}
ratingFiles.onclick=event=>{
  const remove=event.target.closest('[data-remove-attachment]')
  if(!remove||ratingBusy)return
  siteFiles.splice(Number(remove.dataset.removeAttachment),1)
  ratingFiles.innerHTML=attachmentItems(siteFiles,true,true)
}
function resetSiteRating(){
  ratingForm.reset()
  ratingField.oninput()
  siteFiles=[]
  ratingFiles.replaceChildren()
  ratingError.textContent=''
}
ratingForm.onsubmit=async event=>{
  event.preventDefault()
  if(ratingBusy||!accountProfile)return
  ratingBusy=true
  ratingForm.inert=true
  ratingError.textContent=''
  try{
    drawSiteRating(true)
    const stars=1+Math.round(+ratingSlider.value/25)
    const suggestion=await packMessage(ratingField.value.trim(),siteFiles)
    const {error}=await supabaseClient.rpc('send_site_feedback',{stars,suggestion,interface_role:activeRole})
    if(error)throw error
    resetSiteRating()
    siteRatingDialog.close()
    notify('Спасибо за отзыв!')
    if(tab==='suggestions'&&activeRole==='teacher')renderSuggestions()
  }catch(error){ratingError.textContent=error.message||'Не удалось отправить отзыв.'}
  finally{ratingBusy=false;ratingForm.inert=false}
}
ratingSubmit.disabled=false
