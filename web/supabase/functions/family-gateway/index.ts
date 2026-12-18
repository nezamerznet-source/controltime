import { createClient } from 'npm:@supabase/supabase-js@2.117.2';
import { keyDigest } from './config.ts';

// Only the Next.js server holds the gateway credential. No user JWT or
// Authorization header is forwarded to the service-role client.
const digest = async (value: string) => {
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value));
  return Array.from(new Uint8Array(bytes), b => b.toString(16).padStart(2,'0')).join('');
};
const reply = (data: unknown, code?: string) =>
  Response.json({data, error:code?{code}:null},{headers:{'Cache-Control':'no-store'}});

Deno.serve(async req => {
  const key = req.headers.get('x-family-key');
  if (req.method !== 'POST' || !key || await digest(key) !== keyDigest)
    return new Response(null,{status:403});
  try {
    const secret = JSON.parse(Deno.env.get('SUPABASE_SECRET_KEYS') || '{}').default
      || Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
    if (!secret) return new Response(null,{status:503});
    const db = createClient(Deno.env.get('SUPABASE_URL')!,secret,{
      auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false}
    });
    const {action, args} = await req.json();
    switch(action) {
      case 'consume_request_limit':
      case 'claim_family_device':
      case 'sync_family_device':
      case 'issue_family_code': {
        const {data,error} = await db.rpc(action,args);
        if (!error && action==='sync_family_device' && args.p_days.length) {
          // Keep the configured number of calendar days in the computer's time zone.
          const {data: device} = await db.from('device_secrets').select('device_id')
            .eq('token_hash',args.p_token_hash).maybeSingle();
          if (device) {
            const today = new Intl.DateTimeFormat('sv-SE',{timeZone:args.p_metadata.timeZone}).format(new Date());
            const cutoff = new Date(Date.parse(today+'T12:00:00Z')-args.p_metadata.summaryDays*86400000);
            await db.from('daily_snapshots').delete().eq('device_id',device.device_id)
              .lt('day',cutoff.toISOString().slice(0,10));
          }
        }
        if (!error && action==='issue_family_code') {
          await db.from('request_limits').delete().lt('window_start',new Date(Date.now()-172800000).toISOString());
          await db.from('pairing_codes').delete().lt('expires_at',new Date(Date.now()-86400000).toISOString());
        }
        return reply(data,error?.code || (error?'DB':undefined));
      }
      case 'delete_device': {
        const {data,error} = await db.from('devices').delete().eq('id',args.id)
          .eq('owner_id',args.owner).select('id');
        return reply(!!data?.length,error?'DB':undefined);
      }
      case 'register': {
        const {data,error} = await db.auth.admin.createUser({
          email:args.email, password:args.password, email_confirm:true,
          app_metadata:{family_login:args.login}
        });
        if (error || !data.user) return reply(null,error?.code || 'AUTH');
        const owner_id = data.user.id;
        const saved = await db.from('family_recovery').insert({
          owner_id,login_hash:args.loginHash,code_hash:args.nextHash
        });
        if (saved.error) {
          await db.auth.admin.deleteUser(owner_id);
          return reply(null,'DB');
        }
        return reply(true);
      }
      case 'reset': {
        // Compare and rotate in one statement so concurrent attempts cannot reuse the code.
        const {data,error} = await db.from('family_recovery').update({code_hash:args.nextHash})
          .eq('login_hash',args.loginHash).eq('code_hash',args.oldHash).select('owner_id').maybeSingle();
        if (error || !data) return reply(null,error?'DB':'INVALID');
        const changed = await db.auth.admin.updateUserById(data.owner_id,{password:args.password});
        if (changed.error) {
          await db.from('family_recovery').update({code_hash:args.oldHash})
            .eq('owner_id',data.owner_id).eq('code_hash',args.nextHash);
          return reply(null,'PASSWORD');
        }
        return reply(true);
      }
      default: return new Response(null,{status:400});
    }
  } catch {
    return new Response(null,{status:503});
  }
});
