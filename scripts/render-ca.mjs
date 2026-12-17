// Only write the pinned public CA, never trust arbitrary data returned by the download.
import { X509Certificate } from 'node:crypto';
import { writeFile } from 'node:fs/promises';

const source = 'https://supabase-downloads.s3-ap-southeast-1.amazonaws.com/prod/ssl/prod-ca-2021.crt';
const response = await fetch(source, { redirect: 'error', signal: AbortSignal.timeout(15000) });
if (!response.ok) throw Error('Unable to retrieve Supabase CA');
const cert = new X509Certificate(await response.text());
if (!cert.ca || cert.fingerprint256 !== '80:70:25:AD:50:D4:ED:21:9D:2C:9C:7D:29:9C:00:4F:82:4E:B0:0C:F7:F6:5A:FE:F6:07:D0:7B:72:E6:CA:FA')
  throw Error('Unexpected Supabase CA. Verify the certificate with the provider.');
await writeFile(new URL('../server/dist/supabase-ca.crt', import.meta.url), cert.toString());
