import { NextRequest } from 'next/server';
import { z } from 'zod';
import { gateway, ApiError, checkOrigin, failure, json, parent, rateLimit } from '@/lib/server';
export async function DELETE(req:NextRequest,{params}:{params:Promise<{id:string}>}){try{
  checkOrigin(req);const {user}=await parent();const {id}=await params;z.uuid().parse(id);
  await rateLimit(req,'delete',20,600,user.id);
  const {data,error}=await gateway('delete_device',{id,owner:user.id});
  if(error)throw new ApiError(503,'Не удалось удалить компьютер.');
  if(!data)throw new ApiError(404,'Компьютер не найден.');
  return json({ok:true});
}catch(e){return failure(e);}}
