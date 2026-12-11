'use strict';

class PublicHttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function classifyError(error) {
  if (error instanceof PublicHttpError) return {status:error.status,message:error.message};
  if (error?.code==='ERR_SQLITE_ERROR' && [1555,2067].includes(error.errcode)) {
    return {status:400,message:'Ce nom existe déjà'};
  }
  return {status:500,message:'Erreur interne du serveur'};
}

async function readJson(req, limit) {
  const tooBig = () => new PublicHttpError(413,'Requête trop volumineuse');
  if (Number(req.headers['content-length']) > limit) {
    req.resume();
    throw tooBig();
  }
  const bytes = await new Promise((resolve,reject) => {
    let chunks = [], size = 0, rejected = false;
    req.on('data',chunk => {
      if (rejected) return;
      size += chunk.length;
      if (size>limit) {
        rejected=true;
        chunks=[];
        reject(tooBig());
      } else chunks.push(chunk);
    });
    req.on('end',()=>{if(!rejected)resolve(Buffer.concat(chunks,size));});
    req.on('error',()=>reject(new PublicHttpError(400,'Requête interrompue')));
    req.on('aborted',()=>reject(new PublicHttpError(400,'Requête interrompue')));
  });
  try {
    const body=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes));
    if(!body || typeof body!=='object' || Array.isArray(body)) throw Error();
    return body;
  } catch {
    throw new PublicHttpError(400,'Objet JSON invalide');
  }
}

module.exports = { PublicHttpError, classifyError, readJson };
