const fs=require('node:fs');
const path=require('node:path');
const {spawn}=require('node:child_process');
const {PublicHttpError}=require('./http-errors');
const root=__dirname;
function pythonPath(){
 if(process.env.EXAMWATCH_PYTHON)return process.env.EXAMWATCH_PYTHON;
 const local=path.join(root,'data','runtime.json');
 if(fs.existsSync(local)){const config=JSON.parse(fs.readFileSync(local,'utf8'));if(typeof config.python==='string'&&fs.existsSync(config.python))return config.python;}
 const candidates=[path.join(root,'.venv','python.exe'),path.join(root,'.venv','Scripts','python.exe'),path.join(root,'.venv','bin','python'),path.join(process.env.LOCALAPPDATA||'', 'Programs','Orange','python.exe')];
 return candidates.find(p=>fs.existsSync(p))||'python';
}
let busy=false;
const deadline={status:30000,sample:30000,train:300000,predict:90000};
const unavailable=()=>new PublicHttpError(503,'Moteur ML indisponible');
async function run(body){
 if(busy)throw new PublicHttpError(503,'Une opération ML est déjà en cours');
 if(!Object.hasOwn(deadline,body.op))throw new PublicHttpError(400,'Opération ML inconnue');
 busy=true;
 try{return await new Promise((resolve,reject)=>{
  const worker=body.op==='status' ? ['-S',path.join(root,'ml','lab_status.py')] : [path.join(root,'ml','engine.py')];
  const child=spawn(pythonPath(),worker,{
   cwd:root,windowsHide:true,
   env:{...process.env,PYTHONUTF8:'1',OMP_NUM_THREADS:'2',OPENBLAS_NUM_THREADS:'2'},
  });
  const output=[];
  let size=0,failure=null;
  const stop=error=>{
   if(failure)return;
   failure=error;
   child.kill();
  };
  const timer=setTimeout(()=>stop(new PublicHttpError(504,'Délai du traitement ML dépassé')),deadline[body.op]);
  child.stdout.on('data',chunk=>{
   if(failure)return;
   size+=chunk.length;
   if(size>8000000)stop(unavailable());
   else output.push(chunk);
  });
  child.stderr.resume();
  child.on('error',()=>{failure??=unavailable();});
  child.on('close',code=>{
   clearTimeout(timer);
   if(failure){reject(failure);return;}
   try{
    const result=JSON.parse(Buffer.concat(output).toString('utf8'));
    if(code===0&&result.ok===true&&result.result!==undefined)resolve(result.result);
    else if(code===2&&result.kind==='input'&&typeof result.error==='string'){
     reject(new PublicHttpError(400,result.error));
    }else reject(unavailable());
   }catch{reject(unavailable());}
  });
  child.stdin.on('error',()=>{failure??=unavailable();});
  child.stdin.end(JSON.stringify(body));
 });}finally{busy=false;}
}
module.exports={run};
