/** Local pre-search check. Unknown facts are not inferred from generic labels. */
export function configurationPreflight(v:{trim?:string|null;drive?:string|null;body?:string|null;cab?:string|null;bed?:string|null}):string[]{
 const gaps:string[]=[];
 if(!v.trim?.trim()||/^(?:\d+[- ]series|[a-z][- ]class)$/i.test(v.trim.trim()))gaps.push("trim");
 if(!v.drive?.trim()||/^(unknown|not available|n\/a)$/i.test(v.drive.trim()))gaps.push("drivetrain");
 if(/pickup|truck/i.test(v.body??"")&& !v.cab?.trim())gaps.push("cab");
 return gaps;
}
