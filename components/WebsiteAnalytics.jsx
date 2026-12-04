'use client';
import {useEffect,useState} from 'react';
import {comparison} from '../lib/analyticsFormat.mjs';
import styles from './WebsiteAnalytics.module.css';

const number=value=>new Intl.NumberFormat('en-US').format(value);
const date=value=>new Date(`${value}T12:00:00Z`).toLocaleDateString('en-US',{month:'short',day:'numeric',year:'numeric',timeZone:'UTC'});
const sourceMessage=status=>status==='no-data'?'Nucleas has no synced observations for these dates yet.':status==='not-connected'?'Not connected yet. Your website manager can connect Nucleas reporting.':'Nucleas reporting is temporarily unavailable. Try again, or ask your website manager to check the connection.';
const channelNames={'Organic Search':'Unpaid search results',Direct:'Direct visits or unknown source',Referral:'Links on other websites','Organic Social':'Unpaid social media','Paid Search':'Search ads','Paid Social':'Social media ads',Email:'Email links',Unassigned:'Other / unknown'};
function RankedList({rows,unit}){
 if(!rows?.length)return <p className={styles.empty}>This breakdown is not supplied by Nucleas reporting yet.</p>;
 const max=Math.max(1,...rows.map(row=>row.value));
 return <ol className={styles.list}>{rows.map((row,index)=><li key={`${row.label}-${index}`}><div><span>{row.label==='/'?'Homepage':channelNames[row.label]||row.label}</span><strong>{number(row.value)} <small>{unit}</small></strong></div><span className={styles.track}><span style={{width:`${row.value/max*100}%`}}/></span></li>)}</ol>;
}
export function AnalyticsReport({data}){
 const ga=data.analytics,search=data.search;
 const trend=Array.from({length:data.days},(_,index)=>{const day=new Date(`${data.period.start}T12:00:00Z`);day.setUTCDate(day.getUTCDate()+index);const label=day.toISOString().slice(0,10);return {label,value:ga.trend?.find(row=>row.label===label)?.value??null};});
 return <>
  <div className={styles.period}><p><strong>{date(data.period.start)} – {date(data.period.end)}</strong><br/>Compared with {date(data.period.previousStart)} – {date(data.period.previousEnd)}</p><small>Reports come from Nucleas. The most recent 3 days are excluded while providers process data. Reports refresh every 15 minutes.</small></div>
  {(ga.partial||search.partial)&&<p role="status">Some reporting days are missing. Totals include only observed days; comparisons appear when both periods are complete.</p>}{data.updatedAt&&<p>Source data last synced: {new Date(data.updatedAt).toLocaleString()}</p>}<section className={styles.metrics} aria-label="Website at a glance">{[
   {title:'Website visits',value:ga.sessions,previous:ga.previousSessions,description:'Visits to your website, including repeat visits.',source:'Google Analytics',status:ga.status},
   {title:'Pages viewed',value:ga.views,previous:ga.previousViews,description:'Total page views, including repeat views.',source:'Google Analytics',status:ga.status},
   {title:'Clicks from Google',value:search.clicks,previous:search.previousClicks,description:'Clicks to your site from unpaid Google search results.',source:'Search Console',status:search.status},
   {title:'Seen in Google search',value:search.impressions,previous:search.previousImpressions,description:'Times a link to your site appeared in Google search results.',source:'Search Console',status:search.status},
  ].map(metric=><article className={styles.metric} key={metric.title}><h3>{metric.title}</h3><strong className={styles.value}>{metric.value==null?'—':number(metric.value)}</strong><p className={styles.change}>{comparison(metric.value,metric.previous)}</p><p>{metric.description}</p><small>{metric.source}{metric.status==='not-connected'?' · Not connected':metric.status==='unavailable'?' · Unavailable':''}</small></article>)}</section>
  <section className={styles.panel}><div className={styles.sectionHeading}><div><h3>Are people visiting regularly?</h3><p>Daily visits. One person can visit more than once.</p></div><span>Google Analytics</span></div>{ga.status!=='connected'?<p className={styles.empty}>{sourceMessage(ga.status)}</p>:<>
   <div className={styles.chart} role="img" aria-label={`Daily website visits. ${number(trend.reduce((sum,row)=>sum+row.value,0))} visits in observed days. Faded columns indicate missing observations. Exact counts are available below.`}>{trend.map(row=><div key={row.label} title={`${date(row.label)}: ${row.value==null?'No observation':`${number(row.value)} visits`}`} style={{height:row.value==null?'100%':`${row.value/Math.max(1,...trend.map(row=>row.value??0))*100}%`,opacity:row.value==null ? .12 : 1}}/>)}</div><div className={styles.chartLabels}><span>{date(data.period.start)}</span><span>{date(data.period.end)}</span></div>
   {!trend.some(row=>row.value>0)&&<p>No visits in the available observations.</p>}<details><summary>See daily visit counts</summary><ul className={styles.daily}>{trend.map(row=><li key={row.label}>{date(row.label)}: {row.value==null?'No observation':`${number(row.value)} visits`}</li>)}</ul></details>
  </>}</section>
  <div className={styles.columns}><section className={styles.panel}><h3>How do people find you?</h3><p>Top sources of website visits.</p>{ga.status==='connected'?<RankedList rows={ga.channels} unit="visits"/>:<p className={styles.empty}>{sourceMessage(ga.status)}</p>}</section><section className={styles.panel}><h3>What are people looking at?</h3><p>Your five most-viewed pages.</p>{ga.status==='connected'?<RankedList rows={ga.pages} unit="views"/>:<p className={styles.empty}>{sourceMessage(ga.status)}</p>}</section></div>
  <section className={styles.panel}><h3>What do people search for?</h3><p>Top Google searches that led to a click on your website.</p>{search.status==='connected'?<RankedList rows={search.queries} unit="clicks"/>:<p className={styles.empty}>{sourceMessage(search.status)}</p>}<small>Google hides some searches to protect privacy, so this list won’t add up to your total search clicks.</small></section>
  <aside className={styles.note}><strong>What these numbers tell you</strong><p>Visits show how often your website is used. Search clicks show how often Google brings people to you. These numbers don’t measure booked jobs or sales.</p><p>Google Analytics and Search Console count different things and use different reporting time zones. Their totals won’t match exactly. Reports cover the website configured in Nucleas and its connected Search Console property.</p></aside>
 </>;
}
export default function WebsiteAnalytics({api}){
 const [days,setDays]=useState(28),[data,setData]=useState(null),[error,setError]=useState(''),[revision,setRevision]=useState(0);
 useEffect(()=>{let live=true;setData(null);setError('');api(`admin/analytics?days=${days}`).then(result=>{if(live)setData(result);}).catch(e=>{if(live)setError(e.message);});return()=>{live=false;};},[days,revision,api]);
 return <section className={styles.page}><header className={styles.header}><div><p className="eyebrow">YOUR WEBSITE, SIMPLY EXPLAINED</p><h2>How is your website doing?</h2><p>A clear look at who’s visiting and how people find you.</p></div><label>Time period<select value={days} onChange={e=>setDays(Number(e.target.value))}><option value={7}>Last 7 reported days</option><option value={28}>Last 28 reported days</option><option value={90}>Last 90 reported days</option></select></label></header>
  {error?<div role="alert" className={styles.panel}><p>{error}</p><button className="small-button" onClick={()=>setRevision(v=>v+1)}>Try again</button></div>:!data?<div className={styles.panel} role="status">Gathering your website report…</div>:<><AnalyticsReport data={data}/><details className={styles.panel}><summary>Nucleas connection details</summary><p>Google Analytics: {data.analytics.status==='connected'?'Connected':sourceMessage(data.analytics.status)}</p><p>Search Console: {data.search.status==='connected'?'Connected':sourceMessage(data.search.status)}</p><p>Your website manager can issue a read-only company credential in Nucleas. Provider accounts stay connected there.</p><button className="small-button" onClick={()=>setRevision(v=>v+1)}>Check again</button></details></>}
 </section>;
}
