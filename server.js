const http=require('node:http');
const https=require('node:https');
const {randomUUID}=require('node:crypto');
const fs=require('node:fs');
const path=require('node:path');
const {DatabaseSync}=require('node:sqlite');
const ml=require('./ml-bridge');
const {createAuth, knownRoute, permits, cookie}=require('./auth');
const {readKey}=require('./mfa');
const {createBusinessAudit}=require('./business-audit');
const {createLoginLimiter}=require('./login-limiter');
const {PublicHttpError,classifyError,readJson}=require('./http-errors');
const {createMlQuota,validateMlInput}=require('./ml-policy');
const {attendanceCsv}=require('./attendance-csv');
const {createStudentRegistry}=require('./student-registry');
const {createExamOperations}=require('./exam-operations');
const {createSubjectCatalog}=require('./subject-catalog');
const {createCvQueue}=require('./cv-queue');
const {createCvBridge}=require('./cv-bridge');
const {createCvReview,validateCapture}=require('./cv-review');
const {parseStudentCsv}=require('./student-csv');
const {parseHttpsOrigin}=require('./deployment/origins');
const certFile=process.env.EXAMWATCH_TLS_CERT;
const keyFile=process.env.EXAMWATCH_TLS_KEY;
if (Boolean(certFile)!==Boolean(keyFile) ||
    (certFile && (!path.isAbsolute(certFile)||!path.isAbsolute(keyFile)))) {
 throw Error('HTTPS exige les chemins absolus EXAMWATCH_TLS_CERT et EXAMWATCH_TLS_KEY.');
}
const tls=certFile?{cert:fs.readFileSync(certFile),key:fs.readFileSync(keyFile),minVersion:'TLSv1.2'}:null;
const protocol=tls?'https':'http';
const serverOptions={requestTimeout:30000,headersTimeout:10000,maxHeaderSize:16384};
const defaultDataDir=path.join(__dirname,'data');
const publicOrigin=process.env.EXAMWATCH_PUBLIC_ORIGIN
 ? parseHttpsOrigin(process.env.EXAMWATCH_PUBLIC_ORIGIN, 'EXAMWATCH_PUBLIC_ORIGIN')
 : null;
const proxyOrigin=publicOrigin
 ? parseHttpsOrigin(process.env.EXAMWATCH_PROXY_ORIGIN, 'EXAMWATCH_PROXY_ORIGIN')
 : null;
const dataDir=process.env.EXAMWATCH_DATA_DIR||defaultDataDir;
const comparablePath=value=>process.platform==='win32'?path.resolve(value).toLowerCase():path.resolve(value);
if(publicOrigin&&(!path.isAbsolute(dataDir)||comparablePath(dataDir)===comparablePath(defaultDataDir))){
 throw Error('Le mode Vercel exige un dossier EXAMWATCH_DATA_DIR absolu et distinct de la base locale.');
}
fs.mkdirSync(dataDir,{recursive:true});
const db=new DatabaseSync(path.join(dataDir,'examwatch.sqlite'));
db.exec('PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000');
db.exec('BEGIN IMMEDIATE');

try {
 const legacySchema = db.prepare(
  "SELECT 1 FROM sqlite_master WHERE type='table' AND name IN ('rooms','students','sessions','assignments','events','analyses') LIMIT 1"
 ).get();
 db.exec(`
CREATE TABLE IF NOT EXISTS rooms(id INTEGER PRIMARY KEY,name TEXT UNIQUE NOT NULL,capacity INTEGER NOT NULL CHECK(capacity>0),camera TEXT NOT NULL DEFAULT '');
CREATE TABLE IF NOT EXISTS sessions(id INTEGER PRIMARY KEY,room_id INTEGER REFERENCES rooms(id),subject TEXT NOT NULL,start TEXT NOT NULL,end TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS students(id INTEGER PRIMARY KEY,first_name TEXT NOT NULL,last_name TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS assignments(session_id INTEGER REFERENCES sessions(id),student_id INTEGER REFERENCES students(id),seat INTEGER NOT NULL,PRIMARY KEY(session_id,student_id),UNIQUE(session_id,seat));
CREATE TABLE IF NOT EXISTS events(id INTEGER PRIMARY KEY,session_id INTEGER REFERENCES sessions(id),label TEXT NOT NULL,source TEXT NOT NULL,created TEXT NOT NULL,status TEXT NOT NULL DEFAULT 'À vérifier');`);
db.exec('CREATE TABLE IF NOT EXISTS analyses(id INTEGER PRIMARY KEY,session_id INTEGER REFERENCES sessions(id),model TEXT NOT NULL,result TEXT NOT NULL,created TEXT NOT NULL)');
db.exec(`
    CREATE TABLE IF NOT EXISTS app_metadata (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL
    )
`);

    const initialized = db.prepare(
        'SELECT value FROM app_metadata WHERE key = ?'
    ).get('demo_seed_initialized');

    if (!initialized) {
        if (!legacySchema && !publicOrigin) {
            const insertRoom = db.prepare(
                'INSERT INTO rooms(name,capacity,camera) VALUES(?,?,?)'
            );

            for (const room of [
                ['Atlas', 30, 'Caméra A'],
                ['Andalous', 24, 'Caméra B'],
                ['Rabat', 40, 'Caméra C']
            ]) {
                insertRoom.run(...room);
            }

            const insertStudent = db.prepare(
                'INSERT INTO students(first_name,last_name) VALUES(?,?)'
            );

            for (let i = 1; i <= 28; i++) {
                insertStudent.run(
                    'Étudiant',
                    `Démo ${String(i).padStart(2, '0')}`
                );
            }
        }

        db.prepare(
            'INSERT INTO app_metadata(key,value) VALUES(?,?)'
        ).run('demo_seed_initialized', '1');
    }

    db.exec('COMMIT');

} catch (error) {
    db.exec('ROLLBACK');
    throw error;
}
const auth = createAuth(db,Date.now,()=>readKey(dataDir));
const audit = createBusinessAudit(db);
const subjects = createSubjectCatalog(db);
const exams = createExamOperations(db, subjects.use);
const cvReview = createCvReview(db);
const cvBridge = createCvBridge();
const cvQueue = createCvQueue(cvBridge.run);
const registry = createStudentRegistry(db);
db.exec(`CREATE TABLE IF NOT EXISTS auth_exam_assignments (
 session_id INTEGER NOT NULL REFERENCES sessions(id),
 account_id INTEGER NOT NULL REFERENCES auth_accounts(id),
 PRIMARY KEY(session_id, account_id)
)`);
const loginLimiter = createLoginLimiter(db);
const mlQuota = createMlQuota(db);
const forbidden = {error:'Accès refusé'};
const denied = {error:'Connexion requise'};

function visibleState(account) {
 const scoped = account.role === 'proctor';
 if (!scoped && account.role !== 'auditor') {
  return Object.fromEntries(['rooms','sessions','students','assignments','events'].map(
   table => [table, db.prepare(`SELECT * FROM ${table}`).all()]
  ));
 }
 if (!scoped) {
  return {rooms:db.prepare('SELECT * FROM rooms').all(), sessions:db.prepare('SELECT * FROM sessions').all(),
   students:[], assignments:[], events:db.prepare('SELECT * FROM events').all()};
 }
 const examIds = 'SELECT session_id FROM auth_exam_assignments WHERE account_id=?';
 return {
  rooms:db.prepare(`SELECT * FROM rooms WHERE id IN (SELECT room_id FROM sessions WHERE id IN (${examIds}))`).all(account.id),
  sessions:db.prepare(`SELECT * FROM sessions WHERE id IN (${examIds})`).all(account.id),
  students:db.prepare(`SELECT id,first_name,last_name FROM students WHERE id IN (SELECT student_id FROM assignments WHERE session_id IN (${examIds}))`).all(account.id),
  assignments:db.prepare(`SELECT * FROM assignments WHERE session_id IN (${examIds})`).all(account.id),
  events:db.prepare(`SELECT * FROM events WHERE session_id IN (${examIds})`).all(account.id),
 };
}

function hasExamScope(account, pathname, body) {
 if (account.role !== 'proctor') return true;
 const id = pathname === '/api/review'
  ? (Number.isSafeInteger(body.id) && db.prepare('SELECT session_id FROM events WHERE id=?').get(body.id)?.session_id)
  : body.session_id;
 return Number.isSafeInteger(id) && !!db.prepare(
  'SELECT 1 FROM auth_exam_assignments WHERE session_id=? AND account_id=?'
 ).get(id, account.id);
}

const send=(res,status,data)=>{res.writeHead(status,{'Content-Type':'application/json; charset=utf-8'});res.end(JSON.stringify(data));};
const valid=(condition,message)=>{if(!condition)throw new PublicHttpError(400,message);};
function cvJob(account, id) {
 const job=cvQueue.get(account.id,id);
 if(!job || !hasExamScope(account,'/api/cv/jobs',job))throw new PublicHttpError(404,'Lot vidéo introuvable.');
 return job;
}
const sessionCookie=(token,maxAge)=>cookie(token,maxAge,Boolean(tls||publicOrigin));
function reserveMl(res,account,op) {
 const retry=mlQuota.take(account.id,op);
 if(retry){
  res.setHeader('Retry-After',String(retry));
  throw new PublicHttpError(429,'Quota ML atteint. Réessayez plus tard.');
 }
}
async function handle(req,res){
 const requestId=randomUUID();
 res.setHeader('X-Request-Id',requestId);
 try{
 const url=new URL(req.url,'http://localhost');
 const route=url.pathname;
 const host=(req.headers.host||'').toLowerCase();
 const localHost=/^(localhost|127\.0\.0\.1)(:\d{1,5})?$/.test(host);
 if(!localHost&&host!==publicOrigin?.host&&host!==proxyOrigin?.host)return send(res,400,{error:'Hôte invalide'});
 const expectedOrigin=publicOrigin?.origin??`${protocol}://${host}`;
 res.setHeader('X-Content-Type-Options','nosniff');
 res.setHeader('Referrer-Policy','no-referrer');
 res.setHeader('Permissions-Policy','camera=(self), microphone=(), geolocation=()');
 res.setHeader('Content-Security-Policy',"default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; media-src 'self' blob:; frame-ancestors 'none'; base-uri 'none'; form-action 'self'; object-src 'none'");
 const apiRequest = route.startsWith('/api/');
 const login = req.method==='POST' && route==='/api/auth/login';
 const acceptInvite = req.method==='POST' && route==='/api/auth/invitations/accept';
 const anonymousRoute = login || acceptInvite;
 let account = apiRequest && !anonymousRoute ? auth.current(req) : null;
 if (apiRequest) {
  res.setHeader('Cache-Control','no-store');
  if (!anonymousRoute && !account) return send(res,401,denied);
  if (!anonymousRoute && !knownRoute(req.method,route)) return send(res,404,{error:'Route inconnue'});
  if (!anonymousRoute && !permits(account.role,req.method,route)) return send(res,403,forbidden);
  if (req.method==='POST' && req.headers.origin!==expectedOrigin) return send(res,400,{error:'Origine non autorisée'});
  if (req.method==='GET' && route==='/api/auth/me') return send(res,200,account);
 }

 if(route==='/api/ml/status'&&req.method==='GET'){
  reserveMl(res,account,'status');
  return send(res,200,await ml.run({op:'status'}));
 }
 if(route==='/api/auth/accounts'&&req.method==='GET'){
  const cursor=url.searchParams.get('after') ?? '0';
  const after=Number(cursor);
  if(!/^\d+$/.test(cursor)||!Number.isSafeInteger(after))return send(res,400,{error:'Curseur invalide'});
  const accounts=auth.listAccounts(after);
  const more=accounts.length>100;
  if(more)accounts.pop();
  return send(res,200,{accounts,next_after:more?accounts.at(-1).id:null});
 }
 if(route==='/api/audit'&&req.method==='GET')return send(res,200,audit.list(url.searchParams));
 if(route==='/api/cv/status'&&req.method==='GET')return send(res,200,{configured:cvBridge.configured()});
 if(route==='/api/cv/jobs'&&req.method==='GET')return send(res,200,cvJob(account,url.searchParams.get('id')));
 if(route==='/api/cv/observations'&&req.method==='GET'){
  const session_id=Number(url.searchParams.get('session_id'));
  if(!hasExamScope(account,route,{session_id}))return send(res,403,forbidden);
  return send(res,200,cvReview.list(session_id,url.searchParams.get('before')));
 }
 if(route==='/api/subjects'&&req.method==='GET')return send(res,200,{subjects:subjects.list(url.searchParams)});
 if(route==='/api/state'&&req.method==='GET')return send(res,200,visibleState(account));
 if(route==='/api/students'&&req.method==='GET')return send(res,200,registry.list(url.searchParams));
 if(route==='/api/exams/supervisors'&&req.method==='GET'){
  const accounts=db.prepare(`
   SELECT a.id,a.username FROM auth_accounts a LEFT JOIN auth_account_state s ON s.account_id=a.id
   WHERE a.role='proctor' AND COALESCE(s.enabled,1)=1 ORDER BY a.username,a.id
  `).all();
  return send(res,200,{accounts});
 }
 if(route==='/api/exams/registrations'&&req.method==='GET'){
  const ids=url.searchParams.getAll('session_id');
  valid(ids.length===1 && /^[1-9]\d*$/.test(ids[0]),'Examen invalide');
  return send(res,200,registry.getRegistrations(Number(ids[0])));
 }
 if(route==='/api/attendance.csv'&&req.method==='GET'){
  const ids=url.searchParams.getAll('session_id');
  const sessionId=Number(ids[0]);
  valid(ids.length===1 && /^[1-9]\d*$/.test(ids[0]) && Number.isSafeInteger(sessionId),'Examen invalide');
  if(!hasExamScope(account,route,{session_id:sessionId}))return send(res,403,forbidden);
  if(!db.prepare('SELECT 1 FROM sessions WHERE id=?').get(sessionId)){
   return send(res,404,{error:'Examen introuvable'});
  }
  const assignments=db.prepare(`
   SELECT a.seat,s.first_name,s.last_name
   FROM assignments a JOIN students s ON s.id=a.student_id
   WHERE a.session_id=? ORDER BY a.seat
  `).all(sessionId);
  res.writeHead(200,{
   'Content-Type':'text/csv; charset=utf-8',
   'Content-Disposition':'attachment; filename="presence-examen-'+sessionId+'.csv"',
  });
  return res.end(attendanceCsv(assignments));
 }
 if(req.method==='POST'&&url.pathname.startsWith('/api/')){
  if (!/^application\/json(?:;|$)/i.test(req.headers['content-type']||'')) return send(res,415,{error:'JSON requis'});
  const maxBody = ({
   '/api/ml/predict': 8000000,
   '/api/cv/jobs': 2500000,
   '/api/ml/sample': 2800000,
   '/api/students/import': 800000,
  })[route] ?? 32000;
  const b=await readJson(req,maxBody);
  if(anonymousRoute){
   const admission=loginLimiter.take(acceptInvite?'invitation':b.username);
   if(!admission.allowed){
    res.setHeader('Retry-After',String(admission.retryAfter));
    return send(res,429,{error:'Trop de tentatives de connexion, réessayez bientôt'});
   }
   if(admission.delayMs)await new Promise(resolve=>setTimeout(resolve,admission.delayMs));
   if(acceptInvite)return send(res,201,await auth.acceptInvitation(b));
   const session=await auth.login(b.username,b.password,b.otp);
   if(!session)return send(res,401,{error:'Identifiants invalides'});
   res.setHeader('Set-Cookie',sessionCookie(session.token));
   return send(res,200,session.account);
  }
  account=auth.current(req);
  if(!account)return send(res,401,denied);
  if(!permits(account.role,req.method,route))return send(res,403,forbidden);
  if(route==='/api/auth/invitations')return send(res,201,auth.createInvitation(req,b));
  if(route==='/api/auth/accounts/update'){
   const result=auth.updateAccount(req,b.account_id,b);
   if(result.status!==200)return send(res,result.status,{error:result.error});
   if(result.changed&&b.account_id===account.id)res.setHeader('Set-Cookie',sessionCookie('',0));
   return send(res,200,{ok:true,changed:result.changed});
  }
  if(route==='/api/auth/password'){
   const result=await auth.changePassword(req,b.current_password,b.new_password);
   if(result.status!==200)return send(res,result.status,{error:result.error});
   res.setHeader('Set-Cookie',sessionCookie('',0));
   return send(res,200,{ok:true});
  }
  if(route==='/api/auth/logout'){
   auth.logout(req,account);
   res.setHeader('Set-Cookie',sessionCookie('',0));
   return send(res,200,{ok:true});
  }
  if(route==='/api/auth/revoke-sessions'){
   const id=b.account_id ?? account.id;
   if(!auth.revokeSessions(account,id,req))return send(res,403,forbidden);
   if(id===account.id)res.setHeader('Set-Cookie',sessionCookie('',0));
   return send(res,200,{ok:true});
  }
  if(route==='/api/auth/accounts'){
   const created=await auth.createAccount(b.username,b.role,b.password,account.id,false,req);
   return created?send(res,201,created):send(res,403,forbidden);
  }
  if(route==='/api/auth/assign'){
   valid(Number.isSafeInteger(b.session_id)&&Number.isSafeInteger(b.account_id),'Identifiants invalides');
   valid(db.prepare('SELECT 1 FROM sessions WHERE id=?').get(b.session_id),'Examen introuvable');
   audit.record(account,'exam.assign_proctor',()=>{
    exams.verifySupervisor(b.session_id,b.account_id);
    const assignment=db.prepare('INSERT OR IGNORE INTO auth_exam_assignments VALUES (?,?)').run(b.session_id,b.account_id);
    if(!assignment.changes)return null;
    auth.audit(account.id,'exam.assigned:'+b.session_id);
    return {id:b.session_id,relatedAccountId:b.account_id};
   });
   return send(res,200,{ok:true});
  }
  if(route==='/api/cv/cancel'){
   cvJob(account,b.id);
   return send(res,200,cvQueue.cancel(account.id,b.id));
  }
  if(!hasExamScope(account,route,b))return send(res,403,forbidden);
  if(route==='/api/cv/jobs'){
   validateCapture(b);
   exams.assertEditable(b.session_id);
   if(!cvBridge.configured())throw new PublicHttpError(503,'Configurez le détecteur vidéo local avant de lancer une capture.');
   const {session_id,capture_id,frames}=b;
   const timestamps=frames.map(frame=>frame.time);
   // Keep only the session cookie for the final permission check, never a frame or request stream.
   const sessionRequest={headers:{cookie:req.headers.cookie}};
   const owner=account.id;
   const job=cvQueue.add(owner,session_id,frames,(batch,result)=>{
    const current=auth.current(sessionRequest);
    if(!current||current.id!==owner||!permits(current.role,'POST',route)||!hasExamScope(current,route,{session_id})){
     throw new PublicHttpError(403,'L’accès à cet examen a changé.');
    }
    const entry=audit.record(current,'cv.persist',()=>{
     exams.assertEditable(session_id);
     return cvReview.persist({session_id,capture_id,batch,timestamps,result});
    });
    return entry?.ids ?? [];
   });
   return send(res,202,job);
  }
  if(route==='/api/cv/review'){
   return send(res,200,audit.record(account,'cv.review',()=>cvReview.review(account.id,b)));
  }
  if(url.pathname.startsWith('/api/ml/')){
   const op=url.pathname.split('/').pop();valid(['sample','train','predict'].includes(op),'Route ML inconnue');
   if(op==='predict')valid(db.prepare('SELECT id FROM sessions WHERE id=?').get(b.session_id),'Session inexistante');
   validateMlInput(op,b);
   reserveMl(res,account,op);
   const result=await ml.run({...b,op});
   if(op==='predict'){
    const current = auth.current(req);
    if(!current || current.id!==account.id)return send(res,401,denied);
    if(!permits(current.role,req.method,route)||!hasExamScope(current,route,b))return send(res,403,forbidden);
    audit.record(current,'analysis.persist',()=>{
     exams.assertEditable(b.session_id);
     const created = new Date().toISOString();
     const record = db.prepare(
      'INSERT INTO analyses(session_id,model,result,created) VALUES(?,?,?,?)'
     ).run(b.session_id,b.model,JSON.stringify(result),created);
     result.analysis_id = Number(record.lastInsertRowid);
     const labels = new Set(result.predictions.filter(p=>p.label!=='normal').map(p=>p.label));
     const insert = db.prepare('INSERT INTO events(session_id,label,source,created) VALUES(?,?,?,?)');
     for(const label of labels){
      insert.run(b.session_id,`${label} · analyse ${result.analysis_id} · ${b.model} · expérimental`,'ml_experimental',created);
     }
     return {id:result.analysis_id,sessionId:b.session_id};
    });
   }
   return send(res,200,result);
  }
  if(route==='/api/subjects'){
   return send(res,201,audit.record(account,'subject.create',()=>subjects.create(b)));
  }
  if(route==='/api/subjects/update'||route==='/api/subjects/archive'){
   const operation=route.endsWith('/update')?'update':'archive';
   const row=audit.record(account,'subject.'+operation,()=>subjects[operation](b));
   return send(res,200,{changed:Boolean(row)});
  }
  if(route==='/api/students'){
   return send(res,201,audit.record(account,'student.create',()=>registry.create(b)));
  }
  if(route==='/api/students/import'){
   const rows=parseStudentCsv(b.csv);
   const batch=audit.record(account,'student.import',()=>registry.importStudents(rows));
   return batch
    ? send(res,201,{imported:batch.imported,already_imported:false})
    : send(res,200,{imported:0,already_imported:true});
  }
  if(route==='/api/students/update'){
   const entry=audit.record(account,'student.update',()=>registry.update(b));
   return send(res,200,{changed:Boolean(entry)});
  }
  if(route==='/api/students/delete'){
   audit.record(account,'student.delete',()=>registry.remove(b.id));
   return send(res,200,{ok:true});
  }
  if(route==='/api/students/archive'||route==='/api/students/restore'){
   const archived=route==='/api/students/archive';
   const entry=audit.record(account,archived?'student.archive':'student.restore',()=>registry.setArchived(b.id,archived));
   return send(res,200,{changed:Boolean(entry)});
  }
  if(route==='/api/exams/registrations'){
   const entry=audit.record(account,'exam.registrations',()=>{
    exams.assertEditable(b.session_id);
    return registry.saveRegistrations(b);
   });
   return send(res,200,{changed:Boolean(entry)});
  }
  const examMutation = ({
   '/api/exams/update':['exam.update', exams.update],
   '/api/exams/transition':['exam.transition', exams.transition],
   '/api/exams/seat':['exam.assign_seat', exams.seat],
  })[route];
  if(examMutation){
   const [event,mutate]=examMutation;
   const entry=audit.record(account,event,()=>mutate(b));
   return send(res,200,{changed:Boolean(entry)});
  }
  if(url.pathname==='/api/rooms'){
   valid(typeof b.name==='string'&&b.name.trim().length>0&&b.name.length<100,'Nom de salle requis');valid(Number.isInteger(b.capacity)&&b.capacity>0&&b.capacity<=1000,'Capacité : 1 à 1000');
   audit.record(account,'room.create',()=>{
    const row=db.prepare('INSERT INTO rooms(name,capacity,camera) VALUES(?,?,?)')
     .run(b.name.trim(),b.capacity,String(b.camera||'').slice(0,100));
    return {id:Number(row.lastInsertRowid)};
   });
  }else if(url.pathname==='/api/rooms/delete'){
   audit.record(account,'room.delete',()=>{
    valid(!db.prepare('SELECT id FROM sessions WHERE room_id=?').get(b.id),'Cette salle possède des sessions');
    const row=db.prepare('DELETE FROM rooms WHERE id=? RETURNING id').get(b.id);
    return row ? {id:row.id} : null;
   });
  }else if(url.pathname==='/api/sessions'){
   valid(db.prepare('SELECT id FROM rooms WHERE id=?').get(b.room_id),'Salle inexistante');
   valid(Number.isFinite(Date.parse(b.start))&&Number.isFinite(Date.parse(b.end))&&Date.parse(b.end)>Date.parse(b.start),'Créneau invalide');
   valid(b.registration_mode===undefined||['all','selected'].includes(b.registration_mode),'Mode d’inscription invalide');
   const start=new Date(b.start).toISOString(),end=new Date(b.end).toISOString();
   audit.record(account,'exam.book',()=>{
    valid(!exams.roomConflict(b.room_id,end,start),'Conflit : salle déjà réservée sur ce créneau');
    const subject=subjects.use(b.subject_id,b.subject);
    const row=db.prepare('INSERT INTO sessions(room_id,subject,subject_id,start,end) VALUES(?,?,?,?,?)')
     .run(b.room_id,subject.subject,subject.subject_id,start,end);
    const id=Number(row.lastInsertRowid);
    if(b.registration_mode==='selected')registry.initializeList(id);
    return {id};
   });
  }else if(route==='/api/allocate'){
   audit.record(account,'exam.allocate',()=>{
    const exam=db.prepare('SELECT sessions.*,rooms.capacity FROM sessions JOIN rooms ON rooms.id=sessions.room_id WHERE sessions.id=?').get(b.session_id);
    valid(exam,'Session inexistante');
    exams.assertEditable(exam.id);
    const students=registry.studentsForAllocation(exam);
    valid(students.length<=exam.capacity,`Capacité insuffisante : ${students.length} étudiants / ${exam.capacity} places`);
    db.prepare('DELETE FROM assignments WHERE session_id=?').run(exam.id);
    const insert=db.prepare('INSERT INTO assignments VALUES(?,?,?)');
    students.forEach((student,i)=>insert.run(exam.id,student.id,i+1));
    return {id:exam.id};
   });
  }else if(route==='/api/simulate'){
   audit.record(account,'event.simulate',()=>{
    valid(db.prepare('SELECT id FROM sessions WHERE id=?').get(b.session_id),'Choisissez une session');
    exams.assertEditable(b.session_id);
    const row=db.prepare('INSERT INTO events(session_id,label,source,created) VALUES(?,?,?,?)')
     .run(b.session_id,'Téléphone visible — exemple','simulation',new Date().toISOString());
    return {id:Number(row.lastInsertRowid),sessionId:b.session_id};
   });
  }else if(route==='/api/review'){
   valid(Number.isSafeInteger(b.id)&&b.id>0,'Identifiant événement invalide');
   valid(['Écartée','À examiner'].includes(b.status),'Décision invalide');
   const entry=audit.record(account,'event.review',()=>{
    const event=db.prepare('UPDATE events SET status=? WHERE id=? RETURNING id,session_id').get(b.status,b.id);
    return event ? {id:event.id,sessionId:event.session_id,decision:b.status} : null;
   });
   if(!entry)return send(res,404,{error:'Événement introuvable'});
  }else return send(res,404,{error:'Route inconnue'});
  return send(res,200,{ok:true});
 }
 const files={'/':'index.html','/app.js':'app.js','/style.css':'style.css','/ml-ui.js':'ml-ui.js','/auth-ui.js':'auth-ui.js','/accounts-ui.js':'accounts-ui.js','/audit-ui.js':'audit-ui.js','/students-ui.js':'students-ui.js','/subjects-ui.js':'subjects-ui.js','/exams-ui.js':'exams-ui.js','/dashboard-ui.js':'dashboard-ui.js','/vision-ui.js':'vision-ui.js','/live-vision-ui.js':'live-vision-ui.js'};const name=files[url.pathname];if(!name)return send(res,404,{error:'Introuvable'});
 res.writeHead(200,{'Content-Type':name.endsWith('.js')?'text/javascript; charset=utf-8':name.endsWith('.css')?'text/css; charset=utf-8':'text/html; charset=utf-8','X-Content-Type-Options':'nosniff'});res.end(fs.readFileSync(path.join(__dirname,'public',name)));
 }catch(error){
  const result=classifyError(error);
  if(result.status>=500)console.error(JSON.stringify({requestId,status:result.status,code:error?.code==='ERR_SQLITE_ERROR'?'sqlite':'internal'}));
  if(res.headersSent){res.destroy();return;}
  if(result.status===413)res.setHeader('Connection','close');
  if(!res.destroyed)send(res,result.status,{error:result.message,request_id:requestId});
 }
}
const server=tls?https.createServer({...serverOptions,...tls},handle):http.createServer(serverOptions,handle);
server.listen(Number(process.env.PORT||3100),'127.0.0.1',()=>console.log('ExamWatch : '+protocol+'://localhost:'+(process.env.PORT||3100)));
