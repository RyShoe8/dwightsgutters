export function comparison(current,previous) {
 if(current==null||previous==null)return 'Waiting for data';
 if(previous===0)return current===0?'No activity in either period':'No activity in the previous period';
 const change=(current-previous)/previous*100;
 return Math.abs(change)<.1?'About the same as last period':`${Math.abs(change).toFixed(1)}% ${change>0?'more':'fewer'} than last period`;
}
