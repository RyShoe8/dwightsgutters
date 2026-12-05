import {DateTime} from 'luxon';
import {ZONE} from './schedule.mjs';
export async function staffRules(db,session){const schedules=await db.collection('staffSchedules').find({},{session}).toArray();const admins=schedules.length?await db.collection('admins').find({enabled:true},{session,projection:{name:1}}).toArray():[];return {schedules,admins};}
export async function availableWorkers(db,startsAt,endsAt,session,rules){
 const {schedules,admins}=rules||await staffRules(db,session);
 if(!schedules.length)return null;
 const start=DateTime.fromJSDate(new Date(startsAt),{zone:ZONE}),end=DateTime.fromJSDate(new Date(endsAt),{zone:ZONE});
 // A team member who never saved personal hours works the shared business hours, so one person
 // saving theirs doesn't make everyone else unavailable.
 return admins.filter(a=>{const s=schedules.find(s=>s._id===a._id);if(!s)return true;if(!s.enabled)return false;const hours=s.exceptions.find(d=>d.date===start.toISODate())||s.weekly.find(d=>d.day===start.weekday);return hours?.enabled&&start.toISODate()===end.toISODate()&&start.toFormat('HH:mm')>=hours.start&&end.toFormat('HH:mm')<=hours.end;}).map(a=>({email:a._id,name:a.name}));
}
export async function staffedSlots(db,slots,session,rules){
 rules ||= await staffRules(db,session);
 const result=[];for(const slot of slots){const staff=await availableWorkers(db,slot.startsAt,slot.endsAt,session,rules);if(staff===null||staff.length)result.push({...slot,...(staff?{staff}:{})});}return result;
}
