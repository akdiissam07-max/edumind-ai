let state,page='rooms',selected=0,videoUrl;
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const message=t=>{const el=document.querySelector('#message');el.textContent=t;el.style.display='block';setTimeout(()=>el.style.display='none',5000);};
async function api(route,body){const r=await fetch('/api/'+route,body?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}:{});const d=await r.json();if(!r.ok)throw Error(d.error);return d;}
async function refresh(){state=await api('state');if(!selected&&state.sessions.length)selected=state.sessions[0].id;render();}
const roomName=id=>state.rooms.find(r=>r.id===id)?.name||'—';
const canExportAttendance=()=>['superadmin','admin','exam_manager','proctor'].includes(
 document.getElementById('workspace').dataset.role
);
const sessionSelect=()=>`<label>Session surveillée<select id="session">${state.sessions.map(s=>`<option value="${s.id}" ${s.id===selected?'selected':''}>${esc(s.subject)} · ${esc(roomName(s.room_id))}</option>`).join('')}</select></label>`;
const table=(heads,rows)=>`<table><thead><tr>${heads.map(h=>`<th>${h}</th>`).join('')}</tr></thead><tbody>${rows.join('')}</tbody></table>`;
async function action(route,body){try{await api(route,body);await refresh();message('Opération enregistrée.');}catch(e){message(e.message);}}
function render(){
 if(page==='ml')return;
 document.querySelectorAll('nav button').forEach(b=>b.classList.toggle('active',b.dataset.page===page));
 if(page==='accounts'||page==='audit'||page==='students'||page==='subjects'||page==='exams'||page==='dashboard'||page==='vision'||page==='live-vision')return;
 let html='';
 if(page==='rooms')html=`<h1>Votre campus, prêt pour les examens.</h1><p>Gérez les salles et les créneaux depuis une base partagée.</p><div class="cards">${[['Salles',state.rooms.length],['Places',state.rooms.reduce((a,r)=>a+r.capacity,0)],['Sessions',state.sessions.length]].map(([l,n])=>`<div class="card"><div class="number">${n}</div>${l}</div>`).join('')}</div><div class="grid"><form class="card" id="roomForm"><h2>Nouvelle salle</h2><label>Nom<input name="name" required maxlength="99"></label><label>Capacité<input name="capacity" type="number" min="1" max="1000" required></label><label>Nom de la caméra<input name="camera"></label><button>Créer la salle</button></form><form class="card" id="sessionForm"><h2>Réserver une salle</h2><label>Salle<select name="room_id">${state.rooms.map(r=>`<option value="${r.id}">${esc(r.name)} · ${r.capacity} places</option>`).join('')}</select></label><label data-subject-catalog hidden>Catalogue pour cet examen<select name="subject_id" disabled></select></label><label>Matière<input name="subject" required maxlength="120"></label><div class="grid"><label>Début<input type="datetime-local" name="start" required></label><label>Fin<input type="datetime-local" name="end" required></label></div><button>Réserver le créneau</button></form></div><div class="card"><h2>Inventaire des salles</h2>${table(['Salle','Places','Caméra',''],state.rooms.map(r=>`<tr><td>${esc(r.name)}</td><td>${r.capacity}</td><td>${esc(r.camera)}</td><td><button data-delete="${r.id}">Supprimer</button></td></tr>`))}</div><div class="card"><h2>Planning</h2>${table(['Examen','Salle','Début','Fin'],state.sessions.map(s=>`<tr><td>${esc(s.subject)}</td><td>${esc(roomName(s.room_id))}</td><td>${new Date(s.start).toLocaleString('fr-FR')}</td><td>${new Date(s.end).toLocaleString('fr-FR')}</td></tr>`))}</div>`;
 if(page==='seats'){const s=state.sessions.find(s=>s.id===selected),room=state.rooms.find(r=>r.id===s?.room_id);html=`<h1>Étudiants & places</h1><p>Affectation des étudiants sélectionnés par ordre alphabétique.</p><div class="card">${sessionSelect()}${s && canManageStudents(document.getElementById('workspace').dataset.role) ? '<button id="allocate">Affecter les places</button>' : ''}${s && canExportAttendance() ? '<a class="attendance-export" href="/api/attendance.csv?session_id='+s.id+'">Télécharger la liste de présence</a>' : ''}</div><div class="card"><h2>Plan de salle · ${esc(room?.name||'Choisissez une session')}</h2><div class="seatgrid">${Array.from({length:room?.capacity||0},(_,i)=>{const a=state.assignments.find(a=>a.session_id===selected&&a.seat===i+1),st=state.students.find(s=>s.id===a?.student_id);return `<div class="seat ${st?'':'empty'}"><b>Place ${i+1}</b><br>${st?esc(st.first_name+' '+st.last_name):'Libre'}${!st && s && !['completed','cancelled'].includes(s.status) && canManageStudents(document.getElementById('workspace').dataset.role) ? '<button class="seat-picker account-secondary" type="button" data-exam-seat="'+(i+1)+'" aria-label="Attribuer la place '+(i+1)+'">Attribuer</button>' : ''}</div>`;}).join('')}</div></div>`;}
 if(page==='watch')html=`<h1>Surveillance vidéo</h1><p>Lecture d’une vidéo locale et démonstration du circuit de revue.</p><div class="warning">Aucun modèle entraîné n’est chargé. La lecture vidéo ne produit pas de détections automatiques. Les événements ci-dessous sont simulés.</div><div class="grid"><div class="card"><label>Choisir une vidéo locale<input id="videoFile" type="file" accept="video/*"></label><video id="video" controls></video><p>La vidéo reste sur votre appareil.</p></div><div class="card"><h2>Session de surveillance</h2>${sessionSelect()}<button id="simulate" ${!selected?'disabled':''}>Créer une alerte de démonstration</button><p>Association des étudiants par place. Reconnaissance faciale non implémentée.</p><h2>Modèles prévus</h2><p>KNN · SVM · Arbre de décision<br>CNN pour les images</p><span class="badge">Entraînement à réaliser</span></div></div>`;
 if(page==='events')html=`<h1>Revue des alertes</h1><p>Le surveillant examine les événements avant toute conclusion.</p><div class="card">${table(['Horodatage','Événement','Source','Statut','Revue'],state.events.slice().reverse().map(e=>`<tr><td>${new Date(e.created).toLocaleString('fr-FR')}</td><td>${esc(e.label)}</td><td><span class="badge">${esc(e.source)}</span></td><td>${esc(e.status)}</td><td><button data-review="${e.id}" data-status="Écartée">Écarter</button> <button data-review="${e.id}" data-status="À examiner">Examiner</button></td></tr>`))}</div>`;
 document.querySelector('#app').innerHTML=html;
 for(const [form,route,convert] of [['roomForm','rooms',b=>({...b,capacity:+b.capacity})],['sessionForm','sessions',b=>({...b,subject_id:b.subject_id?Number(b.subject_id):undefined,room_id:+b.room_id,registration_mode:'selected',start:new Date(b.start).toISOString(),end:new Date(b.end).toISOString()})]]){const el=document.getElementById(form);if(el)el.onsubmit=e=>{e.preventDefault();action(route,convert(Object.fromEntries(new FormData(el))));};}
 const booking=document.getElementById('sessionForm');
 if(booking&&canManageStudents(document.getElementById('workspace').dataset.role))subjectPanel.fill(booking).catch(e=>message(e.message));
 document.querySelectorAll('[data-delete]').forEach(b=>b.onclick=()=>{if(confirm('Supprimer cette salle ?'))action('rooms/delete',{id:+b.dataset.delete});});
 document.querySelectorAll('[data-review]').forEach(b=>b.onclick=()=>action('review',{id:+b.dataset.review,status:b.dataset.status}));
 const session=document.querySelector('#session');if(session)session.onchange=()=>{selected=+session.value;render();};
 document.querySelectorAll('[data-exam-seat]').forEach(button => button.onclick = () => {
  page='exams'; render(); examPanel.open(selected, Number(button.dataset.examSeat));
 });
 const allocate=document.querySelector('#allocate');if(allocate)allocate.onclick=()=>action('allocate',{session_id:selected});
 const simulate=document.querySelector('#simulate');if(simulate)simulate.onclick=()=>action('simulate',{session_id:selected});
 const input=document.querySelector('#videoFile');if(input)input.onchange=()=>{if(videoUrl)URL.revokeObjectURL(videoUrl);if(input.files[0]){videoUrl=URL.createObjectURL(input.files[0]);document.querySelector('#video').src=videoUrl;}};
}
document.querySelectorAll('nav button[data-page]').forEach(button => {
 button.onclick = () => {
  page = button.dataset.page;
  render();
  if (page === 'accounts') accountAdmin.open();
  if (page === 'audit') auditPanel.open();
  if (page === 'students') studentPanel.open();
  if (page === 'subjects') subjectPanel.open();
  if (page === 'exams') examPanel.open();
  if (page === 'dashboard') dashboardPanel.open();
  if (page === 'vision') visionPanel.open();
  if (page === 'live-vision') liveVisionPanel.open();
 };
});
refresh().catch(e=>message(e.message));
