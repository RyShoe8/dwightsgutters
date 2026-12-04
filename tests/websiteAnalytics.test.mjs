import {test} from 'node:test';
import assert from 'node:assert/strict';
import {analyticsClient,reportPeriod} from '../lib/websiteAnalytics.mjs';
import {authorizeRoute} from '../lib/access.mjs';
const now=()=>new Date('2026-12-04T12:00:00Z');
const env={NUCLEAS_API_URL:'https://nucleas.example',NUCLEAS_REPORTING_TOKEN:'private-token'};
function fixture(days=7){
 const period=reportPeriod(days,now());
 const metric={total:3,previous:null,series:[{date:period.start,value:3}],coverage:{...period,days,observed:1,previousObserved:0}};
 return {version:1,companyId:'company',site:'dwightsgutters.com',days,period,updatedAt:now().toISOString(),metrics:Object.fromEntries(['sessions','page_views','search_clicks','search_impressions'].map(key=>[key,structuredClone(metric)]))};
}
const response=data=>({ok:true,text:async()=>JSON.stringify(data)});
test('inclusive comparison periods cross years correctly',()=>assert.deepEqual(reportPeriod(7,new Date('2026-01-05T01:00:00Z')),{start:'2025-12-27',end:'2026-01-02',previousStart:'2025-12-20',previousEnd:'2025-12-26'}));
test('only owners can read analytics',()=>{assert.throws(()=>authorizeRoute('staff','admin/analytics','GET'),/Only an Owner/);assert.doesNotThrow(()=>authorizeRoute('owner','admin/analytics','GET'));});
test('unconfigured reporting does not make requests or fabricate zeros',async()=>{
 const report=analyticsClient({env:{},request:()=>assert.fail('unexpected request'),now});
 assert.equal((await report(7)).analytics.status,'not-connected');await assert.rejects(report(8),/Choose/);
});
test('fetches Nucleas server-side, bounds redirects, caches and strips unknown fields',async()=>{
 let calls=0;
 const report=analyticsClient({env,now,request:async(url,options)=>{
  calls++;assert.equal(new URL(url).pathname,'/api/external/v1/analytics');assert.equal(options.headers.Authorization,'Bearer private-token');assert.equal(options.redirect,'error');assert.equal(options.cache,'no-store');assert.ok(options.signal);
  return response({...fixture(Number(new URL(url).searchParams.get('days'))),secret:'do not expose'});
 }});
 const data=await report(7);await report(7);assert.equal(calls,1);assert.equal(data.analytics.sessions,3);assert.equal(data.analytics.partial,true);assert.equal(data.analytics.previousSessions,null);assert.equal(data.analytics.trend.length,1);assert.ok(!JSON.stringify(data).includes('secret'));assert.ok(!JSON.stringify(data).includes('private-token'));
 await report(28);assert.equal(calls,2);
});
test('missing company identity, wrong website, period, malformed numbers and duplicates fail closed',async()=>{
 const changes=[d=>delete d.companyId,d=>d.companyId='',d=>d.companyId=42,d=>d.site='other.com',d=>d.period.end='2026-11-30',d=>d.metrics.sessions.total=-1,d=>d.metrics.sessions.series.push(d.metrics.sessions.series[0]),d=>d.metrics.sessions.previous=4,d=>d.metrics.sessions.coverage.observed=2];
 for(const change of changes){const data=fixture();change(data);const report=analyticsClient({env,now,request:async()=>response(data)});assert.equal((await report(7)).analytics.status,'unavailable');}
});
test('only two variables are required and obsolete site overrides cannot bypass the canonical host',async()=>{
 const data=fixture();data.companyId='credential-bound-company';
 assert.equal((await analyticsClient({env,now,request:async()=>response(data)})(7)).analytics.status,'connected');
 data.site='other.com';
 const legacyEnv={...env,NUCLEAS_SITE:'other.com',NUCLEAS_COMPANY_ID:'credential-bound-company'};
 assert.equal((await analyticsClient({env:legacyEnv,now,request:async()=>response(data)})(7)).analytics.status,'unavailable');
});
test('missing history is distinct from observed zero',async()=>{
 const data=fixture();data.metrics.sessions={total:null,previous:null,series:[],coverage:{...data.metrics.sessions.coverage,observed:0}};data.metrics.page_views=structuredClone(data.metrics.sessions);
 const report=analyticsClient({env,now,request:async()=>response(data)});assert.equal((await report(7)).analytics.status,'no-data');
 data.metrics.sessions={total:0,previous:null,series:[{date:data.period.start,value:0}],coverage:{...data.metrics.sessions.coverage,observed:1}};
 const zero=await analyticsClient({env,now,request:async()=>response(data)})(7);assert.equal(zero.analytics.sessions,0);assert.equal(zero.analytics.status,'connected');
});
test('unsafe origins and failed requests never expose credentials or get cached',async()=>{
 for(const origin of ['http://nucleas.example','https://user:pass@nucleas.example','https://nucleas.example/path']){const report=analyticsClient({env:{...env,NUCLEAS_API_URL:origin},now,request:()=>assert.fail('unsafe request')});assert.equal((await report(7)).analytics.status,'unavailable');}
 let calls=0;const report=analyticsClient({env,now,request:async()=>{calls++;return {ok:false,status:401};}});await report(7);await report(7);assert.equal(calls,2);
});
