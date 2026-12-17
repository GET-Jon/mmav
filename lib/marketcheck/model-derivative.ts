/** Explicit derivative descriptors are independent of equipment grade and engine badge.
 * Generic body classifications ("Car", "Sedan/Saloon") are not proof that a
 * named derivative is absent. GT alone is ambiguous outside a documented family.
 */
const norm=(v:unknown)=>String(v??"").toLowerCase().replace(/[^a-z0-9]+/g," ").trim();
type Fields={make?:string;model?:string|null;trim?:string|null;heading?:string|null};
const descriptors=[
 ["gran turismo",/\bgran turismo\b/,"Gran Turismo"],
 ["gran coupe",/\bgran coupe\b/,"Gran Coupe"],
 ["sportback",/\bsportback\b/,"Sportback"],
 ["shooting brake",/\bshooting brake\b/,"Shooting Brake"],
 ["cross country",/\bcross country\b/,"Cross Country"],
 ["wagon",/\b(?:wagon|estate|avant)\b/,"Wagon"],
 ["convertible",/\b(?:convertible|cabriolet)\b/,"Convertible"],
] as const;
export function namedDerivative(v:Fields){
 const text=norm([v.model,v.trim,v.heading].filter(Boolean).join(" "));
 if(/\b(?:replica|clone|conversion|style|look|not)\b/.test(text))return null;
 const matches=descriptors.filter(([,pattern])=>pattern.test(text));
 const bmw=norm(v.make)==="bmw";
 const badges=[...new Set(text.match(/\b(?:m)?[1-8]\d{2}[ide]\b/g)||[])];
 const badge=bmw&&badges.length===1?badges[0]:null;
 if(bmw&&badges.length>1)return null;
 const family=badge?badge.replace(/^m/,"")[0]+" Series":text.match(/\b[1-8] series\b/)?.[0];
 const gt=bmw&&!!family&&/\bgt\b/.test(text);
 if(matches.length>1||(gt&&matches.length&&matches[0][0]!=="gran turismo"))return null;
 const kind=gt?"gran turismo":matches[0]?.[0];
 if(!kind)return null;
 return {kind,label:gt?"Gran Turismo":matches[0][2],badge,family:bmw?family:null};
}
export function derivativeRelation(subject:Fields,candidate:Fields){
 const a=namedDerivative(subject),b=namedDerivative(candidate);
 if(!a)return null;
 const text=norm([candidate.model,candidate.trim,candidate.heading].join(" "));
 const targetBadge=a.badge;
 const badges=[...new Set(text.match(/\b(?:m)?[1-8]\d{2}[ide]\b/g)||[])];
 const badgeMatch=!!targetBadge&&badges.length===1&&badges[0]===targetBadge;
 const badgeConflict=!!targetBadge&&badges.length>0&&!badgeMatch;
 const same=!!b&&a.kind===b.kind;
 // A body match and badge match alone must not erase extra equipment-grade differences.
 const trim=norm(subject.trim);
 const residual=trim.replace(/\b(?:xdrive|sdrive|awd|fwd|rwd|4wd|gt|gran turismo|gran coupe|sportback|shooting brake|cross country|wagon|estate|avant|convertible|cabriolet)\b/g,"").replace(targetBadge||/a^/,"").trim();
 const otherResidual=norm(candidate.trim).replace(/\b(?:xdrive|sdrive|awd|fwd|rwd|4wd|gt|gran turismo|gran coupe|sportback|shooting brake|cross country|wagon|estate|avant|convertible|cabriolet)\b/g,"").replace(targetBadge||/a^/,"").trim();
 return {same,badgeMatch,badgeConflict,exact:same&&badgeMatch&&residual===otherResidual,explicitConflict:!!b&&!same};
}
export function derivativeQueries(v:Fields):Array<{model:string;trim:string}> {
 const d=namedDerivative(v);
 if(!d||!v.model||!v.trim)return [];
 if(d.family&&d.badge&&d.kind==="gran turismo")return [
  {model:d.family+" Gran Turismo",trim:d.badge+" xDrive"},
  {model:d.family+" Gran Turismo",trim:d.badge},
  {model:d.badge+" Gran Turismo",trim:v.trim},
 ].map(q=>({...q,trim:/\bxdrive\b/i.test(v.trim!)?q.trim:q.trim.replace(/ xDrive$/,"")}));
 // Only rearrange an explicitly named derivative, never invent an equipment grade.
 const mdl=norm(v.model), tr=norm(v.trim);
 if(!mdl.includes(d.kind)&&tr.includes(d.kind)){
  const grade=v.trim.replace(new RegExp(d.label,"i"),"").trim();
  if(grade)return [{model:v.model+" "+d.label,trim:grade}];
 }
 return [];
}
