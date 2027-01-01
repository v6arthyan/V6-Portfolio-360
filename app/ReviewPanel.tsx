import { Alert, Badge, Box, Button, Checkbox, Group, NativeSelect, Paper, Progress, RingProgress, SimpleGrid, Slider, Stack, Table, Text, Textarea, TextInput, Title } from "@mantine/core";
import {WorkspaceNav,AnalysisChooser,InputException} from "./WorkspaceControls";
import {visit,enabled,type Stage,type Preferences,type Template,type WorkspaceState,analysisByStage} from "./workspace";
import HealthPanel from "./HealthPanel";
import ExposurePanel from "./ExposurePanel";
import PerformancePanel from "./PerformancePanel";
import { allocation, asOf, clients, colors, schemes, money, rupees, products, Review, sections, sources } from "./model";

export function GridTable({head,body}:{head:string[],body:React.ReactNode[][]}){
 return <Table.ScrollContainer minWidth={520}><Table verticalSpacing="md" highlightOnHover data={{head,body}}/></Table.ScrollContainer>
}
export function Breakdown({labels,values,title,percent=false}:{labels:string[],values:number[],title:string,percent?:boolean}){
 const total=values.reduce((a,b)=>a+b,0)
 return <Stack gap="sm"><RingProgress mx="auto" size={176} thickness={16} sections={values.map((v,i)=>({value:100*v/(total||1),color:colors[i]}))} label={<Text ta="center" fw={750} size="lg">{title}</Text>}/>
 {labels.map((l,i)=><Group justify="space-between" key={l}><Group gap="xs"><Badge circle size="xs" color={colors[i]}/><Text size="sm">{l}</Text></Group><Text fw={650}>{values[i]}{percent?"%":""}</Text></Group>)}</Stack>
}
const Metric=({label,value,caption}:{label:string,value:string,caption?:string})=><Paper p="md" bg="#f3f6fa"><Text size="xs" c="dimmed">{label}</Text><Title order={3} mt={4}>{value}</Title>{caption&&<Text size="xs" c="dimmed" mt={4}>{caption}</Text>}</Paper>
const panelStages:Stage[]=["Statement","Overview","Holdings","Valuation & SIP","Rebalance model","Report","Performance & risk","Overlap & exposure","Health score","Analysis selection","Alternatives","Follow-up"];
export default function ReviewPanel({client:c,review:r,step,move,update,finish,prefs,manager,readOnly=false,canUpload=true,canDownload=true,printReport,saveTemplate,removeTemplate,setDefaults,chooseUpload}:{client:typeof clients[number],review:Review,step:number,move:(n:number)=>void,update:(p:Partial<Review>)=>void,finish:()=>void,prefs:Preferences,manager:boolean,readOnly?:boolean,canUpload?:boolean,canDownload?:boolean,printReport?:()=>void,saveTemplate:(t:Template)=>void,removeTemplate:(name:string)=>void,setDefaults:(t:Template)=>void,chooseUpload:()=>void}){
 const locked=readOnly||r.status==="Final";
 const w={...r.workspace,stage:panelStages[step]??"Overview"};
 const selectWorkspace=(next:WorkspaceState)=>{if(!locked)update({workspace:next,parts:next.report_sections,status:"Draft"});else move(panelStages.indexOf(next.stage))};
 const cas=r.source==="CAS PDF",current=allocation(c.weights),target=allocation(c.weights,r.shift)
 const ledger=c.valuation
 const edit=(p:Partial<Review>)=>{if(!locked)update({...p,status:"Draft"})}
 const summary=<SimpleGrid cols={{base:2,md:4}}>
   <Metric label="Statement value" value={money(c.value)}/>
   <Metric label={cas?"Illustrative FIFO cost":"Illustrative purchase value"} value={rupees(ledger.fifo_remaining_cost!)}/>
   <Metric label="Consolidated schemes" value={String(ledger.scheme_groups.length)} caption="6 plan-level holdings"/>
   <Metric label="Investor XIRR" value="Unavailable" caption="Real transaction history required"/>
 </SimpleGrid>
 const holdings=<Stack gap="xs">
   <Group justify="space-between"><Title order={4}>Plan-level holdings</Title><Badge color="teal" variant="light">6 verified plan records</Badge></Group>
   <Text size="sm" c="dimmed">Official AMFI NAV as of {asOf}. Values and units belong to the fictional example.</Text>
   <GridTable head={["Scheme / AMFI code","Plan & option","NAV (₹)",...(cas?["Sample units"]:[]),"Sample value","Weight"]}
    body={schemes.map((f,i)=>[<Box key={f.code}><Text fw={600} size="sm">{f.name}</Text><Text size="xs" c="dimmed">{f.code} · {cas?f.isin:"ISIN matched via scheme master"}</Text></Box>,<Stack key="plan" gap={2}><Badge variant="light" color={f.plan==="Direct"?"blue":"gray"}>{f.plan}</Badge><Text size="xs">{f.option}</Text></Stack>,Number(f.nav).toLocaleString("en-IN",{maximumFractionDigits:4}),...(cas?[Number(c.holdings[i].units).toLocaleString("en-IN",{maximumFractionDigits:3})]:[]),rupees(c.holdings[i].value),c.weights[i]+"%"])}/>
 </Stack>
 const consolidation=<Stack gap="xs"><Title order={4}>Scheme-level exposure</Title><Text size="sm" c="dimmed">Direct and Regular holdings use their own NAV and are combined by scheme for exposure.</Text>
  <GridTable head={["Scheme","Combined sample value","Portfolio weight","Plan allocation"]} body={ledger.scheme_groups.map(g=>[g.name,rupees(g.value),g.weight_pct+"%",Object.entries(g.plans).map(([p,v])=>p+" "+rupees(v)).join(" · ")])}/>
 </Stack>
 const valuation=<Stack gap="md">
  <Title order={4}>{cas?"Holdings & cash flow reconciliation":"Statement valuation"}</Title>
  <SimpleGrid cols={{base:2,sm:3}}><Metric label={cas?"Illustrative FIFO remaining cost":"Illustrative purchase value"} value={rupees(ledger.fifo_remaining_cost!)}/><Metric label="Illustrative unrealised gain" value={rupees(ledger.unrealised_gain!)}/><Metric label="Realised gain" value={cas?rupees(ledger.realised_gain!):"Unavailable"}/></SimpleGrid>
  {cas?<><Alert color="blue" variant="light">Sample ledger: {ledger.ledger_coverage.reconciled}/{ledger.ledger_coverage.total} holdings reconciled. Historical purchase costs are synthetic and do not represent scheme performance.</Alert>
   <GridTable head={["Scheme","Plan","Illustrative acquisition cost","Illustrative unrealised gain","Lots"]}
     body={schemes.map((f,i)=>[f.name,f.plan,rupees(c.holdings[i].cost!),rupees(c.holdings[i].gain!),String(c.holdings[i].lots?.length??0)])}/>
   <details><summary>Recorded sample SIP history</summary><GridTable head={["Contribution month","Sample contribution"]} body={ledger.sip.months.map(m=>[m.month,rupees(m.amount)])}/></details>
   <details><summary>Sample FIFO acquisition lots</summary>{schemes.map((f,i)=><Box key={f.code} mt="sm"><Text fw={600}>{f.name} · {f.plan}</Text><GridTable head={["Acquired","Remaining sample units","Synthetic cost"]} body={(c.holdings[i].lots??[]).map(l=>[l.date,l.units,rupees(l.cost)])}/></Box>)}</details>
  </>:<Alert color="yellow" variant="light">Mint valuation snapshots contain reported purchase value and gain. They do not provide exact units, dated cash flows or FIFO lots. Actual reported return fields require a real imported report.</Alert>}
  <Text size="sm" c="dimmed">Costs are illustrative only. No capital gains tax or exit load calculation.</Text>
 </Stack>
 const scenario=<Stack><GridTable head={["Product","Current","Modelled"]} body={products.map((p,i)=>[p,current[i]+"%",target[i]+"%"])}/><Text size="sm">Hypothetical allocation change {r.shift} percentage points, moving {money(c.value*r.shift/100)} from equity to debt in this fictional portfolio. No fund or transaction recommendation is generated. Taxes and exit loads excluded.</Text></Stack>
 const performance=<PerformancePanel preview selection={w.analysis} result={{method:"M07.1",as_of:asOf,notice:"1–6 month absolute returns; 1–5 year annualised returns. Risk uses 36 monthly return observations and rolling one-year windows. Not investor XIRR.",groups:ledger.scheme_groups.map(g=>({name:g.name,weight_pct:g.weight_pct,benchmark:null,plans:g.holdings.map(i=>({scheme:schemes[i].name,plan:schemes[i].plan,code:schemes[i].code,option:schemes[i].option,batches:[],reason:"History not loaded"}))}))}}/>;
 const overlap=<ExposurePanel preview selection={w.analysis} result={{method:"M08.1",statement_date:asOf,disclosure_date:"",covered_value:"0",portfolio_value:String(c.value*100000),coverage_pct:0,complete:false,groups:ledger.scheme_groups.map((g,index)=>({index,name:g.name,weight_pct:g.weight_pct,status:"Unavailable",batch:null,reason:"AMC holding disclosure not loaded"})),batches:[],stocks:[],stock_count:0,duplicate_stock_count:0,top_5_long_pct:0,sectors:[],market_caps:[],assets:[],pairs:[],pair_count:0,sif:[],notice:"Overlap requires a common disclosure date and exact underlying stock ISINs. Stock weights, sector and market-cap exposures are not estimated."}}/>;
 const largest=[...ledger.scheme_groups].sort((a,b)=>b.weight_pct-a.weight_pct)[0];
 const health=<HealthPanel previewLargest={{name:largest.name,weight:largest.weight_pct}}/>;

 return <Paper p={{base:"md",sm:"xl"}} withBorder><Stack gap="lg">
  <Group justify="space-between"><Box><Text c="dimmed" size="xs">Review workspace · {r.source}</Text><Title order={2}>{c.name}</Title></Box><Badge variant="light" color={r.status==="Final"?"teal":"blue"}>{r.status}</Badge></Group>
  <WorkspaceNav state={w} change={selectWorkspace} readOnly={locked}/>
  <InputException state={w} missing={[...(enabled(w,analysisByStage["Performance & risk"]!)?["Historical market data not loaded"]:[]),...(enabled(w,analysisByStage["Overlap & exposure"]!)?["AMC disclosures not loaded"]:[]),...(w.analysis.includes("health")?["Approved score policy not loaded"]:[])]}/>
  {step===0&&<Stack><Title order={4}>Statement validation</Title><Text>Statement source: {r.source} · Valuation as of {asOf}</Text>{holdings}<Group justify="space-between"><Button variant="light" disabled={r.status==="Final"||!canUpload} onClick={chooseUpload}>Replace statement</Button><Button color="orange.7" onClick={()=>move(9)}>Continue to analysis selection</Button></Group></Stack>}
  {step===9&&<AnalysisChooser state={w} change={selectWorkspace} prefs={prefs} manager={manager} locked={locked} saveTemplate={saveTemplate} removeTemplate={removeTemplate} setDefaults={setDefaults}/>}
  {step===10&&enabled(w,analysisByStage["Alternatives"]!)&&<Stack><Title order={4}>Alternatives</Title><Alert color="yellow">Scheme evaluation and replacement shortlisting require the research and shortlist modules. No alternative is generated from incomplete data.</Alert></Stack>}
  {step===11&&<Stack><Title order={4}>Follow-up</Title><TextInput type="date" label="Next review date" value={r.date} disabled={locked} onChange={e=>edit({date:e.currentTarget.value})}/><Textarea label="Review notes" value={r.notes} disabled={locked} onChange={e=>edit({notes:e.currentTarget.value})}/>{!locked&&<Button onClick={()=>move(5)}>Review report before finalising</Button>}</Stack>}
  <>
   {step===1&&<>{summary}<SimpleGrid cols={{base:1,md:2}}><Paper withBorder p="md"><Stack gap="sm"><Title order={4}>Review status</Title><Group justify="space-between"><Text>Scheme matching</Text><Badge color="teal">6/6 sample plans</Badge></Group><Progress color="teal" value={100}/><Group justify="space-between"><Text>Risk profile</Text><Badge color="gray">Unavailable</Badge></Group><Group justify="space-between"><Text>Benchmark & risk metrics</Text><Button size="compact-xs" variant="light" disabled={!enabled(w,analysisByStage["Performance & risk"]!)} onClick={()=>move(6)}>View analytics</Button></Group><Group justify="space-between"><Text>Stock overlap</Text><Button size="compact-xs" variant="light" disabled={!enabled(w,analysisByStage["Overlap & exposure"]!)} onClick={()=>move(7)}>View exposure</Button></Group><Group justify="space-between"><Text>Health score</Text><Button size="compact-xs" variant="light" disabled={!enabled(w,analysisByStage["Health score"]!)} onClick={()=>move(8)}>View diagnostic</Button></Group><Button variant="light" disabled={!enabled(w,analysisByStage["Valuation & SIP"]!)} onClick={()=>move(3)}>View valuation details</Button></Stack></Paper><Paper withBorder p="md"><Title order={4}>Product allocation</Title><Breakdown labels={products} values={current} title={money(c.value)} percent/></Paper></SimpleGrid></>}
   {step===2&&<>{consolidation}{holdings}</>}
   {step===3&&enabled(w,analysisByStage["Valuation & SIP"]!)&&valuation}
   {step===4&&enabled(w,analysisByStage["Rebalance model"]!)&&<><Text>Model shift from equity to debt · {r.shift} percentage points</Text><Slider thumbLabel="Equity to debt" max={30} value={r.shift} disabled={locked} onChange={shift=>edit({shift})}/>{scenario}<Button onClick={()=>move(5)}>Prepare report</Button></>}
   {step===6&&enabled(w,analysisByStage["Performance & risk"]!)&&performance}
   {step===7&&enabled(w,analysisByStage["Overlap & exposure"]!)&&overlap}
   {step===8&&enabled(w,analysisByStage["Health score"]!)&&health}
   {step===5&&<><Checkbox.Group value={r.parts} onChange={parts=>edit({parts,workspace:{...r.workspace,report_sections:parts}})}><Group>{sections.map(s=><Checkbox key={s} value={s} label={s} disabled={locked}/>)}</Group></Checkbox.Group><Textarea label="Review notes · sample text only" value={r.notes} disabled={locked} onChange={e=>edit({notes:e.target.value})}/>
      <div id="report"><Stack gap="lg"><Title order={3}>V6 Portfolio 360 · {c.name}</Title><Text size="sm">Fictional portfolio review · Official NAV date {asOf}</Text>{[summary,holdings,valuation,scenario,performance,overlap,health].map((part,i)=>r.parts.includes(sections[i])&&<div key={i}>{part}</div>)}<Text>{r.notes}</Text><Text size="xs">Illustrative portfolio only. Real scheme names and NAVs are included for interface testing. Not for distribution or investment decisions.</Text></Stack></div>
      <TextInput type="date" label="Next review date" value={r.date} disabled={locked} onChange={e=>edit({date:e.currentTarget.value})}/><Group><Button disabled={!r.parts.length||!canDownload} variant="light" onClick={printReport??(()=>window.print())}>Print / PDF</Button><Button disabled={!r.parts.length||locked} onClick={finish}>Finalise & schedule</Button></Group>
   </>}
  </>
 </Stack></Paper>
}

