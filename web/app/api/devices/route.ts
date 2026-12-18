import { NextRequest } from 'next/server';
import { randomInt } from 'node:crypto';
import { gateway, ApiError, checkOrigin, failure, hash, json, parent, rateLimit } from '@/lib/server';
export async function POST(req:NextRequest){try{
  checkOrigin(req);const {user}=await parent();await rateLimit(req,'pair',10,600,user.id);
  const alphabet='ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const code=Array.from({length:10},()=>alphabet[randomInt(alphabet.length)]).join('');
  const expires=new Date(Date.now()+600_000).toISOString();
  const {data,error}=await gateway('issue_family_code',{p_owner:user.id,p_hash:hash(code),p_expires:expires});
  if(error)throw new ApiError(503,'Не удалось создать код. Попробуйте ещё раз.');
  if(!data)throw new ApiError(400,'Можно подключить до 20 компьютеров. Удалите ненужный.');
  return json({code:code.slice(0,5)+'-'+code.slice(5),expiresAt:expires});
}catch(e){return failure(e);}}
