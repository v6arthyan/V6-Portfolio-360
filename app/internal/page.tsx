"use client";
import { useState, useRef, useEffect } from "react";
import Script from "next/script";
import SchemeMaster from "../SchemeMaster";
import {WorkspaceNav,AnalysisChooser,InputException} from "../WorkspaceControls";
import {defaultPreferences,freshWorkspace,enabled,analysisByStage,type Preferences,type WorkspaceState,type Stage,type Template} from "../workspace";
import {downloadCsv,downloadFile} from "../download";
import HealthPanel, {PolicyEditor,type Health,type Policy,type Rules} from "../HealthPanel";
import ExposurePanel, {type Exposure,type Disclosure} from "../ExposurePanel";
import PerformancePanel, {type Performance,type Benchmark} from "../PerformancePanel";
import {
  Container,
  Stack,
  SimpleGrid,
  Title,
  Text,
  Button,
  TextInput,
  Paper,
  Group,
  NativeSelect,
  Textarea,
  Alert,
  Table,
  UnstyledButton,
} from "@mantine/core";
const audience = process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID;
type Investor = {
  id: string;
  name: string;
  pan: string;


  total: string | null;
  next_review: string | null;
};
type Action = { task: string; status: string };
type NavBatch = {id:number;kind:"MF"|"SIF";received:string;min_date:string;max_date:string;rows:number;origin:string};
type MarketResult = {batches:number[];target:string;holding_date:string;matched:number;total_positions:number;notice:string;positions:{index:number;scheme:string;status:string;name?:string;plan?:string;option?:string;nav?:string|null;nav_date?:string;indicative_value?:string|null}[]};
type LedgerResult = {status:string;reasons:string[];remaining_cost:string|null;realised_gain:string|null;unrealised_gain:string|null;reported_cost?:string|null;cost_difference?:string|null;cost_review_required?:boolean;holding_xirr_pct:number|null;fifo_lots?:{date:string;units:string;cost:string}[]|null};
type ValuationResult = {
  as_of:string;statement_value:string;scheme_groups:{name:string;identity:string;value:string;weight_pct:number;plans:Record<string,string>;holdings:number[]}[];
  holdings:LedgerResult[];ledger_coverage:{reconciled:number;total:number;value:string};
  fifo_remaining_cost:string|null;realised_gain:string|null;unrealised_gain:string|null;cash_distributions:string|null;
  net_external_contributions:string|null;portfolio_xirr_pct:number|null;matched_switch_pairs:number;unmatched_switch_entries:number|null;cost_review_count:number;
  reported_charges:Record<string,string>;notes:string[];
  recorded_purchases?:string|null;recorded_redemptions?:string|null;recorded_switch_in?:string|null;recorded_switch_out?:string|null;
  external_flow_series:{date:string;amount:string}[]|null;
  sip:{months:{month:string;amount:string}[];total:string|null;months_without_recorded_sip:string[];coverage:string};
  indicative_valuation?:{as_of:string;covered_positions:number;total_positions:number;covered_value:string|null;portfolio_value:string|null;notice:string};
};
const rupees=(v:string|null|undefined)=>v==null?"Unavailable":"₹"+Number(v).toLocaleString("en-IN",{maximumFractionDigits:2});
type Report = {
  id: string;
  as_of: string;
  total: string;
  profile: string | null;
  version: number;
  status: string;
  workspace?:WorkspaceState;
  notes: string;
  actions: Action[];
  next_review?: string;
  purchase_value?: string;
  dividend?: string;
  gain?: string;
  warnings?: string[];
  reported_lifetime_xirr_pct?: string;
  market?: MarketResult;
  valuation?: ValuationResult;
  performance?:Performance;
  exposure?:Exposure;
  health?:Health;
  positions: {
    scheme: string;
    plan: string;
    option: string;
    value: string;
    purchase_value?: string;
    reported_cagr_pct?: string | null;
    category?: string;
    xirr_pct: number | null;
  }[];
};
type Identity = {
  initialize: (options: {
    client_id: string;
    callback: (r: { credential: string }) => void;
  }) => void;
  renderButton: (element: HTMLElement, options: object) => void;
};
export default function Internal() {
  const [token, login] = useState(""),
    [error, notify] = useState(""),
    [ready, setReady] = useState(false);
  const [list, setList] = useState<Investor[]>([]),
    [id, select] = useState(""),
    [history, setHistory] = useState<
      { id: string; status: string; created: string }[]
    >([]),
    [report, show] = useState<Report | null>(null);
  const [staffRole,setStaffRole]=useState("");
  const [prefs,setPrefs]=useState<Preferences>(defaultPreferences);
  const [finalStage,setFinalStage]=useState<Stage>("Overview");
  const [draftDirty,setDraftDirty]=useState(false);
  const w=report?.workspace??freshWorkspace(prefs.defaults);
  
  const has=(stage:Stage)=>!analysisByStage[stage]||enabled(w,analysisByStage[stage]!);
  const manager=staffRole==="Admin";
  const [rights,setRights]=useState<string[]>([]);
  const can=(key:string)=>rights.includes(key);
  const active=report?.status==="final"||!can("review")?finalStage:w.stage;
  const [account,setAccount]=useState("");
  useEffect(()=>{
    if(!token)return;
    let last=Date.now(), sent=last;
    function activity(){
      const now=Date.now();
      if(now-last>=1800000){location.reload();return}
      last=now;
      if(now-sent>60000){sent=now;void request("heartbeat",{}).catch(()=>location.reload())}
    }
    const events=["pointerdown","keydown","scroll","input"];
    events.forEach(e=>window.addEventListener(e,activity,true));
    const timer=setInterval(()=>{
      if(Date.now()-last>=1800000)location.reload();
    },1000);
    return ()=>{clearInterval(timer);events.forEach(e=>window.removeEventListener(e,activity,true))}
  },[token]);
  const [editing,setEditing]=useState<Investor|null>(null);
  const [clientSearch,setClientSearch]=useState("");
  const [clientScrollTarget,setClientScrollTarget]=useState("");
  useEffect(()=>{if(clientScrollTarget){document.getElementById(clientScrollTarget)?.scrollIntoView({behavior:"smooth",block:"start"});setClientScrollTarget("")}},[clientScrollTarget]);
  const [sourceType,setSourceType] = useState("CAS");
  const [navSources,setNavSources]=useState<NavBatch[]>([]);
  const [allBatches,setAllBatches]=useState<NavBatch[]>([]);
  const [refreshAllowed,setRefreshAllowed]=useState(false);
  const [mfBatch,setMfBatch]=useState("");
  const [sifBatch,setSifBatch]=useState("");
  const [healthPolicies,setHealthPolicies]=useState<Policy[]>([]);
  const [healthExample,setHealthExample]=useState<Rules>();
  const [canPublishHealth,setCanPublishHealth]=useState(false);
  const [disclosures,setDisclosures]=useState<Disclosure[]>([]);
  const [disclosureDate,setDisclosureDate]=useState("");
  const [disclosureChoices,setDisclosureChoices]=useState<Record<string,string>>({});
  const [benchmarkBatches,setBenchmarkBatches]=useState<Benchmark[]>([]);
  const [benchmarkChoice,setBenchmarkChoice]=useState<Record<string,string>>({});
  const [navTarget,setNavTarget]=useState("");
  const [resolveIndex,setResolveIndex]=useState("");
  const [resolveBatch,setResolveBatch]=useState("");
  const [resolveQuery,setResolveQuery]=useState("");
  const [resolveChoices,setResolveChoices]=useState<{code:string;name:string;plan:string;option:string;isin:string|null}[]>([]);
  const [resolveCode,setResolveCode]=useState("");
  const [resolveReason,setResolveReason]=useState("");
  const button = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!ready || !button.current || !audience || token) return;
    const google = (
      window as unknown as { google: { accounts: { id: Identity } } }
    ).google.accounts.id;
    google.initialize({
      client_id: audience,
      callback: (r) => void run(async()=>{
        const res=await fetch("/api/login",{method:"POST",headers:{Authorization:"Bearer "+r.credential},redirect:"error"});
        const data=await res.json();
        if(!res.ok)throw Error(data.detail||"Sign-in failed");
        login(data.token);
      }),
    });
    google.renderButton(button.current, { theme: "outline" });
  }, [ready, token]);
  async function request(path: string, body?: object, method = "POST") {
    const headers = new Headers({ Authorization: "Bearer " + token });
    if (body && !(body instanceof FormData))
      headers.set("Content-Type", "application/json");
    const res = await fetch("/api/" + path, {
      method: body ? method : "GET",
      headers,
      body: body instanceof FormData ? body : JSON.stringify(body),
      cache: "no-store",
      redirect: "error",
    });
    if(res.status===401)location.reload();
    if (!res.ok) {const detail=(await res.json()).detail; throw Error(Array.isArray(detail)?detail[0]?.msg:detail||"Request failed")}
    return res.json();
  }
  const [busy,setBusy]=useState(false);
  async function run(fn: () => Promise<void>) {
    notify("");
    setBusy(true);
    try {
      await fn();
    } catch (e) {
      notify(e instanceof Error ? e.message : "Request failed");
    } finally { setBusy(false);
    }
  }
  async function saveProgress(next:WorkspaceState){
    if(!report)return;
    if(!can("review")||report.status==="final"){setFinalStage(next.stage);return;}
    if(draftDirty)await saveDraft(report);
    const saved=await request("reviews/"+report.id+"/workspace",next,"PATCH");
    show(old=>old&&old.id===report.id?{...old,workspace:saved}:old);
  }
  async function savePrefs(t:Template){const r=await request("workspace/templates",t,"PUT");setPrefs(old=>({...old,templates:r.templates}));}
  async function deletePrefs(name:string){const res=await fetch("/api/workspace/templates?"+new URLSearchParams({name}),{method:"DELETE",headers:{Authorization:"Bearer "+token},cache:"no-store",redirect:"error"});if(!res.ok)throw Error("Could not remove template");const r=await res.json();setPrefs(old=>({...old,templates:r.templates}));}
  async function publishDefaults(t:Template){const r=await request("workspace/defaults",{analysis:t.analysis,report_sections:t.report_sections},"PUT");setPrefs(old=>({...old,defaults:r.defaults}));}
  async function saveDraft(snapshot:Report){
    const result=await request("reviews/"+snapshot.id,{version:snapshot.version,notes:snapshot.notes,next_review:snapshot.next_review||null,actions:snapshot.actions.filter(a=>a.task.trim()),final:false},"PUT");
    show(old=>old&&old.id===snapshot.id?{...old,version:result.version}:old);
    setDraftDirty(false);
  }
  useEffect(()=>{
    if(!draftDirty||busy||!report||report.status!=="draft")return;
    const timer=setTimeout(()=>void run(async()=>{try{await saveDraft(report)}catch(e){setDraftDirty(false);throw e}}),650);
    return ()=>clearTimeout(timer);
  },[draftDirty,busy,report]);
  async function load(cid: string) {
    if(draftDirty&&report?.status==="draft")await saveDraft(report);
    setFinalStage("Overview");setDraftDirty(false);
    select(cid);
    setNavTarget("");setBenchmarkChoice({});setDisclosureDate("");setDisclosureChoices({});
    setResolveIndex("");setResolveChoices([]);setResolveCode("");
    show(null);
    setHistory([]);
    const entries: {id:string;status:string;created:string}[] = cid ? await request("clients/" + cid + "/history") : [];
    setHistory(entries);
    return entries;
  }
  async function openClient(cid:string) {
    const entries=await load(cid);
    if(entries.length){show(await request("reviews/"+entries[0].id));setClientScrollTarget("client-portfolio")}
    else setClientScrollTarget("statement-upload");
  }
  async function refreshClients() {const data=await request("dashboard");setList(data.clients);setStaffRole(data.role);}
  async function refresh(){
    const me=await request("me");
    setAccount(me.email);setStaffRole(me.role);setRights(me.permissions);
    if(me.permissions.includes("view")){
      await refreshClients();setPrefs(await request("workspace/preferences"));await refreshNav();
    }
  }
  async function refreshNav(){
    const status=await request("market/status");
    setNavSources(status.sources);setRefreshAllowed(status.can_refresh);
    setAllBatches(await request("market/batches"));
    setBenchmarkBatches(await request("performance/benchmarks"));
    setDisclosures(await request("exposure/disclosures"));
    const hp=await request("health/policies");setHealthPolicies(hp.policies);setHealthExample(hp.examples);setCanPublishHealth(hp.can_publish);
    setMfBatch(String(status.sources.find((s:NavBatch)=>s.kind==="MF")?.id??""));
    setSifBatch(String(status.sources.find((s:NavBatch)=>s.kind==="SIF")?.id??""));
  }
  useEffect(() => {
    if (token) void run(refresh);
  }, [token]);
  if (process.env.NEXT_PUBLIC_V6_SAMPLE_MODE === "true" || !audience)
    return (
      <Container py="xl"><Title order={2}>V6 Portfolio 360</Title><Text mt="sm">Employee sign-in and data service are not configured for this build.</Text></Container>
    );
  return (
    <Container inert={busy} py="xl">
      <style>{"#employee-print{display:none}@media print{body:has(#employee-print) *{visibility:hidden}#employee-print,#employee-print *{visibility:visible!important}#employee-print{display:block;position:absolute;inset:0;background:white}#employee-print table{font-size:11px}}"}</style>
      <Stack>
        <Group justify="space-between">
          <Title>V6 Portfolio 360</Title>
          {token && (
            <Group><Text>{account} · {manager?"Super Admin":"Employee"}</Text><Button onClick={()=>void run(async()=>{await request("logout",{});location.reload()})}>Sign out</Button></Group>
          )}
        </Group>
        {error && <Alert color="red">{error}</Alert>}
        {!token ? (
          <>
            <Script
              src="https://accounts.google.com/gsi/client"
              onReady={() => setReady(true)}
            />
            <div ref={button} />
          </>
        ) : (
          <>
            {manager&&<AccessPanel request={request} run={run}/>}
            {can("research")&&<Ratings request={request} run={run} edit={can("rate")}/>}
            {account&&!can("view")&&!can("research")&&<Alert>Contact the Super Admin to enable workspace access.</Alert>}
            {can("view")&&<>
            {can("edit")&&            <Paper p="lg" withBorder>
              <details id="add-investor" open>
                <summary><strong>Add client</strong></summary>
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    const form = e.currentTarget;
                    void run(async () => {
                      const c = await request(
                        "clients",
                        Object.fromEntries(new FormData(form)),
                      );
                      form.reset();
                      await refreshClients();
                      await load(c.id);
                    });
                  }}
                >
                  <TextInput required name="name" label="Name" />
                  <TextInput
                    required
                    name="pan"
                    label="PAN"
                    autoComplete="off"
                  />






                  <Button mt="sm" type="submit">
                    Create
                  </Button>
                </form>
              </details>
            </Paper>}
            <Paper withBorder p="lg"><Stack>
              <Group justify="space-between"><Title order={3}>Client list</Title>{can("download")&&<Button variant="light" onClick={()=>void run(async()=>{const rows:Investor[]=await request("clients/export",{});downloadCsv([["Client","Masked PAN","Portfolio value","Next review"],...rows.map(c=>[c.name,c.pan,c.total,c.next_review])],"V6-client-list.csv")})}>Download client list</Button>}</Group>
              <TextInput placeholder="Search clients" value={clientSearch} onChange={e=>setClientSearch(e.currentTarget.value)}/>
              <Table.ScrollContainer minWidth={560}><Table striped><Table.Thead><Table.Tr>{["Client","Statement value","Actions"].map(h=><Table.Th key={h}>{h}</Table.Th>)}</Table.Tr></Table.Thead><Table.Tbody>{list.filter(c=>c.name.toLowerCase().includes(clientSearch.toLowerCase())).map(c=><Table.Tr key={c.id}>
               <Table.Td><UnstyledButton aria-label={"Open portfolio for "+c.name} onClick={()=>void run(()=>openClient(c.id))} style={{color:"#245b98",fontWeight:600,textDecoration:"underline",textUnderlineOffset:3}}>{c.name}</UnstyledButton><Text size="xs" c="dimmed">{c.pan}</Text></Table.Td><Table.Td>{rupees(c.total)}</Table.Td><Table.Td><Group gap="xs">{can("edit")&&<Button size="xs" variant="light" onClick={()=>setEditing(c)}>Edit</Button>}<Button size="xs" onClick={()=>void run(async()=>{await load(c.id);setClientScrollTarget("statement-upload")})}>Reviews</Button>{can("delete")&&<Button color="red" variant="subtle" onClick={()=>{if(confirm("Archive "+c.name+" and hide all reviews?"))void run(async()=>{await request("clients/"+c.id,{},"DELETE");setEditing(null);await load("");await refreshClients()})}}>Archive</Button>}</Group></Table.Td>
              </Table.Tr>)}</Table.Tbody></Table></Table.ScrollContainer>
              {list.length===0&&<Text c="dimmed">No clients registered. Use Add client above.</Text>}
              {editing&&<form key={editing.id} onSubmit={e=>{e.preventDefault();const data=Object.fromEntries(new FormData(e.currentTarget));void run(async()=>{await request("clients/"+editing.id,data,"PATCH");setEditing(null);await refreshClients()})}}><Stack><Title order={4}>Edit client</Title><TextInput label="Client name" name="name" defaultValue={editing.name} required maxLength={120}/><Group><Button type="submit">Save changes</Button><Button variant="light" onClick={()=>setEditing(null)}>Cancel</Button></Group></Stack></form>}
            </Stack></Paper>
            <NativeSelect
              label="Investor"
              value={id}
              onChange={(e) => {
                const cid = e.target.value;
                void run(async () => {await load(cid)});
              }}
              data={[
                { label: "Select investor", value: "" },
                ...list.map((c) => ({
                  label:
                    c.name +
                    " · " +
                    c.pan +
                    " · " +
                    (c.next_review || "No follow-up"),
                  value: c.id,
                })),
              ]}
            />
            {id && (
              <Paper withBorder p="lg" key={id} id="statement-upload">
                <Stack>
                  {can("upload")&&<>                   <Title order={3}>Upload statement</Title>
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      const form = e.currentTarget;
                      const data = new FormData(form);
                      const source = data.get("source");
                      form.reset();
                      void run(async () => {
                        const r = await request(
                          "clients/" + id + "/imports?source=" + source,
                          data,
                        );
                        await refreshClients();
                        await load(id);
                        show({ ...r, status: "draft" });
                      });
                    }}
                  >
                    <Stack>
                      <NativeSelect
                        name="source"
                        label="Import statement"
                        value={sourceType}
                        onChange={e=>setSourceType(e.currentTarget.value)}
                        data={[{value:"CAS",label:"CAMS / KFintech CAS PDF"},{value:"Mint",label:"Investwell Mint Portfolio Valuation (Excel / PDF)"}]}
                      />
                      <input
                        required
                        type="file"
                        name="file"
                        accept={sourceType==="CAS"?".pdf":".xlsx,.csv,.pdf"}
                        key={sourceType}
                      />
                      <TextInput
                        type="password"
                        autoComplete="off"
                        name="password"
                        label="PDF password if required"
                      />
                      <Button type="submit">Validate and import</Button>
                    </Stack>
                  </form></>}
                  <Group>
                    {history.map((r) => (
                      <Button
                        variant="light"
                        key={r.id}
                        onClick={() =>
                          run(async () => {if(draftDirty&&report?.status==="draft")await saveDraft(report);setFinalStage("Overview");setBenchmarkChoice({});setDisclosureDate("");setDisclosureChoices({});show(await request("reviews/" + r.id));})
                        }
                      >
                        {r.created} · {r.status}
                      </Button>
                    ))}
                  </Group>
                </Stack>
              </Paper>
            )}
            {report && (
              <Paper withBorder p="lg" id="client-portfolio">
                <Stack>
                  <Group justify="space-between"><Title order={2}>{list.find(c=>c.id===id)?.name??"Client"} · {rupees(report.total)}</Title><Text c="dimmed">Statement {report.as_of}</Text></Group>
                  <WorkspaceNav state={{...w,stage:active}} change={next=>void run(()=>saveProgress(next))} readOnly={report.status==="final"} saving={draftDirty||busy}/>
                  <InputException state={w} missing={[...(has("Performance & risk")&&!report.performance?["Historical performance requires validated NAV history"]:[]),...(has("Overlap & exposure")&&!report.exposure?["Disclosure data required for look-through exposure"]:[]),...(has("Health score")&&!report.health?["Health score requires policy and inputs"]:[])]}/>
                  {active==="Analysis selection"&&<AnalysisChooser state={w} change={next=>void run(()=>saveProgress(next))} prefs={prefs} manager={manager} locked={!can("review")||report.status==="final"} saveTemplate={t=>void run(()=>savePrefs(t))} removeTemplate={name=>void run(()=>deletePrefs(name))} setDefaults={t=>void run(()=>publishDefaults(t))}/>}
                  {active==="Alternatives"&&<Alert color="yellow">Replacement shortlist requires completed research and shortlist functionality. No alternatives are estimated.</Alert>}
                  {active==="Rebalance model"&&<Alert color="yellow">Rebalancing scenario and cost estimates are not yet available in the authenticated workflow.</Alert>}
                  {active==="Statement"&&<Group><Text>Validated statement · {report.positions.length} holdings</Text>{can("upload")&&<Button variant="light" onClick={()=>setClientScrollTarget("statement-upload")}>Upload revised statement</Button>}</Group>}
                  {(active==="Overview"||active==="Statement"||active==="Holdings")&&<>

                  <Text>
                    Mint risk profile · {report.profile || "Unavailable"}
                  </Text>
                  {report.purchase_value!==undefined&&<Text>Purchase value ₹{report.purchase_value} · Gain ₹{report.gain} · Dividend ₹{report.dividend}</Text>}
                  {report.reported_lifetime_xirr_pct!==undefined&&<Text>Lifetime XIRR (reported by Investwell Mint) {report.reported_lifetime_xirr_pct}%</Text>}
                  {report.warnings?.map(w=><Alert key={w} color="yellow">{w}</Alert>)}
                  <Table.ScrollContainer minWidth={500}>
                    <Table
                      data={{
                        head: ["Holding", "Plan", "Value (₹)", ...(report.purchase_value!==undefined?["Purchase value (₹)","Reported CAGR"]:["XIRR"])],
                        body: report.positions.map((p) => [
                          p.scheme,
                          p.plan + " " + p.option,
                          p.value,
                          ...(report.purchase_value!==undefined?[p.purchase_value??"Unavailable",p.reported_cagr_pct!=null?p.reported_cagr_pct+"%":"Unavailable"]:[p.xirr_pct === null ? "Unavailable" : p.xirr_pct + "%"]),
                        ]),
                      }}
                    />
                  </Table.ScrollContainer></>}
                  {(active==="Holdings"||active==="Valuation & SIP")&&report.valuation&&<Stack gap="sm">
                    <Paper withBorder p="md"><Stack gap="sm">
                      <Title order={4}>Consolidated scheme exposure</Title>
                      <Text size="sm" c="dimmed">Original statement date {report.valuation.as_of} · Direct and Regular values combined for exposure</Text>
                      <Table.ScrollContainer minWidth={550}><Table data={{head:["Scheme","Current value","Weight","Plan allocation","Identity source"],body:report.valuation.scheme_groups.map(g=>[g.name,rupees(g.value),g.weight_pct+"%",Object.entries(g.plans).map(([k,v])=>k+" "+rupees(v)).join(" · "),g.identity])}}/></Table.ScrollContainer>
                      {report.valuation.indicative_valuation&&<Text size="sm">Indicative total {rupees(report.valuation.indicative_valuation.portfolio_value)} · {report.valuation.indicative_valuation.covered_positions}/{report.valuation.indicative_valuation.total_positions} holdings priced · {report.valuation.indicative_valuation.as_of}. {report.valuation.indicative_valuation.notice}</Text>}
                    </Stack></Paper>
                    {active==="Valuation & SIP"&&enabled(w,["cashflows","valuation","xirr"])&&<Paper withBorder p="md"><Stack gap="sm">
                      <Title order={4}>Cash flow & gain reconciliation</Title>
                      <Text size="sm" c="dimmed">Reconciled transaction histories {report.valuation.ledger_coverage.reconciled}/{report.valuation.ledger_coverage.total} · Value covered {rupees(report.valuation.ledger_coverage.value)}</Text>
                      <SimpleGrid cols={{base:2,sm:3}}>{([
                        ["FIFO remaining cost",rupees(report.valuation.fifo_remaining_cost)],
                        ["Realised gain",rupees(report.valuation.realised_gain)],
                        ["Unrealised gain",rupees(report.valuation.unrealised_gain)],
                        ["Cash distributions",rupees(report.valuation.cash_distributions)],
                        ["Net external contributions",rupees(report.valuation.net_external_contributions)],
                        ["Calculated XIRR",report.valuation.portfolio_xirr_pct==null?"Unavailable":report.valuation.portfolio_xirr_pct+"%"]
                      ]).map(([k,v])=><Paper p="sm" bg="gray.0" key={k}><Text size="xs" c="dimmed">{k}</Text><Text fw={600}>{v}</Text></Paper>)}</SimpleGrid>
                      <Text size="sm">Recorded purchases {rupees(report.valuation.recorded_purchases)} · Redemptions {rupees(report.valuation.recorded_redemptions)} · Switch in {rupees(report.valuation.recorded_switch_in)} · Switch out {rupees(report.valuation.recorded_switch_out)}</Text>
                      {!!report.valuation.unmatched_switch_entries&&<Alert color="yellow">{report.valuation.unmatched_switch_entries} switch entries have no unique counterpart. Portfolio cash flow and calculated XIRR are unavailable.</Alert>}
                      {!!report.valuation.cost_review_count&&<Alert color="yellow">{report.valuation.cost_review_count} holdings differ from the CAS-reported cost by more than ₹1. Verify cost before use.</Alert>}
                      {report.valuation.notes.map(n=><Text key={n} size="xs" c="dimmed">{n}</Text>)}
                      <details><summary>Holding reconciliation and FIFO lots</summary>
                        <Table.ScrollContainer minWidth={750}><Table data={{head:["Holding","Status","Reported cost","FIFO cost","Cost difference","Realised gain","Unrealised gain","XIRR"],body:report.valuation.holdings.map((l,i)=>[report.positions[i]?.scheme,l.status+(l.reasons.length?" · "+l.reasons.join("; "):""),rupees(l.reported_cost),rupees(l.remaining_cost),rupees(l.cost_difference),rupees(l.realised_gain),rupees(l.unrealised_gain),l.holding_xirr_pct==null?"—":l.holding_xirr_pct+"%"])}}/></Table.ScrollContainer>
                        {report.valuation.holdings.map((l,i)=>!!l.fifo_lots?.length&&<details key={i}><summary>{report.positions[i]?.scheme} · {l.fifo_lots.length} lots</summary><Table.ScrollContainer minWidth={300}><Table data={{head:["Acquired","Remaining units","Reported-amount cost"],body:l.fifo_lots.map(x=>[x.date,x.units,rupees(x.cost)])}}/></Table.ScrollContainer></details>)}
                      </details>
                      {Object.keys(report.valuation.reported_charges).length>0&&<Text size="sm">Separately reported charges: {Object.entries(report.valuation.reported_charges).map(([k,v])=>k+" "+rupees(v)).join(" · ")}</Text>}
                      {report.valuation.external_flow_series&&<details><summary>External cash flows</summary><Table.ScrollContainer minWidth={280}><Table data={{head:["Date","Investor cash flow"],body:report.valuation.external_flow_series.map(x=>[x.date,rupees(x.amount)])}}/></Table.ScrollContainer></details>}
                    </Stack></Paper>}
                    {active==="Valuation & SIP"&&w.analysis.includes("sip")&&<Paper withBorder p="md"><Stack gap="sm"><Title order={4}>Recorded SIP contributions</Title>
                      <Text>Total recorded {rupees(report.valuation.sip.total)} · {report.valuation.sip.coverage}</Text>
                      {report.valuation.sip.months.length>0&&<details><summary>Monthly history ({report.valuation.sip.months.length} months)</summary><Table.ScrollContainer minWidth={280}><Table data={{head:["Month","Recorded contribution"],body:report.valuation.sip.months.map(m=>[m.month,rupees(m.amount)])}}/></Table.ScrollContainer></details>}
                      {report.valuation.sip.months_without_recorded_sip.length>0&&<Text size="sm" c="dimmed">{report.valuation.sip.months_without_recorded_sip.length} months without recorded SIP between the first and last observed instalment.</Text>}
                    </Stack></Paper>}
                  </Stack>}
                  {(active==="Statement"||active==="Holdings")&&can("review")&&report.status==="draft"&&<Paper p="md" withBorder><Stack gap="sm">
                    <Title order={4}>Match holdings to scheme master</Title>
                    <SimpleGrid cols={{base:1,sm:3}}>
                      <NativeSelect label="Mutual fund batch" value={mfBatch} onChange={e=>setMfBatch(e.target.value)} data={[{label:"None",value:""},...allBatches.filter(b=>b.kind==="MF").map(b=>({label:"#"+b.id+" · "+b.min_date+" – "+b.max_date,value:String(b.id)}))]}/>
                      <NativeSelect label="SIF batch" value={sifBatch} onChange={e=>setSifBatch(e.target.value)} data={[{label:"None",value:""},...allBatches.filter(b=>b.kind==="SIF").map(b=>({label:"#"+b.id+" · "+b.min_date+" – "+b.max_date,value:String(b.id)}))]}/>
                      <TextInput label="NAV as of" type="date" min={report.as_of} value={navTarget||report.as_of} onChange={e=>setNavTarget(e.target.value)}/>
                    </SimpleGrid>
                    <Button disabled={!mfBatch&&!sifBatch} onClick={()=>run(async()=>{const r=await request("reviews/"+report.id+"/market",{version:report.version,target:navTarget||report.as_of,batches:[mfBatch,sifBatch].filter(Boolean).map(Number)});show({...report,market:r.market,valuation:r.valuation,performance:undefined,exposure:undefined,health:undefined,version:r.version});setBenchmarkChoice({});setDisclosureDate("");setDisclosureChoices({});})}>Match and validate</Button>
                  </Stack></Paper>}
                  {(active==="Statement"||active==="Holdings")&&report.market&&<Paper p="md" withBorder><Stack gap="sm">
                    <Title order={4}>NAV coverage · {report.market.matched}/{report.market.total_positions}</Title>
                    <Text size="sm">NAV date requested {report.market.target} · holdings as of {report.market.holding_date}</Text>
                    <Text size="sm" c="dimmed">{report.market.notice}</Text>
                    <Table.ScrollContainer minWidth={680}><Table data={{head:["Holding","Match status","AMFI plan / option","NAV (₹)","NAV date","Indicative value (₹)"],body:report.market.positions.map(p=>[p.scheme,p.status,p.name?(p.plan+" / "+p.option):"Review required",p.nav??"Unavailable",p.nav_date??"—",p.indicative_value??"Unavailable"])}}/></Table.ScrollContainer>
                    {refreshAllowed&&can("review")&&report.status==="draft"&&report.market.positions.some(p=>["unmatched","ambiguous"].includes(p.status))&&<details>
                      <summary>Resolve unmatched holding (management)</summary>
                      <Stack gap="xs" mt="sm">
                        <NativeSelect label="Holding" value={resolveIndex} onChange={e=>setResolveIndex(e.target.value)} data={[{label:"Select",value:""},...report.market.positions.filter(p=>["unmatched","ambiguous"].includes(p.status)).map(p=>({label:p.scheme,value:String(p.index)}))]}/>
                        <NativeSelect label="Selected data batch" value={resolveBatch} onChange={e=>{setResolveBatch(e.target.value);setResolveChoices([]);setResolveCode("")}} data={[{label:"Select",value:""},...report.market.batches.map(b=>({label:"#"+b,value:String(b)}))]}/>
                        <TextInput label="Search scheme name, ISIN or AMFI code" value={resolveQuery} onChange={e=>{setResolveQuery(e.target.value);setResolveChoices([]);setResolveCode("")}}/>
                        <Button variant="light" disabled={!resolveBatch||resolveQuery.trim().length<2} onClick={()=>run(async()=>{setResolveChoices(await request("market/search?"+new URLSearchParams({batch:resolveBatch,q:resolveQuery})));setResolveCode("")})}>Search scheme master</Button>
                        <NativeSelect label="Confirm plan and option" value={resolveCode} onChange={e=>setResolveCode(e.target.value)} data={[{label:"Select",value:""},...resolveChoices.map(q=>({label:q.name+" · "+q.plan+" · "+q.option+" · "+(q.isin??q.code),value:q.code}))]}/>
                        <Textarea label="Evidence / reason for matching" value={resolveReason} onChange={e=>setResolveReason(e.target.value)}/>
                        <Button disabled={resolveIndex===""||!resolveBatch||!resolveCode||resolveReason.trim().length<5} onClick={()=>run(async()=>{const r=await request("reviews/"+report.id+"/market/resolve",{version:report.version,index:Number(resolveIndex),batch:Number(resolveBatch),code:resolveCode,reason:resolveReason});show({...report,market:r.market,valuation:r.valuation,performance:undefined,exposure:undefined,health:undefined,version:r.version});setBenchmarkChoice({});setDisclosureDate("");setDisclosureChoices({});setResolveIndex("");setResolveCode("");setResolveReason("")})}>Confirm for this review</Button>
                      </Stack>
                    </details>}
                    <Text size="sm" c="dimmed">Original statement values remain unchanged.</Text>
                  </Stack></Paper>}
                  {active==="Performance & risk"&&has(active)&&report.market&&report.valuation&&can("review")&&report.status==="draft"&&<Paper p="md" withBorder><Stack gap="sm">
                    <Title order={4}>Calculate historical scheme performance</Title>
                    <Text size="sm" c="dimmed">Uses validated historical AMFI batches. Choose an appropriate total-return benchmark per scheme (optional). Benchmark import is restricted to management.</Text>
                    {report.valuation.scheme_groups.map((g,i)=><NativeSelect key={i} label={g.name} value={benchmarkChoice[String(i)]??String(report.performance?.groups[i]?.benchmark?.id??"")} onChange={e=>setBenchmarkChoice(old=>({...old,[String(i)]:e.target.value}))} data={[{value:"",label:"No benchmark"},...benchmarkBatches.map(b=>({value:String(b.id),label:b.name+" · "+b.min_date+" – "+b.max_date+" (#"+b.id+")"}))]}/>)}
                    <Button onClick={()=>run(async()=>{const chosen=Object.fromEntries(report.valuation!.scheme_groups.map((_,i)=>[String(i),benchmarkChoice[String(i)]??String(report.performance?.groups[i]?.benchmark?.id??"")]).filter(([,v])=>v).map(([k,v])=>[k,Number(v)]));const r=await request("reviews/"+report.id+"/performance",{version:report.version,benchmarks:chosen});show({...report,performance:r.performance,health:undefined,version:r.version});})}>Calculate & save performance</Button>
                  </Stack></Paper>}
                  {active==="Performance & risk"&&has(active)&&report.performance&&<PerformancePanel result={report.performance} selection={w.analysis}/>}
                  {active==="Overlap & exposure"&&has(active)&&report.market&&can("review")&&report.status==="draft"&&<Paper p="md" withBorder><Stack gap="sm">
                    <Title order={4}>Calculate portfolio overlap & exposure</Title>
                    <Text size="sm" c="dimmed">Single disclosure date on or within 45 days before the statement. Unmatched schemes and missing underlying fund disclosures remain visible as incomplete coverage.</Text>
                    <TextInput type="date" label="Common disclosure date" max={report.as_of} value={disclosureDate||report.exposure?.disclosure_date||disclosures.find(d=>d.day<=report.as_of)?.day||""} onChange={e=>{setDisclosureDate(e.target.value);setDisclosureChoices({})}}/>
                    {report.exposure?.disclosure_date===(disclosureDate||report.exposure?.disclosure_date)&&report.exposure?.groups.filter(g=>(g.choices?.length??0)>1).map(g=><NativeSelect key={g.index} label={"Resolve disclosure source · "+g.name} value={disclosureChoices[String(g.index)]??String(g.batch??"")} onChange={e=>setDisclosureChoices(old=>({...old,[String(g.index)]:e.target.value}))} data={[{value:"",label:"Unresolved"},...(g.choices??[]).map(b=>({value:String(b.id),label:"#"+b.id+" · "+b.source}))]}/>)}
                    <Button disabled={!(disclosureDate||report.exposure?.disclosure_date||disclosures.find(d=>d.day<=report.as_of)?.day)} onClick={()=>run(async()=>{const day=disclosureDate||report.exposure?.disclosure_date||disclosures.find(d=>d.day<=report.as_of)?.day;const choices=Object.fromEntries((report.exposure?.disclosure_date===day?(report.exposure?.groups??[]):[]).filter(g=>(g.choices?.length??0)>1).map(g=>[String(g.index),disclosureChoices[String(g.index)]??String(g.batch??"")]).filter(([,v])=>v).map(([k,v])=>[k,Number(v)]));const r=await request("reviews/"+report.id+"/exposure",{version:report.version,day,disclosures:choices});show({...report,exposure:r.exposure,health:undefined,version:r.version});})}>Calculate & save exposure</Button>
                  </Stack></Paper>}
                  {active==="Overlap & exposure"&&has(active)&&report.exposure&&<ExposurePanel result={report.exposure} selection={w.analysis}/>}
                  {active==="Health score"&&has(active)&&report.valuation&&can("review")&&report.status==="draft"&&<Paper p="md" withBorder key={report.id+"health"+(report.health?.policy.id??"")}><Stack gap="sm"><Title order={4}>Calculate portfolio health</Title>
                    <Text size="sm" c="dimmed">Select an approved rubric. Performance must use the statement date; exposure uses the common disclosure date. Document an agreed net-equity band if available; no risk profile is inferred from the statement.</Text>
                    <form onSubmit={e=>{e.preventDefault();const f=new FormData(e.currentTarget);void run(async()=>{const lo=String(f.get("min")??""),hi=String(f.get("max")??""),source=String(f.get("basis")??"").trim();if((lo||hi||source)&&!(lo&&hi&&source.length>=5))throw Error("Complete both equity limits and documented basis, or leave all blank");const r=await request("reviews/"+report.id+"/health",{version:report.version,policy_id:Number(f.get("policy")),risk_target:lo&&hi?{min_equity_pct:Number(lo),max_equity_pct:Number(hi),source}:null});show({...report,health:r.health,version:r.version});})}}>
                    <Stack gap="xs"><NativeSelect name="policy" label="Approved scoring policy" defaultValue={String(report.health?.policy.id??healthPolicies[0]?.id??"")} required data={[{label:"Select policy",value:""},...healthPolicies.map(p=>({label:"#"+p.id+" · "+p.name+" · "+p.period,value:String(p.id)}))]}/>
                    <SimpleGrid cols={2}><TextInput name="min" type="number" min={-500} max={500} step="any" label="Agreed minimum net equity (%)" defaultValue={report.health?.risk_target?.min_equity_pct??""}/><TextInput name="max" type="number" min={-500} max={500} step="any" label="Agreed maximum net equity (%)" defaultValue={report.health?.risk_target?.max_equity_pct??""}/></SimpleGrid>
                    <TextInput name="basis" label="Documented agreement / mandate reference" maxLength={500} defaultValue={report.health?.risk_target?.source??""}/>
                    <Button type="submit" disabled={!healthPolicies.length}>Calculate & save diagnostic</Button></Stack></form>
                  </Stack></Paper>}
                  {active==="Health score"&&has(active)&&report.health&&<HealthPanel result={report.health}/>}


                  {active==="Report"&&<Stack><Title order={4}>Report preview</Title>
                    {!w.report_sections.length&&<Alert color="yellow">Choose report sections in Analysis selection.</Alert>}
                    <Paper withBorder p="lg" id={report.status==="final"?"employee-print":undefined} style={{display:"block"}}>
                      <Title order={3}>V6 Portfolio 360 · {list.find(c=>c.id===id)?.name}</Title><Text size="sm">Statement date {report.as_of}</Text>
                      {w.report_sections.includes("Summary")&&<Text fw={600}>Total portfolio value: {rupees(report.total)}</Text>}
                      {w.report_sections.includes("Holdings")&&<><Title order={4} mt="md">Consolidated scheme holdings</Title><Table data={{head:["Scheme","Value","Weight"],body:report.valuation?.scheme_groups.map(g=>[g.name,rupees(g.value),g.weight_pct+"%"])??[]}}/><Title order={4} mt="md">Plan-level holdings</Title><Table data={{head:["Scheme","Plan","Value"],body:report.positions.map(p=>[p.scheme,p.plan+" "+p.option,rupees(p.value)])}}/></>}
                      {w.report_sections.includes("Valuation")&&<><Title order={4} mt="md">Valuation</Title><Text>Statement value {rupees(report.total)} · Reported purchase value {rupees(report.purchase_value??report.valuation?.fifo_remaining_cost)} · Unrealised gain {rupees(report.gain??report.valuation?.unrealised_gain)}</Text></>}
                      {w.report_sections.includes("Performance & risk")&&<Text mt="sm">Performance & risk: {report.performance?"Calculated in review; detailed report export pending.":"Not calculated."}</Text>}
                      {w.report_sections.includes("Overlap & exposure")&&<Text mt="sm">Overlap & exposure: {report.exposure?"Coverage "+report.exposure.coverage_pct+"% · detailed report export pending.":"Not calculated."}</Text>}
                      {w.report_sections.includes("Health score")&&<Text mt="sm">Health score: {report.health?"Diagnostic available in review; detailed report export pending.":"Not calculated."}</Text>}
                      {w.report_sections.includes("Scenario")&&<Text mt="sm">Scenario: Not calculated.</Text>}
                      <Text size="xs" mt="md">Mutual fund investments are subject to market risks, read all scheme related documents carefully.</Text>
                    </Paper>
                    {can("download")&&report.status==="final"&&<Button variant="light" disabled={!w.report_sections.length} onClick={()=>void run(async()=>{await request("reviews/"+report.id+"/print",{});window.print()})}>Print / save review PDF</Button>}
                  </Stack>}
                  {can("download")&&active==="Report"&&report.status==="final"&&<Button variant="light" onClick={()=>void run(async()=>{const res=await fetch("/api/reviews/"+report.id+"/holdings.csv",{headers:{Authorization:"Bearer "+token},cache:"no-store",redirect:"error"});if(!res.ok)throw Error("Download unavailable");downloadFile(await res.blob(),"V6-holdings.csv","text/csv")})}>Download final holdings CSV</Button>}
                  {can("review")&&(active==="Report"||active==="Follow-up")&&(report.status === "draft" ? (
                    <>
                      <Textarea
                        label="Observations"
                        value={report.notes}
                        onChange={(e) =>
                          {show({ ...report, notes: e.target.value });setDraftDirty(true)}
                        }
                      />
                      <TextInput
                        type="date"
                        label="Next review"
                        value={report.next_review || ""}
                        onChange={(e) =>
                          {show({ ...report, next_review: e.target.value });setDraftDirty(true)}
                        }
                      />
                      <Textarea
                        label="Actions, one per line"
                        value={report.actions.map((a) => a.task).join("\n")}
                        onChange={(e) => {setDraftDirty(true);
                          show({
                            ...report,
                            actions: e.target.value
                              .split("\n")
                              .map((task) => ({ task, status: "pending" })),
                          })}
                        }
                      />
                      <Group>
                        {[false, true].map((final) => (
                          <Button
                            key={String(final)}
                            disabled={final&&(!w.report_sections.length||!report.next_review)}
                            onClick={() =>
                              run(async () => {
                                const path = "reviews/" + report.id;
                                await request(
                                  path,
                                  {
                                    version: report.version,
                                    notes: report.notes,
                                    next_review: report.next_review || null,
                                    actions: report.actions.filter((a) =>
                                      a.task.trim(),
                                    ),
                                    final,
                                  },
                                  "PUT",
                                );
                                setDraftDirty(false);
                                await refresh();
                                const entries=await request("clients/"+id+"/history");setHistory(entries);
                                setBenchmarkChoice({});setDisclosureDate("");setDisclosureChoices({});show(await request(path));
                              })
                            }
                          >
                            {final ? "Finalise" : "Save draft"}
                          </Button>
                        ))}
                      </Group>
                    </>
                  ) : (
                    <>
                      <Text>{report.notes}</Text>
                      {report.actions.map((a, i) => (
                        <NativeSelect
                          key={i}
                          label={a.task}
                          value={a.status}
                          data={["pending", "implemented", "declined"]}
                          onChange={(e) => {
                            const status = e.target.value;
                            void run(async () => {
                              const path = "reviews/" + report.id;
                              await request(
                                path +
                                  "/actions/" +
                                  i +
                                  "?version=" +
                                  report.version +
                                  "&status=" +
                                  status,
                                {},
                                "PATCH",
                              );
                              setBenchmarkChoice({});setDisclosureDate("");setDisclosureChoices({});show(await request(path));
                            });
                          }}
                        />
                      ))}
                    </>
                  ))}
                </Stack>
              </Paper>
            )}
            </>}
            {can("research")&&<SchemeMaster load={()=>request("market/master")}/>}
            {manager&&<>
            <Paper p="lg" withBorder>
              <Stack gap="sm">
                <Title order={3}>AMFI market data</Title>
                {navSources.length===0&&<Text c="dimmed">No validated NAV data yet.</Text>}
                {navSources.map(b=><Text key={b.id}>{b.kind} · {b.rows.toLocaleString("en-IN")} records · Latest NAV {b.max_date} · Refreshed {new Date(b.received).toLocaleString("en-IN")}</Text>)}
                {refreshAllowed&&<><Group>{(["MF","SIF"] as const).map(kind=><Button variant="light" key={kind} onClick={()=>run(async()=>{await request("market/refresh?kind="+kind,{});await refreshNav()})}>Refresh {kind} NAVs</Button>)}</Group>
                <details><summary>Import historical AMFI NAV text</summary>
                  <form onSubmit={e=>{e.preventDefault();const form=e.currentTarget;const data=new FormData(form);void run(async()=>{await request("market/history?kind="+data.get("kind"),data);form.reset();await refreshNav()})}}>
                    <NativeSelect name="kind" label="Product" data={["MF","SIF"]}/><input name="file" type="file" accept=".txt" required/><Button type="submit">Import history</Button>
                  </form>
                </details>
                <details><summary>Import benchmark total-return history</summary>
                  <form onSubmit={e=>{e.preventDefault();const form=e.currentTarget;const data=new FormData(form);void run(async()=>{await request("performance/benchmarks",data);form.reset();await refreshNav()})}}>
                    <Stack gap="xs"><TextInput name="name" label="Exact TRI name" required maxLength={150}/><TextInput name="source" label="Authorised source / reference" required minLength={5} maxLength={500}/>
                    <Text size="xs">CSV headers: date,level. Dates YYYY-MM-DD. Upload licensed INR total-return index levels only.</Text><input name="file" type="file" accept=".csv" required/>
                    <label><input type="checkbox" name="total_return_attested" value="yes" required/> I confirm these are authorised INR TRI data.</label>
                    <Button type="submit">Import benchmark</Button></Stack>
                  </form>
                </details>
                <details><summary>Import AMC scheme holding disclosure</summary>
                  <form onSubmit={e=>{e.preventDefault();const form=e.currentTarget;const data=new FormData(form);void run(async()=>{await request("exposure/disclosures",data);form.reset();await refreshNav()})}}>
                    <Stack gap="xs"><NativeSelect name="nav_batch" label="AMFI identity batch" required data={allBatches.map(b=>({value:String(b.id),label:"#"+b.id+" · "+b.kind+" · "+b.max_date}))}/><TextInput name="code" label="Exact AMFI scheme or strategy code" required maxLength={30}/><TextInput name="day" label="Disclosure as of" type="date" required/><TextInput name="source" label="Authorised AMC source / reference" required minLength={5} maxLength={500}/>
                    <Text size="xs">CSV columns: asset,isin,name,sector,market_cap,side,weight_pct,child_batch. Asset equity/debt/cash/fund/other; cap Large/Mid/Small/Other/Unknown; side long/short; positive economic exposure % NAV. Aggregate instrument and side; optional child batch for same-date FoF look-through.</Text>
                    <input name="file" type="file" accept=".csv" required/><label><input type="checkbox" name="exposure_attested" value="yes" required/> I confirm the complete authorised disclosure and economic exposure basis, with derivative exposure mapped to its underlying ISIN and no double counting.</label><Button type="submit">Import disclosure</Button>
                    </Stack>
                  </form>
                </details></>}
                {disclosures.length>0&&<details><summary>Imported disclosures ({disclosures.length})</summary>{disclosures.map(d=><Text key={d.id} size="xs">#{d.id} · {d.scheme} · {d.day} · {d.reference_isin||"—"} · {d.source}</Text>)}</details>}
              </Stack>
            </Paper>
            <Paper p="lg" withBorder><Stack gap="sm"><Title order={3}>Health scoring policies</Title>
              <Text size="sm" c="dimmed">Published management rubrics are immutable. New versions never change saved reviews.</Text>
              {healthPolicies.length===0?<Text size="sm" c="dimmed">No policy approved yet.</Text>:<Text size="sm">Latest policy #{healthPolicies[0].id} · {healthPolicies[0].name} · {healthPolicies[0].period}</Text>}
              {canPublishHealth&&<details><summary>Configure and publish a policy</summary><PolicyEditor examples={healthExample} publish={p=>void run(async()=>{await request("health/policies",p);const hp=await request("health/policies");setHealthPolicies(hp.policies)})}/></details>}
            </Stack></Paper></>}
          </>
        )}
      </Stack>
    </Container>
  );
}
type Services={
  request:(path:string,body?:object,method?:string)=>Promise<any>;
  run:(fn:()=>Promise<void>)=>Promise<void>;
};
type Member={email:string;active:boolean;permissions:string[]};
type EventRow={seq:number;actor:string;action:string;target:string;at:string};
const grants:Record<string,string>={
  view:"View all portfolios",edit:"Add and edit clients",upload:"Upload statements",
  review:"Conduct reviews",download:"Download and print",research:"Read research",
  rate:"Change ratings",delete:"Archive clients"
};
function AccessPanel({request,run}:Services){
  const [members,setMembers]=useState<Member[]>([]);
  const [events,setEvents]=useState<EventRow[]>([]);
  const [filter,setFilter]=useState("");
  async function refresh(){
    setMembers(await request("staff"));
    setEvents(await request("audit"));
  }
  return <Paper withBorder p="lg"><Stack>
    <Group justify="space-between"><Title order={3}>Employee access</Title>
      <Button variant="light" onClick={()=>void run(refresh)}>Load requests & activity</Button></Group>
    <Text size="sm">Employees appear here after their first Google sign-in. Saving changes signs the employee out.</Text>
    {members.map(m=><details key={JSON.stringify(m)}>
      <summary>{m.email} · {m.active?"Active":"Awaiting approval or inactive"}</summary>
      <form onSubmit={e=>{
        e.preventDefault();
        const permissions=new FormData(e.currentTarget).getAll("grant").map(String);
        const active=(e.nativeEvent as SubmitEvent).submitter?.getAttribute("value")==="approve";
        void run(async()=>{
          await request("staff",{email:m.email,active,permissions},"PUT");
          await refresh();
        })
      }}>
      <SimpleGrid cols={{base:1,sm:2}} my="md">{Object.entries(grants).map(([key,label])=>
        <label key={key}><input type="checkbox" name="grant" value={key} defaultChecked={m.permissions.includes(key)}/> {label}</label>)}</SimpleGrid>
      <Group><Button type="submit" value="approve">{m.active?"Save permissions":"Approve employee"}</Button>
      {m.active&&<Button type="submit" value="disable" color="red" variant="light">Deactivate</Button>}</Group>
      </form>
    </details>)}
    <details><summary>Activity log · latest 500 events</summary>
      <TextInput label="Search employee, action or record" value={filter} onChange={e=>setFilter(e.currentTarget.value)}/>
      <Table.ScrollContainer minWidth={600}><Table striped><Table.Thead><Table.Tr>
        {["Time (IST)","Employee","Action","Record"].map(t=><Table.Th key={t}>{t}</Table.Th>)}
      </Table.Tr></Table.Thead><Table.Tbody>
        {events.filter(e=>JSON.stringify(e).toLowerCase().includes(filter.toLowerCase())).map(e=><Table.Tr key={e.seq}>
          <Table.Td>{new Date(e.at.replace(" ","T")+"Z").toLocaleString("en-IN",{timeZone:"Asia/Kolkata"})}</Table.Td>
          <Table.Td>{e.actor}</Table.Td><Table.Td>{e.action}</Table.Td><Table.Td>{e.target}</Table.Td>
        </Table.Tr>)}
      </Table.Tbody></Table></Table.ScrollContainer>
    </details>
  </Stack></Paper>
}
function Ratings({request,run,edit}:Services & {edit:boolean}){
  const [rows,setRows]=useState<{isin:string;rank:number;status:string;rationale:string}[]>([]);
  async function reload(){setRows(await request("research"))}
  return <Paper withBorder p="lg"><Stack>
    <Group justify="space-between"><Title order={3}>Scheme research</Title><Button variant="light" onClick={()=>void run(reload)}>Load ratings</Button></Group>
    {edit&&<details><summary>Update rating</summary><form onSubmit={e=>{
      e.preventDefault();const data=Object.fromEntries(new FormData(e.currentTarget));
      void run(async()=>{await request("research",data,"PUT");await reload()})
    }}><Stack><TextInput label="ISIN" required name="isin" maxLength={12}/>
      <NativeSelect label="Status" name="status" data={["Approved","Watchlist","Restricted"]}/>
      <TextInput label="Rank" type="number" min={1} max={100} name="rank" required/>
      <Textarea label="Reason" name="rationale" required maxLength={500}/>
      <Button type="submit">Save rating</Button></Stack></form></details>}
    {rows.map(r=><Text key={r.isin}>{r.isin} · {r.status} · Rank {r.rank} · {r.rationale}</Text>)}
  </Stack></Paper>
}
