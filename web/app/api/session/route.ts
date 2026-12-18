import { configured, failure, json, sessionClient } from '@/lib/server';
export async function GET(){try{
  if(!configured())return json({configured:false,user:null});
  const {data:{user}}=await(await sessionClient()).auth.getUser();
  return json({configured:true,user:user?.app_metadata.family_login?{login:user.app_metadata.family_login}:null});
}catch(e){return failure(e);}}
