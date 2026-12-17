import { readFileSync, lstatSync } from 'node:fs';
import { teamFile } from './local.mjs';
export function sharedSettings() {
  const file = teamFile('supabase.json');
  const info = lstatSync(file);
  if (!info.isFile() || (info.mode & 0o077)) throw Error('Private database settings must be owner-only.');
  const {host,user,database,port,password} = JSON.parse(readFileSync(file,'utf8'));
  if (!/^[a-z0-9-]+\.pooler\.supabase\.com$/.test(host) || !/^postgres\.[a-z0-9]{20}$/.test(user) || database !== 'postgres' || port !== 6543 || typeof password !== 'string' || !password)
    throw Error('Invalid project settings');
  const ca = teamFile('supabase-ca.crt');
  const url = new URL('postgresql://' + host + ':' + port + '/postgres?sslmode=verify-full');
  url.username = user;
  url.password = password;
  return {host,user,database,port,password,ca,connectionString:url.href,
    client:{host,user,database,port,password,ssl:{rejectUnauthorized:true,ca:readFileSync(ca,'utf8')},connectionTimeoutMillis:8000,query_timeout:8000}};
}
