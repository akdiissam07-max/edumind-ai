const fs=require('node:fs');
const path=require('node:path');
const {spawn}=require('node:child_process');
const root=__dirname;
function pythonPath(){
 if(process.env.EXAMWATCH_PYTHON)return process.env.EXAMWATCH_PYTHON;
 const local=path.join(root,'data','runtime.json');
 if(fs.existsSync(local)){const config=JSON.parse(fs.readFileSync(local,'utf8'));if(typeof config.python==='string'&&fs.existsSync(config.python))return config.python;}
 const candidates=[path.join(root,'.venv','python.exe'),path.join(root,'.venv','Scripts','python.exe'),path.join(root,'.venv','bin','python'),path.join(process.env.LOCALAPPDATA||'', 'Programs','Orange','python.exe')];
 return candidates.find(p=>fs.existsSync(p))||'python';
}
let busy=false;
async function run(body){
 if(busy)throw Error('Une opération ML est en cours. Réessayez après sa fin.');
 if(!['status','sample','train','predict'].includes(body.op))throw Error('Opération ML inconnue');
 busy=true;
 try{return await new Promise((resolve,reject)=>{
  const child=spawn(pythonPath(),[path.join(root,'ml','engine.py')],{cwd:root,windowsHide:true,env:{...process.env,PYTHONUTF8:'1',OMP_NUM_THREADS:'2',OPENBLAS_NUM_THREADS:'2'}});
  let output='',errors='',settled=false;
  const finish=(error,result)=>{if(settled)return;settled=true;clearTimeout(timer);error?reject(error):resolve(result);};
  const timer=setTimeout(()=>{child.kill();finish(Error('Délai ML dépassé. Vérifiez Python et les dépendances.'));},body.op==='train'?900000:120000);
  child.stdout.on('data',chunk=>{output+=chunk;if(output.length>8_000_000){child.kill();finish(Error('Résultat ML trop volumineux'));}});
  child.stderr.on('data',chunk=>{errors=(errors+chunk).slice(-4000);});
  child.on('error',()=>finish(Error('Python indisponible. Configurez EXAMWATCH_PYTHON et installez ml/requirements.txt.')));
  child.on('close',code=>{try{const result=JSON.parse(output);if(!result.ok)finish(Error(result.error));else finish(null,result.result);}catch{finish(Error('Moteur ML indisponible : '+(errors||`sortie ${code}`).slice(-1200)));}});
  child.stdin.on('error',()=>{});
  child.stdin.end(JSON.stringify(body));
 });}finally{busy=false;}
}
module.exports={run};
