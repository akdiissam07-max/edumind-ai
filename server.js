const http=require('node:http');
const fs=require('node:fs');
const path=require('node:path');
const {DatabaseSync}=require('node:sqlite');
const ml=require('./ml-bridge');
const dataDir=process.env.EXAMWATCH_DATA_DIR||path.join(__dirname,'data');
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
        if (!legacySchema) {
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
const send=(res,status,data)=>{res.writeHead(status,{'Content-Type':'application/json; charset=utf-8'});res.end(JSON.stringify(data));};
const valid=(condition,message)=>{if(!condition)throw Error(message);};
http.createServer(async(req,res)=>{
 try{
 const url=new URL(req.url,'http://localhost');
 if(url.pathname==='/api/ml/status'&&req.method==='GET')return send(res,200,await ml.run({op:'status'}));
 if(url.pathname==='/api/state'&&req.method==='GET')return send(res,200,Object.fromEntries(['rooms','sessions','students','assignments','events'].map(t=>[t,db.prepare(`SELECT * FROM ${t}`).all()])));
 if(req.method==='POST'&&url.pathname.startsWith('/api/')){
  valid(!req.headers.origin||req.headers.origin===`http://${req.headers.host}`,'Origine non autorisée');
  let raw='';for await(const chunk of req){raw+=chunk;valid(raw.length<=(url.pathname.startsWith('/api/ml/')?8_000_000:32000),'Requête trop volumineuse');}const b=JSON.parse(raw);
  if(url.pathname.startsWith('/api/ml/')){
   const op=url.pathname.split('/').pop();valid(['sample','train','predict'].includes(op),'Route ML inconnue');
   if(op==='predict')valid(db.prepare('SELECT id FROM sessions WHERE id=?').get(b.session_id),'Session inexistante');
   const result=await ml.run({...b,op});
     if(op==='predict'){
    const created = new Date().toISOString();

    db.exec('BEGIN IMMEDIATE');

    try {
        const record = db.prepare(
            'INSERT INTO analyses(session_id,model,result,created) VALUES(?,?,?,?)'
        ).run(
            b.session_id,
            b.model,
            JSON.stringify(result),
            created
        );

        result.analysis_id = Number(record.lastInsertRowid);

        const labels = [...new Set(
            result.predictions
                .filter(p => p.label !== 'normal')
                .map(p => p.label)
        )];

        const insertEvent = db.prepare(
            'INSERT INTO events(session_id,label,source,created) VALUES(?,?,?,?)'
        );

        for(const label of labels){
            insertEvent.run(
                b.session_id,
                `${label} · analyse ${result.analysis_id} · ${b.model} · expérimental`,
                'ml_experimental',
                created
            );
        }

        db.exec('COMMIT');

    } catch(error) {
        db.exec('ROLLBACK');
        throw error;
    }
   }
   return send(res,200,result);
  }
  if(url.pathname==='/api/rooms'){
   valid(typeof b.name==='string'&&b.name.trim().length>0&&b.name.length<100,'Nom de salle requis');valid(Number.isInteger(b.capacity)&&b.capacity>0&&b.capacity<=1000,'Capacité : 1 à 1000');
   db.prepare('INSERT INTO rooms(name,capacity,camera) VALUES(?,?,?)').run(b.name.trim(),b.capacity,String(b.camera||'').slice(0,100));
  }else if(url.pathname==='/api/rooms/delete'){
   valid(!db.prepare('SELECT id FROM sessions WHERE room_id=?').get(b.id),'Cette salle possède des sessions');db.prepare('DELETE FROM rooms WHERE id=?').run(b.id);
  }else if(url.pathname==='/api/sessions'){
   valid(db.prepare('SELECT id FROM rooms WHERE id=?').get(b.room_id),'Salle inexistante');valid(typeof b.subject==='string'&&b.subject.trim(),'Matière requise');
   valid(Number.isFinite(Date.parse(b.start))&&Number.isFinite(Date.parse(b.end))&&Date.parse(b.end)>Date.parse(b.start),'Créneau invalide');
   const start=new Date(b.start).toISOString(),end=new Date(b.end).toISOString();
   valid(!db.prepare('SELECT id FROM sessions WHERE room_id=? AND start<? AND end>?').get(b.room_id,end,start),'Conflit : salle déjà réservée sur ce créneau');
   db.prepare('INSERT INTO sessions(room_id,subject,start,end) VALUES(?,?,?,?)').run(b.room_id,b.subject.slice(0,120),start,end);
  }else if(url.pathname==='/api/allocate'){
   const s=db.prepare('SELECT sessions.*,rooms.capacity FROM sessions JOIN rooms ON rooms.id=sessions.room_id WHERE sessions.id=?').get(b.session_id);valid(s,'Session inexistante');
   const students=db.prepare('SELECT * FROM students ORDER BY last_name,first_name,id').all();valid(students.length<=s.capacity,`Capacité insuffisante : ${students.length} étudiants / ${s.capacity} places`);
   db.exec('BEGIN');try{db.prepare('DELETE FROM assignments WHERE session_id=?').run(s.id);students.forEach((v,i)=>db.prepare('INSERT INTO assignments VALUES(?,?,?)').run(s.id,v.id,i+1));db.exec('COMMIT');}catch(e){db.exec('ROLLBACK');throw e;}
  }else if(url.pathname==='/api/simulate'){
   valid(db.prepare('SELECT id FROM sessions WHERE id=?').get(b.session_id),'Choisissez une session');
   db.prepare('INSERT INTO events(session_id,label,source,created) VALUES(?,?,?,?)').run(b.session_id,'Téléphone visible — exemple','simulation',new Date().toISOString());
 }else if(url.pathname==='/api/review'){
    valid(
        Number.isSafeInteger(b.id) && b.id > 0,
        'Identifiant événement invalide'
    );

    valid(
        ['Écartée', 'À examiner'].includes(b.status),
        'Décision invalide'
    );

    const result = db.prepare(
        'UPDATE events SET status=? WHERE id=?'
    ).run(b.status,b.id);

    if(Number(result.changes) === 0){
        return send(res,404,{
            error:'Événement introuvable'
        });
    }
  }else return send(res,404,{error:'Route inconnue'});
  return send(res,200,{ok:true});
 }
 const files={'/':'index.html','/app.js':'app.js','/style.css':'style.css','/ml-ui.js':'ml-ui.js'};const name=files[url.pathname];if(!name)return send(res,404,{error:'Introuvable'});
 res.writeHead(200,{'Content-Type':name.endsWith('.js')?'text/javascript; charset=utf-8':name.endsWith('.css')?'text/css; charset=utf-8':'text/html; charset=utf-8','X-Content-Type-Options':'nosniff'});res.end(fs.readFileSync(path.join(__dirname,'public',name)));
 }catch(e){send(res,400,{error:e.message.includes('UNIQUE')?'Ce nom existe déjà':e.message});}
}).listen(Number(process.env.PORT||3100),'127.0.0.1',()=>console.log('ExamWatch : http://localhost:'+(process.env.PORT||3100)));
