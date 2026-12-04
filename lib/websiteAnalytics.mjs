import {siteUrl} from './seo.mjs';

export function reportPeriod(days,now=new Date()) {
 const end=new Date(Date.UTC(now.getUTCFullYear(),now.getUTCMonth(),now.getUTCDate()-3));
 const shift=n=>new Date(end.getTime()+n*86400000).toISOString().slice(0,10);
 return {start:shift(1-days),end:shift(0),previousStart:shift(1-days*2),previousEnd:shift(-days)};
}
const count=value=>value===null||(typeof value==='number'&&Number.isFinite(value)&&value>=0);
function validateMetric(metric,period,days) {
 if(!metric||!count(metric.total)||!count(metric.previous)||!Array.isArray(metric.series)||metric.series.length>days)throw Error('Invalid report');
 const seen=new Set();
 const series=metric.series.map(row=>{
  if(typeof row.date!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(row.date)||row.date<period.start||row.date>period.end||new Date(`${row.date}T00:00:00Z`).toISOString().slice(0,10)!==row.date||seen.has(row.date)||row.value===null||!count(row.value))throw Error('Invalid report');
  seen.add(row.date);return {label:row.date,value:row.value};
 });
 const c=metric.coverage;
 if(!c||c.days!==days||c.start!==period.start||c.end!==period.end||c.previousStart!==period.previousStart||c.previousEnd!==period.previousEnd||c.observed!==series.length||!Number.isInteger(c.previousObserved)||c.previousObserved<0||c.previousObserved>days)throw Error('Invalid coverage');
 if((series.length===0)!==(metric.total===null)||metric.total!==null&&metric.total!==series.reduce((sum,row)=>sum+row.value,0)||metric.previous!==null&&(series.length!==days||c.previousObserved!==days))throw Error('Invalid totals');
 return {total:metric.total,previous:metric.previous,series,observed:series.length};
}
// Server-side only: provider credentials remain in Nucleas.
export function analyticsClient({env=process.env,request=fetch,now=()=>new Date()}={}) {
 const expectedSite=new URL(siteUrl).hostname.replace(/^www\./,'');
 const cache=new Map();
 return async function report(days=28) {
  if(![7,28,90].includes(days))throw Error('Choose 7, 28, or 90 days.');
  const period=reportPeriod(days,now());
  const empty=status=>({days,period,updatedAt:null,analytics:{status},search:{status}});
  if(!env.NUCLEAS_API_URL||!env.NUCLEAS_REPORTING_TOKEN)return empty('not-connected');
  const key=JSON.stringify([days,period.end,env.NUCLEAS_API_URL,expectedSite,env.NUCLEAS_REPORTING_TOKEN]);
  if(cache.get(key)?.expires>now().getTime())return cache.get(key).data;
  try {
   const origin=new URL(env.NUCLEAS_API_URL);
   if(origin.protocol!=='https:'||origin.username||origin.password||origin.port||origin.pathname!=='/'||origin.search||origin.hash)throw Error('Invalid origin');
   const url=new URL('/api/external/v1/analytics',origin);url.searchParams.set('days',String(days));
   const response=await request(url.href,{headers:{Authorization:`Bearer ${env.NUCLEAS_REPORTING_TOKEN}`,Accept:'application/json'},cache:'no-store',redirect:'error',signal:AbortSignal.timeout(15000)});
   if(!response.ok)throw Error('Nucleas unavailable');
   const raw=await response.text();if(raw.length>150000)throw Error('Invalid report');
   const result=JSON.parse(raw);
   // Nucleas binds the credential to a company/site; independently verify this site's canonical host.
   if(result.version!==1||typeof result.companyId!=='string'||!result.companyId.trim()||result.site!==expectedSite||result.days!==days||!result.period||Object.keys(period).some(key=>result.period[key]!==period[key]))throw Error('Report scope mismatch');
   const sessions=validateMetric(result.metrics?.sessions,period,days),views=validateMetric(result.metrics?.page_views,period,days),clicks=validateMetric(result.metrics?.search_clicks,period,days),impressions=validateMetric(result.metrics?.search_impressions,period,days);
   const data={days,period,updatedAt:typeof result.updatedAt==='string'&&Number.isFinite(Date.parse(result.updatedAt))?new Date(result.updatedAt).toISOString():null,
    analytics:{status:sessions.observed||views.observed?'connected':'no-data',sessions:sessions.total,previousSessions:sessions.previous,views:views.total,previousViews:views.previous,trend:sessions.series,partial:sessions.observed<days||views.observed<days},
    search:{status:clicks.observed||impressions.observed?'connected':'no-data',clicks:clicks.total,previousClicks:clicks.previous,impressions:impressions.total,previousImpressions:impressions.previous,partial:clicks.observed<days||impressions.observed<days}};
   cache.set(key,{data,expires:now().getTime()+900000});return data;
  }catch{return empty('unavailable');}
 };
}
export const websiteAnalytics=analyticsClient();
