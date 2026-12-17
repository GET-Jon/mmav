export function redactExportCredentials(value:unknown):unknown {
  if(typeof value==="string")return value.replace(/([?&](?:api[_-]?key|apikey|access[_-]?token|token|signature|sig|x-amz-signature|x-amz-credential|x-amz-security-token)=)[^&#\s"']+/gi,"$1[redacted]");
  if(Array.isArray(value))return value.map(redactExportCredentials);
  if(value&&typeof value==="object")return Object.fromEntries(Object.entries(value).filter(([k])=>!/^(api[_-]?key|access[_-]?token|authorization|secret|password)$/i.test(k)).map(([k,v])=>[k,redactExportCredentials(v)]));
  return value;
}
