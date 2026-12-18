import { NextRequest } from 'next/server';
import { randomBytes } from 'node:crypto';
import { z } from 'zod';
import { credentialsSchema } from '@/lib/schema';
import { ApiError, checkOrigin, failure, gateway, hash, json, rateLimit, readJson, sessionClient } from '@/lib/server';

export async function POST(req:NextRequest){try{
  checkOrigin(req);
  const body=await readJson(req,4096);
  const action=z.enum(['sign-in','sign-up','sign-out','reset']).parse(body.action);
  const client=await sessionClient();
  if(action==='sign-out'){
    const {error}=await client.auth.signOut({scope:'local'});
    if(error)throw new ApiError(503,'Не удалось выйти. Повторите попытку.');
    return json({ok:true});
  }
  await rateLimit(req,'auth',30,600);
  const {login,password}=credentialsSchema.parse({login:body.login,password:body.password});
  if(Buffer.byteLength(password)>72)throw new ApiError(400,'Слишком длинный пароль. Используйте до 72 байт.');
  // The internal identifier is never used for mail or as proof of email ownership.
  const loginHash=hash(login);
  const email=loginHash+'@familytime.invalid';
  let recoveryCode:string|undefined;
  if(action!=='sign-in'){
    await rateLimit(req,action,8,600);
    const code=randomBytes(16).toString('hex').toUpperCase();
    const nextHash=hash(code);
    const result=action==='sign-up'
      ?await gateway('register',{login,email,password,loginHash,nextHash})
      :await gateway('reset',{loginHash,password,nextHash,oldHash:hash(
        z.string().transform(s=>s.replace(/[\s-]/g,'').toUpperCase()).pipe(z.string().regex(/^[A-F0-9]{32}$/)).parse(body.code)
      )});
    if(result.error||result.data!==true){
      if(result.error?.code==='DB')throw new ApiError(503,'Попробуйте ещё раз через минуту.');
      if(result.error?.code==='PASSWORD')throw new ApiError(400,'Выберите другой пароль.');
      throw new ApiError(400,action==='reset'?'Проверьте логин и резервный код.':'Не удалось создать аккаунт. Попробуйте другой логин или пароль.');
    }
    recoveryCode=code.match(/.{4}/g)!.join('-');
  }
  const {data,error}=await client.auth.signInWithPassword({email,password});
  const signedIn=!error&&data.user?.app_metadata.family_login===login;
  if(recoveryCode)return json({ok:signedIn,recoveryCode});
  if(!signedIn)throw new ApiError(401,'Проверьте логин и пароль.');
  return json({ok:true});
}catch(e){return failure(e);}}
